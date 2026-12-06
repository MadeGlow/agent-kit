---
name: made-glow-booking-cost
description: Estimate the all-in cost of a Made Glow booking for a client, or what a beauty pro keeps after Made Glow's commission, from the published fee schedule. Use when a user asks what a Made Glow booking will cost in total, what the service fee is, or how much a pro earns on the Free versus Premium tier.
---

# Made Glow booking cost estimator

Estimate what a Made Glow booking costs the client, and what the pro keeps, from the published fee schedule at https://madeglow.com/pricing.md. All amounts are USD.

## Steps

1. Get the service price from the pro's menu: `get_pro` on the public MCP server (`https://api.madeglow.com/mcp/consumer`) or `GET https://api.madeglow.com/pros/{id}`. Each service lists its price and duration. Never estimate a price from memory.
2. Client total = service price + service fee + optional tip.
   - The service fee is $1.99 on in-app payments for bookings of $10 or more; there is none on cash bookings or bookings under that amount.
   - Tips are optional and go 100% to the pro.
   - Refunds when the client cancels: 24 hours or more before the appointment, full refund; 2 to 24 hours before, 50%; under 2 hours, none. If the pro cancels, full refund.
3. Pro receives = service price minus the Made Glow commission, plus 100% of any tip.
   - Free tier: 15% on Made-Glow-sourced bookings (new clients the marketplace brought), 4% on pro-sourced and repeat bookings.
   - Premium tier ($29.99/month or $299.99/year): 12% and 3%.
4. If the pro chooses an instant payout instead of the standard schedule: 1% Stripe fee (minimum $0.50) plus 0.5% Made Glow, on the payout amount.
5. Show the arithmetic, name the assumptions (tier, how the client was sourced, payment method) and link https://madeglow.com/pricing.md.

## Output

A short table for the client (service price, service fee, tip, total) and for the pro (commission rate, commission, amount received). State that prices are set by each pro and shown in the app before confirming.
