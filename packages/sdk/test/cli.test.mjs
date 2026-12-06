import { test } from 'node:test';
import assert from 'node:assert/strict';

import { parseArgs, run, UsageError, EXIT_OK, EXIT_ERROR, EXIT_USAGE, HELP_TEXT } from '../dist/cli-core.js';
import { VERSION } from '../dist/index.js';
import { fakeFetch, jsonResponse, toolResult, SAMPLE_CARD } from './helpers.mjs';

function capture() {
  const out = { stdout: '', stderr: '' };
  return {
    out,
    io: (fetch) => ({
      stdout: (s) => {
        out.stdout += s;
      },
      stderr: (s) => {
        out.stderr += s;
      },
      ...(fetch ? { fetch } : {}),
    }),
  };
}

// ─── parseArgs ─────────────────────────────────────────────────────────────

test('parseArgs: search joins words and reads --location / --max / --json', () => {
  const a = parseArgs(['search', 'gel', 'manicure', '--location', 'Miami Beach', '--max', '3', '--json']);
  assert.equal(a.command, 'search');
  assert.deepEqual(a.positionals, ['gel', 'manicure']);
  assert.equal(a.location, 'Miami Beach');
  assert.equal(a.max, 3);
  assert.equal(a.json, true);
  assert.equal(a.sandbox, false);
});

test('parseArgs: --flag=value form and global --sandbox before the command', () => {
  const a = parseArgs(['--sandbox', 'search', '--location=Brickell', 'balayage']);
  assert.equal(a.sandbox, true);
  assert.equal(a.location, 'Brickell');
  assert.deepEqual(a.positionals, ['balayage']);
});

test('parseArgs: book --service, availability with a date, pro, health', () => {
  assert.equal(parseArgs(['book', 'pro_1', '--service', 'svc_9']).service, 'svc_9');
  assert.deepEqual(parseArgs(['availability', 'pro_1', '2026-12-04']).positionals, ['pro_1', '2026-12-04']);
  assert.deepEqual(parseArgs(['pro', 'pro_1']).positionals, ['pro_1']);
  assert.equal(parseArgs(['health']).command, 'health');
});

test('parseArgs: -- ends option parsing', () => {
  assert.deepEqual(parseArgs(['search', '--', '--weird', 'query']).positionals, ['--weird', 'query']);
});

test('parseArgs: --help / -h / --version / -v short-circuit validation', () => {
  assert.equal(parseArgs(['--help']).help, true);
  assert.equal(parseArgs(['search', '-h']).help, true);
  assert.equal(parseArgs(['-v']).version, true);
  assert.equal(parseArgs(['--version']).version, true);
});

test('parseArgs: usage errors', () => {
  const bad = [
    ['search'],
    ['search', '--location'],
    ['search', 'nails', '--max', '0'],
    ['search', 'nails', '--max', '11'],
    ['search', 'nails', '--max', 'five'],
    ['search', 'nails', '--service', 'svc_1'],
    ['pro'],
    ['pro', 'a', 'b'],
    ['availability', 'pro_1'],
    ['availability', 'pro_1', '12/04/2026'],
    ['book', 'pro_1', '--location', 'Miami'],
    ['health', 'extra'],
    ['frobnicate'],
    ['search', 'nails', '--nope'],
    ['search', 'nails', '-x'],
    ['search', 'nails', '--json=yes'],
    ['--sandbox', '--base-url', 'http://localhost:8787', 'health'],
  ];
  for (const argv of bad) {
    assert.throws(() => parseArgs(argv), UsageError, `expected UsageError for ${JSON.stringify(argv)}`);
  }
});

// ─── run() ─────────────────────────────────────────────────────────────────

test('run: --version and --help exit 0; no command prints help to stderr and exits 2', async () => {
  let c = capture();
  assert.equal(await run(['--version'], c.io()), EXIT_OK);
  assert.equal(c.out.stdout, `${VERSION}\n`);

  c = capture();
  assert.equal(await run(['--help'], c.io()), EXIT_OK);
  assert.equal(c.out.stdout, HELP_TEXT);

  c = capture();
  assert.equal(await run([], c.io()), EXIT_USAGE);
  assert.equal(c.out.stderr, HELP_TEXT);
});

test('run: a usage error exits 2 without any request', async () => {
  const fetch = fakeFetch(() => jsonResponse({}));
  const c = capture();
  assert.equal(await run(['availability', 'pro_1', 'tomorrow'], c.io(fetch)), EXIT_USAGE);
  assert.match(c.out.stderr, /YYYY-MM-DD/);
  assert.equal(fetch.calls.length, 0);
});

test('run: search prints human-readable cards with prices as $X.XX', async () => {
  const fetch = fakeFetch((call) =>
    jsonResponse(toolResult(call.body.id, 'Found 1 Made Glow pro near Miami.', { pros: [SAMPLE_CARD] }))
  );
  const c = capture();
  assert.equal(await run(['search', 'gel manicure', '--location', 'Miami', '--max', '2'], c.io(fetch)), EXIT_OK);
  assert.deepEqual(fetch.calls[0].body.params, {
    name: 'search_pros',
    arguments: { query: 'gel manicure', location: 'Miami', maxResults: 2 },
  });
  assert.match(c.out.stdout, /Found 1 Made Glow pro near Miami\./);
  assert.match(c.out.stdout, /1\. Ana Rivera - Miami, FL/);
  assert.match(c.out.stdout, /Gel manicure \(nails\) - \$45\.00 · 1 h/);
  assert.match(c.out.stdout, /\$1,234\.56/);
  assert.match(c.out.stdout, /pro id: pro_123/);
  assert.equal(c.out.stderr, '');
});

test('run: search --json prints the exact structuredContent', async () => {
  const structured = { pros: [SAMPLE_CARD], suggestions: ['acrylic fill'] };
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'text', structured)));
  const c = capture();
  assert.equal(await run(['search', 'gel manicure', '--json'], c.io(fetch)), EXIT_OK);
  assert.deepEqual(JSON.parse(c.out.stdout), structured);
});

test('run: an empty supply-status search is reported honestly', async () => {
  const structured = { pros: [], supplyStatus: 'pre-launch-recruiting-pros', applyUrl: 'https://madeglow.com/for-pros' };
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'Made Glow is still onboarding its first pros.', structured)));
  const c = capture();
  assert.equal(await run(['search', 'gel manicure'], c.io(fetch)), EXIT_OK);
  assert.match(c.out.stdout, /still onboarding/);
  assert.match(c.out.stdout, /Supply status: pre-launch-recruiting-pros/);
  assert.doesNotMatch(c.out.stdout, /1\./);
});

test('run: book prints the link and states nothing was booked or charged', async () => {
  const structured = {
    proId: 'pro_123',
    service: { id: 'svc_gel', name: 'Gel manicure', priceCents: 4500, durationMinutes: 60 },
    checkoutUrl: 'https://app.madeglow.com/pro/pro_123?serviceId=svc_gel',
    appLink: 'madeglow://pro/pro_123?serviceId=svc_gel',
    requiresAuth: true,
    willCharge: false,
    createsBooking: false,
  };
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'To book...', structured)));
  const c = capture();
  assert.equal(await run(['book', 'pro_123', '--service', 'svc_gel'], c.io(fetch)), EXIT_OK);
  assert.deepEqual(fetch.calls[0].body.params.arguments, { proId: 'pro_123', serviceId: 'svc_gel' });
  assert.match(c.out.stdout, /Booking link: https:\/\/app\.madeglow\.com\/pro\/pro_123\?serviceId=svc_gel/);
  assert.match(c.out.stdout, /Nothing has been booked and nothing has been charged\./);
  assert.match(c.out.stdout, /\$45\.00/);
});

test('run: availability prints windows and the not-a-live-slot caveat', async () => {
  const structured = {
    proId: 'pro_123',
    date: '2026-12-04',
    weekday: 'friday',
    timezone: 'America/New_York',
    hasPublishedHours: true,
    open: true,
    openWindows: [{ start: '09:00', end: '17:00' }],
    timeOff: false,
    authoritative: false,
    bookUrl: 'https://app.madeglow.com/pro/pro_123',
  };
  const fetch = fakeFetch((call) => jsonResponse(toolResult(call.body.id, 'Published weekly hours for 2026-12-04 (friday).', structured)));
  const c = capture();
  assert.equal(await run(['availability', 'pro_123', '2026-12-04'], c.io(fetch)), EXIT_OK);
  assert.match(c.out.stdout, /09:00-17:00/);
  assert.match(c.out.stdout, /not a live slot list/);
});

test('run: a tool error exits 1 and names the server code', async () => {
  const fetch = fakeFetch((call) =>
    jsonResponse(toolResult(call.body.id, 'That pro was not found or is not currently available for booking.', { error: 'not_available' }, true))
  );
  const c = capture();
  assert.equal(await run(['pro', 'missing'], c.io(fetch)), EXIT_ERROR);
  assert.match(c.out.stderr, /not currently available/);
  assert.match(c.out.stderr, /\[not_available\]/);
  assert.equal(c.out.stdout, '');
});

test('run: --json errors go to stderr as JSON; rate limits mention the wait', async () => {
  const fetch = fakeFetch(() => jsonResponse({ error: 'rate_limited', retry_after: 30 }, { status: 429, headers: { 'Retry-After': '30' } }));
  let c = capture();
  assert.equal(await run(['search', 'nails', '--json'], c.io(fetch)), EXIT_ERROR);
  const parsed = JSON.parse(c.out.stderr);
  assert.equal(parsed.error.kind, 'rate_limited');
  assert.equal(parsed.error.retryAfter, 30);

  c = capture();
  assert.equal(await run(['search', 'nails'], c.io(fetch)), EXIT_ERROR);
  assert.match(c.out.stderr, /wait 30s/);
});

test('run: --sandbox targets api-staging; health formats checks', async () => {
  const fetch = fakeFetch(() =>
    jsonResponse({ ok: true, service: 'made-glow-stripe-worker', version: '1.0.0', checks: { d1: 'ok (2ms)', kv: 'ok (5ms)' } })
  );
  const c = capture();
  assert.equal(await run(['health', '--sandbox'], c.io(fetch)), EXIT_OK);
  assert.equal(fetch.calls[0].url, 'https://api-staging.madeglow.com/health');
  assert.match(c.out.stdout, /api-staging\.madeglow\.com: healthy \(made-glow-stripe-worker v1\.0\.0\)/);
  assert.match(c.out.stdout, /d1: ok \(2ms\)/);
});

test('run: unhealthy (503) exits 1 and prints the failing checks', async () => {
  const fetch = fakeFetch(() => jsonResponse({ ok: false, checks: { d1: 'error: timeout' } }, { status: 503 }));
  const c = capture();
  assert.equal(await run(['health'], c.io(fetch)), EXIT_ERROR);
  assert.match(c.out.stderr, /d1: error: timeout/);
});
