# WP12: Submission pack
**Model:** Sonnet 5.5. **Depends on:** WP09. **Parallel with:** WP13.

Read `SPEC.md` sections 1 and 9 and `docs/SECURITY.md`.

## Goal
Everything the judges read or watch, except the recordings themselves.

## Do
1. Root `README.md`: one-paragraph pitch, how it works with a diagram, live links, program addresses, how to run locally, architecture, risks stated honestly, credit to pm-AMM, Pyth and OrbitFlare (only if their RPC was used).
2. `docs/pitch-script.md`: a script for a video of at most 3 minutes. Order: the problem (liquidations with no way to buy protection), live demo of pasting a wallet and buying cover, how resolution works without an admin, underwriters, what is live today with real numbers, what comes next.
3. `docs/walkthrough-script.md`: a script for a code walkthrough of at most 5 minutes: program layout, `create_touch_market` CPI, `record_touch` checks, `resolve`, vault epoch, keeper, tests.
4. `docs/why-pm-amm.md`: one page for the bounty. Why a pm-AMM fits threshold markets on a random-walk price better than an order book, LMSR or parimutuel pool. What Backstop adds to pm-AMM (trustless oracle resolution, creator fees routed to LPs). Real usage numbers pulled from chain by a script `scripts/stats.ts` (markets, trades, volume, fees, unique wallets).
5. `docs/submission-form.md`: draft answers for the hackathon form fields.

## Rules
Every number must come from `scripts/stats.ts` output or a linked source. No projections presented as results. No claims the product does not do today.

## Done when
All five documents exist, `scripts/stats.ts` runs against devnet and mainnet, and both scripts fit their time limits when read aloud at a normal pace (about 150 words per minute).
