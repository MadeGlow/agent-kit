#!/usr/bin/env node
// madeglow-mcp: run Made Glow's public MCP server as a local stdio server.
// Everything on stdout is MCP protocol; human-readable output goes to stderr.

import {
  createBridge,
  resolveTimeoutMs,
  resolveUpstreamUrl,
  DEFAULT_URL,
  SANDBOX_URL,
  VERSION,
} from '../src/bridge.js';

const argv = process.argv.slice(2);

if (argv.includes('--version') || argv.includes('-v')) {
  process.stderr.write(`${VERSION}\n`);
  process.exit(0);
}

if (argv.includes('--help') || argv.includes('-h')) {
  process.stderr.write(`madeglow-mcp ${VERSION}

Runs Made Glow's public MCP server (find independent beauty pros in Florida)
as a local stdio server, for MCP clients that only start local servers.
It forwards every message to ${DEFAULT_URL}.
Read-only: nothing books or charges. No API key.

Usage:
  npx -y @madeglow/mcp            production
  npx -y @madeglow/mcp --sandbox  ${SANDBOX_URL} (staging data)

Environment:
  MADEGLOW_MCP_URL          override the upstream URL (https only; http allowed on localhost)
  MADEGLOW_MCP_TIMEOUT_MS   per-request timeout in ms (default 60000)
`);
  process.exit(0);
}

let upstreamUrl;
try {
  upstreamUrl = resolveUpstreamUrl({ argv, env: process.env });
} catch (err) {
  process.stderr.write(`madeglow-mcp: ${err.message}\n`);
  process.exit(2);
}

const bridge = createBridge({
  upstreamUrl,
  timeoutMs: resolveTimeoutMs(process.env),
  log: (line) => process.stderr.write(`${line}\n`),
});

const shutdown = async () => {
  await bridge.close();
  process.exit(0);
};
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
// The client closed its end: answer what is already in flight, then exit.
process.stdin.on('end', async () => {
  await bridge.drain();
  await bridge.close();
  // Returning lets Node flush stdout, including writes below its high-water mark.
});

try {
  await bridge.start();
} catch (err) {
  process.stderr.write(`madeglow-mcp: could not start: ${err?.message ?? err}\n`);
  process.exit(1);
}
