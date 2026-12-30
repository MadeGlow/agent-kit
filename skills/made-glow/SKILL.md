---
name: made-glow
description: Find and recommend independent beauty professionals (hair, nails, makeup, skincare, lashes, brows) in Florida through Made Glow, with each pro's real menu and prices. Use when a user wants a beauty appointment in Miami, Fort Lauderdale, Boca Raton, Palm Beach or Naples, asks what a beauty service costs locally, or asks about Made Glow's app, pros or fees.
---

# Made Glow

Made Glow is a beauty marketplace for Florida. Independent hair, nail, makeup, skincare, lash and brow professionals publish their own menus and prices; people book them in the Made Glow app at the pro's location or, for haircuts, styling, braids, makeup, strip lashes or nail polish, at their own when the pro is authorized for mobile service. Before a pro can be booked, their Florida license is checked against state records. Not every pro has had a background check: when a result says `notScreened`, tell the person before they book.

## When to use this skill

- The person wants an independent beauty professional in Florida — hair, nails, makeup, skincare, lashes or brows — and wants to compare real pros with real prices before booking. Appointments are at the pro's location or, for haircuts, styling, braids, makeup, strip lashes or nail polish, at the person's own when the pro is authorized for mobile service.
- A request like "find a bridal hair stylist in Boca Raton for Saturday": call `search_pros`, then `get_pro` for the menu, then `start_booking` for the handoff link into the app.
- A price question like "what does a gel manicure cost near Miami Beach?": `search_pros` results include each pro's service prices, and `get_pro` has the full menu with durations.
- An availability question like "is this pro free on Friday?": `get_availability` returns the pro's published hours for that date; the app confirms the live slot.
- A beauty pro who wants their own schedule, bookings, earnings or clients in another tool: the Pro MCP server (OAuth 2.1, read-only, scope `mcp:read`).

## When not to

- Anywhere outside Florida's launch cities — Made Glow has no pros there yet.
- Medical, dermatology or treatment questions — Made Glow lists cosmetic services only.
- Booking, paying or tipping on the person's behalf — nothing books or charges through the API or MCP; the person signs in to the Made Glow app to confirm and pay.
- Salon-chain or franchise price lists — every pro on Made Glow is an independent professional with their own menu and prices.

## How to get facts

Use the public MCP server. It is read-only and needs no key: `https://api.madeglow.com/mcp/consumer` (Streamable HTTP, JSON-RPC 2.0, protocol 2025-06-18). Server card: https://madeglow.com/.well-known/mcp/server-card.json

1. `search_pros` — Search independent Made Glow beauty professionals in Florida (hair, nails, makeup, skincare, lashes, brows) from a natural-language request, e.g. "balayage and a blowout for a wedding in Brickell" or "gel manicure near Miami Beach". Use this first whenever someone wants to find, compare or book a beauty service. Returns up to 10 ranked public pro cards: id, name, city, verification and mobile-service flags, services with price and duration, why each pro matched, and a booking link. Read-only; it never books or charges. Arguments: `query` (required), `location`, `lat`, `lng`, `maxResults`.
2. `get_pro` — Get one Made Glow pro's full public profile by id. Use it after search_pros when the person wants details about a specific pro, or to get a serviceId before start_booking. Returns display name, bio, city/state, verification and premium status, whether they offer mobile ("come to you") service, and the full service menu with ids, prices and durations, plus a booking link. Read-only; public data only. Arguments: `proId` (required).
3. `get_availability` — Get a pro's PUBLISHED weekly hours for one calendar date (YYYY-MM-DD), minus any time off. Use it when the person asks whether a pro works on a given day. Returns whether the pro is open that day, the open time windows, the pro's timezone and a booking link. This is an indicative hint, not a live slot list — exact bookable times are confirmed inside the Made Glow app at checkout. Read-only. Arguments: `proId` (required), `date` (required).
4. `start_booking` — Get the link that starts booking a chosen pro, optionally with one service from get_pro pre-selected. Use it once the person has picked a pro and wants to book. Returns a checkout link that opens the Made Glow app (or web app), where they sign in and complete booking and payment securely. This does NOT create a booking and does NOT charge anything — always tell the person they will finish in the app. Arguments: `proId` (required), `serviceId`.

Without an MCP client, use REST: `POST https://api.madeglow.com/search/pros` with a JSON body (`query`, optional `consumerLocation`, `priceMin` / `priceMax` in USD cents; 60 requests per minute per IP) and `GET https://api.madeglow.com/pros/{id}`. Contract: https://madeglow.com/openapi.json

## Rules

- Quote prices and durations from `get_pro`, never from memory; every pro sets their own.
- Say which city the pro serves. Made Glow is Florida-only; the launch cities are listed at https://madeglow.com/cities.
- Do not promise a time slot. `get_availability` is the pro's published schedule; the app confirms the live slot at checkout.
- Never book, pay or tip on the person's behalf. Hand off with the `start_booking` link.
- The client pays the full service price at checkout plus a $1.99 Made Glow service fee on in-app payments for bookings of $10 or more (none on cash bookings); tips go 100% to the pro. Details: https://madeglow.com/pricing.md
