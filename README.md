# Made Glow agent kit

Everything an AI agent or a developer needs to use [Made Glow](https://madeglow.com) from their own tools: the public MCP server config, two Agent Skills, an Agent Plugins manifest, the manifest for the official MCP Registry, and the source for two npm packages (an SDK with a CLI, and a stdio MCP server).

Made Glow is a beauty marketplace for Florida. Independent hair, nail, makeup, skincare, lash and brow professionals publish their own menus and prices; people find them through the Made Glow app (or through an agent) and book at the pro's location or, for haircuts, styling, braids, makeup, strip lashes or nail polish, at their own when the pro is authorized for mobile service. Before a pro can be booked, their Florida license is checked against state records. Not every pro has had a background check: when a result says `notScreened`, tell the person before they book.

**Read-only.** Nothing here books, charges or tips. `start_booking` returns a link; the person signs in to the Made Glow app to confirm and pay. Discovery is public. Professional data requires a separate connection for each professional.

## Choose a plugin

| Plugin | What it does | Connection |
| --- | --- | --- |
| [Made Glow Consumer](plugins/made-glow-consumer/) | Find beauty professionals in Florida, compare menus and open a booking link | Public, no sign-in for discovery |
| [Made Glow Pro](plugins/made-glow-pro/) | Check your own schedule, bookings, earnings, working hours and clients | Your own read-only Pro authorization |

### Codex

Add the marketplace once, then install the plugin you want.

```sh
codex plugin marketplace add MadeGlow/agent-kit
codex plugin add made-glow-consumer@madeglow
```

For professional access, follow [Pro setup](plugins/made-glow-pro/README.md) and run `codex plugin add made-glow-pro@madeglow`. Start a new session after installing.

### Claude Code

Run the command for the plugin you want.

```text
/plugin install made-glow-consumer --marketplace MadeGlow/agent-kit
/plugin install made-glow-pro --marketplace MadeGlow/agent-kit
```

### Other MCP clients

Connect over Streamable HTTP using the address for your role. OAuth requires an approved callback. If the client lacks one, configure a bearer credential in its secure settings for Pro. Never include a key in a shared configuration or a chat.

- Consumer uses `https://api.madeglow.com/mcp/consumer`. Try “Find skincare near Fort Lauderdale.”
- Pro uses `https://mcp.madeglow.com/mcp`. Try “What are my published working hours?”

Cursor-compatible clients can use the marketplace at `.cursor-plugin/marketplace.json`. The Gemini CLI extension exposes both connections with separate tool lists. Only enable Pro in a trusted environment with your own MADEGLOW_PRO_MCP_TOKEN. Direct installation is independent of third-party directory approval.

## What's inside

| Path | What it is |
| --- | --- |
| `mcp.json` | The public MCP server: `https://api.madeglow.com/mcp/consumer` (Streamable HTTP, JSON-RPC 2.0, protocol 2025-06-18, no auth) |
| `skills/made-glow/` | Find and recommend pros with their real menus and prices, then hand off to the app |
| `skills/made-glow-booking-cost/` | Estimate a booking's all-in cost, or what a pro keeps, from the published fee schedule |
| `plugin.json` | Agent Plugins 1.0.0 manifest (bundles `mcp.json` and `skills/`) |
| `server.json` | MCP Registry submission manifest for `com.madeglow/discovery`: the hosted server and the `@madeglow/mcp` package |
| `packages/mcp/` | npm `@madeglow/mcp`: the same MCP server as a local stdio server, for clients that only start commands |
| `packages/sdk/` | npm `@madeglow/sdk`: JavaScript/TypeScript SDK and the `madeglow` CLI |
| `AGENTS.md` | How agents should use all of this, and the truthfulness rules |

MCP tools: `search_pros`, `get_pro`, `get_availability`, `start_booking`.

## Install

The hosted MCP server is live. The npm packages are pending publication. The remote-only directory manifests are in [registry](registry/). To run the SDK, CLI or stdio bridge now from this repository:

```sh
git clone https://github.com/MadeGlow/agent-kit.git
cd agent-kit
npm ci --ignore-scripts
npm run build --workspace @madeglow/sdk
node packages/sdk/dist/cli.js --help
node packages/mcp/bin/madeglow-mcp.js --help
```

For a local stdio client, configure the command as `node` and give it the absolute path to `packages/mcp/bin/madeglow-mcp.js` as its argument.

### Claude Code

```sh
claude mcp add --transport http made-glow https://api.madeglow.com/mcp/consumer
npx skills add MadeGlow/agent-kit -a claude-code
```

### Cursor

Add to `~/.cursor/mcp.json` (all projects) or `.cursor/mcp.json` (one project):

```json
{
  "mcpServers": {
    "made-glow": {
      "url": "https://api.madeglow.com/mcp/consumer"
    }
  }
}
```

Skills: `npx skills add MadeGlow/agent-kit` (it asks which agents to install into).

### Any MCP client that connects by URL

No key, no OAuth:

```json
{
  "mcpServers": {
    "made-glow": {
      "type": "streamable-http",
      "url": "https://api.madeglow.com/mcp/consumer"
    }
  }
}
```

### MCP clients that only start local commands (stdio)

After the npm release, clients can start `@madeglow/mcp` with this configuration. It forwards requests to the hosted server.

```json
{
  "mcpServers": {
    "made-glow": {
      "command": "npx",
      "args": ["-y", "@madeglow/mcp"]
    }
  }
}
```

Details and options: [packages/mcp/README.md](packages/mcp/README.md).

### Agent Skills (any agent)

```sh
npx skills add MadeGlow/agent-kit
```

Or copy `skills/made-glow/` and `skills/made-glow-booking-cost/` into your agent's skills directory.

### Without MCP: SDK and CLI

After the npm release:

```sh
npm install @madeglow/sdk
npx -y @madeglow/sdk search "gel manicure" --location Miami
```

Details: [packages/sdk/README.md](packages/sdk/README.md).

## Try it

```sh
curl -s https://api.madeglow.com/mcp/consumer \
  -H 'Content-Type: application/json' \
  -H 'Accept: application/json, text/event-stream' \
  -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"search_pros","arguments":{"query":"gel manicure","location":"Miami"}}}'
```

Results depend on which pros are live in that area. An empty `pros` list, or a `supplyStatus`, is a real answer, not an error.

## Limits

- Florida only (the launch cities are at https://madeglow.com/cities).
- `get_availability` is the published schedule, not a live slot list. The app confirms the exact time at checkout.
- Rate limits: `search_pros` 20 calls per minute per IP; 120 MCP requests per minute per IP. HTTP 429 with `Retry-After` when exceeded.
- Sandbox with the same contract: `https://api-staging.madeglow.com` (staging data, Stripe test mode, no real charges).
- Pros who want their own schedule, bookings and earnings in an agent use the separate Pro MCP server (OAuth 2.1, scope `mcp:read`): https://madeglow.com/auth.md

## Links

- llms.txt: https://madeglow.com/llms.txt
- API docs: https://madeglow.com/api-docs
- OpenAPI 3.1: https://madeglow.com/openapi.json
- MCP server card: https://madeglow.com/.well-known/mcp/server-card.json
- Agent Skills index: https://madeglow.com/.well-known/agent-skills/index.json
- Authentication for agents: https://madeglow.com/auth.md
- Pricing: https://madeglow.com/pricing.md

## Development

Node 20 or later.

```sh
npm ci --ignore-scripts
npm test
```

`npm test` validates the manifests against their official schemas, checks the skills against the Agent Skills spec, and runs both packages' test suites.

## License

MIT, Made Glow, Inc. Questions: engineering@madeglow.com. Security: https://madeglow.com/.well-known/security.txt
