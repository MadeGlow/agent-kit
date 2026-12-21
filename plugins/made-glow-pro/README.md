# Made Glow Pro

Ask about your own schedule, bookings, working hours, earnings and clients. A professional must authorize the connection. This plugin cannot change hours, contact clients, book appointments or transfer funds.

## Install in Claude Code

```text
/plugin install made-glow-pro --marketplace MadeGlow/agent-kit
```

## Connect your account

1. In the Made Glow Pro app, open Account → Connect AI Assistant → + Create a key. Choose the permissions you need. Save the key privately when it appears.
2. For a supported OAuth client, connect to https://mcp.madeglow.com/mcp and check the client and permissions on the Made Glow authorization page before continuing. OAuth is limited to approved callback URLs. A client may display the tool catalog before you connect.
3. If the client cannot use that callback, use its secure bearer configuration for the same URL. The Codex plugin expects the key in MADEGLOW_PRO_MCP_TOKEN in the environment of the client process. Never paste the key into a prompt or check it into source control.
4. Ask “What working hours have I published?” A permission error means you need to check access. Revoke the key in Account → Connect AI Assistant when you no longer need it.

## What you can ask

| Question | Tool |
| --- | --- |
| What is on my schedule? | `get_schedule` |
| Which bookings are coming up? | `get_bookings` |
| What did I earn in the reported period? | `get_earnings` |
| What are my published hours? | `get_availability` |
| How many clients are in the returned list? | `get_clients` |

The assistant sends the requested lookup to Made Glow. Responses can include sensitive business and client information. Connect only in a trusted workspace and request the minimum data needed. Review your assistant provider’s data settings before connecting.

[Privacy](https://madeglow.com/privacy) · [Pro Agreement](https://madeglow.com/legal/pro-agreement) · [Support](mailto:support@madeglow.com) · [MIT license](LICENSE)
