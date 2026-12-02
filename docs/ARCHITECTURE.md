# Backstop architecture

Backstop sells liquidation insurance ("cover") to perp traders. A cover is the YES token of a binary
pm-AMM market that pays 1 USDC per token if a Pyth price touches a barrier before expiry. Our program
creates those markets, is their only resolver, and resolves them from Pyth with no human in the loop.
Underwriters fund the markets through a vault and earn the creator half of swap fees.

The binding interface contract is `docs/SPEC.md`. This file explains how the pieces fit; if the two
disagree, SPEC wins and this file is stale.

## Modules

| Module | Responsibility |
|---|---|
| `programs/backstop` oracle module | `Config` + `MarketAuthority` PDAs; creates pm-AMM markets via CPI (`create_touch_market`), latches touches from Pyth `PriceUpdateV2` (`record_touch`), resolves at expiry (`resolve`), sweeps creator fees (`sweep_fees`) |
| `programs/backstop` vault module | Share-based USDC vault (`Vault`, `VaultAuthority`, `share_mint`); epochs Open/Live; `allocate` deposits pm-AMM liquidity, `settle` claims residuals + winnings; payout at the touch (`payout`, `collect_payout`) and risk limits (`RiskState`) |
| `@backstop/core` | Pure math and shared types: touch probability, seed price, barrier ladder, market selection for a position, cover sizing, market names |
| `@backstop/sdk` | `BackstopClient`: reads (config, markets joined with pool state, vault), trader actions (quote/buy/sell/claim), underwriter and keeper instructions. Only place raw units exist off chain |
| `@backstop/positions` | Read-only Jupiter Perps decoder for any mainnet wallet, returns `PerpPosition[]` |
| `services/keeper` | Stateless cron jobs: list markets, watch touches, catch up from history, resolve, settle and sweep |
| `apps/web` | Next.js UI; one data interface (`lib/data.ts`) with a mock and a chain implementation |
| `tests/`, `scripts/` | LiteSVM/bankrun integration tests with vendored pm-AMM, Pyth and Metaplex binaries; devnet deploy and e2e |

Dependency direction: `core` <- `sdk` <- `keeper`, `web`; `positions` <- `web`. `core` has no chain deps.

## On-chain accounts (all PDAs of `backstop`)
- `["config"]` admin, keeper, collateral mint, fee destination (= vault USDC account), grace secs, nonce.
- `["authority"]` system-owned signer: pays rent for, and is `market.authority` of, every Backstop market. Its USDC ATA collects the creator fee.
- `["touch", pm_market]` per-market barrier, feed, direction, window, touched/resolved flags and proof price/time.
- `["vault"]`, `["vault_authority"]`, `["share_mint"]`, `["alloc", pm_market]` for underwriters.
- `["risk"]` vault risk limits (reserve, per-allocation cap, deposit cap, payout fee) and `payouts_outstanding`; `["payout_authority"]` system-owned delegate/owner of bought YES; `["payout", pm_market]` YES the vault bought per market (UP01).

## Main flows

### 1. Market listing (keeper)
1. Keeper reads spot from Hermes and 7-day hourly history from Pyth Benchmarks; realized vol clamped to 0.3..2.0.
2. `barrierLadder` picks Down and Up barriers (default ±5/10/15%); `touchProbability` -> `seedPriceBps` sets the opening YES price.
3. `create_touch_market` (keeper signer): funds `MarketAuthority` with lamports, CPIs `pm_amm::initialize_market` signed by the PDA, writes `TouchMarket`.
4. Liquidity: `LIQUIDITY_SOURCE=wallet` deposits from the keeper wallet; `vault` runs `start_epoch` + `allocate`.

### 2. Buying cover (trader)
1. Web gets positions: connected wallet or pasted address via `@backstop/positions`, or manual entry.
2. `selectCoverMarket`: longs use Down markets (lowest barrier >= liq price), shorts use Up markets (highest barrier <= liq price); prefer latest expiry.
3. `coverTokens` = collateral x coverage %; `quoteCover` binary-searches pm-AMM pool math for the USDC in.
4. `buyCover` is a plain pm-AMM `swap` UsdcToYes. Backstop's program is not in the trade path.
5. After a touch the trader is paid at the touch: `payout` sells their YES to the vault at 1 USDC (by their signature, or by the keeper through the YES delegation to `PayoutAuthority` set at purchase). If the vault reserve is empty they can sell on the pool or wait for expiry and `claim_winnings`.

### 3. Touch, resolution, settlement
1. `record_touch` is permissionless: anyone posts a Pyth `PriceUpdateV2` (owner = receiver, Full verification, matching feed, publish time inside window, price crosses barrier). It latches `touched`.
2. pm-AMM can't resolve before `end_ts`, so `resolve` (permissionless) runs at `end_ts` if touched, else at `end_ts + grace_secs` (default 600s) to allow late proofs. YES if touched, NO otherwise.
3. Keeper `catchUp` scans Benchmarks 1-minute history so a touch during keeper downtime is still proven.
4. Vault `settle` claims LP residuals and winnings; `collect_payout` claims the YES bought by `payout` (separate token accounts, so the two never interfere); `end_epoch` reopens deposits; `sweep_fees` moves creator fees into the vault, raising share price.

## External services
- **pm-AMM** (`GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, devnet + mainnet): the markets, pool, swaps, LP. Unaudited and upgradeable by one key; not ours.
- **Pyth**: pull oracle receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, Hermes for live and historical updates, Benchmarks for history.
- **Metaplex Token Metadata**: pm-AMM creates metadata for both outcome mints during `initialize_market`.
- **Jupiter Perps** (mainnet, read only): source of trader positions.
- **RPC**: devnet for Backstop markets, mainnet for positions (OrbitFlare free RPC is a hackathon sponsor).

## Key decisions and why
- **Build on pm-AMM, not our own AMM**: enters the pm-AMM bounty and reuses an existing pool and LP model; our value is trustless resolution, which pm-AMM lacks.
- **Program PDA as `market.authority`**: only the program can resolve, so resolution is trustless, and the creator fee lands in a PDA we can route to underwriters.
- **Latch touch, resolve at expiry**: forced by pm-AMM having no early resolution; grace period covers late proofs.
- **Raw Pyth price, not confidence band; wicks count**: matches how liquidations actually trigger.
- **Vault routes creator fee to LPs**: pm-AMM gives LPs no fees and they bear adverse selection on touch markets; vault size stays small on purpose.
- **Vault inflation guard**: first deposit >= 10 USDC and 1 USDC of shares locked forever.
- **Pay at the touch from a vault reserve**: pm-AMM cannot resolve early, but a latched touch makes YES worth exactly 1 USDC at expiry, so the vault can buy it at 1 USDC with no price risk. The share price counts bought YES at 1 USDC until collected, so payouts never move it; `allocate` must leave `reserve_bps` (30%) of vault value liquid for them.
- **New state in new PDAs**: UP01 added `RiskState` and `PayoutLedger` instead of growing `Config`/`Vault`, so the devnet program upgrades in place with no migration (`tests/upgrade.test.ts` runs over dumped devnet accounts).
- **Creation guards**: `create_touch_market` takes a fresh Pyth price and refuses a barrier already crossed or an `end_ts` over 30 days out.
- **Stateless keeper**: all state on chain, every job idempotent, so cron restarts and double runs are safe.

## Cut order if short on time
Mainnet launch, then the vault (keeper funds from its wallet, Underwrite page hidden), then BTC/ETH (SOL only).

## Hosted keeper (UP04)
- Runs as one Railway service built from `services/keeper/Dockerfile` (root `railway.json`): `node services/keeper/dist/cli.js run`, a 20 s loop, restart always. Secrets (`KEEPER_KEYPAIR`, `HERMES_API_KEY`, RPC URL) live only in Railway variables.
- `GET /health` on `$PORT` (also proxied by the web app at `/api/keeper`, shown on `/status`): last tick, failed-tick streak, last error, last touch and resolution, wallet SOL and USDC, version. `status` is `degraded` (HTTP 503) when SOL < 0.3, three ticks in a row had a failed job, or no tick finished for 5 minutes; the keeper also logs `ALERT` at error level.
- Failover (HW02): `RPC_URLS` is an ordered list (OrbitFlare, then public devnet); a 429, 5xx, network error or timeout moves the request to the next URL, and the primary is retried after `RPC_PRIMARY_RETRY_SECS`. Prices: keyed Hermes first (only when `HERMES_API_KEY` is set), then Pyth's sponsored `PriceUpdateV2` accounts read on chain (push oracle PDA, shard 0), which the program accepts as `price_update` directly, so nothing is posted. On devnet only SOL/USD is fresh; BTC/ETH pause (logged as skipped, not failed) until a Hermes key works. 401/403 and stale feeds are "unavailable": jobs skip with a warning instead of failing the tick. `catchUp` needs the keyed history API.
- Uptime (HW02): `/health` adds `uptime` (ticks, failed ticks, longest gap since `UPTIME_SINCE`, default Dec 1 2026 13:30 UTC, persisted to `UPTIME_FILE` on a Railway volume), `runway` (SOL burn per day from wallet readings) and `sources` (RPC and price source in use).
- Web fallbacks (HW02): `/api/prices` falls back to the on-chain feed (SOL) and Coinbase (display only), `/api/chart` to Coinbase candles with the caption saying so; `PROOF_RPC_URL` may be a comma list, public devnet is always last.
- Buyable lines (HW02): pm-AMM's swap rejects every buy with `InsufficientVault` when `vault < max(supply + reserve + unclaimed excess)`. Lines seeded at a low YES price drift a few tenths of a USDC short after hours of decay (Dec 3 2026 lines at 2 to 4%). `keepBuyable` simulates a 5-token buy on each live line every 10 minutes and transfers 0.5 USDC at a time from the keeper wallet into the pool's vault until a buy passes; `MIN_SEED_PRICE_BPS` (default 500) stops listing rungs that far out, so keep `PCT_STEPS` near 0.06 for daily lines.
- Restart safety: scan points are memory only. A fresh process, and a forced rescan every 10 minutes, re-read Pyth 1-minute history from each unresolved market's start, so a touch missed while down is still posted. `record_touch` is idempotent (chain checked before sending).
- Schedule: `EXPIRY_SCHEDULE=daily` keeps `DAILY_AHEAD` 08:00Z expiries listed; `WEEKLY_PCT_STEPS` adds a Friday set. Lines per asset: `PCT_STEPS` / `PCT_STEPS_<ASSET>`.
- Vault cycle (daily markets, `LIQUIDITY_SOURCE=vault`): funding is just-in-time. Only the earliest unresolved expiry is allocated, and only after every earlier allocation settled, so at each 08:00Z roll: resolve, settle, sweep fees, `end_epoch`, then `start_epoch` and allocate the next day. Weekly lines are funded from the keeper wallet so they never hold the epoch open. Size per line with `LIQUIDITY_BY_PCT`.
- Payout at the touch (UP03): `tick` order is listMarkets, watchTouches, catchUp, `payoutTouched`, resolveExpired, `collectPayouts`, settleAndSweep. `payoutTouched` reads every YES token account of a touched market (`getProgramAccounts` on the token program, mint filter), keeps those delegated to `PayoutAuthority`, and pays largest first until the vault reserve (liquid vault USDC) is empty; a re-run finds nothing because paid YES has moved to the vault. `collectPayouts` calls `collect_payout` for each unfinished `PayoutLedger` of a resolved market. Market creation posts a fresh Hermes update with `create_touch_market` in the same batch (the program wants a posted price <= 120 s old, barrier outside price +/- confidence). Allocation amounts are clamped to `max_allocation_bps` and `reserve_bps` of vault value before sending.
- SDK additions: `buyCover(quote, bps, { autoPayout })` approves `PayoutAuthority` on the wallet's YES (existing balance plus the buy) in the same transaction; `payout`, `collectPayout`, `fetchPayoutStatus`, `fetchPaidCovers` (reads `PaidOut` events from the wallet's YES account history). Web: `NEXT_PUBLIC_INSTANT_PAYOUT=1` shows the auto-payout option and the "paid at the touch" wording; Portfolio shows "Paid at touch" rows and a "Get paid now" button.
