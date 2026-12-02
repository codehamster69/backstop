# Hackathon submission form: draft answers

Hackathon: Solana "Perps and Prediction Markets", https://hackathons.solana.com/hackathons/perps-and-prediction-markets. **Submissions close Tue Dec 8, 2026, 4:00 pm ET (21:00 UTC).** We submit by Dec 8 12:00 UTC. Edits are allowed until close. Judging runs to Dec 15.

Live page read Dec 1, 2026. The form needs at least one link; every field is optional. Fields: **GitHub repository, live demo, pitch video (3 min max), technical video (5 min max), teammates (by username), up to 3 sponsor tracks.** One submission per team. Re-read the page on Dec 7 for changes.

Legend: **NOT YET BUILT** = this week's item whose PR has not merged. Never submit a line still marked so. **FINAL PASS** = number to fill from HW06's Dec 7 snapshot. Every number comes from `scripts/stats.ts` or the chain.

## Form fields

| Field | Answer |
|---|---|
| Repository | https://github.com/codehamster69/backstop (must be public at submit; check Dec 7) |
| Live demo | https://backstop.hokora.xyz (devnet, test funds; free test funds at /try) |
| Pitch video (3 min) | **TO FILL by Rohan**: recording of [pitch-script.md](pitch-script.md) |
| Technical video (5 min) | **TO FILL by Rohan**: recording of [walkthrough-script.md](walkthrough-script.md) |
| Teammates | None: solo submission. Hackathon username: `rohanbanxal` |
| Sponsor tracks | main track is automatic; proposed sponsor pick: pm-AMM bounty (**not yet confirmed by Rohan**) |

## Sponsor tracks (live page, Dec 1)

| Track | Prize | Fit for Backstop | Propose? |
|---|---|---|---|
| Main track (Solana Foundation; judges World, Phoenix, Solflare) | $50K, 6 places | Not a sponsor pick; every submission is in it. Strong fit: real problem (liquidation wicks), end-to-end devnet demo, pays at the touch. | Always in |
| Best use of the pm-AMM (Spark / $PREDICT) | $1,000 investment (not a grant) + help raising up to $25K on Backable | Strong on integration (every cover is a pm-AMM market, our PDA is its resolver). Weak on traction, the biggest weight: little outside use, all on devnet. Needs public repo plus short demo. | **Yes** |
| Free RPC (OrbitFlare) | not judged, a perk | We used it (keeper and server RPC). The page asks to be mentioned. | Mention in description; not a judged pick |

**Yes, we are in the main track.** The live page says the main track is "judged across every submission", so submitting at all enters it; nothing to tick. The form's "up to 3 sponsor tracks" picker is for sponsor bounties on top (pm-AMM, OrbitFlare). The submit page needs sign-in, so the exact picker could not be read on Dec 1: **Rohan, when you open the form, tell me if the main track is listed as its own option and tick it if so.**

Proposal: pick the pm-AMM bounty as the one sponsor track. Not confirmed by Rohan yet, so treat it as a proposal until he says so. Picking "up to 3" does not require using all three.

## Basics

- **Project name:** Backstop
- **Tagline:** Liquidation, covered.
- **Network:** Solana devnet (test money), on purpose. No mainnet claim.
- **Program id (devnet):** `DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`

## One-line description

Backstop is liquidation insurance for perp positions: pay a premium, and if the price touches your cover line before expiry, the vault pays you at the touch.

## Built during the hackathon (answer to "what did you add")

**What existed on Dec 1 13:30 UTC (baseline).** The core protocol was built in November, before the hackathon: the Anchor program (oracle and vault modules, two security reviews), the SDK, Jupiter Perps reader, keeper, the Next.js app, pay-at-touch, the test-money trial and the landing proof panel. On-chain devnet activity before Dec 1 (59 swaps, about $468 of mock volume, no confirmed outside wallets) carries November timestamps. The exact baseline is the git tag `pre-hackathon` (commit `94e1179`, Nov 13) **NOT YET BUILT: HW01 creates the tag**; judges can run `git diff pre-hackathon..main`.

**What we added Dec 1 to Dec 8** (each line needs a merged PR or a transaction link; remove any that did not ship):

| Item | Status | Link |
|---|---|---|
| Keeper moved to OrbitFlare RPC, with RPC and Hermes fallbacks, daily market stock, public uptime since Dec 1 (HW02) | **NOT YET BUILT** | PR **TO FILL** |
| Hackathon log, baseline tag, window-split stats (`stats --since`) (HW01) | **NOT YET BUILT** | PR **TO FILL** |
| Cover links: a Solana Action (Blink) that buys a cover in one tap from a shared link, plus share pages (HW03) | **NOT YET BUILT** | PR **TO FILL** |
| Keep me covered: `CoverPlan` program feature, the program renews your daily cover within a budget you set (HW04) | **NOT YET BUILT** | PR and devnet upgrade tx **TO FILL** |
| Wick alerts: Telegram alerts and a public touch and payout feed (HW05) | **NOT YET BUILT** | PR **TO FILL** |
| Traction push and outside-user feedback fixes (HW06) | **NOT YET BUILT** | PR **TO FILL** |
| Submission pack and videos (HW07) | in progress | this PR |

Fallback wording if HW04 is not live on devnet by Dec 6 12:00 UTC: "Keep me covered is in progress (PR link), not live."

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

Traction, reported in two separate parts and never summed:
- **Before the window (to Dec 1 13:30 UTC):** 59 swaps, about $468 volume, 0 confirmed outside wallets.
- **During the window (Dec 1 13:30 to Dec 7 UTC):** **FINAL PASS** from HW06's snapshot, outside wallets counted only with confirmation (`docs/self-wallets.txt` excludes ours), plus the five moments with explorer links.

## What is built

- Anchor program: oracle module (create, record touch, resolve, sweep fees), vault module (deposit, withdraw, epochs, allocate, settle, payout, collect payout, risk params), two reviews with findings fixed ([SECURITY.md](SECURITY.md)).
- TypeScript SDK, Jupiter Perps reader, keeper, Next.js app (Protect, Markets, Portfolio, Underwrite, How it works, Risks, Fees, Terms, Status) at https://backstop.hokora.xyz.
- Devnet end-to-end runs: paid and lapsed outcomes, and a payout at the touch with no trader click (signatures in the README). Browser wallet buy, sell, deposit and withdraw pass on the live site.

## Tech stack

Anchor 1.0.1, Solana 3.0.14, Rust, TypeScript, pnpm workspaces, Next.js, three.js, pm-AMM, Pyth pull oracle and Hermes, Jupiter Perps accounts, Metaplex Token Metadata, LiteSVM, OrbitFlare RPC.

## Challenges

- pm-AMM cannot resolve before expiry, so touches are latched and applied at expiry; the vault buys the certain YES from a reserve to pay at the touch.
- pm-AMM's `withdraw_liquidity` returns tokens, not USDC, so the vault exits only through settlement.
- Vault fee sniping and inflation attacks, found in review and fixed.
- RPC limits: our first RPC key ran out in November and the keeper went down for two weeks. This week we moved to OrbitFlare and added fallbacks. **FINAL PASS:** confirm HW02's outcome before keeping this line.

## Limits we state up front

- Devnet only. No real money has moved. No mainnet claim.
- Payout at the touch depends on the vault reserve; when empty, cover pays at expiry.
- The keeper was down Nov 16 to Dec 1; uptime is public on /status only from the fix. **FINAL PASS:** state uptime since fix.
- A stolen keeper key is the largest open risk (bounded by creation guards and allocation caps).
- pm-AMM is unaudited and upgradeable by one key we do not control.
- The 3D hero is not confirmed on a laptop GPU.

## Credits

pm-AMM (MIT), Pyth, Jupiter Perps (read only), Metaplex Token Metadata, and OrbitFlare, whose free hackathon RPC plan the keeper and server routes use.

## What Rohan has to do (three things)

1. Record, upload and paste the two video links (kit: [video-kit/](video-kit/shot-list.md), Dec 6 or 7).
2. Confirm the sponsor track pick (solo, username `rohanbanxal`, so no teammates to add).
3. Press submit on Dec 8 by 12:00 UTC.
