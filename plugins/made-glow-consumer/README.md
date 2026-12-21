# Made Glow Consumer

Search for independent beauty professionals in Florida, compare published menus and prices, and open Made Glow to choose an appointment. No sign-in is required for discovery. The client confirms availability, booking and payment inside Made Glow.

## Install in Claude Code

```text
/plugin install made-glow-consumer --marketplace MadeGlow/agent-kit
```

## Get started

Enable the plugin and its Made Glow Consumer MCP connection in your assistant. The hosted service runs at https://api.madeglow.com/mcp/consumer over Streamable HTTP. No API key or local runtime is needed.

Try “Find skincare in Fort Lauderdale.” If there is a match, ask for the menu and working hours for a specific date. When you pick a service, ask for the link to finish in Made Glow. Coverage varies by area. A search with no results means there were no public matches for that request.

## What the tools do

| Tool | Result |
| --- | --- |
| `search_pros` | Public matches for a beauty service and location |
| `get_pro` | The selected professional’s public menu, prices and profile |
| `get_availability` | Published working hours for a date. Confirm exact slots in the app. |
| `start_booking` | A handoff link for a selected professional and optional service |

## Data and support

The plugin sends search text, location if provided, and selected profile, date and service information to the Made Glow service as needed for the requested lookup. Use a city or neighborhood. Keep private identifiers, health details and payment information out of search text. This plugin cannot change a profile, place an order, contact a professional or charge a card.

[Privacy](https://madeglow.com/privacy) · [Terms](https://madeglow.com/terms) · [Support](mailto:support@madeglow.com) · [MIT license](LICENSE)
