import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  MadeGlow,
  MadeGlowError,
  isMadeGlowError,
  parseRetryAfter,
  formatPrice,
  formatDuration,
  VERSION,
  SDK_USER_AGENT,
  PRODUCTION_BASE_URL,
  SANDBOX_BASE_URL,
} from '../dist/index.js';
import { fakeFetch, jsonResponse, toolResult, SAMPLE_CARD } from './helpers.mjs';

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('VERSION matches package.json and the User-Agent carries no personal data', () => {
  assert.equal(VERSION, pkg.version);
  assert.equal(SDK_USER_AGENT, `madeglow-js/${pkg.version}`);
});

test('searchPros sends a tools/call JSON-RPC request and returns structuredContent', async () => {
  const structured = { pros: [SAMPLE_CARD], reply: 'Here are some options.' };
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'Found 1 Made Glow pro near Miami.', structured)));
  const mg = new MadeGlow({ fetch });

  const result = await mg.searchPros({ query: 'gel manicure', location: 'Miami', maxResults: 3 });

  assert.deepEqual(result, structured);
  assert.equal(fetch.calls.length, 1);
  const call = fetch.calls[0];
  assert.equal(call.url, 'https://api.madeglow.com/mcp/consumer');
  assert.equal(call.method, 'POST');
  assert.equal(call.headers['Content-Type'], 'application/json');
  assert.match(call.headers.Accept, /application\/json/);
  assert.match(call.headers.Accept, /text\/event-stream/);
  assert.equal(call.headers['User-Agent'], `madeglow-js/${VERSION}`);
  assert.equal(call.body.jsonrpc, '2.0');
  assert.equal(call.body.method, 'tools/call');
  assert.deepEqual(call.body.params, {
    name: 'search_pros',
    arguments: { query: 'gel manicure', location: 'Miami', maxResults: 3 },
  });
});

test('searchPros accepts a bare query string', async () => {
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'none', { pros: [] })));
  await new MadeGlow({ fetch }).searchPros('balayage');
  assert.deepEqual(fetch.calls[0].body.params.arguments, { query: 'balayage' });
});

test('a supply-status search result is returned as-is (empty pros, supplyStatus set)', async () => {
  const structured = {
    pros: [],
    supplyStatus: 'pre-launch-recruiting-pros',
    applyUrl: 'https://madeglow.com/for-pros',
  };
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'Still onboarding pros.', structured)));
  const mg = new MadeGlow({ fetch });
  const result = await mg.searchPros('gel manicure');
  assert.deepEqual(result, structured);
  const raw = await mg.callTool('search_pros', { query: 'gel manicure' });
  assert.equal(raw.text, 'Still onboarding pros.');
});

test('getPro, getAvailability and startBooking map arguments to the right tools', async () => {
  const fetch = fakeFetch((call) => {
    const { name } = call.body.params;
    const byTool = {
      get_pro: { id: 'pro_123', displayName: 'Ana', services: [], profileUrl: 'u', bookUrl: 'u' },
      get_availability: {
        proId: 'pro_123',
        date: '2026-12-04',
        weekday: 'friday',
        timezone: 'America/New_York',
        hasPublishedHours: true,
        open: true,
        openWindows: [{ start: '09:00', end: '17:00' }],
        timeOff: false,
        authoritative: false,
        bookUrl: 'u',
      },
      start_booking: {
        proId: 'pro_123',
        checkoutUrl: 'https://app.madeglow.com/pro/pro_123?serviceId=svc_gel',
        appLink: 'madeglow://pro/pro_123?serviceId=svc_gel',
        requiresAuth: true,
        willCharge: false,
        createsBooking: false,
      },
    };
    return jsonResponse(toolResult(call.body.id, 'ok', byTool[name]));
  });
  const mg = new MadeGlow({ fetch });

  assert.equal((await mg.getPro('pro_123')).displayName, 'Ana');
  assert.equal((await mg.getAvailability('pro_123', '2026-12-04')).weekday, 'friday');
  const booking = await mg.startBooking('pro_123', 'svc_gel');
  assert.equal(booking.createsBooking, false);
  assert.equal(booking.willCharge, false);

  assert.deepEqual(
    fetch.calls.map((c) => c.body.params),
    [
      { name: 'get_pro', arguments: { proId: 'pro_123' } },
      { name: 'get_availability', arguments: { proId: 'pro_123', date: '2026-12-04' } },
      { name: 'start_booking', arguments: { proId: 'pro_123', serviceId: 'svc_gel' } },
    ]
  );
  // JSON-RPC ids are unique per request.
  assert.equal(new Set(fetch.calls.map((c) => c.body.id)).size, 3);
});

test('isError tool results throw MadeGlowError kind "tool" with the server error code', async () => {
  const fetch = fakeFetch((call) =>
    jsonResponse(
      toolResult(
        call.body.id,
        'Please provide a description of at least 3 characters of the look or service to search for.',
        { error: 'query_too_short' },
        true
      )
    )
  );
  const mg = new MadeGlow({ fetch });
  await assert.rejects(mg.searchPros('ab'), (err) => {
    assert.ok(isMadeGlowError(err));
    assert.ok(err instanceof MadeGlowError);
    assert.equal(err.kind, 'tool');
    assert.equal(err.code, 'query_too_short');
    assert.match(err.message, /at least 3 characters/);
    assert.deepEqual(err.details, { error: 'query_too_short' });
    return true;
  });
});

test('service_not_found keeps availableServiceIds in details', async () => {
  const details = { error: 'service_not_found', availableServiceIds: ['svc_gel'] };
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'Service "x" is not offered.', details, true)));
  await assert.rejects(new MadeGlow({ fetch }).startBooking('pro_123', 'x'), (err) => {
    assert.equal(err.kind, 'tool');
    assert.equal(err.code, 'service_not_found');
    assert.deepEqual(err.details, details);
    return true;
  });
});

test('JSON-RPC error objects throw MadeGlowError kind "rpc" with the numeric code', async () => {
  const fetch = fakeFetch((call) =>
    jsonResponse({
      jsonrpc: '2.0',
      id: call.body.id,
      error: { code: -32602, message: 'Invalid params: tool name is required' },
    })
  );
  await assert.rejects(new MadeGlow({ fetch }).callTool('search_pros', { query: 'nails' }), (err) => {
    assert.equal(err.kind, 'rpc');
    assert.equal(err.code, -32602);
    assert.equal(err.message, 'Invalid params: tool name is required');
    return true;
  });
});

test('HTTP 429 throws kind "rate_limited" with retryAfter from the Retry-After header', async () => {
  const fetch = fakeFetch(() =>
    jsonResponse({ error: 'rate_limited', retry_after: 60 }, { status: 429, headers: { 'Retry-After': '42' } })
  );
  await assert.rejects(new MadeGlow({ fetch }).searchPros('gel manicure'), (err) => {
    assert.equal(err.kind, 'rate_limited');
    assert.equal(err.code, 'rate_limited');
    assert.equal(err.status, 429);
    assert.equal(err.retryAfter, 42);
    return true;
  });
});

test('HTTP 429 without a header falls back to the body retry_after', async () => {
  const fetch = fakeFetch(() => jsonResponse({ error: 'rate_limited', retry_after: 17 }, { status: 429 }));
  await assert.rejects(new MadeGlow({ fetch }).rawSearch({ query: 'nails' }), (err) => {
    assert.equal(err.kind, 'rate_limited');
    assert.equal(err.retryAfter, 17);
    return true;
  });
});

test('parseRetryAfter handles delta-seconds, HTTP-dates and junk', () => {
  const now = Date.parse('2026-11-21T12:00:00Z');
  assert.equal(parseRetryAfter('120', undefined, now), 120);
  assert.equal(parseRetryAfter('Sat, 21 Nov 2026 12:00:30 GMT', undefined, now), 30);
  assert.equal(parseRetryAfter('Sat, 21 Nov 2026 11:00:00 GMT', undefined, now), 0);
  assert.equal(parseRetryAfter('soon', undefined, now), undefined);
  assert.equal(parseRetryAfter(null, { retry_after: 5 }, now), 5);
  assert.equal(parseRetryAfter(null, {}, now), undefined);
});

test('other non-2xx statuses throw kind "http" with the server error code', async () => {
  const fetch = fakeFetch(() => jsonResponse({ error: 'not_available' }, { status: 404 }));
  await assert.rejects(new MadeGlow({ fetch }).rawGetPro('nope'), (err) => {
    assert.equal(err.kind, 'http');
    assert.equal(err.status, 404);
    assert.equal(err.code, 'not_available');
    return true;
  });
  assert.equal(fetch.calls[0].url, 'https://api.madeglow.com/pros/nope');
  assert.equal(fetch.calls[0].method, 'GET');
});

test('a non-JSON MCP response throws kind "http" invalid_response', async () => {
  const fetch = fakeFetch(() => jsonResponse('<html>bad gateway</html>', { headers: { 'content-type': 'text/html' } }));
  await assert.rejects(new MadeGlow({ fetch }).getPro('pro_123'), (err) => {
    assert.equal(err.kind, 'http');
    assert.equal(err.code, 'invalid_response');
    return true;
  });
});

test('an SSE (text/event-stream) MCP response is parsed', async () => {
  const fetch = fakeFetch((call) => {
    const msg = JSON.stringify(toolResult(call.body.id, 'ok', { pros: [] }));
    return jsonResponse(`event: message\ndata: ${msg}\n\n`, { headers: { 'content-type': 'text/event-stream' } });
  });
  assert.deepEqual(await new MadeGlow({ fetch }).searchPros('gel manicure'), { pros: [] });
});

test('rawSearch posts OpenAPI SearchParams to /search/pros', async () => {
  const body = { sponsoredResults: [], organicResults: [{ pro: { id: 'pro_1' }, organicScore: 0.5, isSponsored: false }] };
  const fetch = fakeFetch(() => jsonResponse(body));
  const params = { query: 'balayage', categoryId: 'hair', consumerLocation: { lat: 25.76, lng: -80.19 }, priceMax: 20000 };
  assert.deepEqual(await new MadeGlow({ fetch }).rawSearch(params), body);
  assert.equal(fetch.calls[0].url, 'https://api.madeglow.com/search/pros');
  assert.equal(fetch.calls[0].method, 'POST');
  assert.deepEqual(fetch.calls[0].body, params);
});

test('health returns the body on 200 and throws kind "http" with details on 503', async () => {
  const healthy = { ok: true, service: 'made-glow-stripe-worker', checks: { d1: 'ok (3ms)' } };
  const ok = fakeFetch(() => jsonResponse(healthy));
  assert.deepEqual(await new MadeGlow({ fetch: ok }).health(), healthy);
  assert.equal(ok.calls[0].url, 'https://api.madeglow.com/health');
  assert.equal(ok.calls[0].headers['Content-Type'], undefined);

  const down = { ok: false, checks: { d1: 'error: timeout' } };
  const bad = fakeFetch(() => jsonResponse(down, { status: 503 }));
  await assert.rejects(new MadeGlow({ fetch: bad }).health(), (err) => {
    assert.equal(err.kind, 'http');
    assert.equal(err.status, 503);
    assert.deepEqual(err.details, down);
    return true;
  });
});

test('sandbox() and the sandbox option target api-staging; baseUrl wins and is normalized', async () => {
  assert.equal(PRODUCTION_BASE_URL, 'https://api.madeglow.com');
  assert.equal(SANDBOX_BASE_URL, 'https://api-staging.madeglow.com');
  assert.equal(MadeGlow.sandbox().baseUrl, SANDBOX_BASE_URL);
  assert.equal(new MadeGlow({ sandbox: true }).baseUrl, SANDBOX_BASE_URL);
  assert.equal(new MadeGlow().baseUrl, PRODUCTION_BASE_URL);
  assert.equal(new MadeGlow({ baseUrl: 'http://localhost:8787///', sandbox: true }).baseUrl, 'http://localhost:8787');
  assert.equal(new MadeGlow({ baseUrl: 'https://example.test/a//b///' }).baseUrl, 'https://example.test/a//b');
  assert.throws(() => new MadeGlow({ baseUrl: 'ftp://example.com' }), TypeError);

  const fetch = fakeFetch(() => jsonResponse({ ok: true }));
  await MadeGlow.sandbox({ fetch }).health();
  assert.equal(fetch.calls[0].url, 'https://api-staging.madeglow.com/health');
});

test('userAgent option prepends a product token, and false suppresses the header', async () => {
  const fetch = fakeFetch(() => jsonResponse({ ok: true }));
  await new MadeGlow({ fetch, userAgent: 'my-agent/1.2' }).health();
  await new MadeGlow({ fetch, userAgent: false }).health();
  assert.equal(fetch.calls[0].headers['User-Agent'], `my-agent/1.2 madeglow-js/${VERSION}`);
  assert.equal(fetch.calls[1].headers['User-Agent'], undefined);
});

test('network failures throw kind "http" network_error; hangs throw timeout', async () => {
  const failing = fakeFetch(() => {
    throw new Error('getaddrinfo ENOTFOUND');
  });
  await assert.rejects(new MadeGlow({ fetch: failing }).health(), (err) => {
    assert.equal(err.kind, 'http');
    assert.equal(err.code, 'network_error');
    assert.match(err.message, /ENOTFOUND/);
    return true;
  });

  const hanging = fakeFetch(
    (call) =>
      new Promise((_resolve, reject) => {
        call.signal.addEventListener('abort', () => reject(new Error('aborted')));
      })
  );
  await assert.rejects(new MadeGlow({ fetch: hanging, timeoutMs: 20 }).health(), (err) => {
    assert.equal(err.kind, 'http');
    assert.equal(err.code, 'timeout');
    return true;
  });
});

test('missing required ids are rejected locally with TypeError (no request sent)', async () => {
  const fetch = fakeFetch(() => jsonResponse({}));
  const mg = new MadeGlow({ fetch });
  await assert.rejects(mg.getPro(''), TypeError);
  await assert.rejects(mg.getAvailability('pro_1', '  '), TypeError);
  await assert.rejects(mg.searchPros({ query: '' }), TypeError);
  assert.equal(fetch.calls.length, 0);
});

test('listTools returns the advertised tool definitions', async () => {
  const tools = [{ name: 'search_pros' }, { name: 'get_pro' }];
  const fetch = fakeFetch((call) => jsonResponse({ jsonrpc: '2.0', id: call.body.id, result: { tools } }));
  assert.deepEqual(await new MadeGlow({ fetch }).listTools(), tools);
  assert.equal(fetch.calls[0].body.method, 'tools/list');
});

test('MadeGlowError.toJSON omits undefined fields', () => {
  const err = new MadeGlowError({ kind: 'rate_limited', code: 'rate_limited', message: 'slow down', status: 429, retryAfter: 3 });
  assert.deepEqual(err.toJSON(), {
    name: 'MadeGlowError',
    kind: 'rate_limited',
    code: 'rate_limited',
    message: 'slow down',
    status: 429,
    retryAfter: 3,
  });
});

test('formatPrice and formatDuration', () => {
  assert.equal(formatPrice(4500), '$45.00');
  assert.equal(formatPrice(5), '$0.05');
  assert.equal(formatPrice(123456), '$1,234.56');
  assert.equal(formatPrice(undefined), 'price not listed');
  assert.equal(formatDuration(45), '45 min');
  assert.equal(formatDuration(90), '1 h 30 min');
  assert.equal(formatDuration(120), '2 h');
  assert.equal(formatDuration(null), '');
});
