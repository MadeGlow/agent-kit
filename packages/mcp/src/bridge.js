// Stdio bridge to Made Glow's public MCP server.
//
// MCP clients that only start local (stdio) servers run this; it forwards
// every JSON-RPC message, unchanged, to the remote Streamable HTTP server at
// https://api.madeglow.com/mcp/consumer and pipes the replies back. It does
// not declare tools of its own: tools/list, tools/call, resources (the MCP
// Apps card view), pings and anything the server adds later pass straight
// through, so the bridge never drifts from the live server.
//
// Rules this file keeps:
// - stdout carries the protocol only. Diagnostics go to the injected logger
//   (stderr in the CLI), and never include message contents: a search query
//   can contain where someone lives.
// - Every request the client sends gets an answer. If the upstream call fails
//   or no reply arrives in time, the bridge answers with a JSON-RPC error
//   instead of leaving the client waiting.

import { createRequire } from 'node:module';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

const require = createRequire(import.meta.url);
const pkg = require('../package.json');

export const VERSION = pkg.version;
export const USER_AGENT = `madeglow-mcp/${VERSION}`;
export const DEFAULT_URL = 'https://api.madeglow.com/mcp/consumer';
export const SANDBOX_URL = 'https://api-staging.madeglow.com/mcp/consumer';
export const DEFAULT_TIMEOUT_MS = 60_000;

// JSON-RPC 2.0 "Internal error". The upstream failed; the request itself
// may have been fine, so this is not -32600/-32602.
export const UPSTREAM_ERROR_CODE = -32603;

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * Pick the upstream MCP URL from flags and environment.
 * Precedence: MADEGLOW_MCP_URL, then --sandbox, then production.
 * Only https is accepted, except plain http on a loopback host (local testing).
 * @param {{ argv?: string[], env?: Record<string, string | undefined> }} [input]
 * @returns {URL}
 */
export function resolveUpstreamUrl({ argv = [], env = {} } = {}) {
  const raw = env.MADEGLOW_MCP_URL?.trim() || (argv.includes('--sandbox') ? SANDBOX_URL : DEFAULT_URL);
  let url;
  try {
    url = new URL(raw);
  } catch {
    throw new Error('MADEGLOW_MCP_URL is not a valid URL.');
  }
  if (url.username || url.password) {
    throw new Error('MADEGLOW_MCP_URL must omit URL credentials.');
  }
  const loopbackHttp = url.protocol === 'http:' && LOCAL_HOSTS.has(url.hostname);
  if (url.protocol !== 'https:' && !loopbackHttp) {
    throw new Error('Refusing a non-https upstream. Use https, or http on localhost for testing.');
  }
  return url;
}

/**
 * Read the per-request timeout. Falls back to the default for anything that
 * is not a positive integer, so a typo cannot disable the safety net.
 * @param {Record<string, string | undefined>} [env]
 */
export function resolveTimeoutMs(env = {}) {
  const n = Number(env.MADEGLOW_MCP_TIMEOUT_MS);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_TIMEOUT_MS;
}

const isRequest = (m) => m && typeof m === 'object' && typeof m.method === 'string' && 'id' in m && m.id !== null;
const isResponse = (m) => m && typeof m === 'object' && !('method' in m) && 'id' in m && ('result' in m || 'error' in m);

/**
 * Build the error reply for a request the upstream could not answer.
 * @param {string | number} id
 * @param {unknown} err
 */
export function upstreamErrorFor(id, err) {
  const status = typeof err?.code === 'number' && err.code > 0 ? err.code : undefined;
  const message = status
    ? `Made Glow MCP server returned HTTP ${status}.${status === 429 ? ' Rate limited; retry after a short wait.' : ''}`
    : `Could not reach the Made Glow MCP server${err?.name === 'TimeoutError' ? ' in time' : ''}.`;
  return {
    jsonrpc: '2.0',
    id,
    error: { code: UPSTREAM_ERROR_CODE, message, data: status ? { httpStatus: status } : undefined },
  };
}

/**
 * Wire a local (client-facing) transport to the remote Made Glow server.
 * Transports are injectable for tests; the defaults are stdio and Streamable HTTP.
 *
 * @param {{
 *   upstreamUrl?: URL,
 *   local?: import('@modelcontextprotocol/sdk/shared/transport.js').Transport,
 *   remote?: import('@modelcontextprotocol/sdk/shared/transport.js').Transport & { setProtocolVersion?: (v: string) => void, terminateSession?: () => Promise<void> },
 *   timeoutMs?: number,
 *   log?: (line: string) => void,
 * }} [options]
 */
export function createBridge({
  upstreamUrl = new URL(DEFAULT_URL),
  local = new StdioServerTransport(),
  remote = new StreamableHTTPClientTransport(upstreamUrl, {
    requestInit: { headers: { 'User-Agent': USER_AGENT } },
  }),
  timeoutMs = DEFAULT_TIMEOUT_MS,
  log = () => {},
} = {}) {
  /** Requests sent upstream and not yet answered: id -> timer. */
  const pending = new Map();
  /** Callbacks waiting for pending to empty (see drain). */
  let drainWaiters = [];
  let initializeId;
  let closed = false;

  const answer = async (reply) => {
    try {
      await local.send(reply);
    } catch (err) {
      log(`[madeglow-mcp] could not write to the client: ${err?.name ?? 'Error'}`);
    }
  };

  const settle = (id) => {
    const timer = pending.get(id);
    if (timer) clearTimeout(timer);
    pending.delete(id);
    if (pending.size === 0 && drainWaiters.length) {
      const waiters = drainWaiters;
      drainWaiters = [];
      for (const done of waiters) done();
    }
  };

  local.onmessage = async (message) => {
    if (isRequest(message)) {
      if (message.method === 'initialize') initializeId = message.id;
      const timer = setTimeout(() => {
        if (!pending.has(message.id)) return;
        settle(message.id);
        log(`[madeglow-mcp] no reply to ${message.method} within ${timeoutMs} ms`);
        const err = new Error('timeout');
        err.name = 'TimeoutError';
        void answer(upstreamErrorFor(message.id, err));
      }, timeoutMs);
      timer.unref?.();
      pending.set(message.id, timer);
    }
    try {
      await remote.send(message);
    } catch (err) {
      log(`[madeglow-mcp] upstream ${isRequest(message) ? message.method : 'message'} failed: ${err?.code ?? err?.name ?? 'Error'}`);
      if (isRequest(message) && pending.has(message.id)) {
        settle(message.id);
        await answer(upstreamErrorFor(message.id, err));
      }
    }
  };

  remote.onmessage = async (message) => {
    if (isResponse(message)) {
      // A reply we already answered with a timeout error is dropped: the
      // client has moved on, and a second reply to one id breaks JSON-RPC.
      if (!pending.has(message.id)) return;
      settle(message.id);
      if (message.id === initializeId && typeof message.result?.protocolVersion === 'string') {
        remote.setProtocolVersion?.(message.result.protocolVersion);
      }
    }
    await answer(message);
  };

  remote.onerror = (err) => {
    // Closing aborts the upstream stream on purpose; that is not worth a line.
    if (closed) return;
    log(`[madeglow-mcp] upstream error: ${err?.code ?? err?.name ?? 'Error'}`);
  };
  local.onerror = (err) => log(`[madeglow-mcp] client stream error: ${err?.name ?? 'Error'}`);

  const close = async () => {
    if (closed) return;
    closed = true;
    for (const timer of pending.values()) clearTimeout(timer);
    pending.clear();
    try {
      await remote.terminateSession?.();
    } catch {
      // Best effort: the server expires idle sessions on its own.
    }
    await Promise.allSettled([remote.close(), local.close()]);
  };

  local.onclose = () => void close();

  /**
   * Resolve once every request already sent upstream has been answered (or
   * has timed out). Used when the client closes stdin right after writing,
   * so its last requests still get replies.
   */
  const drain = () =>
    pending.size === 0 ? Promise.resolve() : new Promise((resolve) => drainWaiters.push(resolve));

  return {
    async start() {
      await remote.start();
      await local.start();
    },
    close,
    drain,
    /** Number of requests awaiting an upstream reply (for tests). */
    get pendingCount() {
      return pending.size;
    },
  };
}
