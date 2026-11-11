# Pitch video script (3 minutes maximum)

Voice lines are the quoted paragraphs that start with `>`. They total about 410 words, which is 2 minutes 45 seconds at 150 words per minute, leaving 15 seconds of silence for the sting and end card. The word count is checked in the WP12 pull request.

Clips are in `apps/web/captures/` (1920x1080, 30 fps, recorded from mock data). Brand rules for the open and close are in `design/BRAND.md` section 8. Say "cover", "cover line" and "premium", never "YES token" or "barrier" (the system names are for the how-it-works scene only).

Before recording: replace the numbers in scene 6 with a fresh run of `pnpm --filter @backstop/scripts stats`. Say "devnet" and "test money" out loud. If the Vercel deploy exists by then, record scene 3 live and note the URL in the video description; otherwise use `protect-flow.webm`.

## 1. Sting and hook (0:00 to 0:15)

Picture: the logo sting from `/brand/sting` (ball drops, bar catches, wordmark, "Liquidation, covered."), then cut to the first loop of `hero-loop.webm`, the Underwater hero, as the price falls toward the brass bar.

> You open a leveraged position. The price wicks down for a few seconds, touches your liquidation price, and it is gone. Nobody sells protection against that. Until now.

## 2. The problem (0:15 to 0:35)

Picture: `hero-loop.webm`, the wick going under the bar and the payout counting up.

> Perp traders lose whole positions to brief spikes. Insurance exists for almost everything else, but there is no way to buy cover on a liquidation. Backstop is that cover. Pay a premium. If the price touches your cover line before expiry, your cover pays.

## 3. Buying cover (0:35 to 1:10)

Picture: `protect-flow.webm`. Connect the demo wallet, the SOL position appears, drag the coverage slider, press Protect position, the cover slip prints with its Covered stamp. Hold on the slip for two seconds.

> Paste any wallet. Backstop reads its Jupiter Perps positions. Here is a SOL long. Backstop finds the market whose cover line sits at the liquidation price, and quotes it in one sentence: this much now, this much if SOL touches that line before expiry. I choose how much collateral to cover, press Protect position, and the cover slip prints. Cover pays at expiry, not at the touch, and the slip says so. If the price touches early, the cover trades near full value, so I can also sell it.

## 4. Resolution without an admin (1:10 to 1:50)

Picture: `how-it-works-film.webm`, one steady scroll through the five chapters. Hold on the chapter about the touch and the resolve.

> Here is the part that matters. Every cover is a market on pm-AMM, a prediction market on Solana. Our program creates the market and is its only resolver. When the price crosses the line, anyone can post a verified Pyth price update. The program checks the owner, the feed, the time window, and the barrier, and latches the touch. At expiry, anyone can resolve it. Touched means paid. Otherwise it lapses. No admin, no keeper decision, no vote. A keeper helps, but it cannot resolve a market any other way than the price.

## 5. Underwriters (1:50 to 2:15)

Picture: `markets.webm`, rows arriving, the ladder, hovering lines. Cut to the Underwrite page in the app if it is hosted.

> Someone has to take the other side. Underwriters deposit USDC into a vault. The keeper puts it into these markets as liquidity, and the creator half of every swap fee comes back to the vault. Underwriters can lose money when a touch settles a market, so the vault is kept small on purpose.

## 6. What is live today (2:15 to 2:40)

Picture: a terminal with `pnpm --filter @backstop/scripts stats` output, then the Markets page.

> Today, Backstop is live on devnet. The program is deployed, the keeper creates SOL markets, and an end-to-end script has run both outcomes on chain, paid and lapsed, including the vault. At the last run there were thirteen markets and six swaps, about twenty-six dollars of test volume, all from our own wallets. There are no outside users yet, and nothing is on mainnet.

## 7. What comes next and close (2:40 to 3:00)

Picture: a Deepwater card with the lockup, then the end line.

> Next: a hosted app, testing with real wallets, and a small, capped mainnet launch after a hardware wallet protects the admin key. The biggest open risk is a stolen keeper key, and we say so in the docs. Backstop. The line pays.
