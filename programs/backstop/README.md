# `backstop` program

Anchor 1.0.1 program. Program id (devnet): `DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`.
The contract is [docs/SPEC.md](../../docs/SPEC.md) section 4. This README lists what the
code actually exposes. The generated IDL is committed at
[`packages/sdk/src/idl/backstop.json`](../../packages/sdk/src/idl/backstop.json).

Units: amounts are raw 6-decimal USDC units, prices are `i64` scaled by 1e8 (`_e8`).

## Build and test

```bash
anchor build --ignore-keys          # writes target/deploy/backstop.so and target/idl/backstop.json
cp target/idl/backstop.json packages/sdk/src/idl/backstop.json   # after any interface change
cargo test -p backstop              # unit tests (Pyth price normalization)
pnpm --filter @backstop/tests test  # LiteSVM integration tests, needs the .so from anchor build
```

`--ignore-keys` is needed on any machine that does not hold the devnet program keypair:
without it `anchor build` generates a random `target/deploy/backstop-keypair.json` and then
refuses to build because it does not match `declare_id!`. The test `committed IDL matches the
anchor build output` fails if the committed IDL is stale.

## Oracle module (`src/oracle/`)

### Accounts

| Account | Seeds | Fields |
|---|---|---|
| `Config` | `["config"]` | `admin`, `keeper`, `collateral_mint`, `fee_destination` (USDC token account), `grace_secs: i64`, `next_market_nonce: u64`, `bump` |
| `MarketAuthority` | `["authority"]` | none. System owned, no data. Pays for and signs every pm-AMM CPI; it is `market.authority` of every Backstop market. Holds only its rent-exempt minimum between instructions. |
| Authority USDC ATA | ATA of (`MarketAuthority`, `collateral_mint`) | receives the creator half of the pm-AMM swap fee |
| `TouchMarket` | `["touch", pm_market]` | `pm_market`, `feed_id: [u8;32]`, `direction: u8` (0 Down, 1 Up), `barrier_e8`, `start_ts`, `end_ts`, `touched`, `touched_price_e8`, `touched_publish_time`, `resolved`, `bump` |

### Instructions

| Instruction | Who | Accounts (in order) | What it does |
|---|---|---|---|
| `initialize(keeper, fee_destination, grace_secs)` | the program's upgrade authority, once; signer becomes `admin` | `admin` (signer, mut), `config`, `market_authority`, `collateral_mint`, `authority_usdc`, `fee_destination`, system, token, associated token programs, `program_data` (this program's `ProgramData`, PDA `[program_id]` of the upgradeable loader) | Creates `Config` and the authority USDC ATA (or reuses it if someone created it first). Fails with `NotUpgradeAuthority` unless `admin` is the upgrade authority. Collateral mint must have 6 decimals; `fee_destination` must be a token account of that mint and equal the argument; `0 <= grace_secs <= 7 days`. |
| `set_config(keeper, fee_destination, grace_secs)` | `config.admin` | `admin` (signer), `config`, `fee_destination` | Replaces the three fields, same checks as `initialize`. |
| `create_touch_market(market_id, feed_id, direction, barrier_e8, end_ts, initial_price_bps, name)` | `config.keeper` | `keeper` (signer, mut), `config`, `market_authority`, `touch_market`, `pm_market`, `collateral_mint`, `yes_mint`, `no_mint`, `pm_vault`, `yes_metadata`, `no_metadata`, `token_metadata_program`, `pm_amm_program`, system, token programs, rent sysvar, `price_update` (UP01) | Creation guards first (UP01): `end_ts <= now + 30 days` (`EndTsTooFar`); `price_update` passes the same owner, discriminator, `Full` verification and feed checks as `record_touch`, is at most 120 s old (`StalePrice`), and its price does not already satisfy the barrier (`BarrierAlreadyCrossed`). Then tops up `MarketAuthority` from the keeper to a fixed budget (rent of every account pm-AMM creates plus a Metaplex fee allowance), CPIs pm-AMM `initialize_market` signed by `MarketAuthority`, refunds the unspent lamports to the keeper, creates `TouchMarket`. Requires `market_id >= config.next_market_nonce`, then sets `next_market_nonce = market_id + 1`. pm-AMM still enforces `end_ts > now + 300`, a 1..64 byte `name` and `initial_price_bps` of 0 or 100..=9900. Costs about 140k CU and about 0.036 SOL of rent in total. |
| `record_touch()` | anyone | `touch_market` (mut), `price_update` | Latches a touch from a Pyth `PriceUpdateV2`. Checks in order: not touched, not resolved, owner is the Pyth receiver, discriminator, verification level `Full`, feed id, `start_ts <= publish_time <= end_ts`, price > 0, and the raw price (not the confidence band) against the barrier. When the Pyth exponent is finer than 1e-8 the barrier is scaled up instead of the price being truncated, so rounding never makes a false touch; `touched_price_e8` stores the truncated e8 value. |
| `resolve()` | anyone | `config`, `touch_market` (mut), `market_authority`, `pm_market` (mut, must equal `touch_market.pm_market`), `pm_amm_program` | Allowed when `now >= end_ts` and either touched, or `now >= end_ts + grace_secs`. CPIs pm-AMM `resolve_market` with YES if touched, otherwise NO, and sets `resolved`. |
| `sweep_fees()` | anyone | `config`, `market_authority`, `authority_usdc` (mut), `fee_destination` (mut, must equal `config.fee_destination`), token program, `vault` (PDA `["vault"]`, may not exist) | Moves the whole authority USDC balance to `fee_destination`. A zero balance is a no-op. When `fee_destination` is the vault USDC and the vault is Open, the sweep is deferred (emits `FeeSweepDeferred`, moves nothing) so fees cannot be sniped; sweep while Live. |

CPI depth: `create_touch_market` runs backstop [1] → pm-AMM [2] → Metaplex [3] → System [4],
inside the runtime limit. The integration test asserts the `invoke [4]` log line.

pm-AMM is called with hand-built instructions (`src/oracle/pm_amm_cpi.rs`) whose
discriminators come from the vendored IDL `tests/fixtures/idl/pm_amm.json`. Pyth's
`PriceUpdateV2` is mirrored locally in `src/oracle/pyth.rs` (the Pyth SDK crate does not
build against Anchor 1.0.1); the source files it mirrors are linked in that file.

### Errors (`BackstopError`, codes from 6000)

| Code | Name | When |
|---|---|---|
| 6000 | `NotAdmin` | `set_config` signer is not `config.admin` |
| 6001 | `NotKeeper` | `create_touch_market` signer is not `config.keeper` |
| 6002 | `InvalidGrace` | `grace_secs` outside 0..=7 days |
| 6003 | `InvalidCollateralMint` | collateral mint decimals != 6 |
| 6004 | `InvalidFeeDestination` | fee destination account mismatch or wrong mint |
| 6005 | `InvalidDirection` | `direction` not 0 or 1 |
| 6006 | `InvalidBarrier` | `barrier_e8 <= 0` |
| 6007 | `InvalidEndTs` | `end_ts <= now` |
| 6008 | `MarketIdTooLow` | `market_id < config.next_market_nonce` |
| 6009 | `InvalidPriceOwner` | price account not owned by the Pyth receiver |
| 6010 | `InvalidPriceAccount` | wrong discriminator or undecodable price account |
| 6011 | `PriceNotFullyVerified` | verification level is `Partial` |
| 6012 | `FeedMismatch` | price feed id differs from the market's |
| 6013 | `PublishTimeBeforeStart` | `publish_time < start_ts` |
| 6014 | `PublishTimeAfterEnd` | `publish_time > end_ts` |
| 6015 | `NonPositivePrice` | price <= 0 |
| 6016 | `BarrierNotTouched` | price does not satisfy the barrier |
| 6017 | `AlreadyTouched` | `record_touch` on a touched market |
| 6018 | `AlreadyResolved` | `record_touch` or `resolve` on a resolved market |
| 6019 | `NotExpired` | `resolve` before `end_ts` |
| 6020 | `InGracePeriod` | `resolve` of an untouched market before `end_ts + grace_secs` |
| 6021 | `MathOverflow` | checked arithmetic overflow (price normalization, nonce, grace end, lamport budget) |
| 6022 | `WrongPmMarket` | `resolve` with a pm-AMM market that is not `touch_market.pm_market` |

### Events

| Event | Emitted by | Fields |
|---|---|---|
| `ConfigInitialized` | `initialize` | `admin`, `keeper`, `collateral_mint`, `fee_destination`, `grace_secs` |
| `ConfigUpdated` | `set_config` | `keeper`, `fee_destination`, `grace_secs` |
| `TouchMarketCreated` | `create_touch_market` | `touch_market`, `pm_market`, `market_id`, `feed_id`, `direction`, `barrier_e8`, `start_ts`, `end_ts`, `initial_price_bps` |
| `Touched` | `record_touch` | `touch_market`, `pm_market`, `price_e8`, `publish_time` |
| `Resolved` | `resolve` | `touch_market`, `pm_market`, `yes`, `resolved_at` |
| `FeesSwept` | `sweep_fees` (non-zero amount only) | `amount`, `fee_destination` |
| `FeeSweepDeferred` | `sweep_fees` while the vault is Open (no transfer) | `amount`, `epoch` |

### Notes for later packages

- **Keeper (WP07):** pm-AMM market ids are global across every pm-AMM user, so pick ids that
  others are unlikely to use (for example a high fixed prefix) and keep them increasing;
  `next_market_nonce` in `Config` is the lowest id the program will accept next.
- **Security review (WP11, done):** `initialize` now requires the program's upgrade
  authority, so it cannot be front-run. See `docs/SECURITY.md`.
- pm-AMM swaps need more than the default 200k CU (deposit and swap used ~200k+ in tests);
  clients should add a compute budget instruction.

## Vault module (`src/vault/`)

Underwriters deposit USDC for shares while the vault is **Open**. The keeper starts an
epoch (**Live**), deploys vault USDC as pm-AMM liquidity in Backstop markets, and after
the markets resolve anyone settles them back into the vault and ends the epoch. Shares
are only priced while every unit of capital is idle USDC, which is why deposits and
withdrawals are rejected while Live.

### Accounts

| Account | Seeds / address | Fields |
|---|---|---|
| `Vault` | `["vault"]` | `state: u8` (0 Open, 1 Live), `epoch: u64`, `active_allocations: u16`, `share_mint`, `usdc_account`, `bump` |
| `VaultAuthority` | `["vault_authority"]` | none. System owned, no data. Owns the vault USDC, the locked shares and the per-market YES/NO accounts; mint authority of the shares; owner of the pm-AMM `LpPosition`s; signs every pm-AMM LP CPI. |
| Share mint | `["share_mint"]` | SPL mint, 6 decimals, mint authority `VaultAuthority`, no freeze authority |
| Vault USDC | ATA of (`VaultAuthority`, `collateral_mint`) | `vault.usdc_account`; `init_vault` also sets `config.fee_destination` to it |
| Locked shares | ATA of (`VaultAuthority`, share mint) | receives the 1 USDC of shares locked by the first deposit; no instruction moves them |
| Vault YES / NO | ATA of (`VaultAuthority`, market YES / NO mint) | created by `allocate`, closed by pm-AMM during `settle` |
| `Allocation` | `["alloc", pm_market]` | `pm_market`, `amount: u64` (raw USDC deposited), `settled`, `bump`. One per market. |
| pm-AMM `LpPosition` | pm-AMM PDA `["lp", pm_market, VaultAuthority]` | owned by pm-AMM |

### Instructions

| Instruction | Who | Accounts (in order) | What it does |
|---|---|---|---|
| `init_vault()` | `config.admin`, once | `admin` (signer, mut), `config` (mut), `vault`, `vault_authority`, `collateral_mint`, `share_mint`, `vault_usdc`, `locked_shares`, system, token, associated token programs | Creates the accounts above, state Open, epoch 0, and sets `config.fee_destination = vault_usdc` (emits `ConfigUpdated` too). |
| `deposit(amount)` | anyone, Open only | `user` (signer, mut), `vault`, `vault_authority`, `vault_usdc` (mut), `share_mint` (mut), `user_usdc` (mut, owned by user), `user_shares` (mut, user's share ATA, created if missing), `locked_shares` (mut), system, token, associated token programs, `risk` (UP01) | Shares = `amount * supply / vault_value`, rounded down (u128), where `vault_value = vault_usdc_balance + risk.payouts_outstanding`. Fails with `DepositCapExceeded` when `risk.deposit_cap > 0` and `vault_value + amount` exceeds it. When supply is 0: `amount >= 10 USDC`, 1 USDC of shares go to `locked_shares`, `amount - 1 USDC` to the user. Rejects 0 shares, and a vault with shares but no USDC. |
| `withdraw(shares)` | share holder, Open only | `user` (signer), `vault`, `vault_authority`, `vault_usdc` (mut), `share_mint` (mut), `user_shares` (mut, owned by user), `user_usdc` (mut, any collateral token account), token program, `risk` (UP01) | Burns `shares`, pays `shares * vault_value / supply` rounded down (u128). Pays only from liquid USDC: `InsufficientLiquidity` when that is short (payouts not yet collected). Rejects a zero payout. |
| `start_epoch()` | `config.keeper` | `keeper` (signer), `config`, `vault` (mut), `vault_usdc`, `share_mint` | Open to Live. |
| `allocate(amount)` | `config.keeper`, Live only | `keeper` (signer, mut), `config`, `vault` (mut), `vault_authority` (mut), `vault_usdc` (mut), `touch_market`, `allocation`, `pm_market` (mut), `collateral_mint`, `pm_vault` (mut), `lp_position` (mut), `yes_mint`, `no_mint`, `vault_yes`, `vault_no`, `pm_amm_program`, system, token, associated token programs, `risk` (mut, UP01) | UP01 caps: the first `allocate` of an epoch snapshots `epoch_value = vault_usdc + payouts_outstanding` into `RiskState` (emits `EpochValueSnapshot`); every allocation must be `<= max_allocation_bps` of it (`AllocationTooLarge`) and leave `vault_usdc - amount >= reserve_bps` of it liquid (`ReserveTooLow`). Requires the `TouchMarket` PDA for `pm_market` (exists, owned by this program, not resolved, not touched, `now < end_ts`) and `amount <= vault_usdc`. Tops up `VaultAuthority` from the keeper with the `LpPosition` rent, creates the vault YES/NO ATAs if missing (keeper pays), CPIs pm-AMM `deposit_liquidity` signed by `VaultAuthority`, creates `Allocation`, `active_allocations += 1`. About 710k CU: add a compute budget instruction. |
| `settle()` | anyone | `vault` (mut), `vault_authority` (mut), `allocation` (mut), `pm_market` (mut), `collateral_mint`, `yes_mint` (mut), `no_mint` (mut), `pm_vault` (mut), `lp_position` (mut), `vault_yes` (mut), `vault_no` (mut), `vault_usdc` (mut), `pm_amm_program`, token program | Requires the pm-AMM market resolved and the allocation unsettled. Reads `winning_side`; CPIs `claim_lp_residuals` (skipped when the position has nothing pending, which pm-AMM would reject), then `claim_winnings` for the vault's whole winning balance (skipped when both YES and NO balances are zero). pm-AMM burns the losing tokens too and closes the emptied YES/NO accounts, returning their rent to `VaultAuthority`. Marks settled, `active_allocations -= 1`. |
| `end_epoch()` | anyone | `vault` (mut), `vault_usdc`, `share_mint` | Requires Live and `active_allocations == 0`. Live to Open, `epoch += 1`. Never waits on payouts: bought YES are in the share price at 1 USDC until collected, so deposits and withdrawals stay fair while they are outstanding (UP01). |
| `abandon_allocation()` | `config.admin`, Live only | `admin` (signer), `config`, `vault` (mut), `allocation` (mut), `pm_market` | Escape hatch (WP11): writes off an unsettled allocation whose pm-AMM market is not resolved (or no longer reads as a pm-AMM market), marks it settled and decrements `active_allocations`, so `end_epoch` cannot be blocked forever. The LP position stays with `VaultAuthority`; recovering it needs a program upgrade. |

A full epoch: `deposit`* → `start_epoch` → (`create_touch_market` → `allocate`)* → trading →
`resolve`* → `settle`* → `sweep_fees` → `end_epoch` → `withdraw`*. Swept creator fees land in
the vault USDC and raise the share price.

### Errors (continued)

The vault also uses `NotAdmin` (`init_vault`), `NotKeeper` (`start_epoch`, `allocate`),
`AlreadyResolved` (`allocate` on a resolved `TouchMarket`), `WrongPmMarket` (`pm_market` does
not match `touch_market` or `allocation`) and `MathOverflow`.

| Code | Name | When |
|---|---|---|
| 6023 | `VaultNotOpen` | `deposit`, `withdraw` or `start_epoch` while Live |
| 6024 | `VaultNotLive` | `allocate` or `end_epoch` while Open |
| 6025 | `ZeroAmount` | `deposit(0)`, `withdraw(0)`, `allocate(0)` |
| 6026 | `FirstDepositTooSmall` | first deposit below 10 USDC |
| 6027 | `ZeroShares` | deposit too small to mint one raw share |
| 6028 | `ZeroPayout` | withdrawal too small to pay one raw USDC unit |
| 6029 | `VaultEmpty` | deposit when shares exist but the vault holds no USDC |
| 6030 | `InsufficientVaultBalance` | `allocate` above the vault USDC balance |
| 6031 | `AllocationsOutstanding` | `end_epoch` with unsettled allocations |
| 6032 | `TooManyAllocations` | `active_allocations` would overflow u16 |
| 6033 | `AlreadySettled` | `settle` on a settled allocation |
| 6034 | `InvalidPmAccount` | pm-AMM market / LP position / token account fails the owner, discriminator, mint or address checks |
| 6035 | `PmMarketNotResolved` | `settle` before the pm-AMM market is resolved |
| 6036 | `NotUpgradeAuthority` | `initialize` signed by anyone but the program's upgrade authority |
| 6037 | `MarketExpired` | `allocate` at or after the market's `end_ts` |
| 6038 | `MarketResolvedUseSettle` | `abandon_allocation` on a resolved market (settle it instead) |

`allocate` also fails with `AlreadyTouched` on a touched market. `abandon_allocation` uses
`NotAdmin`, `VaultNotLive` and `AlreadySettled`.

### Events

| Event | Emitted by | Fields |
|---|---|---|
| `VaultInitialized` | `init_vault` | `vault`, `share_mint`, `usdc_account` |
| `ConfigUpdated` | `init_vault` (fee destination change) | as above |
| `VaultDeposited` | `deposit` | `user`, `amount`, `shares`, `locked_shares`, `epoch` |
| `VaultWithdrawn` | `withdraw` | `user`, `shares`, `amount`, `epoch` |
| `EpochStarted` | `start_epoch` | `epoch`, `usdc_balance`, `share_supply` |
| `Allocated` | `allocate` | `pm_market`, `amount`, `epoch`, `active_allocations` |
| `AllocationSettled` | `settle` | `pm_market`, `winning_side` (1 YES, 2 NO), `residual_yes`, `residual_no`, `usdc_received`, `active_allocations` |
| `EpochEnded` | `end_epoch` | `epoch` (the one that ended), `usdc_balance`, `share_supply` |
| `AllocationAbandoned` | `abandon_allocation` | `pm_market`, `amount`, `epoch`, `active_allocations` |

## Payout at the touch and vault risk limits (UP01)

pm-AMM cannot resolve before `end_ts`, but once a touch is latched a YES token is certain to pay
1 USDC at expiry: Backstop is the only resolver and `touched` is never unset. So the vault buys
touched YES at 1 USDC (minus `payout_fee_bps`) out of its liquid USDC, the trader is paid at the
touch, and the vault claims the 1 USDC from pm-AMM after resolution. Share math values the
bought YES at 1 USDC until collected, so a payout and its collection leave the share price
unchanged (a non-zero payout fee raises it).

### Accounts

| Account | Seeds / address | Fields |
|---|---|---|
| `RiskState` | `["risk"]` | `reserve_bps: u16`, `max_allocation_bps: u16`, `payout_fee_bps: u16`, `deposit_cap: u64` (0 = none), `payouts_outstanding: u64`, `total_payouts: u64`, `total_collected: u64`, `total_payout_fees: u64`, `value_epoch: u64`, `epoch_value: u64`, `snapshot_set: bool`, `bump`, `reserved: [u8; 64]`. A new PDA so the live `Config` and `Vault` layouts are untouched by the upgrade. |
| `PayoutAuthority` | `["payout_authority"]` | none. System owned. The delegate traders approve on their YES accounts; owns the YES the vault buys; signs `claim_winnings` in `collect_payout`. Holds no lamports between instructions. |
| Payout YES | ATA of (`PayoutAuthority`, YES mint) | YES bought by `payout`; created by the first payout (caller pays), closed by pm-AMM in `collect_payout` |
| Payout NO / USDC | ATAs of (`PayoutAuthority`, NO mint / collateral) | created and closed inside `collect_payout` (pm-AMM's `claim_winnings` needs a NO account and pays only to a collateral account the signer owns) |
| `PayoutLedger` | `["payout", pm_market]` | `pm_market`, `yes_bought: u64`, `usdc_paid: u64`, `fees: u64`, `collected: bool`, `bump`. One per market, created by the first payout. |

### Instructions

| Instruction | Who | Accounts (in order) | What it does |
|---|---|---|---|
| `set_risk_params(reserve_bps, max_allocation_bps, deposit_cap, payout_fee_bps)` | `config.admin` | `admin` (signer, mut), `config`, `risk` (created if missing, admin pays), system program | Sets the limits. `reserve_bps <= 10000`, `1 <= max_allocation_bps <= 10000`, `payout_fee_bps <= 100`, else `InvalidRiskParams`. Never touches the totals. Defaults to pass: 3000, 2000, 0, 0. **Upgrade path:** run once right after the program upgrade; until then `deposit`, `withdraw`, `allocate` and `payout` fail with `AccountNotInitialized`. |
| `payout(amount)` | anyone | `caller` (signer, mut, pays new accounts), `holder` (owner of `holder_yes`; signer unless delegated), `holder_yes` (mut, YES token account), `holder_usdc` (mut, holder's USDC ATA, created if missing), `config`, `vault`, `risk` (mut), `vault_authority`, `vault_usdc` (mut), `touch_market`, `pm_market`, `yes_mint`, `collateral_mint`, `payout_authority`, `payout_yes` (mut, created if missing), `payout_ledger` (mut, created if missing), system, token, associated token programs | Requires `touch_market.touched` (`NotTouched`), neither the `TouchMarket` nor the pm-AMM market resolved (`AlreadyResolved`), `yes_mint` and collateral matching the pm-AMM market, `amount > 0`, and `holder` not a Backstop PDA (`InvalidHolder`). Authority: the holder's signature, or else `holder_yes.delegate == PayoutAuthority` with `delegated_amount >= amount` (`PayoutNotAuthorized`). Moves `amount` YES to `payout_yes` and `amount - fee` USDC (`fee = amount * payout_fee_bps / 10000`, rounded down) from the vault to `holder_usdc`; fails whole with `ReserveEmpty` if the vault holds less, never pays partially. Adds to the ledger and to `payouts_outstanding`, `total_payouts`, `total_payout_fees`. Works in any vault state, before and after `end_ts`, until `resolve`. ~43k CU with all accounts present, ~63k when it creates the ledger and payout YES ATA, more when it also creates `holder_usdc` (see the PR / tests for measured numbers). |
| `collect_payout()` | anyone | `caller` (signer, mut), `risk` (mut), `vault`, `vault_usdc` (mut), `payout_ledger` (mut), `pm_market`, `collateral_mint`, `yes_mint` (mut), `no_mint` (mut), `pm_vault` (mut), `payout_authority` (mut), `payout_yes` (mut), `payout_no` (mut), `payout_usdc` (mut), `pm_amm_program`, system, token, associated token programs | Requires the pm-AMM market resolved YES (`PmMarketNotResolved`, `PayoutMarketResolvedNo`) and the ledger not collected (`AlreadyCollected`). Creates the payout NO and USDC ATAs (caller pays), CPIs `claim_winnings` signed by `PayoutAuthority`, moves the USDC to the vault, closes the USDC ATA and hands every lamport the PDA got back to the caller. Marks the ledger collected and subtracts `yes_bought` from `payouts_outstanding`. Independent of `settle`: works with or without an allocation in the market, in either order. ~91k CU. |
| `abandon_payout()` | `config.admin` | `admin` (signer), `config`, `risk` (mut), `payout_ledger` (mut), `pm_market` | Escape hatch like `abandon_allocation`: drops an uncollected ledger from `payouts_outstanding` when the market cannot resolve YES. Refused on a market resolved YES (`MarketResolvedUseCollect`) and, while the account still reads as a pm-AMM market, before `end_ts + 7 days` unless it resolved NO (`AbandonTooEarly`). The YES stay with `PayoutAuthority`. |

Rules decided here:
- **`end_epoch` and payouts:** `end_epoch` never waits on outstanding payouts. They are certain
  claims valued at 1 USDC each, so deposits and withdrawals priced on `vault_usdc +
  payouts_outstanding` stay fair while the vault is Open; withdrawals just cannot exceed liquid
  USDC until `collect_payout` runs. `abandon_payout` covers a market that can never resolve.
- **Reserve:** `reserve_bps` only limits `allocate`. `payout` may spend the reserve to zero; that
  is what it is for. When it is empty, holders wait for expiry and claim from pm-AMM as before.
- **Delegation:** a delegated holder can be paid by anyone at any time after the touch. They
  always get 1 USDC per YES minus the fee (max 1%), never less, and always into their own ATA.

### Errors (UP01)

| Code | Name | When |
|---|---|---|
| 6039 | `NotTouched` | `payout` before a touch is latched |
| 6040 | `ReserveEmpty` | `payout` larger than the vault's liquid USDC |
| 6041 | `PayoutNotAuthorized` | `payout` with no holder signature and no (or too small) delegation to `PayoutAuthority` |
| 6042 | `InvalidHolder` | `holder` is not the owner of `holder_yes`, or is a Backstop PDA |
| 6043 | `AlreadyCollected` | `payout`, `collect_payout` or `abandon_payout` on a collected ledger |
| 6044 | `PayoutMarketResolvedNo` | `collect_payout` on a market resolved NO |
| 6045 | `MarketResolvedUseCollect` | `abandon_payout` on a market resolved YES |
| 6046 | `AbandonTooEarly` | `abandon_payout` before `end_ts + 7 days` |
| 6047 | `InsufficientLiquidity` | `withdraw` paying more than the vault's liquid USDC |
| 6048 | `DepositCapExceeded` | `deposit` taking the vault value over `deposit_cap` |
| 6049 | `ReserveTooLow` | `allocate` leaving less than `reserve_bps` of epoch value liquid |
| 6050 | `AllocationTooLarge` | `allocate` above `max_allocation_bps` of epoch value |
| 6051 | `InvalidRiskParams` | `set_risk_params` out of range |
| 6052 | `StalePrice` | `create_touch_market` price older than 120 s |
| 6053 | `BarrierAlreadyCrossed` | `create_touch_market` with the barrier already touched at the current price |
| 6054 | `EndTsTooFar` | `create_touch_market` with `end_ts` more than 30 days ahead |

`payout` also uses `ZeroAmount`, `AlreadyResolved`, `InvalidPmAccount`, `WrongPmMarket`;
`collect_payout` uses `PmMarketNotResolved`, `InvalidPmAccount`; `abandon_payout` and
`set_risk_params` use `NotAdmin`; `create_touch_market` now also uses `InvalidPriceOwner`,
`InvalidPriceAccount`, `PriceNotFullyVerified`, `FeedMismatch` and `NonPositivePrice`.

### Events (UP01)

| Event | Emitted by | Fields |
|---|---|---|
| `RiskParamsUpdated` | `set_risk_params` | `reserve_bps`, `max_allocation_bps`, `deposit_cap`, `payout_fee_bps` |
| `PaidOut` | `payout` | `pm_market`, `holder`, `caller`, `amount` (YES), `fee`, `usdc_paid`, `delegated`, `payouts_outstanding` |
| `PayoutCollected` | `collect_payout` | `pm_market`, `yes_amount`, `usdc_received`, `payouts_outstanding` |
| `PayoutAbandoned` | `abandon_payout` | `pm_market`, `yes_amount`, `payouts_outstanding` |
| `EpochValueSnapshot` | first `allocate` of an epoch | `epoch`, `value` |

### Notes for later packages (UP02, UP03)

- **Devnet upgrade (UP02):** the layouts of `Config`, `Vault`, `TouchMarket` and `Allocation`
  are unchanged (`tests/upgrade.test.ts` runs the new program over accounts dumped from devnet).
  After `solana program deploy`/upgrade, call `set_risk_params(3000, 2000, 0, 0)` once as admin.
  The new `.so` is larger; extend the program data account first if the deploy says it is too small.
- **SDK, keeper, web (UP03):** `create_touch_market` needs a posted `PriceUpdateV2` (fresh,
  Full, safe side of the barrier) as its last account; the SDK takes it as
  `CreateTouchMarketParams.priceUpdate`. `deposit`, `withdraw` and `allocate` take `risk` last;
  Anchor resolves it (constant seeds). Share price and TVL in the SDK must add
  `risk.payouts_outstanding` to the vault USDC. At purchase, add an SPL `approve` of the YES
  account to `PayoutAuthority` so the keeper can call `payout` for the trader; watch
  `Touched`, pay delegated holders, and `collect_payout` every resolved market with a ledger.

### Notes for later packages

- **SDK (WP05):** derive the vault USDC and locked-shares accounts as ATAs of
  `VaultAuthority` (`allowOwnerOffCurve = true`). Share price = `vault_usdc.amount /
  share_mint.supply` (both 6 decimals); TVL is the vault USDC balance while Open. While Live,
  deployed capital sits in pm-AMM, so the vault USDC balance alone understates TVL.
  `allocate` and `settle` need a compute budget instruction (`allocate` ~710k CU).
- **Keeper (WP07):** `allocate` before trading starts, and at most once per market; `settle`
  every resolved market, then `sweep_fees` while still Live, then `end_epoch`. A sweep while
  Open is deferred (WP11 F3).
- **Deploy (WP10):** run `init_vault` right after `initialize`; it repoints
  `config.fee_destination` at the vault. `initialize` still needs some collateral token account
  as its initial `fee_destination`.
- **Deploy (WP10), after WP11:** `initialize` must be signed by the program's upgrade
  authority (the deploy wallet) and takes `program_data` as its last account.
- **Security review (WP11):** done, see `docs/SECURITY.md`. The notes below were its inputs.
  - Fee sniping (fixed, F3): a sweep into the vault now only moves funds while Live.
  - `end_epoch` is permissionless, so with zero allocations anyone can flip Live back to Open
    right after `start_epoch` (griefing only; the keeper can start again).
  - `settle` predicts pm-AMM's pending residuals from raw I80F48 bits (`vault/math.rs`
    `pending_tokens`) because a failing `claim_lp_residuals` CPI cannot be caught. It rounds
    down, so it can skip a claim worth exactly 1 raw unit, never call one that fails.
  - pm-AMM account layouts are read by fixed offsets (`vault/pm_amm_lp.rs`). A pm-AMM upgrade
    that changes `Market` or `LpPosition` breaks settle; the integration tests catch that
    against the vendored binary only.
  - A donation to the vault USDC before the first deposit goes to the first depositor; after
    that, donations go pro rata to share holders, mostly to the locked shares when the
    supply is small (test 7).
  - Lamports from closed YES/NO accounts accumulate in `VaultAuthority` and are not swept.

## Keep me covered: cover plans (HW04, `src/plan/`)

A trader opens a `CoverPlan` once and approves a USDC budget to `PlanAuthority`. Anyone (the
keeper, right after listing the daily markets) then calls `renew_cover` to buy that day's cover
inside the plan's limits, and `payout_plan` pays it at the touch to the owner. Full rules in
SPEC 4.2b. New PDAs and instructions only; existing layouts are unchanged.

### Accounts

| Account | Seeds / address | Fields |
|---|---|---|
| `CoverPlan` | `["plan", owner, feed_id, [direction]]` | `owner`, `feed_id`, `direction`, `distance_bps: u16`, `distance_tol_bps: u16`, `cover_usdc: u64`, `max_premium_usdc: u64`, `max_price_bps: u16`, `end_ts: i64`, `active`, `last_market`, `last_end_ts: i64`, `renewals: u32`, `total_premium: u64`, `total_cover: u64`, `created_ts`, `bump`, `reserved: [u8; 64]`. Never closed: a closed plan keeps its history and replay protection. |
| `PlanAuthority` | `["plan_authority"]` | none. System owned. The SPL delegate on owners' USDC accounts; signs only the owner -> plan USDC transfer in `renew_cover`. |
| Plan USDC | ATA of (plan, collateral) | transit for renewals; created by `open_plan` (owner pays); empty between instructions |
| Plan YES | ATA of (plan, YES mint) | the cover; created by `renew_cover` (caller pays) |
| Plan NO | ATA of (plan, NO mint) | pm-AMM's swap needs it; created and closed inside `renew_cover` |

### Instructions

| Instruction | Who | What it does |
|---|---|---|
| `open_plan(feed_id, direction, terms)` | owner signs, pays | Creates the plan (or reopens an inactive one, keeping `last_end_ts` and totals) and its USDC ATA. `terms = { distance_bps, distance_tol_bps, cover_usdc, max_premium_usdc, max_price_bps, end_ts }`, limits in SPEC 4.2b. The app adds `approve(owner USDC, PlanAuthority, budget)` to the same transaction. |
| `update_plan(terms)` | owner | Replaces the terms; sets `active`. |
| `close_plan()` | owner | `active = false`. The app revokes the delegation when no other plan is active. |
| `renew_cover(amount_in)` | anyone | Checks plan, market (Backstop `TouchMarket`, same feed and side, untouched, 08:00 UTC grid, the next expiry, after `last_end_ts`, before `plan.end_ts`), Pyth (Full, <=120 s, same feed, not crossed, barrier distance in the band), budget (`amount_in <= max_premium_usdc`, delegation and balance). Moves `amount_in` to the plan USDC ATA, swaps UsdcToYes with `min_output = ceil(amount_in * 10000 / max_price_bps)` signed by the plan, then requires the YES received within 2% of `cover_usdc` (or the full `max_premium_usdc` spent when it buys less). ~291k CU when it creates the YES ATA; send a 1.4M CU budget. |
| `payout_plan(amount)` | anyone | `payout` for the plan's YES: same checks and books, the plan signs, USDC to the owner's ATA (created if missing, caller pays). |
| `release_cover()` | owner | Moves all the plan's YES of one market to the owner's YES ATA. |

### Errors (HW04)

| Code | Name | When |
|---|---|---|
| 6056 | `PlanAlreadyActive` | Plan is already active; use update_plan |
| 6057 | `PlanInactive` | Plan is not active |
| 6058 | `InvalidPlanDistance` | Plan distance must be 1..=5000 bps and the tolerance at most the distance |
| 6059 | `InvalidPlanAmounts` | Plan cover must be at least 1 USDC and the max premium above 0 and below the cover |
| 6060 | `InvalidPlanPrice` | Plan max price must be 100..=9900 bps |
| 6061 | `InvalidPlanEnd` | Plan end must be in the future and at most 30 days ahead |
| 6062 | `NotPlanOwner` | Only the plan owner may do this |
| 6063 | `PlanMarketMismatch` | Market asset or side does not match the plan |
| 6064 | `MarketNotOpen` | Market is already touched or resolved |
| 6065 | `NotDailyMarket` | Market does not expire on the 08:00 UTC daily grid |
| 6066 | `NotNextExpiry` | Market is not the next daily expiry |
| 6067 | `AlreadyRenewed` | Plan is already renewed for this expiry |
| 6068 | `PlanEnded` | Market expires after the plan's end |
| 6069 | `BarrierOutOfRange` | Barrier distance from spot is outside the plan's band |
| 6070 | `PremiumCapExceeded` | Renewal would spend more than the plan's max premium |
| 6071 | `PlanNotFunded` | Owner's USDC is not delegated to PlanAuthority for this amount |
| 6072 | `PlanInsufficientFunds` | Owner's USDC balance is below the renewal amount |
| 6073 | `PriceCapExceeded` | Average price per YES is above the plan's max price |
| 6074 | `CoverTooLarge` | Renewal buys more YES than the plan's cover |
| 6075 | `CoverTooSmall` | Renewal buys less YES than the plan's cover without spending the full premium |

`renew_cover` also uses `InvalidDirection`, `ZeroAmount`, `WrongPmMarket`, `InvalidPmAccount`,
`InvalidPriceOwner`, `InvalidPriceAccount`, `PriceNotFullyVerified`, `FeedMismatch`, `StalePrice`,
`BarrierAlreadyCrossed`, `NonPositivePrice`, `MathOverflow`; pm-AMM's `SlippageExceeded` fires
first when the price cap is hit. `payout_plan` uses the `payout` errors; `release_cover` uses
`ZeroAmount`.

### Events (HW04)

| Event | Emitted by | Fields |
|---|---|---|
| `PlanOpened` | `open_plan` | `plan`, `owner`, `feed_id`, `direction`, the terms |
| `PlanUpdated` | `update_plan` | `plan`, the terms |
| `PlanClosed` | `close_plan` | `plan`, `owner`, `renewals` |
| `CoverRenewed` | `renew_cover` | `plan`, `owner`, `pm_market`, `caller`, `end_ts`, `barrier_e8`, `price_e8`, `premium`, `yes_bought`, `renewals` |
| `PlanPaidOut` | `payout_plan` | `plan`, `owner`, `pm_market`, `caller`, `amount`, `fee`, `usdc_paid`, `payouts_outstanding` |
| `CoverReleased` | `release_cover` | `plan`, `owner`, `yes_mint`, `amount` |

Devnet upgrade: no new admin step; the new instructions work as soon as the program is upgraded.
The `.so` grew to about 1.01 MB, so extend the program data account first.
