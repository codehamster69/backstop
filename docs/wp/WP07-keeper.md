# WP07: Keeper service
**Model:** Sonnet 5.5. **Depends on:** WP05 PR A (vault steps need PR B). **Parallel with:** WP10, WP11.

Read `SPEC.md` sections 2, 4, 5 and 6.

## Goal
A stateless Node service in `services/keeper/` that keeps Backstop markets alive using only `BackstopClient` and Hermes. Each job is a function that can run from a cron every minute. All state is read from chain.

## Jobs
1. `listMarkets`: for each configured asset and expiry schedule, if the ladder for the next expiry is missing, create it. Spot comes from Hermes. Barriers from `barrierLadder`. Seed price from `touchProbability` using realized volatility computed from the last 7 days of hourly Pyth prices (Pyth Benchmarks API), floored at 0.3 and capped at 2.0. Then seed liquidity: with the vault when `LIQUIDITY_SOURCE=vault` (`startEpoch` then `allocate`), otherwise by depositing from the keeper wallet through the pm-AMM SDK.
2. `watchTouches`: for every active untouched market, compare the latest Hermes price with the barrier. On a cross, call `postAndRecordTouch` with that update.
3. `catchUp`: for every untouched market whose window is open or in grace, scan Pyth Benchmarks 1-minute history since the last scan point for a low or high that crosses the barrier. If found, fetch a Hermes update at that timestamp whose price crosses and post it. This covers keeper downtime.
4. `resolveExpired`: call `resolve` on every market that is eligible.
5. `settleAndSweep`: `settle` resolved allocations, `endEpoch` when possible, `sweepFees` when the balance is above 1 USDC.

## Config (env)
`KEEPER_KEYPAIR`, `NEXT_PUBLIC_RPC_URL`, `HERMES_URL`, `ASSETS=SOL`, `PCT_STEPS=0.05,0.10,0.15`, `EXPIRY_SCHEDULE=daily|weekly`, `LIQUIDITY_PER_MARKET_USDC=50`, `LIQUIDITY_SOURCE=wallet|vault`, `DRY_RUN=true|false`.

## Do
- Every job is idempotent and safe to run twice at once.
- Every transaction is simulated first. Failures are logged with the market address and do not stop other markets.
- Provide two entry points: `pnpm keeper tick` (runs all jobs once, for cron) and `pnpm keeper run` (loops every 20 seconds).
- Include a GitHub Actions workflow that runs `tick` every 5 minutes with secrets, disabled by default.

## Done when
- Unit tests with a mocked `BackstopClient` and mocked Hermes cover each job, including the catch-up path and the "already done" path.
- On devnet with `DRY_RUN=false`, one `tick` creates a ladder of daily SOL markets with liquidity, and a later `tick` after expiry resolves them. Paste the transaction signatures in the PR.
