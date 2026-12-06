# @madeglow/sdk

The official JavaScript/TypeScript SDK **and** CLI for [Made Glow](https://madeglow.com), a marketplace of independent beauty professionals (hair, nails, makeup, skincare, lashes, brows) in Florida.

Use it to search for pros, read each pro's real menu and prices, check a pro's published hours, and get a link that opens the Made Glow app to book. No API key. No runtime dependencies. Works in Node 18+, Cloudflare Workers, Deno, Bun, and modern browsers (see [Browsers](#browsers)).

> **Read-only.** Nothing in this package books an appointment, charges a card, or moves money. Booking and payment are finished by the person in the Made Glow app after they sign in.

## Install

Registry installation examples below apply after the first npm release. To use the source checkout today, follow the [repository instructions](https://github.com/MadeGlow/agent-kit#install).

```sh
npm install @madeglow/sdk
```

The CLI (command `madeglow`) without installing:

```sh
npx -y @madeglow/sdk search "gel manicure" --location Miami
```

Or install it once with `npm install -g @madeglow/sdk` and run `madeglow search ...`.

## SDK

```ts
import { MadeGlow, MadeGlowError, formatPrice } from '@madeglow/sdk';

const mg = new MadeGlow(); // https://api.madeglow.com
// const mg = MadeGlow.sandbox(); // https://api-staging.madeglow.com (staging data, Stripe test mode)

const { pros, supplyStatus, suggestions } = await mg.searchPros({
  query: 'balayage and a blowout for a wedding',
  location: 'Brickell',
  maxResults: 5,
});

if (pros.length === 0) {
  console.log(supplyStatus ?? 'No matches', suggestions ?? []);
}

for (const pro of pros) {
  console.log(pro.name, pro.city, pro.services.map((s) => `${s.name} ${formatPrice(s.priceCents)}`));
}

const pro = await mg.getPro(pros[0].id); // full menu: services[] with priceCents + durationMinutes
const hours = await mg.getAvailability(pro.id, '2026-12-05'); // published hours, not a live slot list
const link = await mg.startBooking(pro.id, pro.services[0]?.id); // { checkoutUrl, createsBooking: false, willCharge: false }
console.log(`Finish booking in the app: ${link.checkoutUrl}`);
```

### Methods

| Method | Calls | Returns |
| --- | --- | --- |
| `searchPros(query \| { query, location?, lat?, lng?, maxResults? })` | MCP `search_pros` | `{ pros: ProCard[], reply?, suggestions?, supplyStatus? }` |
| `getPro(proId)` | MCP `get_pro` | Public profile with `services[]`, `profileUrl`, `bookUrl` |
| `getAvailability(proId, 'YYYY-MM-DD')` | MCP `get_availability` | `{ open, openWindows[], timeOff, timezone, authoritative: false, ... }` |
| `startBooking(proId, serviceId?)` | MCP `start_booking` | `{ checkoutUrl, appLink, requiresAuth: true, willCharge: false, createsBooking: false }` |
| `listTools()` | MCP `tools/list` | The tool definitions the server advertises |
| `callTool(name, args)` | MCP `tools/call` | `{ text, content, structuredContent }` (low level) |
| `rawSearch(params)` | `POST /search/pros` | `{ sponsoredResults, organicResults }` (OpenAPI `SearchResult`) |
| `rawGetPro(proId)` | `GET /pros/{id}` | Public profile over REST |
| `health()` | `GET /health` | Health body; throws on 503 |

Money is always integer USD cents (`priceCents`); `formatPrice(4500)` gives `"$45.00"`. Durations are minutes.

`searchPros` returns the tool's `structuredContent`. The tool's human-readable text (for example the message that comes with a `supplyStatus`) is available from `callTool('search_pros', { query })`.

### Options

```ts
new MadeGlow({
  baseUrl: 'https://api.madeglow.com', // or set sandbox: true
  fetch: customFetch,                  // defaults to the global fetch
  userAgent: 'my-agent/1.0',           // prepended to "madeglow-js/0.1.0"; false sends none
  timeoutMs: 30_000,                   // 0 disables
});
```

The SDK identifies itself with `User-Agent: madeglow-js/<version>` in server-side runtimes. It sends no personal data.

### Errors

Every failure is a `MadeGlowError` with a `kind`:

| `kind` | When | `code` |
| --- | --- | --- |
| `tool` | The tool ran and returned `isError: true` | Server code, e.g. `query_too_short`, `not_available`, `invalid_date`, `service_not_found` |
| `rpc` | The MCP server returned a JSON-RPC error | JSON-RPC integer, e.g. `-32602` |
| `rate_limited` | HTTP 429 | `rate_limited`; `retryAfter` holds seconds from `Retry-After` |
| `http` | Other non-2xx, network failure, timeout, unparseable body | e.g. `not_found`, `http_503`, `network_error`, `timeout`, `invalid_response` |

```ts
try {
  await mg.searchPros('gel manicure');
} catch (err) {
  if (err instanceof MadeGlowError && err.kind === 'rate_limited') {
    await new Promise((r) => setTimeout(r, (err.retryAfter ?? 60) * 1000));
  } else {
    throw err;
  }
}
```

Rate limits: `search_pros` 20 calls per minute per IP; 120 MCP requests per minute per IP; `POST /search/pros` 60 per minute per IP. The SDK does not retry for you.

### Browsers

The MCP endpoint answers CORS for any origin, so `searchPros`, `getPro`, `getAvailability`, `startBooking` work from browser code. The REST endpoints (`rawSearch`, `rawGetPro`, `health`) only answer CORS for Made Glow's own origins, so call them from a server. In browsers the SDK sends no `User-Agent` header.

The package is ESM-only.

## CLI

```text
madeglow search <query...> [--location <place>] [--max <1-10>] [--json]
madeglow pro <proId> [--json]
madeglow availability <proId> <YYYY-MM-DD> [--json]
madeglow book <proId> [--service <serviceId>] [--json]
madeglow health [--json]

Global: --sandbox  --base-url <url>  --json  -h/--help  -v/--version
```

```sh
madeglow search "bridal hair" --location "Boca Raton" --max 3
madeglow pro PRO_ID
madeglow availability PRO_ID 2026-12-05
madeglow book PRO_ID --service SERVICE_ID
madeglow health --sandbox
```

- Output is formatted text by default, with prices as `$X.XX`. `--json` prints the server's exact JSON.
- `book` prints the checkout link and states plainly that nothing was booked or charged.
- Errors go to stderr (as JSON with `--json`).
- Exit codes: `0` ok, `1` error, `2` usage.

## What this can and cannot do

It can:

- Search Made Glow's real, vetted pros by natural-language description and location.
- Read a pro's public profile: services, prices, durations, city, licence-verified and mobile-service flags.
- Read a pro's published weekly hours for a date.
- Produce a link that opens the Made Glow app on that pro (and service).

It cannot:

- Book, reschedule, cancel, pay, or tip. `startBooking` returns a link; the person signs in to the app to confirm and pay.
- Guarantee a time slot. `getAvailability` is the published schedule (`authoritative: false`); the app confirms the exact time at checkout.
- Find pros outside Florida's launch cities, or answer medical questions. Made Glow lists cosmetic services only.
- Read anyone's private data. Pros who want their own bookings and earnings in another tool use the Pro MCP server with OAuth 2.1; see [auth.md](https://madeglow.com/auth.md).

Every price and duration comes from the pro's own listing at request time. Do not cache or quote them as fixed.

## Links

- API docs: https://madeglow.com/api-docs
- OpenAPI 3.1: https://madeglow.com/openapi.json
- Authentication for agents: https://madeglow.com/auth.md
- MCP endpoint (Streamable HTTP, JSON-RPC 2.0, protocol 2025-06-18, no auth): `https://api.madeglow.com/mcp/consumer`
- MCP server card: https://madeglow.com/.well-known/mcp/server-card.json
- Agent kit (skills, plugin, MCP Registry entry, this SDK, the `@madeglow/mcp` stdio server): https://github.com/MadeGlow/agent-kit
- Pricing for clients and pros: https://madeglow.com/pricing.md

## Development

```sh
npm install
npm run build
npm test
```

See [AGENTS.md](./AGENTS.md) for the rules this repo follows.

## License

MIT, Made Glow, Inc. Questions: engineering@madeglow.com. Security: https://madeglow.com/.well-known/security.txt
