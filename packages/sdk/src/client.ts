import { MadeGlowError } from './errors.js';
import type {
  AvailabilityResult,
  GetProResult,
  HealthResult,
  ProProfile,
  SearchParams,
  SearchProsInput,
  SearchProsResult,
  SearchResult,
  StartBookingResult,
  ToolContentItem,
  ToolDefinition,
  ToolResult,
} from './types.js';
import { SDK_USER_AGENT } from './version.js';

export const PRODUCTION_BASE_URL = 'https://api.madeglow.com';
/** Same contract against staging data, Stripe in test mode. Nothing there charges anyone. */
export const SANDBOX_BASE_URL = 'https://api-staging.madeglow.com';
export const MCP_PATH = '/mcp/consumer';
export const MCP_PROTOCOL_VERSION = '2025-06-18';
export const DEFAULT_TIMEOUT_MS = 30_000;

/** The subset of a fetch Response the SDK reads. The global `Response` satisfies it. */
export interface FetchLikeResponse {
  ok: boolean;
  status: number;
  headers: { get(name: string): string | null };
  text(): Promise<string>;
}

export interface FetchLikeInit {
  method: string;
  headers: Record<string, string>;
  body?: string;
  signal?: AbortSignal;
}

/** Any fetch-compatible function. The global `fetch` (Node 18+, browsers, Workers, Deno, Bun) satisfies it. */
export type FetchLike = (url: string, init: FetchLikeInit) => Promise<FetchLikeResponse>;

export interface MadeGlowOptions {
  /** API origin. Defaults to https://api.madeglow.com (or the sandbox when `sandbox` is true). */
  baseUrl?: string;
  /** Use https://api-staging.madeglow.com. Ignored when `baseUrl` is set. */
  sandbox?: boolean;
  /** Custom fetch implementation. Defaults to the global `fetch`. */
  fetch?: FetchLike;
  /**
   * Extra product token placed before `madeglow-js/<version>` in the User-Agent,
   * e.g. "my-agent/1.2". Never put personal data here. Pass `false` to send no
   * User-Agent. Browsers never get one from the SDK (it would break CORS preflight).
   */
  userAgent?: string | false;
  /** Per-request timeout in milliseconds. 0 disables it. Default 30000. */
  timeoutMs?: number;
}

interface HttpResponse {
  status: number;
  headers: { get(name: string): string | null };
  text: string;
  url: string;
}

interface JsonRpcErrorObject {
  code?: unknown;
  message?: unknown;
  data?: unknown;
}

interface JsonRpcMessage {
  jsonrpc?: unknown;
  id?: unknown;
  result?: unknown;
  error?: JsonRpcErrorObject;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function requireString(value: unknown, name: string): string {
  if (typeof value !== 'string' || value.trim() === '') {
    throw new TypeError(`${name} is required and must be a non-empty string`);
  }
  return value.trim();
}

/**
 * Seconds to wait from a Retry-After header (delta-seconds or HTTP-date), or
 * from a JSON body's `retry_after`. Undefined when neither is usable.
 */
export function parseRetryAfter(
  header: string | null,
  body?: unknown,
  nowMs: number = Date.now()
): number | undefined {
  if (header !== null) {
    const trimmed = header.trim();
    if (/^\d+$/.test(trimmed)) return parseInt(trimmed, 10);
    const at = Date.parse(trimmed);
    if (!Number.isNaN(at)) return Math.max(0, Math.ceil((at - nowMs) / 1000));
  }
  if (isRecord(body) && typeof body.retry_after === 'number' && Number.isFinite(body.retry_after)) {
    return Math.max(0, Math.ceil(body.retry_after));
  }
  return undefined;
}

/** True in runtimes where setting User-Agent is allowed and harmless (Node, Bun, Deno, Cloudflare Workers). */
function isServerRuntime(): boolean {
  const g = globalThis as {
    process?: { versions?: { node?: string } };
    Deno?: unknown;
    Bun?: unknown;
    navigator?: { userAgent?: string };
  };
  if (g.process?.versions?.node) return true;
  if (g.Deno !== undefined || g.Bun !== undefined) return true;
  return g.navigator?.userAgent === 'Cloudflare-Workers';
}

function tryParseJson(text: string): unknown {
  if (text.trim() === '') return undefined;
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

/** Extract JSON-RPC messages from a `text/event-stream` body. */
function parseSse(text: string): unknown[] {
  const messages: unknown[] = [];
  for (const event of text.split(/\r?\n\r?\n/)) {
    const data = event
      .split(/\r?\n/)
      .filter((line) => line.startsWith('data:'))
      .map((line) => line.slice(5).replace(/^ /, ''))
      .join('\n');
    if (data === '') continue;
    const parsed = tryParseJson(data);
    if (parsed !== undefined) messages.push(parsed);
  }
  return messages;
}

/**
 * Client for Made Glow's public, read-only API: the MCP discovery server at
 * `/mcp/consumer` and the REST endpoints `/search/pros`, `/pros/{id}`, `/health`.
 * No API key is needed. Nothing here books, charges or moves money.
 */
export class MadeGlow {
  readonly baseUrl: string;
  private readonly fetchImpl: FetchLike | undefined;
  private readonly userAgentHeader: string | undefined;
  private readonly timeoutMs: number;
  private rpcId = 0;

  constructor(options: MadeGlowOptions = {}) {
    const base = options.baseUrl ?? (options.sandbox ? SANDBOX_BASE_URL : PRODUCTION_BASE_URL);
    const parsed = new URL(base);
    if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
      throw new TypeError('baseUrl must be an http(s) URL.');
    }
    let end = base.length;
    while (end > 0 && base[end - 1] === '/') end--;
    this.baseUrl = base.slice(0, end);
    const globalFetch = (globalThis as { fetch?: FetchLike }).fetch;
    this.fetchImpl = options.fetch ?? (globalFetch ? globalFetch.bind(globalThis) : undefined);
    this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
    if (options.userAgent === false || !isServerRuntime()) {
      this.userAgentHeader = undefined;
    } else if (typeof options.userAgent === 'string' && options.userAgent.trim() !== '') {
      this.userAgentHeader = `${options.userAgent.trim()} ${SDK_USER_AGENT}`;
    } else {
      this.userAgentHeader = SDK_USER_AGENT;
    }
  }

  /** A client pointed at the sandbox (https://api-staging.madeglow.com). */
  static sandbox(options: Omit<MadeGlowOptions, 'baseUrl' | 'sandbox'> = {}): MadeGlow {
    return new MadeGlow({ ...options, baseUrl: SANDBOX_BASE_URL });
  }

  // ─── MCP tools ───────────────────────────────────────────────────────────

  /** Find pros matching a natural-language description (MCP `search_pros`). */
  async searchPros(input: string | SearchProsInput): Promise<SearchProsResult> {
    const args: SearchProsInput = typeof input === 'string' ? { query: input } : { ...input };
    requireString(args.query, 'query');
    return this.callStructured<SearchProsResult>('search_pros', { ...args });
  }

  /** A pro's full public profile and service menu (MCP `get_pro`). */
  async getPro(proId: string): Promise<GetProResult> {
    return this.callStructured<GetProResult>('get_pro', { proId: requireString(proId, 'proId') });
  }

  /**
   * The pro's PUBLISHED hours for a date, YYYY-MM-DD (MCP `get_availability`).
   * Indicative only; the app confirms the live slot at checkout.
   */
  async getAvailability(proId: string, date: string): Promise<AvailabilityResult> {
    return this.callStructured<AvailabilityResult>('get_availability', {
      proId: requireString(proId, 'proId'),
      date: requireString(date, 'date'),
    });
  }

  /**
   * A link into the Made Glow app to book this pro (MCP `start_booking`).
   * Does NOT create a booking and does NOT charge anything.
   */
  async startBooking(proId: string, serviceId?: string): Promise<StartBookingResult> {
    const args: Record<string, unknown> = { proId: requireString(proId, 'proId') };
    if (serviceId !== undefined) args.serviceId = requireString(serviceId, 'serviceId');
    return this.callStructured<StartBookingResult>('start_booking', args);
  }

  /** The tool definitions the server advertises (MCP `tools/list`). */
  async listTools(): Promise<ToolDefinition[]> {
    const result = await this.rpc('tools/list', {});
    if (!isRecord(result) || !Array.isArray(result.tools)) {
      throw new MadeGlowError({
        kind: 'rpc',
        code: 'invalid_response',
        message: 'tools/list returned no tools array',
        details: result,
      });
    }
    return result.tools as ToolDefinition[];
  }

  /**
   * Call any tool on the MCP server. Returns the text and structured content.
   * A result with `isError: true` throws a MadeGlowError of kind `tool`.
   */
  async callTool<T = Record<string, unknown>>(
    name: string,
    args: Record<string, unknown> = {}
  ): Promise<ToolResult<T>> {
    const result = await this.rpc('tools/call', { name: requireString(name, 'name'), arguments: args });
    if (!isRecord(result)) {
      throw new MadeGlowError({
        kind: 'rpc',
        code: 'invalid_response',
        message: `tools/call ${name} returned no result object`,
        details: result,
      });
    }
    const content: ToolContentItem[] = Array.isArray(result.content)
      ? (result.content.filter(isRecord) as ToolContentItem[])
      : [];
    const text = content
      .filter((item) => item.type === 'text' && typeof item.text === 'string')
      .map((item) => item.text as string)
      .join('\n');
    const structured = isRecord(result.structuredContent) ? result.structuredContent : undefined;
    if (result.isError === true) {
      const code = typeof structured?.error === 'string' ? structured.error : 'tool_error';
      throw new MadeGlowError({
        kind: 'tool',
        code,
        message: text || `Tool ${name} returned an error (${code})`,
        details: structured,
      });
    }
    return { content, text, structuredContent: structured as T | undefined };
  }

  // ─── REST ────────────────────────────────────────────────────────────────

  /** `GET /health`. A 503 (a core dependency down) throws kind `http` with the health body in `details`. */
  async health(): Promise<HealthResult> {
    const res = await this.send('GET', '/health');
    return this.expectJson<HealthResult>(res);
  }

  /** `POST /search/pros`: the structured ranked search (OpenAPI `SearchParams` / `SearchResult`). */
  async rawSearch(params: SearchParams = {}): Promise<SearchResult> {
    const res = await this.send('POST', '/search/pros', params);
    return this.expectJson<SearchResult>(res);
  }

  /** `GET /pros/{id}`: a pro's public profile over REST. 404 when missing or not yet bookable. */
  async rawGetPro(proId: string): Promise<ProProfile> {
    const id = requireString(proId, 'proId');
    const res = await this.send('GET', `/pros/${encodeURIComponent(id)}`);
    return this.expectJson<ProProfile>(res);
  }

  // ─── Internals ───────────────────────────────────────────────────────────

  private async callStructured<T>(name: string, args: Record<string, unknown>): Promise<T> {
    const { structuredContent, text } = await this.callTool<T>(name, args);
    if (structuredContent === undefined) {
      throw new MadeGlowError({
        kind: 'rpc',
        code: 'invalid_response',
        message: `Tool ${name} returned no structuredContent`,
        details: { text },
      });
    }
    return structuredContent;
  }

  /** Send one JSON-RPC request to the MCP endpoint and return its `result`. */
  async rpc(method: string, params: Record<string, unknown>): Promise<unknown> {
    const id = ++this.rpcId;
    const res = await this.send(
      'POST',
      MCP_PATH,
      { jsonrpc: '2.0', id, method, params },
      'application/json, text/event-stream'
    );
    this.throwForStatus(res);

    const contentType = res.headers.get('content-type') ?? '';
    const candidates = contentType.includes('text/event-stream')
      ? parseSse(res.text)
      : [tryParseJson(res.text)];
    const flat = candidates.flatMap((c) => (Array.isArray(c) ? c : [c]));
    const message = (flat.find((m) => isRecord(m) && m.id === id) ??
      flat.find((m) => isRecord(m) && ('result' in m || 'error' in m))) as JsonRpcMessage | undefined;

    if (!message) {
      throw new MadeGlowError({
        kind: 'http',
        code: 'invalid_response',
        status: res.status,
        message: `Could not parse a JSON-RPC response from ${res.url}`,
        details: res.text.slice(0, 500),
      });
    }
    if (isRecord(message.error)) {
      const code = typeof message.error.code === 'number' ? message.error.code : 'rpc_error';
      const msg = typeof message.error.message === 'string' ? message.error.message : 'JSON-RPC error';
      throw new MadeGlowError({ kind: 'rpc', code, message: msg, details: message.error.data });
    }
    if (!('result' in message)) {
      throw new MadeGlowError({
        kind: 'rpc',
        code: 'invalid_response',
        message: 'JSON-RPC response has neither result nor error',
        details: message,
      });
    }
    return message.result;
  }

  private expectJson<T>(res: HttpResponse): T {
    this.throwForStatus(res);
    const body = tryParseJson(res.text);
    if (body === undefined) {
      throw new MadeGlowError({
        kind: 'http',
        code: 'invalid_response',
        status: res.status,
        message: `Expected JSON from ${res.url}`,
        details: res.text.slice(0, 500),
      });
    }
    return body as T;
  }

  private throwForStatus(res: HttpResponse): void {
    if (res.status >= 200 && res.status < 300) return;
    const body = tryParseJson(res.text);
    const record = isRecord(body) ? body : undefined;
    if (res.status === 429) {
      const retryAfter = parseRetryAfter(res.headers.get('retry-after'), body);
      throw new MadeGlowError({
        kind: 'rate_limited',
        code: typeof record?.error === 'string' ? record.error : 'rate_limited',
        status: 429,
        message:
          `Rate limited by ${res.url}` +
          (retryAfter !== undefined ? `; retry after ${retryAfter}s` : ''),
        ...(retryAfter !== undefined ? { retryAfter } : {}),
        details: body ?? res.text.slice(0, 500),
      });
    }
    const code = typeof record?.error === 'string' ? record.error : `http_${res.status}`;
    const message =
      typeof record?.message === 'string'
        ? record.message
        : `HTTP ${res.status} from ${res.url}${typeof record?.error === 'string' ? ` (${record.error})` : ''}`;
    throw new MadeGlowError({
      kind: 'http',
      code,
      status: res.status,
      message,
      details: body ?? res.text.slice(0, 500),
    });
  }

  private async send(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    accept = 'application/json'
  ): Promise<HttpResponse> {
    const url = `${this.baseUrl}${path}`;
    if (!this.fetchImpl) {
      throw new MadeGlowError({
        kind: 'http',
        code: 'no_fetch',
        message: 'No global fetch is available in this runtime; pass options.fetch',
      });
    }
    const headers: Record<string, string> = { Accept: accept };
    if (body !== undefined) headers['Content-Type'] = 'application/json';
    if (this.userAgentHeader) headers['User-Agent'] = this.userAgentHeader;

    const controller =
      this.timeoutMs > 0 && typeof AbortController !== 'undefined' ? new AbortController() : undefined;
    const timer: ReturnType<typeof setTimeout> | undefined = controller
      ? setTimeout(() => controller.abort(), this.timeoutMs)
      : undefined;
    try {
      const init: FetchLikeInit = { method, headers };
      if (body !== undefined) init.body = JSON.stringify(body);
      if (controller) init.signal = controller.signal;
      const res = await this.fetchImpl(url, init);
      const text = await res.text();
      return { status: res.status, headers: res.headers, text, url };
    } catch (err) {
      if (controller?.signal.aborted) {
        throw new MadeGlowError({
          kind: 'http',
          code: 'timeout',
          message: `Request to ${url} timed out after ${this.timeoutMs}ms`,
          cause: err,
        });
      }
      throw new MadeGlowError({
        kind: 'http',
        code: 'network_error',
        message: `Network error calling ${url}: ${err instanceof Error ? err.message : String(err)}`,
        cause: err,
      });
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }
}
