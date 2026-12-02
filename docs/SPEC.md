# Backstop: shared technical spec

Every build thread reads this file first, then its own work package in `wp/`. This file is the contract between packages. Do not change an interface defined here on your own. If an interface cannot work as written, stop and report why, with the smallest change that fixes it.

## 1. What Backstop is

Liquidation insurance for perp traders on Solana. A trader with a leveraged position buys "cover" that pays 1 USDC per token if the oracle price touches a barrier near their liquidation price before expiry.

Each cover is a YES token in a binary prediction market on the existing **pm-AMM** program (not ours). Our program creates those markets, is their only resolver, and resolves them from **Pyth** prices with no human involved. Liquidity providers ("underwriters") fund the markets through a vault and earn swap fees.

Hackathon: Solana "Perps and Prediction Markets", deadline Dec 5, 2026. We enter the main track and the "Best use of pm-AMM" bounty.

## 2. External facts (verified from source on Nov 10, 2026)

### pm-AMM
- Repo: https://github.com/sparkfun-labs/pm-amm (MIT). Docs: `doc/api-reference.md`, `llms.txt`, `packages/sdk/llms.txt`. Read these before touching pm-AMM.
- Program ID, devnet and mainnet: `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`. Built with Anchor 1.0.1, Solana 3.0.14.
- SDK: npm `@pm-amm/sdk` 0.2.0. Before relying on it, check that its `PROTOCOL_DAO` constant is `4qXyczAr5DuBVaHUwmZT5Xt6hgQ6RwqBYcFGtrv8QEph`. If not, build the SDK from the repo's `packages/sdk`.
- Devnet collateral is a mock USDC with a faucet (see the repo's `DEVNET.md`). Mainnet collateral is real USDC `EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v`.
- `initialize_market(market_id: u64, end_ts: i64, name: String, initial_price_bps: u16)`. The `authority` signer pays rent for all created accounts and becomes `market.authority`. `end_ts` must be more than 300 seconds ahead. `name` is 1 to 64 bytes. `initial_price_bps` is 0 or 100..=9900. It also creates Metaplex metadata for both mints. The market starts with zero liquidity.
- `resolve_market(winning_side)`: signer must equal `market.authority`, and it fails before `end_ts`. There is no early resolution.
- `deposit_liquidity(amount)`: signer owns `user_collateral`, pays for the `lp_position` PDA (`init_if_needed`).
- `withdraw_liquidity` returns YES and NO tokens, not USDC, and is rejected after resolution. After resolution an LP calls `claim_lp_residuals` then `claim_winnings(amount)`.
- `swap(direction, amount_in, min_output)`: 2% fee on the USDC leg. Half goes to the protocol DAO's USDC ATA. Half goes to `creator_usdc`, the USDC ATA of `market.authority`. The SDK already derives that ATA with `allowOwnerOffCurve = true`, so a PDA authority works.
- LP economics: fees do not go to LPs. LPs carry adverse selection loss. This is why we route the creator fee to the underwriter vault.

### Pyth
- Use the pull oracle. Receiver program: `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` (same on devnet and mainnet). Price accounts are `PriceUpdateV2`.
- Hermes: `https://hermes.pyth.network`. Historical updates are available by timestamp, so a touch can be proven after the fact.
- Feed IDs (verify against https://pyth.network/developers/price-feed-ids before use):
  - SOL/USD `0xef0d8b6fda2ceba41da15d4095d1da392a0d2f8ed0c6c7bc0f4cfac8c280b56d`
  - BTC/USD `0xe62df6c8b4a85fe1a67db44dc12de5db330f7ac66b72dc658afedf0f4a415b43`
  - ETH/USD `0xff61491a931112ddf1bd8147cd1b641375f79f5825126d665480874634fd0ace`

## 3. Repository layout

One pnpm monorepo, Anchor 1.0.1, Solana 3.0.14, Node 20+, TypeScript strict.

```
programs/backstop/        Anchor program (modules: oracle, vault)
packages/core/            @backstop/core: pure math and shared types, no chain deps
packages/sdk/             @backstop/sdk: TS client for the backstop program
packages/positions/       @backstop/positions: reads perp positions
services/keeper/          market creation, touch recording, resolution
apps/web/                 Next.js app
tests/                    program integration tests
scripts/                  deploy and e2e scripts
docs/                     copy of this spec and the work packages
```

Rules for every thread:
- Work on a branch named `wp/<id>-<slug>`, open a PR to `main`, keep the PR inside your package's directories. If you must touch another package's files, say so in the PR description.
- Never commit a keypair, seed phrase, or `.env` file. Config comes from environment variables listed in `.env.example`.
- `pnpm install && pnpm -r build && pnpm -r test` must pass on your branch.
- Devnet only unless your work package says otherwise.

## 4. On-chain program `backstop`

One Anchor program with two modules. Amounts are raw 6-decimal USDC units. Prices are `i64` scaled by 1e8 ("e8").

### 4.1 Oracle module

PDAs:
- `Config`, seeds `["config"]`: `admin: Pubkey`, `keeper: Pubkey`, `collateral_mint: Pubkey`, `fee_destination: Pubkey` (a USDC token account), `grace_secs: i64` (default 600), `next_market_nonce: u64`, `bump`.
- `MarketAuthority`, seeds `["authority"]`: no data, owned by the system program. It signs every pm-AMM CPI for market creation and resolution, pays their rent, and is `market.authority` of every Backstop market. Its USDC ATA receives the creator fee.
- `TouchMarket`, seeds `["touch", pm_market]`:
  ```
  pm_market: Pubkey        // the pm-AMM Market account
  feed_id: [u8; 32]        // Pyth feed
  direction: u8            // 0 = Down (touch if price <= barrier), 1 = Up (price >= barrier)
  barrier_e8: i64
  start_ts: i64            // copied from clock at creation
  end_ts: i64
  touched: bool
  touched_price_e8: i64
  touched_publish_time: i64
  resolved: bool
  bump: u8
  ```

Instructions:
1. `initialize(keeper, fee_destination, grace_secs)`: admin only, once. Creates `Config` and the authority's USDC ATA.
2. `set_config(keeper, fee_destination, grace_secs)`: admin only.
3. `create_touch_market(market_id: u64, feed_id: [u8;32], direction: u8, barrier_e8: i64, end_ts: i64, initial_price_bps: u16, name: String)`: signer must be `config.keeper`. Takes a Pyth `PriceUpdateV2` as its last account (`price_update`) and applies the `record_touch` owner, verification and feed checks to it, plus: publish time at most 120 s before now, the price does not already satisfy the barrier for the direction, the edge of the confidence band (`price - conf` for Down, `price + conf` for Up) does not satisfy it either (`BarrierWithinConfidence`, UP02), and `end_ts <= now + 30 days` (UP01). Transfers enough lamports from the signer to `MarketAuthority` to cover rent and Metaplex fees, then CPIs `pm_amm::initialize_market` signed by `MarketAuthority`, then creates `TouchMarket`. Emits `TouchMarketCreated`.
4. `record_touch()`: permissionless. Accounts: `touch_market` (mut), `price_update` (a `PriceUpdateV2` owned by the Pyth receiver). Requires all of: account owner is the Pyth receiver program, verification level is Full, `feed_id` matches, `start_ts <= publish_time <= end_ts`, market not already touched, price normalized to e8 satisfies the barrier for the direction. Uses the raw price, not the confidence band. Sets `touched` and stores price and time. Emits `Touched`.
5. `resolve()`: permissionless. Allowed when `now >= end_ts` and (`touched` or `now >= end_ts + grace_secs`). CPIs `pm_amm::resolve_market` with YES if touched, otherwise NO. Sets `resolved`. Emits `Resolved`.
6. `sweep_fees()`: permissionless. Moves the whole balance of the authority's USDC ATA to `config.fee_destination`.

Semantics: YES pays 1 USDC if the price touched the barrier at any Pyth publish time inside the window. The grace period after `end_ts` lets anyone post a late proof of a touch that happened inside the window before a NO resolution.

### 4.2 Vault module

PDAs:
- `Vault`, seeds `["vault"]`: `state: u8` (0 Open, 1 Live), `epoch: u64`, `active_allocations: u16`, `share_mint: Pubkey`, `usdc_account: Pubkey`, `bump`.
- `VaultAuthority`, seeds `["vault_authority"]`: no data, system owned. Owns the vault's USDC account and LP positions, and signs pm-AMM LP CPIs.
- `share_mint`, seeds `["share_mint"]`: 6 decimals, mint authority is `VaultAuthority`.
- `Allocation`, seeds `["alloc", pm_market]`: `pm_market`, `amount: u64`, `settled: bool`, `bump`.

Instructions:
1. `init_vault()`: admin only.
2. `deposit(amount)`: only when Open. Shares minted = `amount * share_supply / vault_value`, or `amount` when supply is zero, where `vault_value = vault_usdc_balance + risk.payouts_outstanding` (UP01). Refused when `risk.deposit_cap > 0` and `vault_value + amount > deposit_cap`. First deposit must be at least 10 USDC and permanently locks 1 USDC of shares to block share inflation attacks.
3. `withdraw(shares)`: only when Open. Pays `shares * vault_value / share_supply`, only out of liquid USDC (named error when the vault USDC is short).
4. `start_epoch()`: keeper only. Open to Live.
5. `allocate(amount)`: keeper only, Live only. Requires a `TouchMarket` for the pm-AMM market that is not resolved. The first `allocate` of an epoch records the epoch's vault value (`vault_usdc + payouts_outstanding`); each allocation is at most `max_allocation_bps` of it and must leave at least `reserve_bps` of it as liquid USDC (UP01). CPIs `pm_amm::deposit_liquidity` signed by `VaultAuthority`. Creates the vault's YES and NO token accounts for that market if missing. Creates `Allocation`, increments `active_allocations`.
6. `settle()`: permissionless. Requires the pm-AMM market resolved and the allocation not settled. CPIs `claim_lp_residuals`, then `claim_winnings` for the vault's whole balance of the winning token. Marks settled, decrements `active_allocations`.
7. `end_epoch()`: permissionless. Requires Live and `active_allocations == 0`. Live to Open, `epoch += 1`. Outstanding payouts never block it (they are in the share price at 1 USDC).

### 4.2a Payout at the touch and vault risk limits (UP01)

Once a touch is latched, a YES token is certain to pay 1 USDC at expiry (Backstop is the only resolver and `touched` is never unset). The vault buys touched YES at 1 USDC from its liquid USDC, so cover pays at the touch, and claims the 1 USDC from pm-AMM after resolution.

PDAs (new; the `Config`, `Vault`, `TouchMarket` and `Allocation` layouts are unchanged, so devnet upgrades in place):
- `RiskState`, seeds `["risk"]`: `reserve_bps: u16` (default 3000), `max_allocation_bps: u16` (default 2000), `payout_fee_bps: u16` (default 0, max 100), `deposit_cap: u64` (raw USDC, 0 = none), `payouts_outstanding: u64` (raw YES bought and not yet collected, valued at 1 USDC), lifetime `total_payouts`, `total_collected`, `total_payout_fees`, the allocation-cap snapshot `value_epoch`, `epoch_value`, `snapshot_set`, `bump`, 64 reserved bytes.
- `PayoutAuthority`, seeds `["payout_authority"]`: no data, system owned. Delegate on traders' YES accounts; owns the YES the vault buys (its ATA per YES mint).
- `PayoutLedger`, seeds `["payout", pm_market]`: `pm_market`, `yes_bought`, `usdc_paid`, `fees`, `collected`, `bump`.

Instructions:
1. `set_risk_params(reserve_bps, max_allocation_bps, deposit_cap, payout_fee_bps)`: admin only. Creates `RiskState` on first call. Must run once after the upgrade; `deposit`, `withdraw`, `allocate` and `payout` take `risk` as their last account.
2. `payout(amount)`: permissionless. Requires `touched`, the market not resolved (neither `TouchMarket` nor pm-AMM). Moves `amount` YES from the holder's account to the `PayoutAuthority` YES ATA and `amount - amount * payout_fee_bps / 10000` USDC from the vault to the USDC ATA of the YES account's owner (created if missing, caller pays). Authorized by the holder's signature, or by an SPL delegation of the YES account to `PayoutAuthority` covering `amount`, in which case anyone (the keeper) can call it. The USDC never goes to the caller. Fails whole with `ReserveEmpty` when the vault's liquid USDC is short. Adds `amount` to the market's ledger and to `payouts_outstanding`.
3. `collect_payout()`: permissionless. After pm-AMM resolves the market YES, CPIs `claim_winnings` signed by `PayoutAuthority`, moves the USDC into the vault, marks the ledger collected and subtracts it from `payouts_outstanding`. Independent of `settle`; a market with payouts and no allocation is collectable.
4. `abandon_payout()`: admin only. Writes an uncollected ledger off `payouts_outstanding` when its market cannot resolve YES; refused on a YES resolution and before `end_ts + 7 days`.

Share price: deposits and withdrawals value the vault at `vault_usdc + payouts_outstanding`, so a payout (fee 0) and its collection leave the share price unchanged; a payout fee raises it. If the reserve is empty, cover pays at expiry as before.

`config.fee_destination` is set to the vault's USDC account, so swept creator fees raise the share price.

### 4.2b Keep me covered: auto-renewing cover plans (HW04)

A trader sets a plan once and the program buys that day's cover every day, inside limits the trader signed. New PDAs and instructions only (module `plan`); no existing layout changes, so devnet upgrades in place.

PDAs:
- `CoverPlan`, seeds `["plan", owner, feed_id, [direction]]`: `owner`, `feed_id: [u8; 32]`, `direction: u8` (the cover side: 0 Down for a long, 1 Up for a short), `distance_bps: u16` (target barrier distance from spot), `distance_tol_bps: u16` (accepted band around it), `cover_usdc: u64` (raw YES per renewal = payout size), `max_premium_usdc: u64` (raw USDC per renewal), `max_price_bps: u16` (cap on the all-in USDC paid per YES, fees included), `end_ts: i64`, `active: bool`, `last_market: Pubkey`, `last_end_ts: i64` (expiry of the last renewal), `renewals: u32`, `total_premium: u64`, `total_cover: u64`, `created_ts: i64`, `bump`, 64 reserved bytes. One plan per (owner, asset, side). A closed plan keeps its account (history and replay protection); reopening reuses it.
- `PlanAuthority`, seeds `["plan_authority"]`: no data, system owned. The SPL delegate on owners' USDC ATAs. It only signs a transfer from `plan.owner`'s USDC ATA to that plan's USDC ATA inside `renew_cover`.
- Plan token accounts: the plan PDA owns an ATA for USDC (transit, created by `open_plan`), and one per YES mint it buys (created by `renew_cover`, caller pays). The NO ATA pm-AMM needs for the swap is created and closed inside `renew_cover`.

Funding: an SPL `approve` of the owner's USDC ATA to `PlanAuthority`. The app sets it to the sum over the owner's active plans of `max_premium_usdc * renewals left`, in the same transaction as `open_plan`/`update_plan`, and revokes it with the last `close_plan`. Revoking it stops every renewal at once.

Where the YES sits: in the plan's YES ATA, not the owner's. The owner's ATA for a market that does not exist yet cannot be pre-approved to `PayoutAuthority`, so a no-click payout needs a holder the program can sign for. `payout_plan` pays it at the touch straight to the owner's USDC ATA.

Instructions:
1. `open_plan(feed_id, direction, distance_bps, distance_tol_bps, cover_usdc, max_premium_usdc, max_price_bps, end_ts)`: owner signs and pays rent. Creates the plan (or reopens an inactive one, keeping `last_end_ts` and totals) and the plan USDC ATA. Limits: `direction` 0 or 1; `1 <= distance_bps <= 5000`; `distance_tol_bps <= distance_bps`; `cover_usdc >= 1 USDC`; `0 < max_premium_usdc < cover_usdc`; `100 <= max_price_bps <= 9900`; `now < end_ts <= now + 30 days`. Refused on an active plan (`PlanAlreadyActive`).
2. `update_plan(distance_bps, distance_tol_bps, cover_usdc, max_premium_usdc, max_price_bps, end_ts)`: owner. Same limits; sets `active = true`.
3. `close_plan()`: owner. `active = false`. The app revokes the delegation when no plan stays active.
4. `renew_cover(amount_in)`: permissionless (the keeper calls it right after the daily markets are listed). All of:
   - plan active; the market has a `TouchMarket` (Backstop-created) with the plan's feed and direction, not touched, not resolved;
   - market `end_ts` is a daily grid slot (`end_ts % 86400 == 28800`, 08:00 UTC), the next one (`now < end_ts <= now + 86400`), after the last renewal (`end_ts > plan.last_end_ts`, so one renewal per expiry), and `end_ts <= plan.end_ts`;
   - a Full Pyth `PriceUpdateV2` for the plan's feed, at most 120 s old, with the barrier not crossed, and the barrier's distance from that price within `distance_bps +/- distance_tol_bps` (Down: `(price - barrier) / price`, Up: `(barrier - price) / price`);
   - `0 < amount_in <= max_premium_usdc`, the owner's USDC ATA delegated to `PlanAuthority` for at least `amount_in`.
   Moves `amount_in` USDC owner ATA -> plan USDC ATA (signed by `PlanAuthority`), CPIs pm-AMM `swap(UsdcToYes, amount_in, min_output = ceil(amount_in * 10000 / max_price_bps))` signed by the plan PDA into the plan's YES ATA, then checks the YES received: `received * max_price_bps >= amount_in * 10000` (price cap), `received <= cover_usdc * 1.02`, and `received >= cover_usdc * 0.98` unless `amount_in == max_premium_usdc` (a caller cannot under- or over-size the cover; when the budget cannot buy the full size, the renewal spends exactly the budget). Records `last_market`, `last_end_ts`, totals.
5. `payout_plan(amount)`: permissionless. Same rules as `payout` (touched, unresolved, vault liquid USDC, fee, ledger and `payouts_outstanding`), with the plan's YES ATA as the holder account (the plan PDA signs) and the USDC going to the plan owner's USDC ATA (created if missing, caller pays).
6. `release_cover()`: owner signs. Moves all of the plan's YES of one market to the owner's YES ATA (created if missing), so the owner can sell, claim at expiry or use `payout` themselves (for example after the vault reserve ran short).

Events: `PlanOpened`, `PlanUpdated`, `PlanClosed`, `CoverRenewed`, `PlanPaidOut`, `CoverReleased`. Errors are listed in the program README.

Threats this design accepts on purpose (docs/SECURITY.md, HW04): a permissionless caller may renew before the keeper with a different market inside the owner's band and caps, or sandwich the renewal up to `max_price_bps` (the app sets it to the quote plus 25%, so the owner's limits bound the cost and the size); a renewal costs the caller about 0.002 SOL of YES ATA rent; the plan's YES of a market resolved NO stays in a worthless account.

### 4.3 Errors and events
Use named Anchor errors for every `require!`. Emit an event for every state change. Names are free but must be listed in the program README.

## 5. `@backstop/core` (pure TypeScript)

```ts
export type Asset = "SOL" | "BTC" | "ETH";
export type Direction = "down" | "up";

export interface PerpPosition {
  venue: "jupiter" | "manual";
  asset: Asset;
  side: "long" | "short";
  sizeUsd: number;        // notional
  collateralUsd: number;
  entryPrice: number;
  liqPrice: number;
  leverage: number;
}

export interface TouchMarketView {
  address: string;        // TouchMarket PDA
  pmMarket: string;
  asset: Asset;
  direction: Direction;
  barrier: number;        // USD
  startTs: number;
  endTs: number;
  touched: boolean;
  resolved: boolean;
  yesPrice: number;       // 0..1 from the pm-AMM pool
  liquidityUsd: number;
}

export interface CoverQuote {
  market: TouchMarketView;
  tokens: number;         // YES tokens bought = USDC paid out on a touch
  premiumUsd: number;     // total USDC in, fee included
  avgPrice: number;
  priceImpact: number;
}

// Probability that a driftless lognormal price touches barrier within `days`.
// p = 2 * Phi( -|ln(barrier/spot)| / (sigmaAnnual * sqrt(days/365)) )
export function touchProbability(spot: number, barrier: number, sigmaAnnual: number, days: number): number;
export function seedPriceBps(p: number): number;   // clamp(round(p*1e4), 100, 9900)

// Barriers the keeper lists for one asset and expiry.
export function barrierLadder(spot: number, pctSteps: number[], tick: number): { direction: Direction; barrier: number }[];

// Long positions use Down markets, shorts use Up markets.
// Pick the market whose barrier is at or before the liquidation price on the path
// from spot (Down: lowest barrier >= liqPrice. Up: highest barrier <= liqPrice).
// Among those prefer the latest expiry. Return null if none.
export function selectCoverMarket(pos: PerpPosition, markets: TouchMarketView[], now: number): TouchMarketView | null;

// USDC a trader should cover: collateralUsd * coveragePct.
export function coverTokens(pos: PerpPosition, coveragePct: number): number;

export function marketName(asset: Asset, direction: Direction, barrier: number, endTs: number): string; // <= 64 bytes
```

Test vectors for `touchProbability` then `seedPriceBps`:

| spot | barrier | sigma | days | p | bps |
|---|---|---|---|---|---|
| 100 | 90 | 0.8 | 7 | 0.341599 | 3416 |
| 150 | 142.5 | 0.9 | 7 | 0.680674 | 6807 |
| 150 | 165 | 0.9 | 7 | 0.444447 | 4444 |
| 100000 | 80000 | 0.5 | 7 | 0.001270 | 100 |
| 150 | 149 | 0.9 | 1 | 0.887086 | 8871 |

`marketName` format: `SOL<=142.50 by 2026-11-21 08:00Z` for Down and `SOL>=165.00 by ...` for Up.

## 6. `@backstop/sdk`

Wraps the generated IDL. Depends on `@backstop/core` and `@pm-amm/sdk`.

```ts
class BackstopClient {
  constructor(connection: Connection, wallet: AnchorWallet, opts: { cluster: "devnet" | "mainnet-beta" });
  // reads
  fetchConfig(): Promise<Config>;
  fetchTouchMarkets(filter?: { activeOnly?: boolean }): Promise<TouchMarketView[]>;  // joins pm-AMM pool state
  fetchVault(): Promise<VaultView>;      // state, epoch, tvlUsd, sharePrice, userShares
  // trader
  quoteCover(market: TouchMarketView, tokens: number): Promise<CoverQuote>;  // binary search on amountIn using pm-AMM pool math
  buyCover(quote: CoverQuote, maxSlippageBps: number): Promise<string>;       // pm-AMM swap UsdcToYes
  sellCover(market: TouchMarketView, tokens: number, maxSlippageBps: number): Promise<string>;
  claim(market: TouchMarketView): Promise<string>;                            // pm-AMM claim_winnings
  fetchCovers(owner: PublicKey): Promise<{ market: TouchMarketView; tokens: number; valueUsd: number }[]>;
  // underwriter
  vaultDeposit(usdc: number): Promise<string>;
  vaultWithdraw(shares: number): Promise<string>;
  // keeper
  createTouchMarket(p: { asset: Asset; direction: Direction; barrier: number; endTs: number; initialPriceBps: number }): Promise<{ touchMarket: PublicKey; pmMarket: PublicKey }>;
  recordTouch(touchMarket: PublicKey, priceUpdateAccount: PublicKey): Promise<string>;
  resolve(touchMarket: PublicKey): Promise<string>;
  sweepFees(): Promise<string>;
  startEpoch(): Promise<string>;
  allocate(pmMarket: PublicKey, usdc: number): Promise<string>;
  settle(pmMarket: PublicKey): Promise<string>;
  endEpoch(): Promise<string>;
}
```

All human-facing numbers are USD or token floats. Raw units stay inside the SDK.

## 7. `@backstop/positions`

```ts
export function getPerpPositions(wallet: string, opts: { rpcUrl: string }): Promise<PerpPosition[]>;
```
Reads Jupiter Perps positions from mainnet for any wallet address. Read only. No wallet connection needed.

## 8. Environment variables

```
NEXT_PUBLIC_CLUSTER=devnet            # where Backstop markets live
NEXT_PUBLIC_RPC_URL=
NEXT_PUBLIC_MAINNET_RPC_URL=          # for reading perp positions
NEXT_PUBLIC_BACKSTOP_PROGRAM_ID=
KEEPER_KEYPAIR=                       # JSON array, keeper service only
HERMES_URL=https://hermes.pyth.network
```

## 9. Known risks, decided on purpose
- Touch markets settle to 0 or 1 quickly after a touch, and LPs lose on those. Vault size stays small. The pitch is honest about this.
- A single Pyth wick can trigger a touch. This matches how liquidations behave, so we accept it.
- Payout arrives at the touch, from the vault's liquid reserve (section 4.2a). pm-AMM pays 1 USDC per YES only at expiry, so the vault buys the touched YES at 1 USDC and collects later. If the reserve is empty, `payout` fails with `ReserveEmpty` and cover pays at expiry as before; the YES also trades near 1 and can be sold early. Payouts count in the share price at 1 USDC until collected, so the vault carries timing risk only if pm-AMM itself fails (`abandon_payout`).
- pm-AMM is unaudited and upgradeable by one key. We do not control that. Keep mainnet amounts small.
