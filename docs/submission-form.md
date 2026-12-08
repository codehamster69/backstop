# Hackathon submission form: draft answers

Hackathon: Solana "Perps and Prediction Markets", https://hackathons.solana.com/hackathons/perps-and-prediction-markets. **Submissions close Tue Dec 8, 2026, 4:00 pm ET (21:00 UTC).** We submit by Dec 8 12:00 UTC. Edits are allowed until close. Judging runs to Dec 15.

Live page read Dec 1, 2026. The form needs at least one link; every field is optional. Fields: **GitHub repository, live demo, pitch video (3 min max), technical video (5 min max), teammates (by username), up to 3 sponsor tracks.** One submission per team. Re-read the page on Dec 7 for changes.

Legend: every item in the "built during the hackathon" table is merged (checked Dec 2; FN items are merged and live, checked Dec 8). **FINAL PASS** = number to fill from HW06's Dec 7 snapshot. Every number comes from `scripts/stats.ts` or the chain.

## Form fields

| Field | Answer |
|---|---|
| Repository | https://github.com/codehamster69/backstop (public, checked Dec 8) |
| Live demo | https://backstop.hokora.xyz (devnet, test funds; free test funds at /try) |
| Pitch video (3 min) | https://youtu.be/tiB_qwd3Qgc (title resolves publicly, Dec 2) |
| Technical video (5 min) | https://youtu.be/exXWWJcE4Ak (title resolves publicly, Dec 2) |
| Teammates | None: solo submission. Hackathon username: `rohanbanxal` |
| Sponsor tracks | main track is automatic; sponsor pick: pm-AMM bounty (**confirmed by Rohan, Dec 2**) |

## Sponsor tracks (live page, Dec 1)

| Track | Prize | Fit for Backstop | Propose? |
|---|---|---|---|
| Main track (Solana Foundation; judges World, Phoenix, Solflare) | $50K, 6 places | Not a sponsor pick; every submission is in it. Strong fit: real problem (liquidation wicks), end-to-end devnet demo, pays at the touch. | Always in |
| Best use of the pm-AMM (Spark / $PREDICT) | $1,000 investment (not a grant) + help raising up to $25K on Backable | Strong on integration (every cover is a pm-AMM market, our PDA is its resolver). Weak on traction, the biggest weight: little outside use, all on devnet. Needs public repo plus short demo. | **Yes** |
| Free RPC (OrbitFlare) | not judged, a perk | We used it (keeper and server RPC). The page asks to be mentioned. | Mention in description; not a judged pick |

**Yes, we are in the main track.** The live page says the main track is "judged across every submission", so submitting at all enters it; nothing to tick. The form's "up to 3 sponsor tracks" picker is for sponsor bounties on top (pm-AMM, OrbitFlare). The submit page needs sign-in, so the exact picker could not be read on Dec 1: **Rohan, when you open the form, tell me if the main track is listed as its own option and tick it if so.**

Decision (Rohan, Dec 2): compete for the main track and the pm-AMM bounty. Pick the pm-AMM bounty as the one sponsor track. Picking "up to 3" does not require using all three.

## Basics

- **Project name:** Backstop
- **Tagline:** Liquidation, covered.
- **Network:** Solana devnet (test money), on purpose. No mainnet claim.
- **Program id (devnet):** `DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`

## One-line description

Backstop is liquidation insurance for perp positions: pay a premium, and if the price touches your cover line before expiry, the vault pays you at the touch.

## Built during the hackathon (answer to "what did you add")

**What existed on Dec 1 13:30 UTC (baseline).** The core protocol was built in November, before the hackathon: the Anchor program (oracle and vault modules, two security reviews), the SDK, Jupiter Perps reader, keeper, the Next.js app, pay-at-touch, the test-money trial and the landing proof panel. On-chain devnet activity before Dec 1 (66 to 68 swaps, about $538 of mock volume, no confirmed outside wallets) carries November timestamps. The exact baseline is the git tag `pre-hackathon` (commit `94e1179`, Nov 13), pushed to GitHub (checked Dec 2); judges can run `git diff pre-hackathon..main`.

**What we added Dec 1 to Dec 8** (each line needs a merged PR or a transaction link; remove any that did not ship):

| Item | PRs (all merged) |
|---|---|
| Keeper moved to OrbitFlare RPC with RPC and price failover, uptime and SOL runway on /status, every live line kept buyable (HW02) | [#71](https://github.com/codehamster69/backstop/pull/71), [#78](https://github.com/codehamster69/backstop/pull/78) |
| Site reads devnet through a same-site `/api/rpc` proxy on OrbitFlare | [#76](https://github.com/codehamster69/backstop/pull/76) |
| SDK account lookups batched at 100 keys for OrbitFlare | [#65](https://github.com/codehamster69/backstop/pull/65) |
| Hackathon log, `pre-hackathon` tag, before/during stats (`stats --since`), incremental stats (HW01) | [#69](https://github.com/codehamster69/backstop/pull/69), [#75](https://github.com/codehamster69/backstop/pull/75) |
| Cover links: a Solana Action (Blink) that buys a cover in one tap, plus share pages (HW03) | [#70](https://github.com/codehamster69/backstop/pull/70) |
| Keep me covered: new `plan` program module, cover plans that renew daily inside a budget and price cap, paid at the touch; program upgraded on devnet (HW04) | [#72](https://github.com/codehamster69/backstop/pull/72), [#77](https://github.com/codehamster69/backstop/pull/77) |
| Wick alerts: public Telegram touch and payout feed, personal alerts and `/alerts` page (HW05) | [#67](https://github.com/codehamster69/backstop/pull/67), [#81](https://github.com/codehamster69/backstop/pull/81) |
| Live proof page `/proof` and keeper stats job (FN02) | [#90](https://github.com/codehamster69/backstop/pull/90), [#94](https://github.com/codehamster69/backstop/pull/94) |
| "Cover my perp" Blink (FN03) | [#88](https://github.com/codehamster69/backstop/pull/88) |
| Fixes found by the funnel check: /try faucet and cover links outage, RPC proxy failover (FN01) | [#89](https://github.com/codehamster69/backstop/pull/89), [#92](https://github.com/codehamster69/backstop/pull/92) |
| Traction baseline and outreach wave 1 (HW06) | [#73](https://github.com/codehamster69/backstop/pull/73) |
| Submission pack, videos (HW07) | [#66](https://github.com/codehamster69/backstop/pull/66) and follow-ups |

Transaction links for each item (program upgrade, first plan, first keeper renewal, first Action buy) are in [hackathon-week.md](hackathon-week.md). Full diff: `git diff pre-hackathon..main`. Dec 7 final pass re-checks this list against `main` and the live site.

## Description to paste (FINAL, Dec 8; numbers from /proof read 06:38 UTC, refresh at paste time)

**Paragraph 1.** Backstop is liquidation insurance for perp traders: a cover pays at the moment a Pyth price touches your liquidation line, and every cover is a pm-AMM prediction market. **The base protocol was built in November, before the hackathon opened** (everything up to git tag `pre-hackathon`, commit `94e1179`; check with `git diff pre-hackathon..main`). What we added from Dec 1, 13:30 UTC to Dec 8, each with a PR or transaction link in [hackathon-week.md](https://github.com/codehamster69/backstop/blob/main/docs/hackathon-week.md): "Keep me covered" auto-renewing plans (new on-chain `plan` module, upgraded on devnet, #72, #77), cover links that buy a cover in one tap from a post (Solana Actions, #70), a "Cover my perp" Blink that reads a wallet's Jupiter Perps positions and offers cover just inside each liquidation price (#88), a public Telegram feed of touches and payouts (#67, @backstopsol), a keeper moved to OrbitFlare with RPC and price failover (#71, #78), and a live proof page that counts everything from chain (#90).

**Paragraph 2: live numbers** ([backstop.hokora.xyz/proof](https://backstop.hokora.xyz/proof), counted from chain by the keeper, split at Dec 1 13:30 UTC and never summed). During the hackathon: 21 swaps (16 buys, 5 sells), $69.26 mock volume, $1.39 swap fees, 2 cover plans opened, 3 plan renewals, 33 touches recorded, 1 instant payout at the touch ($49.99). Swaps came from 8 wallets that are not in our published list of project wallets (6 of them swapped); these are unverified devnet wallets, and we do **not** claim them as confirmed independent users. Before the hackathon (November base): 67 swaps, $543.29 volume. Devnet, test money, by choice.

**Paragraph 3: the protocol.** A cover is the YES token of a binary pm-AMM market that pays 1 USDC if a Pyth price touches a barrier near your liquidation price before expiry. Our program creates the market, is its only resolver, and resolves it from a verified Pyth price. The touch is latched, so the vault pays holders at the touch from a liquid reserve. Underwriters fund markets through a vault. See the short description below.

**Assets and infrastructure, said plainly.** SOL, BTC and ETH covers all price live on devnet from Pyth's free sponsored on-chain feeds (Pyth's public Hermes service now needs a paid key, so we do not use it); `/proof` shows each feed's age, and a feed that goes stale pauses listing rather than guessing. RPC: OrbitFlare (primary, free hackathon plan) and Helius (failover); thank you to both.

**Videos (paste under the links).** "Both videos were recorded Dec 2. They show Keep me covered, cover links, the Telegram feed, keeper failover and the November pay-at-touch footage (the base). Features and numbers after Dec 2, including the Cover my perp Blink and the /proof page, are linked in this description and on the site; they are not in the videos."

**Checked Dec 8 06:45 UTC:** `/proof`, `/try`, `/status`, `/plan`, `/alerts`, `/c/sol-daily-10x-long`, `/actions.json`, the cover Action endpoint, the `pre-hackathon` tag, https://t.me/backstopsol and the repo (public) all answer 200; both YouTube titles resolve (oEmbed). Keeper `/health` ok.

## Short description (about 100 words)

A 20x SOL long was wicked to liquidation on 28 of the last 180 days, and on 13 of them the price was back within an hour. Nothing sells protection against that. Backstop does. A cover is the YES token of a binary pm-AMM market that pays 1 USDC if a Pyth price touches a barrier near your liquidation price before expiry. Our program creates the market, is its only resolver, and resolves it from a verified Pyth price. The touch is latched, so the vault pays holders at the touch from a liquid reserve. Underwriters fund markets through a vault. Devnet only, test money, by choice. Extends a November base; the hackathon additions are listed above.

## The problem

A leveraged trader can be liquidated by a wick that lasts seconds (wick report on the landing page, from Pyth 1-minute history). Insurance exists for most risks, but nobody sells cover on a liquidation.

## The solution

A cover is a pm-AMM YES token on a market created and resolved by the Backstop program. The trader buys it with an ordinary pm-AMM swap and approves a Backstop PDA as delegate. When the price crosses the barrier, anyone can post a verified Pyth price and the program latches the touch. pm-AMM cannot resolve before expiry, so the vault buys the touched YES at 1 USDC from a reserve (the keeper does this with no trader click) and claims at expiry. If the reserve is empty, the cover pays at expiry, and the YES can be sold on pm-AMM any time.

## How it uses perps and prediction markets

- **Perps:** reads a wallet's Jupiter Perps positions (read only, mainnet data) and sizes a cover to its liquidation price. Pyth prices drive resolution.
- **Prediction markets:** every cover is a pm-AMM market, created through a PDA authority and resolved from Pyth.

## Bounty: Best use of pm-AMM

See [why-pm-amm.md](why-pm-amm.md). A time-decaying pm-AMM pool quotes a touch cover at any barrier and expiry without a market maker; Backstop adds trustless oracle resolution and routes the creator half of swap fees to a vault, and pays at the touch around pm-AMM's no-early-resolution rule.

Traction, **during the window first**, reported in two separate parts and never summed:
- **During the window (Dec 1 13:30 UTC to Dec 8):** 21 swaps, $69.26 volume, $1.39 fees, 8 swaps from 6 wallets not in our project list (unverified, **0 confirmed independent users**). Source: [/proof](https://backstop.hokora.xyz/proof) (read Dec 8 06:38 UTC).
- **Before the window (to Dec 1 13:30 UTC, November work):** 66 to 68 swaps, about $538 volume, 0 confirmed outside wallets (4 unattributed, not counted). Source: [traction-log.md](traction-log.md).

## What is built

- Anchor program: oracle module (create, record touch, resolve, sweep fees), vault module (deposit, withdraw, epochs, allocate, settle, payout, collect payout, risk params), two reviews with findings fixed ([SECURITY.md](SECURITY.md)).
- TypeScript SDK, Jupiter Perps reader, keeper, Next.js app (Protect, Markets, Portfolio, Underwrite, How it works, Risks, Fees, Terms, Status) at https://backstop.hokora.xyz.
- Devnet end-to-end runs: paid and lapsed outcomes, and a payout at the touch with no trader click (signatures in the README). Browser wallet buy, sell, deposit and withdraw pass on the live site.

## Tech stack

Anchor 1.0.1, Solana 3.0.14, Rust, TypeScript, pnpm workspaces, Next.js, three.js, pm-AMM, Pyth pull oracle and Hermes, Jupiter Perps accounts, Metaplex Token Metadata, LiteSVM, OrbitFlare and Helius RPC.

## Challenges

- pm-AMM cannot resolve before expiry, so touches are latched and applied at expiry; the vault buys the certain YES from a reserve to pay at the touch.
- pm-AMM's `withdraw_liquidity` returns tokens, not USDC, so the vault exits only through settlement.
- Vault fee sniping and inflation attacks, found in review and fixed.
- RPC limits: our first RPC key ran out in November and the keeper was down Nov 16 to Dec 1. This week we moved to OrbitFlare and added failover (#71, #78).

## Limits we state up front

- Devnet only. No real money has moved. No mainnet claim.
- Payout at the touch depends on the vault reserve; when empty, cover pays at expiry.
- The keeper was down Nov 16 to Dec 1; uptime is public on /status only from the fix; since Dec 1 it has run on OrbitFlare with failover (about 1.4% of ticks failed on RPC rate limits as of Dec 2; current numbers on /status).
- A stolen keeper key is the largest open risk (bounded by creation guards and allocation caps).
- pm-AMM is unaudited and upgradeable by one key we do not control.
- The 3D hero is not confirmed on a laptop GPU.

## Credits

pm-AMM (MIT), Pyth, Jupiter Perps (read only), Metaplex Token Metadata, OrbitFlare (primary RPC, free hackathon plan; thank you) and Helius (failover RPC for the keeper and the site proxy, hackathon Developer plan, live Dec 2).

## What Rohan has to do (three things)

1. Make the repo public (GitHub, Settings, Danger Zone). Secret scan of all history was clean on Dec 2.
2. Confirm the sponsor track pick (solo, username `rohanbanxal`, so no teammates to add).
3. Press submit on Dec 8 by 12:00 UTC.
