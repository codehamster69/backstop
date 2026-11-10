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
| `initialize(keeper, fee_destination, grace_secs)` | anyone, once; signer becomes `admin` | `admin` (signer, mut), `config`, `market_authority`, `collateral_mint`, `authority_usdc`, `fee_destination`, system, token, associated token programs | Creates `Config` and the authority USDC ATA. Collateral mint must have 6 decimals; `fee_destination` must be a token account of that mint and equal the argument; `0 <= grace_secs <= 7 days`. |
| `set_config(keeper, fee_destination, grace_secs)` | `config.admin` | `admin` (signer), `config`, `fee_destination` | Replaces the three fields, same checks as `initialize`. |
| `create_touch_market(market_id, feed_id, direction, barrier_e8, end_ts, initial_price_bps, name)` | `config.keeper` | `keeper` (signer, mut), `config`, `market_authority`, `touch_market`, `pm_market`, `collateral_mint`, `yes_mint`, `no_mint`, `pm_vault`, `yes_metadata`, `no_metadata`, `token_metadata_program`, `pm_amm_program`, system, token programs, rent sysvar | Tops up `MarketAuthority` from the keeper to a fixed budget (rent of every account pm-AMM creates plus a Metaplex fee allowance), CPIs pm-AMM `initialize_market` signed by `MarketAuthority`, refunds the unspent lamports to the keeper, creates `TouchMarket`. Requires `market_id >= config.next_market_nonce`, then sets `next_market_nonce = market_id + 1`. pm-AMM still enforces `end_ts > now + 300`, a 1..64 byte `name` and `initial_price_bps` of 0 or 100..=9900. Costs about 140k CU and about 0.036 SOL of rent in total. |
| `record_touch()` | anyone | `touch_market` (mut), `price_update` | Latches a touch from a Pyth `PriceUpdateV2`. Checks in order: not touched, not resolved, owner is the Pyth receiver, discriminator, verification level `Full`, feed id, `start_ts <= publish_time <= end_ts`, price > 0, and the raw price (not the confidence band) against the barrier. When the Pyth exponent is finer than 1e-8 the barrier is scaled up instead of the price being truncated, so rounding never makes a false touch; `touched_price_e8` stores the truncated e8 value. |
| `resolve()` | anyone | `config`, `touch_market` (mut), `market_authority`, `pm_market` (mut, must equal `touch_market.pm_market`), `pm_amm_program` | Allowed when `now >= end_ts` and either touched, or `now >= end_ts + grace_secs`. CPIs pm-AMM `resolve_market` with YES if touched, otherwise NO, and sets `resolved`. |
| `sweep_fees()` | anyone | `config`, `market_authority`, `authority_usdc` (mut), `fee_destination` (mut, must equal `config.fee_destination`), token program | Moves the whole authority USDC balance to `fee_destination`. A zero balance is a no-op. |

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

### Notes for later packages

- **Keeper (WP07):** pm-AMM market ids are global across every pm-AMM user, so pick ids that
  others are unlikely to use (for example a high fixed prefix) and keep them increasing;
  `next_market_nonce` in `Config` is the lowest id the program will accept next.
- **Security review (WP11):** `initialize` makes its first caller the admin. Run it in the
  same session as the deploy, or front-running it would hand over the config.
- pm-AMM swaps need more than the default 200k CU (deposit and swap used ~200k+ in tests);
  clients should add a compute budget instruction.

## Vault module

Not built yet (WP04).
