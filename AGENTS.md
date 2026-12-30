# AGENTS.md

Instructions for AI agents using, or editing, the Made Glow agent kit (`MadeGlow/agent-kit`).

## What this repo is

The official Made Glow kit for AI agents. The repo root is an Agent Plugin (Agent Plugins 1.0.0):

- `plugin.json`: plugin manifest.
- `mcp.json`: the public Made Glow MCP server, `https://api.madeglow.com/mcp/consumer` (Streamable HTTP, JSON-RPC 2.0, protocol 2025-06-18, no authentication).
- `skills/made-glow/SKILL.md`: find and recommend beauty pros with their real menus and prices, then hand off to the app.
- `skills/made-glow-booking-cost/SKILL.md`: estimate a booking's all-in cost for a client, or what a pro keeps, from the published fee schedule.
- `server.json`: the entry for the official MCP Registry (`com.madeglow/discovery`), covering the hosted server and the npm package below.

Two npm packages live under `packages/`:

- `packages/mcp/` (`@madeglow/mcp`): the same MCP server as a local stdio server. It forwards every message to the hosted server and declares no tools of its own. Use it only for clients that cannot connect by URL.
- `packages/sdk/` (`@madeglow/sdk`): a dependency-free JavaScript/TypeScript SDK and the `madeglow` CLI. It has its own `AGENTS.md`.

Made Glow is a beauty marketplace for Florida. Independent hair, nail, makeup, skincare, lash and brow professionals publish their own menus and prices; people book them in the Made Glow app at the pro's location or, for haircuts, styling, braids, makeup, strip lashes or nail polish, at their own when the pro is authorized for mobile service.

## How to use it

1. Connect the MCP server from `mcp.json`. It is read-only and needs no key.
2. Load the skill that matches the request. Each `SKILL.md` says when to use it and when not to.
3. Typical flow for "find me a bridal hair stylist in Boca Raton for Saturday":
   - `search_pros` with the description and location.
   - `get_pro` for the chosen pro's full menu (service ids, prices, durations).
   - `get_availability` for the date, if asked. It is the published schedule, not a live slot.
   - `start_booking` for the handoff link. Tell the person they finish booking and payment in the Made Glow app.

The MCP tools:

| Tool | Arguments | Returns |
| --- | --- | --- |
| `search_pros` | `query` (required, 3+ chars), `location`, `lat`, `lng`, `maxResults` (1-10) | `pros[]` with services and prices, `reply`, `suggestions`, or `supplyStatus` when no pros are available |
| `get_pro` | `proId` | Public profile and full service menu |
| `get_availability` | `proId`, `date` (YYYY-MM-DD) | Published hours for that date; `authoritative: false` |
| `start_booking` | `proId`, `serviceId` | `checkoutUrl`; `createsBooking: false`, `willCharge: false` |

Without an MCP client, use REST (`POST https://api.madeglow.com/search/pros`, `GET https://api.madeglow.com/pros/{id}`; contract at https://madeglow.com/openapi.json) or the `@madeglow/sdk` npm package (SDK and `madeglow` CLI, in `packages/sdk/`).

Tool errors come back as `isError: true` with a `structuredContent.error` code (for example `query_too_short`, `not_available`, `invalid_date`, `service_not_found`). Rate limits: `search_pros` 20 calls per minute per IP; 120 MCP requests per minute per IP; HTTP 429 with `Retry-After` when exceeded.

## Truthfulness rules

These come from Made Glow's published agent guidance (https://madeglow.com/AGENTS.md and the skills in this repo). They are not optional.

- Quote prices and durations from `get_pro`, never from memory; every pro sets their own.
- Say which city the pro serves. Made Glow is Florida-only; the launch cities are listed at https://madeglow.com/cities.
- Do not promise a time slot. `get_availability` is the pro's published schedule; the app confirms the live slot at checkout.
- Never book, pay or tip on the person's behalf. Hand off with the `start_booking` link.
- The client pays the full service price at checkout plus a $1.99 Made Glow service fee on in-app payments for bookings of $10 or more (none on cash bookings); tips go 100% to the pro. Details: https://madeglow.com/pricing.md
- When `search_pros` returns no pros, or a `supplyStatus`, say so plainly. Do not invent pros, prices, ratings or availability.
- Made Glow lists cosmetic services only. Do not use it for medical, dermatology or treatment questions.
- Do not invent contact details: support hello@madeglow.com, engineering engineering@madeglow.com, security https://madeglow.com/.well-known/security.txt.

## Editing this repo

- The two `SKILL.md` files are copies of the versions Made Glow publishes at `https://madeglow.com/.well-known/agent-skills/` (digests in https://madeglow.com/.well-known/agent-skills/index.json). Change them at the source, then copy them here byte-for-byte. Never edit them only here.
- Every tool, endpoint, field, price or feature named in this repo must exist on the live API today. Check against https://madeglow.com/openapi.json and the MCP server's `tools/list` before adding anything.
- `plugin.json` and `mcp.json` follow closed schemas (Agent Plugins 1.0.0): `plugin.json` allows only `$schema`, `name`, `version`, `description`, `author`, `homepage`, `repository`, `license`, `keywords`, `extensions`; `mcp.json` allows only `$schema` and `mcpServers`.
- `server.json` follows https://static.modelcontextprotocol.io/schemas/2025-12-11/server.schema.json; `description` is at most 100 characters.
- `server.json` `packages[0].version` must equal `packages/mcp/package.json` `version`, and that package's `mcpName` must equal `server.json` `name`. The registry rejects a mismatch.
- `@madeglow/mcp` must stay a transparent forwarder: never add, rename or reword tools there. Tool changes happen on the server, so every client sees the same thing.
- Run `npm test` from the repo root before every change. It validates `plugin.json`, `mcp.json` and `server.json` against their official schemas (vendored in `test/schemas/`), checks the skills, and runs both packages' tests.
- No secrets in this repo, ever. The MCP Registry signing key stays on the publisher's machine.
