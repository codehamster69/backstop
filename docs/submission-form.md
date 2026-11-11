# Hackathon submission form: draft answers

Hackathon: Solana "Perps and Prediction Markets", https://hackathons.solana.com/hackathons/perps-and-prediction-markets. Deadline Dec 5, 2026. The exact form fields were not available when this was drafted, so the answers are grouped by the usual fields. Copy what the form asks for and drop the rest. Items marked **TO FILL** need a value that does not exist yet.

Every number is from `scripts/stats.ts` (saved in [stats-snapshot.txt](stats-snapshot.txt), run on Nov 11, 2026). Refresh before submitting.

## Basics

- **Project name:** Backstop
- **Tagline:** Liquidation, covered.
- **Tracks:** Main track, and the "Best use of pm-AMM" bounty.
- **Repository:** https://github.com/codehamster69/backstop
- **Live app:** **TO FILL** (placeholder until the Vercel deploy is done; the app is not hosted yet)
- **Pitch video (3 min):** **TO FILL** (recording of [pitch-script.md](pitch-script.md))
- **Code walkthrough video (5 min):** **TO FILL** (recording of [walkthrough-script.md](walkthrough-script.md))
- **Network:** Solana devnet. Not deployed on mainnet.
- **Program id (devnet):** `DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`
- **Team:** **TO FILL**

## One-line description

Backstop is liquidation insurance for perp positions: pay a premium, and if the price touches your cover line before expiry, your cover pays.

## Short description (about 100 words)

Perp traders lose whole positions to brief price wicks, and nothing sells protection against that. Backstop does. A cover is the YES token of a binary prediction market on pm-AMM that pays 1 USDC if a Pyth price touches a barrier near your liquidation price before expiry. Our program creates the market, is its only resolver, and resolves it from a verified Pyth price with no human involved. Underwriters fund the markets through a vault and earn the creator half of swap fees. Paste a wallet, and Backstop reads its Jupiter Perps positions, picks the matching market, and quotes the premium.

## The problem

A leveraged trader can be liquidated by a wick that lasts seconds. Insurance exists for most risks, but there is no way to buy cover on a liquidation. Traders can only use less leverage or set stops that a wick still runs through.

## The solution

A cover is a pm-AMM YES token on a market created and resolved by the Backstop program. The trader buys it with an ordinary pm-AMM swap. When the price crosses the barrier, anyone can post a verified Pyth price update, and the program latches the touch. At expiry, anyone can resolve, and a touched market pays 1 USDC per token. Cover pays at expiry, not at the touch. After a touch the cover trades near 1 USDC, so it can be sold early.

## How it uses perps and prediction markets

- **Perps:** the app reads a wallet's Jupiter Perps positions (read only, mainnet) and sizes a cover to its liquidation price and collateral. Pyth prices drive resolution.
- **Prediction markets:** every cover is a pm-AMM market. Backstop creates them through a PDA authority and resolves them from Pyth.

## Bounty: Best use of pm-AMM

See [why-pm-amm.md](why-pm-amm.md). In short: a time-decaying pm-AMM pool quotes a touch cover at any barrier and expiry without a market maker; Backstop adds trustless oracle resolution (a program-derived `market.authority` that only resolves from verified Pyth prices) and routes the creator half of swap fees to a vault of underwriters. Devnet usage so far, all from our own wallets: 13 markets, 6 swaps, $26.17 of mock-USDC volume, $0.26 of creator fees. There is no mainnet usage.

## What is built

- Anchor program with an oracle module (create, record touch, resolve, sweep fees) and a vault module (deposit, withdraw, epochs, allocate, settle), with a security review and 5 fixed findings ([SECURITY.md](SECURITY.md)).
- TypeScript SDK, Jupiter Perps position reader, keeper service, and a Next.js app (Protect, Markets, Portfolio, Underwrite, How it works) with a 3D hero and a scroll film.
- Devnet deployment and an end-to-end script that ran a paid and a lapsed outcome on chain, including the vault.

## Tech stack

Anchor 1.0.1, Solana 3.0.14, Rust, TypeScript, pnpm workspaces, Next.js, three.js, pm-AMM, Pyth pull oracle and Hermes, Jupiter Perps accounts, Metaplex Token Metadata, LiteSVM for tests.

## Challenges

- pm-AMM cannot resolve before expiry, so touches are latched in a `TouchMarket` and applied at expiry, with a grace period for late proofs.
- pm-AMM's `withdraw_liquidity` returns tokens, not USDC, so the vault exits markets only through settlement.
- Fee sniping and inflation attacks on the vault, found in review and fixed.

## Limits we state up front

- Devnet only. No real money has moved. There are no outside users yet.
- Browser wallet signing is untested on devnet; the flows were run through the SDK with a script.
- The 3D hero and scroll film have not been checked on a real GPU or a phone.
- A stolen keeper key is the largest open risk and should be addressed before any mainnet launch.
- pm-AMM is unaudited and upgradeable by one key we do not control.

## What is next

A hosted app, real-wallet testing, a hardware wallet or multisig for the admin key, the security follow-ups in SECURITY.md, and a small, capped mainnet launch if the owner approves it. This is a plan, not something that exists today.

## Credits

pm-AMM (MIT), Pyth, Jupiter Perps (read only), Metaplex Token Metadata. OrbitFlare is not credited because its RPC was not used.
