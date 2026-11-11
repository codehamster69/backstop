# Posts

Numbers come from `apps/web/lib/wick-report.json` (Pyth 1-minute history, 180 days to Nov 10, 2026: a 20x SOL long opened at 08:00 UTC each day was hit by its liquidation price on 28 days, and on 13 of those the price was back above the line one hour later). Re-run `scripts/wick-report.ts` before posting if a week has passed.

## X post 1: the problem (wick report)
A 20x SOL long opened every morning for 180 days would have touched its liquidation price on 28 of them.
On 13 of those 28 the price was back above the line an hour later.
Liquidation turns a wick into a permanent loss.

Backstop sells cover on that line: if the price touches it, you are paid.
Test it with free test money: https://backstop.hokora.xyz/try
[attach: the proof panel screenshot from the landing page]

## X post 2: the 30-second trial
Try liquidation insurance for perp traders in about 30 seconds, no real money:

1. open https://backstop.hokora.xyz/try
2. connect a wallet (Phantom or Solflare on Devnet)
3. press "Get test funds", then "Buy cover"

Built on a pm-AMM prediction market and resolved from Pyth. Solana devnet.
[attach: apps/web/captures/try-flow.webm]

## X post 3: the settlement proof (post after a demo line has touched)
A real touch, start to finish on Solana devnet:
SOL fell to the line [$ ] at [time UTC]. The keeper posted the Pyth price, and the vault paid [$ ] to the holder at [time UTC], [N] seconds later. No claim button.

Transactions: [touch tx] [payout tx]
Live status: https://backstop.hokora.xyz/status
[attach: Portfolio screenshot showing the "Paid at touch" row]

## Longer post (Solana developer communities, Superteam, dev forums)
Title: Backstop: liquidation cover for perp traders, built on pm-AMM and Pyth (devnet, try it with test money)

Perp traders lose positions to wicks that reverse within the hour. Backstop lets you buy a "touch" market on your liquidation price: it pays if the Pyth price touches the line before expiry, so a wick that would have liquidated you pays you instead.

How it works: each cover line is a pm-AMM prediction market (one per asset, direction, barrier and expiry). A keeper posts Pyth price updates and records the touch on chain. A vault of underwriters funds the markets and holds a payout reserve, so a touched cover is paid at the touch instead of waiting for expiry. Buying a cover also delegates the YES token to a payout authority so the keeper can pay without another signature; you can opt out.

What to try (devnet, test money only): https://backstop.hokora.xyz/try gives you 0.02 SOL and 200 test USDC, a sample 10x SOL long, and a short demo line close to spot so you can watch a touch and payout in one sitting. Status of the keeper is public at /status. Code and docs: https://github.com/codehamster69/backstop

I would value critical feedback on pricing, the risk pages (/risks, /fees, /terms) and the payout flow. Five short questions: [feedback form link]

## Direct message / issue for the pm-AMM builders
Hi, I'm [name], building Backstop for the Solana Perps and Prediction Markets hackathon: liquidation cover where every cover line is a market on your pm-AMM program (devnet GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y). It creates markets with the creator fee routed to an underwriter vault, and a keeper resolves them from Pyth.

Would you try the 2 minute flow at https://backstop.hokora.xyz/try and tell me what looks wrong or what pm-AMM behaviour I should handle better (pricing near expiry, liquidity removal, fees)? Each trial wallet that buys a cover is a real swap on your program. Thank you.
