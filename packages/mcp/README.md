# @madeglow/mcp

The official [Made Glow](https://madeglow.com) MCP server, as a local stdio server. Find independent beauty professionals in Florida (hair, nails, makeup, skincare, lashes, brows), read each pro's real menu and prices, check published hours, and get a link that opens the Made Glow app to book.

> **Read-only.** Nothing books, charges or tips. `start_booking` returns a link; the person signs in to the Made Glow app to confirm and pay. No API key.

## When to use this package

Made Glow's MCP server is hosted at `https://api.madeglow.com/mcp/consumer` (Streamable HTTP, no auth). If your MCP client can connect to a remote server by URL, connect to that directly; you do not need this package.

Use `@madeglow/mcp` when your client only starts local servers with a command. It forwards every MCP message, unchanged, to the hosted server and passes the replies back, so you always get the live tools.

## Configure

Registry installation examples below apply after the first npm release. To use the source checkout today, follow the [repository instructions](https://github.com/MadeGlow/agent-kit#install).

Claude Desktop (`claude_desktop_config.json`), Cursor (`~/.cursor/mcp.json`) and most stdio clients:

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

Claude Code:

```sh
claude mcp add made-glow -- npx -y @madeglow/mcp
```

## Tools

These come from the hosted server's `tools/list`:

| Tool | What it does |
| --- | --- |
| `search_pros` | Search pros from a natural-language request (`query`, optional `location`, `lat`, `lng`, `maxResults`). Returns up to 10 ranked pro cards with services, prices and a booking link. |
| `get_pro` | One pro's full public profile and service menu (`proId`). |
| `get_availability` | A pro's published hours for one date (`proId`, `date` as YYYY-MM-DD). Indicative; the app confirms the live slot. |
| `start_booking` | The link that starts booking a pro (`proId`, optional `serviceId`). Does not create a booking or charge anything. |

Made Glow is Florida-only at launch: https://madeglow.com/cities

## Options

| Flag or variable | Effect |
| --- | --- |
| `--sandbox` | Use `https://api-staging.madeglow.com/mcp/consumer` (staging data, Stripe test mode, no real charges). |
| `MADEGLOW_MCP_URL` | Override the upstream URL. Use HTTPS, or HTTP on localhost for testing. Omit embedded usernames and passwords. |
| `MADEGLOW_MCP_TIMEOUT_MS` | How long to wait for a reply before answering the client with an error. Default 60000. |
| `--help`, `--version` | Print to stderr and exit. |

## Errors and limits

- If the hosted server cannot be reached, answers with an HTTP error, or does not reply in time, the request gets a JSON-RPC error with code `-32603`. For an HTTP error, `error.data.httpStatus` holds the status.
- Rate limits are the hosted server's: `search_pros` 20 calls per minute per IP, 120 MCP requests per minute per IP. Over the limit the client receives HTTP status 429 in `error.data.httpStatus`.
- Tool-level errors (for example `not_available` for an unknown pro) are the server's own results, with `isError: true`, passed through unchanged.

## Privacy

The bridge sends your client's MCP messages to `api.madeglow.com` and nothing else. It identifies itself as `madeglow-mcp/VERSION` in the User-Agent. It writes only protocol to stdout, and its stderr diagnostics never include message contents. Made Glow's privacy policy: https://madeglow.com/privacy

## Links

- MCP server card: https://madeglow.com/.well-known/mcp/server-card.json
- API docs: https://madeglow.com/api-docs
- Agent kit (skills, plugin, SDK): https://github.com/MadeGlow/agent-kit
- Security: https://madeglow.com/.well-known/security.txt

## License

MIT, Made Glow, Inc.
