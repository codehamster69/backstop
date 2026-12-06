# Wave 2 (Dec 6): one ask, one link

Rohan posts these from his own accounts. Nothing is automated. Everything is devnet and test money; every post says so. No rewards, no mainnet, no "soon".

**Do not post before PR #89 is merged and deployed.** /try was down for everyone from Dec 2 until that fix. Check in 20 seconds:
1. Open https://backstop.hokora.xyz/try, connect a wallet on Devnet, press "Get test funds". It must send 0.02 SOL + 200 test USDC (not "Could not read the faucet").
2. Open https://backstop.hokora.xyz/status: keeper must be green.

**Best time:** 13:00 to 15:00 UTC (US morning, Europe afternoon). Post the community messages within two hours of the X post so replies land while it is live.

**The ask (same in every post):** "Buy one test cover on today's SOL line in one tap, it's devnet money from /try."
**The links:** https://backstop.hokora.xyz/try (main), https://t.me/backstopsol (live touch and payout feed), code https://github.com/codehamster69/backstop

## 1. X, single post
Backstop is liquidation cover for perp traders: pick a line just inside your liquidation price, and a wick that would liquidate you pays you instead. It runs on pm-AMM + Pyth, on Solana devnet with test money.

Try it in two minutes: buy one cover on today's SOL line, free test funds, one tap.
https://backstop.hokora.xyz/try
Every touch and payout posts live: t.me/backstopsol

(devnet, test money, nothing to lose)

## 2. X, reply to your own post (what is real)
Built since the hackathon started on Dec 1 (the base is from November, tag `pre-hackathon`; diff it yourself): Telegram touch feed, cover links, "keep me covered" auto-renew, keeper failover. Numbers are on chain and I post them as they are, including the small ones: [N] swaps since Dec 1 13:30 UTC, [N] confirmed outside wallets. Fill from `docs/traction-log.md` right before posting.

## 3. pm-AMM / Spark Telegram (https://t.me/sparkdotfun/4496)
> Hi, I built Backstop on pm-AMM touch markets: liquidation cover for perp traders (hackathon entry, devnet, test money). Could you buy one cover on today's SOL line and tell me what is confusing or broken? One tap from the trial page: https://backstop.hokora.xyz/try. I'm especially curious how the pool depth feels on short markets.

## 4. Superteam Discord `#proof-of-work`, Solana dev channels
Read the channel rules first; if self-promotion is not allowed, ask in a feedback channel instead.
> Hackathon entry, devnet only: Backstop, liquidation cover for Solana perp traders built on pm-AMM prediction markets and Pyth. I need people to try the buy flow and tell me where it breaks. Ask: buy one test cover on today's SOL line, free test funds, about two minutes: https://backstop.hokora.xyz/try. Test money only, nothing real.

## 5. Jupiter Perps trader spaces (Jupiter Discord general trading channel, r/JupiterExchange, discuss.jup.ag)
Read each rules page first (see `places.md`). Lead with the question, not the pitch.
> Perp traders: how do you hedge a liquidation wick today? I built a devnet test of cover that pays if price touches a line just inside your liquidation price. It reads Jupiter Perps positions. Would you buy one test cover on today's SOL line and tell me if the price and payout make sense? Test money, one tap: https://backstop.hokora.xyz/try

## After posting
Paste the links of what you posted into this thread. When a stranger replies, paste it word for word into `docs/feedback.md` (I do that if you give me the text). New wallets that claimed from /try are counted as outside only after I check them against our keys; unattributed ones are never counted.
