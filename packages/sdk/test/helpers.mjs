// Test helpers: a fake fetch that records calls and replays canned responses.

export function jsonResponse(body, { status = 200, headers = {} } = {}) {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  const lower = Object.fromEntries(
    Object.entries({ 'content-type': 'application/json', ...headers }).map(([k, v]) => [k.toLowerCase(), String(v)])
  );
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => lower[name.toLowerCase()] ?? null },
    text: async () => text,
  };
}

/** A tools/call result envelope, as the Made Glow MCP server builds it. */
export function toolResult(id, text, structuredContent, isError = false) {
  return {
    jsonrpc: '2.0',
    id,
    result: {
      content: [{ type: 'text', text }],
      ...(structuredContent ? { structuredContent } : {}),
      ...(isError ? { isError: true } : {}),
    },
  };
}

/**
 * Fake fetch. `responder(call)` returns a response object (see jsonResponse) or
 * throws. Each call records { url, method, headers, body (parsed JSON or undefined) }.
 */
export function fakeFetch(responder) {
  const calls = [];
  const fn = async (url, init) => {
    const call = {
      url,
      method: init.method,
      headers: init.headers,
      body: init.body === undefined ? undefined : JSON.parse(init.body),
      signal: init.signal,
    };
    calls.push(call);
    return responder(call);
  };
  fn.calls = calls;
  return fn;
}

export const SAMPLE_CARD = {
  id: 'pro_123',
  name: 'Ana Rivera',
  city: 'Miami',
  state: 'FL',
  isVerified: true,
  isPremium: false,
  mobileServiceAvailable: true,
  services: [
    { id: 'svc_gel', name: 'Gel manicure', category: 'nails', priceCents: 4500, durationMinutes: 60 },
    { id: 'svc_pedi', name: 'Pedicure', category: 'nails', priceCents: 123456, durationMinutes: 90 },
  ],
  matchScore: 0.91,
  reason: 'Specializes in gel manicures in Miami',
  profileUrl: 'https://app.madeglow.com/pro/pro_123',
  bookUrl: 'https://app.madeglow.com/pro/pro_123',
};
