// Tests for the @madeglow/mcp stdio bridge. Run: npm test (node --test).
//
// The end-to-end tests spawn the real bin and talk to it with the real MCP
// SDK client over stdio; the upstream is a real SDK Server on 127.0.0.1. Its
// one tool echoes the arguments it was handed, so a pass means the bridge
// forwarded the client's actual message, not that a fake answered a fixed
// reply. Nothing here touches madeglow.com.

import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import {
  createBridge,
  resolveTimeoutMs,
  resolveUpstreamUrl,
  upstreamErrorFor,
  DEFAULT_TIMEOUT_MS,
  DEFAULT_URL,
  SANDBOX_URL,
  UPSTREAM_ERROR_CODE,
  USER_AGENT,
} from '../src/bridge.js';

const BIN = fileURLToPath(new URL('../bin/madeglow-mcp.js', import.meta.url));

// ---------------------------------------------------------------- config

test('upstream defaults to production, --sandbox picks staging, env wins', () => {
  assert.equal(resolveUpstreamUrl().href, DEFAULT_URL);
  assert.equal(resolveUpstreamUrl({ argv: ['--sandbox'] }).href, SANDBOX_URL);
  assert.equal(
    resolveUpstreamUrl({ argv: ['--sandbox'], env: { MADEGLOW_MCP_URL: 'https://example.test/mcp' } }).href,
    'https://example.test/mcp',
  );
});

test('upstream must be https, except http on a loopback host', () => {
  assert.throws(() => resolveUpstreamUrl({ env: { MADEGLOW_MCP_URL: 'http://api.madeglow.com/mcp/consumer' } }), /non-https/);
  assert.throws(() => resolveUpstreamUrl({ env: { MADEGLOW_MCP_URL: 'ftp://localhost/mcp' } }), /non-https/);
  assert.throws(() => resolveUpstreamUrl({ env: { MADEGLOW_MCP_URL: 'not a url' } }), /not a valid URL/);
  assert.equal(resolveUpstreamUrl({ env: { MADEGLOW_MCP_URL: 'http://127.0.0.1:9/mcp' } }).hostname, '127.0.0.1');
  assert.equal(resolveUpstreamUrl({ env: { MADEGLOW_MCP_URL: 'http://localhost:9/mcp' } }).hostname, 'localhost');
});

test('invalid upstream configuration is reported without exposing its contents', () => {
  for (const [raw, expected] of [
    ['invalid private-config-marker', /not a valid URL/],
    ['https://private-config-marker@example.test/mcp', /URL credentials/],
    ['https://:private-config-marker@example.test/mcp', /URL credentials/],
    ['http://private-config-marker.example.test/mcp', /non-https/],
  ]) {
    assert.throws(() => resolveUpstreamUrl({ env: { MADEGLOW_MCP_URL: raw } }), (error) => {
      assert.match(error.message, expected);
      assert.doesNotMatch(error.message, /private-config-marker/);
      return true;
    });
  }
});

test('timeout falls back to the default for anything but a positive integer', () => {
  for (const bad of [undefined, '', '0', '-5', '1.5', 'soon']) {
    assert.equal(resolveTimeoutMs({ MADEGLOW_MCP_TIMEOUT_MS: bad }), DEFAULT_TIMEOUT_MS, `value ${bad}`);
  }
  assert.equal(resolveTimeoutMs({ MADEGLOW_MCP_TIMEOUT_MS: '2500' }), 2500);
});

test('upstream errors map to JSON-RPC -32603, with the HTTP status when there is one', () => {
  const limited = upstreamErrorFor(7, Object.assign(new Error('x'), { code: 429 }));
  assert.deepEqual(limited.id, 7);
  assert.equal(limited.error.code, UPSTREAM_ERROR_CODE);
  assert.match(limited.error.message, /HTTP 429.*Rate limited/);
  assert.deepEqual(limited.error.data, { httpStatus: 429 });

  const down = upstreamErrorFor('a', new TypeError('fetch failed'));
  assert.match(down.error.message, /Could not reach/);
  assert.equal(down.error.data, undefined);

  // A non-HTTP numeric code (Node's AbortError is 20) is not an HTTP status.
  const aborted = upstreamErrorFor(1, Object.assign(new Error('x'), { code: -1 }));
  assert.equal(aborted.error.data, undefined);
});

// ------------------------------------------------- in-process guard tests

/** A transport whose traffic the test drives by hand. */
function fakeTransport({ sendThrows } = {}) {
  return {
    sent: [],
    protocolVersions: [],
    async start() {},
    async close() {},
    async send(message) {
      if (sendThrows) throw sendThrows;
      this.sent.push(message);
    },
    setProtocolVersion(v) {
      this.protocolVersions.push(v);
    },
  };
}

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('a request with no upstream reply is answered with a timeout error, and a late reply is dropped', async () => {
  const local = fakeTransport();
  const remote = fakeTransport();
  const bridge = createBridge({ local, remote, timeoutMs: 30 });
  await bridge.start();

  await local.onmessage({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
  assert.equal(remote.sent.length, 1, 'request forwarded upstream');
  assert.equal(bridge.pendingCount, 1);

  await new Promise((resolve) => setTimeout(resolve, 80));
  assert.equal(local.sent.length, 1, 'client got exactly one reply');
  assert.equal(local.sent[0].id, 1);
  assert.equal(local.sent[0].error.code, UPSTREAM_ERROR_CODE);
  assert.match(local.sent[0].error.message, /in time/);
  assert.equal(bridge.pendingCount, 0);

  await remote.onmessage({ jsonrpc: '2.0', id: 1, result: { tools: [] } });
  assert.equal(local.sent.length, 1, 'late reply must not become a second answer to id 1');
  await bridge.close();
});

test('a failed upstream send answers the request at once, and notifications get no reply', async () => {
  const local = fakeTransport();
  const remote = fakeTransport({ sendThrows: Object.assign(new Error('Error POSTing'), { code: 503 }) });
  const bridge = createBridge({ local, remote, timeoutMs: 10_000 });
  await bridge.start();

  await local.onmessage({ jsonrpc: '2.0', id: 'q', method: 'tools/call', params: { name: 'search_pros', arguments: { query: 'nails' } } });
  assert.equal(local.sent.length, 1);
  assert.deepEqual(local.sent[0].error.data, { httpStatus: 503 });
  assert.equal(bridge.pendingCount, 0, 'no timer left behind');

  await local.onmessage({ jsonrpc: '2.0', method: 'notifications/initialized' });
  assert.equal(local.sent.length, 1, 'a notification has no id, so nothing to answer');
  await bridge.close();
});

test('the negotiated protocol version is handed to the HTTP transport, from initialize only', async () => {
  const local = fakeTransport();
  const remote = fakeTransport();
  const bridge = createBridge({ local, remote });
  await bridge.start();

  await local.onmessage({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} });
  await local.onmessage({ jsonrpc: '2.0', id: 2, method: 'tools/list' });
  await remote.onmessage({ jsonrpc: '2.0', id: 2, result: { protocolVersion: 'not-from-initialize' } });
  await remote.onmessage({ jsonrpc: '2.0', id: 1, result: { protocolVersion: '2025-06-18', capabilities: {} } });

  assert.deepEqual(remote.protocolVersions, ['2025-06-18']);
  assert.deepEqual(local.sent.map((m) => m.id), [2, 1], 'both replies forwarded as they arrived');
  await bridge.close();
});

test('server-to-client messages pass through untouched', async () => {
  const local = fakeTransport();
  const remote = fakeTransport();
  const bridge = createBridge({ local, remote });
  await bridge.start();

  const ping = { jsonrpc: '2.0', id: 'srv-1', method: 'ping' };
  await remote.onmessage(ping);
  assert.deepEqual(local.sent, [ping]);

  // The client's answer to a server request goes upstream and is not tracked.
  await local.onmessage({ jsonrpc: '2.0', id: 'srv-1', result: {} });
  assert.deepEqual(remote.sent.at(-1), { jsonrpc: '2.0', id: 'srv-1', result: {} });
  assert.equal(bridge.pendingCount, 0);
  await bridge.close();
});

test('drain waits for in-flight replies before the bridge closes', async () => {
  const local = fakeTransport();
  const remote = fakeTransport();
  const bridge = createBridge({ local, remote });
  await bridge.start();

  await local.onmessage({ jsonrpc: '2.0', id: 9, method: 'tools/list' });
  let drained = false;
  const done = bridge.drain().then(() => {
    drained = true;
  });
  await tick();
  assert.equal(drained, false, 'still waiting on id 9');

  await remote.onmessage({ jsonrpc: '2.0', id: 9, result: { tools: [] } });
  await done;
  assert.equal(drained, true);
  assert.equal(local.sent.length, 1);
  await bridge.close();
});

for (const outcome of ['success', 'timeout', 'upstream error']) {
  test(`drain waits for a backpressured ${outcome} reply`, async () => {
    const local = fakeTransport();
    const remote = fakeTransport({ sendThrows: outcome === 'upstream error' && new Error('offline') });
    const bridge = createBridge({ local, remote, timeoutMs: outcome === 'timeout' ? 10 : 5000 });
    let releaseWrite;
    let signalWrite;
    const blocked = new Promise((resolve) => { releaseWrite = resolve; });
    const started = new Promise((resolve) => { signalWrite = resolve; });
    local.send = async (message) => {
      signalWrite();
      await blocked;
      local.sent.push(message);
    };
    await bridge.start();
    const request = local.onmessage({ jsonrpc: '2.0', id: 9, method: 'tools/list' });
    let finished = 0;
    const before = bridge.drain().then(() => { finished++; });
    const reply = { jsonrpc: '2.0', id: 9, result: { tools: [] } };
    if (outcome === 'success') void remote.onmessage(reply);
    if (outcome === 'timeout') await new Promise((resolve) => setTimeout(resolve, 20));
    await started;
    const during = bridge.drain().then(() => { finished++; });
    try {
      await tick();
      assert.equal(finished, 0, 'shutdown must wait until the local write finishes');
      await remote.onmessage(reply); // A duplicate or late reply while the first write is blocked.
    } finally {
      releaseWrite();
      await Promise.all([request, before, during]);
      await bridge.close();
    }
    assert.equal(local.sent.length, 1);
    assert.equal(local.sent[0].id, 9);
    if (outcome === 'success') assert.deepEqual(local.sent[0], reply);
    else assert.equal(local.sent[0].error.code, UPSTREAM_ERROR_CODE);
  });
}

// ------------------------------------------------------- end to end (bin)

/**
 * A real MCP server over Streamable HTTP on 127.0.0.1 (stateless: a fresh
 * server per request). Records the User-Agent of each request.
 */
async function startUpstream() {
  const seen = { userAgents: [] };
  const httpServer = http.createServer(async (req, res) => {
    seen.userAgents.push(req.headers['user-agent']);
    if (req.method !== 'POST') {
      res.writeHead(405).end();
      return;
    }
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));

    const server = new Server({ name: 'upstream-double', version: '0.0.0' }, { capabilities: { tools: {} } });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({
      tools: [{ name: 'echo', description: 'Returns its arguments.', inputSchema: { type: 'object' } }],
    }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => ({
      content: [{ type: 'text', text: JSON.stringify(request.params.arguments ?? {}) }],
      structuredContent: { received: request.params.arguments ?? {} },
    }));
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => {
      void transport.close();
      void server.close();
    });
    await server.connect(transport);
    await transport.handleRequest(req, res, body);
  });
  await new Promise((resolve) => httpServer.listen(0, '127.0.0.1', resolve));
  const { port } = httpServer.address();
  return { url: `http://127.0.0.1:${port}/mcp`, seen, close: () => new Promise((r) => httpServer.close(r)) };
}

function spawnClient(env) {
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [BIN],
    env: { PATH: process.env.PATH ?? '', ...env },
    stderr: 'pipe',
  });
  const client = new Client({ name: 'bridge-test', version: '0.0.0' });
  return { client, transport };
}

test('end to end: the bin forwards initialize, tools/list and tools/call to the upstream', async () => {
  const upstream = await startUpstream();
  const { client, transport } = spawnClient({ MADEGLOW_MCP_URL: upstream.url });
  try {
    await client.connect(transport);
    assert.equal(client.getServerVersion()?.name, 'upstream-double');

    const { tools } = await client.listTools();
    assert.deepEqual(tools.map((t) => t.name), ['echo']);

    const args = { query: 'gel manicure', location: 'Miami Beach', maxResults: 3 };
    const result = await client.callTool({ name: 'echo', arguments: args });
    assert.deepEqual(result.structuredContent, { received: args });

    assert.ok(upstream.seen.userAgents.length >= 3);
    assert.ok(upstream.seen.userAgents.every((ua) => ua === USER_AGENT), `User-Agent sent: ${upstream.seen.userAgents}`);
  } finally {
    await client.close();
    await upstream.close();
  }
});

test('stdin EOF preserves a complete response larger than the stdout buffer', { timeout: 10_000 }, async () => {
  const upstream = await startUpstream();
  const child = spawn(process.execPath, [BIN], {
    env: { PATH: process.env.PATH, MADEGLOW_MCP_URL: upstream.url },
    stdio: ['pipe', 'pipe', 'ignore'],
  });
  const exited = once(child, 'close');
  try {
    const text = 'x'.repeat(256 * 1024);
    const request = { jsonrpc: '2.0', id: 9, method: 'tools/call', params: { name: 'echo', arguments: { text } } };
    child.stdin.end(JSON.stringify(request) + '\n');
    // Leave stdout paused until the child has started to deliver the final reply.
    await once(child.stdout, 'readable');
    const chunks = [];
    for await (const chunk of child.stdout) chunks.push(chunk);
    assert.deepEqual(await exited, [0, null]);
    const reply = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    assert.equal(reply.id, request.id);
    assert.equal(reply.result.structuredContent.received.text, text);
  } finally {
    child.kill();
    await upstream.close();
  }
});

test('end to end: an unreachable upstream fails the handshake with -32603 instead of hanging', async () => {
  const dead = http.createServer();
  await new Promise((resolve) => dead.listen(0, '127.0.0.1', resolve));
  const { port } = dead.address();
  await new Promise((resolve) => dead.close(resolve)); // nothing listens on this port now

  const { client, transport } = spawnClient({ MADEGLOW_MCP_URL: `http://127.0.0.1:${port}/mcp`, MADEGLOW_MCP_TIMEOUT_MS: '5000' });
  try {
    await assert.rejects(client.connect(transport), (err) => {
      assert.equal(err.code, UPSTREAM_ERROR_CODE);
      assert.match(err.message, /Could not reach the Made Glow MCP server/);
      return true;
    });
  } finally {
    await client.close().catch(() => {});
  }
});

test('end to end: an upstream 429 reaches the client as -32603 with httpStatus 429', async () => {
  const limited = http.createServer((req, res) => {
    req.resume();
    res.writeHead(429, { 'Content-Type': 'application/json', 'Retry-After': '30' }).end('{"error":"rate_limited"}');
  });
  await new Promise((resolve) => limited.listen(0, '127.0.0.1', resolve));
  const { port } = limited.address();
  const { client, transport } = spawnClient({ MADEGLOW_MCP_URL: `http://127.0.0.1:${port}/mcp` });
  try {
    await assert.rejects(client.connect(transport), (err) => {
      assert.equal(err.code, UPSTREAM_ERROR_CODE);
      assert.match(err.message, /HTTP 429/);
      assert.deepEqual(err.data, { httpStatus: 429 });
      return true;
    });
  } finally {
    await client.close().catch(() => {});
    await new Promise((resolve) => limited.close(resolve));
  }
});

test('the bin refuses a non-https upstream and exits 2 without speaking MCP', async () => {
  const { spawnSync } = await import('node:child_process');
  const out = spawnSync(process.execPath, [BIN], {
    env: { PATH: process.env.PATH ?? '', MADEGLOW_MCP_URL: 'http://example.com/mcp' },
    encoding: 'utf8',
  });
  assert.equal(out.status, 2);
  assert.equal(out.stdout, '', 'nothing on the protocol channel');
  assert.match(out.stderr, /non-https/);
});
