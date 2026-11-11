# Hackathon submission form: draft answers

Hackathon: Solana "Perps and Prediction Markets", https://hackathons.solana.com/hackathons/perps-and-prediction-markets. Deadline Dec 5, 2026. The exact form fields were not available when this was drafted, so the answers are grouped by the usual fields. Copy what the form asks for and drop the rest. Items marked **TO FILL** need a value that does not exist yet.

Every number is from `scripts/stats.ts` (saved in [stats-snapshot.txt](stats-snapshot.txt), run on Nov 11, 2026) or from the wick report. Refresh before submitting. **LATER PASS** marks a value that depends on UP07 or UP09 (trial and traction run) and must not be submitted as is. Rohan's own to-do list is at the bottom.

## Basics

- **Project name:** Backstop
- **Tagline:** Liquidation, covered.
- **Tracks:** Main track, and the "Best use of pm-AMM" bounty.
- **Repository:** https://github.com/codehamster69/backstop
- **Live app:** https://backstop.hokora.xyz (devnet, test funds only)
- **Pitch video (3 min):** **TO FILL** (recording of [pitch-script.md](pitch-script.md))
- **Code walkthrough video (5 min):** **TO FILL** (recording of [walkthrough-script.md](walkthrough-script.md))
- **Network:** Solana devnet (test money), on purpose. Mainnet is the step after the hackathon, only if Backstop wins; do not claim it.
- **Program id (devnet):** `DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`
- **Team:** **TO FILL**

## One-line description

Backstop is liquidation insurance for perp positions: pay a premium, and if the price touches your cover line before expiry, the vault pays you at the touch.

## Short description (about 100 words)

A 20x SOL long was wicked to liquidation on 28 of the last 180 days, and on 13 of them the price was back within an hour. Nothing sells protection against that. Backstop does. A cover is the YES token of a binary prediction market on pm-AMM that pays 1 USDC if a Pyth price touches a barrier near your liquidation price before expiry. Our program creates the market, is its only resolver, and resolves it from a verified Pyth price with no human involved; because a latched touch is certain, the vault pays holders at the touch from a liquid reserve. Underwriters fund the markets through a vault and earn the creator half of swap fees. Paste a wallet, and Backstop reads its Jupiter Perps positions, picks the matching market, and quotes the premium.

## The problem

A leveraged trader can be liquidated by a wick that lasts seconds (wick report on the landing page, from Pyth 1-minute history). Insurance exists for most risks, but there is no way to buy cover on a liquidation. Traders can only use less leverage or set stops that a wick still runs through.

## The solution

A cover is a pm-AMM YES token on a market created and resolved by the Backstop program. The trader buys it with an ordinary pm-AMM swap and approves a Backstop PDA as delegate. When the price crosses the barrier, anyone can post a verified Pyth price update and the program latches the touch. pm-AMM cannot resolve before expiry, so the vault buys the touched YES at 1 USDC from a reserve (the keeper does this with no trader click), then claims the winnings at expiry. If the reserve is empty, the cover pays at expiry, and the YES can be sold on pm-AMM at any time.

## How it uses perps and prediction markets

- **Perps:** the app reads a wallet's Jupiter Perps positions (read only, mainnet) and sizes a cover to its liquidation price and collateral. Pyth prices drive resolution.
- **Prediction markets:** every cover is a pm-AMM market. Backstop creates them through a PDA authority and resolves them from Pyth.

## Bounty: Best use of pm-AMM

See [why-pm-amm.md](why-pm-amm.md). In short: a time-decaying pm-AMM pool quotes a touch cover at any barrier and expiry without a market maker; Backstop adds trustless oracle resolution (a program-derived `market.authority` that only resolves from verified Pyth prices) and routes the creator half of swap fees to a vault of underwriters, and pays at the touch around pm-AMM's no-early-resolution rule. Devnet usage so far, all from our own wallets: 13 markets, 6 swaps, $26.17 of mock-USDC volume, $0.26 of creator fees. There is no outside usage yet, and no mainnet (devnet is the deliberate scope). **LATER PASS:** replace with UP09's devnet numbers.

## What is built

- Anchor program with an oracle module (create, record touch, resolve, sweep fees) and a vault module (deposit, withdraw, epochs, allocate, settle, payout, collect payout, risk params), with two security reviews and their findings fixed ([SECURITY.md](SECURITY.md)).
- TypeScript SDK, Jupiter Perps position reader, keeper service, and a Next.js app (Protect, Markets with a live price chart, Portfolio with history, Underwrite, How it works, Risks, Fees, Terms, Status) with a 3D hero and a scroll film, hosted at https://backstop.hokora.xyz.
- Devnet: end-to-end runs for a paid and a lapsed outcome through the vault, and a payout at the touch with the keeper paying the trader 19.999986 USDC and no trader click (signatures in the README). Browser wallet buy, sell, deposit and withdraw pass on the live site.

## Tech stack

Anchor 1.0.1, Solana 3.0.14, Rust, TypeScript, pnpm workspaces, Next.js, three.js, pm-AMM, Pyth pull oracle and Hermes, Jupiter Perps accounts, Metaplex Token Metadata, LiteSVM for tests.

## Challenges

- pm-AMM cannot resolve before expiry, so touches are latched in a `TouchMarket` and applied at expiry, with a grace period for late proofs. To still pay at the touch, the vault buys the certain YES from a reserve and claims at expiry.
- pm-AMM's `withdraw_liquidity` returns tokens, not USDC, so the vault exits markets only through settlement.
- Fee sniping and inflation attacks on the vault, found in review and fixed.

## Limits we state up front

- Devnet only so far. No real money has moved. There are no outside users yet.
- Payout at the touch depends on the vault reserve; when it is empty cover pays at expiry.
- Devnet is the deliberate scope; mainnet comes after the hackathon.
- The keeper runs always-on on Railway with a public status page.
- The 3D hero and scroll film rendered on a phone but are not confirmed on a laptop GPU.
- A stolen keeper key is the largest open risk (now bounded by creation guards and allocation caps) and a hardware wallet or multisig should be settled before any mainnet launch.
- pm-AMM is unaudited and upgradeable by one key we do not control.

## What is next

A one-click test-money trial and the first outside users (**LATER PASS**, UP07 and UP09), then, after the hackathon and only if Backstop wins, a small capped mainnet launch behind a hardware wallet or multisig admin key. The mainnet step is a plan, not something that exists today.

## What Rohan still has to do

1. Record the two videos with [video-kit/](video-kit/shot-list.md) and paste the links above.
2. Fill the team details.
3. Before submitting, remove every **LATER PASS** line that is still not real.

## Credits

pm-AMM (MIT), Pyth, Jupiter Perps (read only), Metaplex Token Metadata. OrbitFlare is not credited because its RPC was not used.
