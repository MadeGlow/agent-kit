# AGENTS.md

Instructions for coding agents working in `packages/sdk` of `MadeGlow/agent-kit`, the official Made Glow SDK and CLI (npm package `@madeglow/sdk`, command `madeglow`).

## What this repo is

A thin, dependency-free TypeScript client for Made Glow's public, read-only API:

- MCP server `https://api.madeglow.com/mcp/consumer` (Streamable HTTP, JSON-RPC 2.0, protocol 2025-06-18): tools `search_pros`, `get_pro`, `get_availability`, `start_booking`.
- REST: `POST /search/pros`, `GET /pros/{id}`, `GET /health`. Contract: https://madeglow.com/openapi.json
- Sandbox with the same contract: `https://api-staging.madeglow.com`.

Layout:

- `src/client.ts`: the `MadeGlow` class (transport, JSON-RPC, error mapping).
- `src/types.ts`: response shapes. `src/errors.ts`: `MadeGlowError`. `src/format.ts`: price and duration formatting.
- `src/cli-core.ts`: argument parsing, output formatting, `run()`. `src/cli.ts`: the `madeglow` bin entry (calls `run`).
- `test/*.test.mjs`: `node:test` suites that run against the compiled `dist/` with an injected fake fetch.

## Commands

```sh
npm install          # dev dependencies only: typescript, @types/node
npm run build        # clean + tsc -> dist/
npm test             # builds first (pretest), then node --test
npm run typecheck
```

Tests never touch the network. A live check, when you need one, is read-only and at most a couple of calls:

```sh
node dist/cli.js health
node dist/cli.js search "gel manicure" --location Miami --json
```

## Rules

1. **Zero runtime dependencies.** `dependencies` stays empty. Use the global `fetch`, `URL`, `AbortController`. Dev dependencies are limited to `typescript` and `@types/node`.
2. **Truthfulness.** Every method must call a real, live endpoint that exists today. Never add a method, field, price, tool or capability the server does not provide. If the server adds one, add it here only after confirming it against the live API or https://madeglow.com/openapi.json.
3. **Nothing books or charges.** No code path may claim a booking was made or money moved. `start_booking` returns a link; the person finishes in the app. The CLI's "nothing booked or charged" line is printed only when the server reports `createsBooking: false` and `willCharge: false`.
4. **Quote, don't invent.** Prices and durations come from the pro's listing at request time (`priceCents`, `durationMinutes`). Never hard-code, estimate or cache them.
5. **Portable core.** `client.ts`, `types.ts`, `errors.ts`, `format.ts` must run in browsers and Workers: no `node:` imports, no `process`, no `Buffer`. Only `cli.ts` / `cli-core.ts` may assume Node.
6. **Browser CORS.** The MCP endpoint allows `Content-Type, Authorization, Accept` only. Do not add custom request headers to MCP calls; the SDK sends `User-Agent` only in server runtimes.
7. **No personal data.** Nothing user-identifying in headers, logs or errors. The User-Agent is `madeglow-js/<version>`.
8. **Errors are typed.** Map failures to `MadeGlowError` kinds `rpc`, `tool`, `http`, `rate_limited`. Keep the server's error `code` and `details`.
9. **Tests with every change.** Use the fake fetch in `test/helpers.mjs`. A test double must replay the server's real response shape, not reimplement server logic.
10. **Versioning.** `src/version.ts` must match `package.json` (a test enforces it). Follow semver.

## Contacts

Engineering: engineering@madeglow.com. Security: https://madeglow.com/.well-known/security.txt
