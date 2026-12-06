/**
 * Where a failure came from:
 * - `rpc`: the MCP server answered with a JSON-RPC `error` object (malformed call,
 *   unknown method). `code` is the JSON-RPC integer code, e.g. -32602.
 * - `tool`: the tool ran and returned `isError: true`. `code` is the server's
 *   `structuredContent.error` string, e.g. `query_too_short`, `not_available`.
 * - `http`: a non-2xx HTTP status other than 429, a network failure
 *   (`code: 'network_error'`), a timeout (`code: 'timeout'`), or a response the
 *   SDK could not parse (`code: 'invalid_response'`).
 * - `rate_limited`: HTTP 429. `retryAfter` holds the server's Retry-After in seconds
 *   when it sent one.
 */
export type MadeGlowErrorKind = 'rpc' | 'tool' | 'http' | 'rate_limited';

export interface MadeGlowErrorInit {
  kind: MadeGlowErrorKind;
  code: string | number;
  message: string;
  /** HTTP status, when the failure has one. */
  status?: number;
  /** Seconds to wait before retrying (rate_limited only). */
  retryAfter?: number;
  /** Structured detail from the server (tool structuredContent, JSON-RPC error data, or an HTTP error body). */
  details?: unknown;
  cause?: unknown;
}

export class MadeGlowError extends Error {
  readonly kind: MadeGlowErrorKind;
  readonly code: string | number;
  readonly status: number | undefined;
  readonly retryAfter: number | undefined;
  readonly details: unknown;

  constructor(init: MadeGlowErrorInit) {
    super(init.message, init.cause === undefined ? undefined : { cause: init.cause });
    this.name = 'MadeGlowError';
    this.kind = init.kind;
    this.code = init.code;
    this.status = init.status;
    this.retryAfter = init.retryAfter;
    this.details = init.details;
  }

  toJSON(): Record<string, unknown> {
    const out: Record<string, unknown> = {
      name: this.name,
      kind: this.kind,
      code: this.code,
      message: this.message,
    };
    if (this.status !== undefined) out.status = this.status;
    if (this.retryAfter !== undefined) out.retryAfter = this.retryAfter;
    if (this.details !== undefined) out.details = this.details;
    return out;
  }
}

export function isMadeGlowError(value: unknown): value is MadeGlowError {
  return value instanceof MadeGlowError;
}
