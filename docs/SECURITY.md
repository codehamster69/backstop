# Backstop program security review (WP11)

Reviewed: `programs/backstop` at `36439bb` (WP03 oracle + WP04 vault, both merged).
Fixes: commit `2b6e380`. Regression tests: `tests/security.test.ts` (one test per finding;
each fails against the pre-fix binary and passes after). Date: Nov 10, 2026.

Scope is the Backstop program only. pm-AMM, Pyth and Metaplex are treated as external
dependencies (see Trust assumptions).

## Findings and fixes

| ID | Severity | Finding | Fix |
|---|---|---|---|
| F1 | High | `initialize` made its first caller the admin. Anyone watching the deploy could call it first, become admin and keeper, and own the config (keeper, fee destination, grace) forever, since `Config` is a singleton. | `initialize` takes this program's `ProgramData` (PDA `[program_id]` of the upgradeable loader) and requires `admin == upgrade_authority` (`NotUpgradeAuthority`). An immutable program cannot be initialized. |
| F2 | Medium | `initialize` and `init_vault` created the `MarketAuthority` and `VaultAuthority` USDC ATAs with `init`. ATA creation is permissionless, so anyone could create either ATA first and make `initialize` / `init_vault` fail forever (the PDAs are fixed, so there is no retry). | Both use `init_if_needed`. Safe for ATAs: the ATA program fixes owner and mint, and only the PDA owner can set a delegate or close authority. A pre-funded ATA's balance just becomes fees / first-depositor money. |
| F3 | Medium | Fee sniping. `sweep_fees` is permissionless and raises the vault share price in one step. While the vault was Open, anyone could deposit, sweep and withdraw in one transaction and take a pro-rata cut of fees earned before they joined (test: a 1,000 USDC sniper took 9.09 of 10 USDC of fees from a 100 USDC holder). | When `fee_destination` is the vault USDC and the vault is Open, `sweep_fees` moves nothing and emits `FeeSweepDeferred`. Fees are swept while Live, when deposits and withdrawals are closed. `sweep_fees` now takes the `vault` PDA as its last account (it may not exist). |
| F4 | Medium | `allocate` only checked `!resolved`. The keeper (or a compromised keeper) could allocate vault USDC into a market already **touched** (YES is certain, the pool still quotes the old price) or already **expired** (no new risk to price, only arbitrage), handing traders vault money. | `allocate` requires `!touched` (`AlreadyTouched`) and `now < end_ts` (`MarketExpired`). It also checks `pm_vault == market.vault` (defense in depth; pm-AMM checks it too). |
| F5 | Medium | `end_epoch` needs every allocation settled, and `settle` needs the pm-AMM market resolved. An allocation into a market that never resolves (far-future `end_ts` from a faulty or compromised keeper, or a pm-AMM upgrade that breaks `resolve_market` / the claims / the account layouts we read) kept the vault Live and every underwriter's USDC locked forever. | New admin-only `abandon_allocation()` (Live only). Refuses a resolved market (`MarketResolvedUseSettle`: settle it instead). Marks the allocation settled and decrements `active_allocations`, so the epoch can end. The LP position stays with `VaultAuthority`; recovering it needs a program upgrade, and its value is outside the share price after the write-off. |

## Checklist (WP11 brief)

1. **`record_touch`** — no issue. Owner must be the Pyth receiver (`InvalidPriceOwner`), the
   8-byte `PriceUpdateV2` discriminator must match, verification must be `Full` (Partial is
   rejected), `feed_id` must match, and `start_ts <= publish_time <= end_ts`. Only the
   receiver can write accounts it owns, and it only writes Wormhole-verified messages, so a
   price that passes is a real Pyth price for that feed at that time. Exponent handling is
   exact: for exponents finer than e8 the barrier is scaled up instead of truncating the
   price, so rounding cannot create a touch; every multiply is checked (`MathOverflow`);
   `price <= 0` is rejected. Historical updates are accepted on purpose (late proofs).
2. **`resolve`** — no code issue. Requires `!resolved`, `now >= end_ts`, and for NO
   `now >= end_ts + grace_secs`; pm-AMM also rejects a second or early resolution. A NO
   resolution can still beat a valid touch proof that nobody posts within the grace window:
   that is the design (accepted risk A1). Admin can change `grace_secs` for live markets
   (accepted risk A2).
3. **PDA seeds and token accounts** — no issue. `TouchMarket` and `Allocation` are keyed by
   the pm-AMM market, and every handler checks `pm_market == touch_market.pm_market` /
   `allocation.pm_market`. A `TouchMarket` only exists for markets created through the
   `MarketAuthority` CPI, so it proves the market is ours. Vault USDC, share mint and locked
   shares are checked by address against `Vault`; the YES/NO accounts are the
   `VaultAuthority` ATAs of the market's own mints (read from the pm-AMM `Market`, owner and
   discriminator checked); the LP position is derived. User accounts are constrained by mint
   and owner. Pre-created ATAs: F2.
4. **Vault share math** — no issue in the math; one path fixed (F3). Both directions round
   down (against the user), u128 intermediates; round-trip never profits (unit test). First
   deposit >= 10 USDC with 1 USDC of shares locked forever defeats the inflation attack
   (vault test 7). Donations go pro rata to holders. Deposits and withdrawals are rejected
   while Live; the only other paths that move vault value are `settle` (Live only, since an
   unsettled allocation implies Live), `sweep_fees` (F3) and plain transfers in (donations).
   Edge: if a market loses the whole vault, shares exist with 0 USDC and deposits fail with
   `VaultEmpty` until anyone donates one raw unit (accepted, A5).
5. **`allocate` / `settle` / `end_epoch`** — fixed F4 and F5. The keeper cannot allocate to a
   pm-AMM market it controls outside Backstop: `TouchMarket` must exist, which only
   `create_touch_market` makes, with `MarketAuthority` as `market.authority` (test 6).
   `settle` cannot be pointed at the wrong market or token accounts: every account is pinned
   by the allocation, the pm-AMM market's fields or a derivation. It predicts pm-AMM's
   pending residuals rounding down, so the residual CPI is never called when it would fail.
6. **`sweep_fees` destination** — no issue. Destination must equal `config.fee_destination`,
   which only the admin sets (`set_config`, `init_vault`). Fee sniping: F3.
7. **Lamports of `MarketAuthority` / `VaultAuthority`** — no issue. Both are system-owned
   PDAs that only this program can sign for. `create_touch_market` tops `MarketAuthority` up
   to a fixed budget and refunds the rest to the keeper keeping `rent.minimum_balance(0)`;
   `allocate` tops `VaultAuthority` up to the `LpPosition` rent plus its own minimum. Neither
   has any instruction that moves lamports out to an arbitrary account. Lamports donated to
   `MarketAuthority` go to the next keeper refund; rent from YES/NO accounts closed by
   pm-AMM accumulates in `VaultAuthority` (small, not swept).
8. **Keeper key compromise** — see below.

## Keeper key compromise

An attacker with the keeper key **can**:
- Create markets with any feed id, barrier, expiry, seed price and name (names are free text,
  so a market can be mislabeled; a bogus feed id can never touch).
- Start an epoch and allocate up to all vault USDC into markets it created, then trade
  against that liquidity. The worst case is a mispriced market: for example an Up market
  whose barrier is already below spot, seeded at 1% YES. The attacker buys YES cheaply from
  the vault's pool, posts the touch and collects at expiry. **This can drain allocated vault
  capital.** F4 blocks the version where the touch is already recorded on chain, not the
  version where it is merely already true off chain.
- Lock the vault until its markets resolve by allocating to far-future markets (F5: the admin
  can then write them off).
- Spend its own SOL on rent.

It **cannot**: move vault USDC anywhere except into pm-AMM pools of Backstop markets; mint or
burn shares; withdraw for anyone; change config, the fee destination or the admin; resolve a
market against Pyth (touches need a verified price, NO needs `end_ts + grace`); sweep fees
elsewhere; take lamports from either PDA beyond its own top-up refunds.

Response: the admin rotates the keeper with `set_config`, and uses `abandon_allocation` for
markets that should not hold the vault hostage.

Recommended follow-ups (interface changes, not made here; SPEC owner decides):
- Done in UP01: `create_touch_market` takes a Pyth price account, rejects a barrier already
  crossed and a price older than 120 s, and caps `end_ts` at 30 days.
- Done in UP01: admin-set `max_allocation_bps` and `reserve_bps` (in the new `RiskState` PDA,
  not `Config`) cap each allocation and keep a liquid reserve. UP01's own new surface
  (`payout`, `collect_payout`, `abandon_payout`, `set_risk_params`) is reviewed in UP02.
- `Allocation.abandoned` flag so a written-off LP position can be recovered by `settle`
  later instead of needing an upgrade.

## Accepted risks

- **A1 Unposted touches.** A touch only counts if someone posts the Pyth proof before
  `end_ts + grace_secs` (default 600 s). If no one does (keeper down, RPC outage), the market
  resolves NO. The keeper posts proofs; traders can too (Hermes keeps history).
- **A2 Admin controls `grace_secs`** for live markets, including setting it to 0 while a
  market is in grace. Admin is trusted.
- **A3 Wicks and confidence.** A single Pyth print through the barrier counts; the confidence
  interval is ignored (SPEC 9).
- **A4 LP adverse selection.** After a touch the pool keeps trading until resolution and
  arbitrageurs buy YES from it. Vault LPs carry this loss by design (SPEC 9); keep the vault
  small.
- **A5 Wiped vault.** If shares exist and vault USDC is 0, deposits fail until anyone
  donates one raw unit.
- **A6 pm-AMM market id squatting.** pm-AMM market ids are global; anyone can take an id
  first. The keeper retries with another id (DoS only).
- **A7 Fees between epochs.** Fees earned while the vault is Open wait in the
  `MarketAuthority` ATA and are swept in the next Live epoch, so they go to whoever is in the
  vault for that epoch.
- **A8 Abandoned value.** Capital written off with `abandon_allocation` leaves the share
  price; holders who withdraw before a recovery upgrade do not get it.
- **A9 Fixed offsets.** `settle` reads pm-AMM `Market` / `LpPosition` by fixed offsets
  (`vault/pm_amm_lp.rs`). A pm-AMM layout change breaks `settle`; F5 is the way out.

## Trust assumptions

- **pm-AMM** (`GV1FMG…N16y`) is unaudited and upgradeable by a single key we do not control.
  Its upgrade authority could change swap, LP or claim logic and take every USDC in every
  pool, including all allocated vault capital and all traders' collateral. Backstop cannot
  defend against this. Keep mainnet amounts small.
- **Pyth.** We trust the Pyth receiver program (`rec5EK…tFJ`) to write only
  Wormhole-verified updates, Wormhole guardians to sign honestly, and Pyth publishers to
  report real prices. A wrong Pyth price resolves markets wrong.
- **Admin** (the program upgrade authority at `initialize`): can rotate the keeper, change
  the fee destination and grace period, write off allocations, and upgrade the program,
  which means it can do anything. Use a hardware wallet or multisig before mainnet.
- **Keeper**: see above. Trusted for pricing and allocation sizing.
- **Metaplex Token Metadata**: only used at market creation; a failure there only blocks
  new markets.

## Interface changes (for SDK, keeper, deploy)

- `initialize`: new last account `program_data` (this program's `ProgramData`), and the
  signer must be the upgrade authority. Run it from the deploy wallet.
- `sweep_fees`: new last account `vault` (PDA `["vault"]`). Anchor's TS client resolves it
  automatically, so `BackstopClient.sweepFees` needs no change (SDK tests pass). Sweep
  before `end_epoch`, not after.
- `allocate`: new failures `AlreadyTouched`, `MarketExpired`.
- New instruction `abandon_allocation()` (admin). New errors 6036..6038, new events
  `FeeSweepDeferred`, `AllocationAbandoned`. Account layouts are unchanged.

# UP02 review: payout at the touch (UP01)

Reviewed: `programs/backstop` at `bf4b663` (UP01, PR #41) as an attacker would: `payout`,
`collect_payout`, `abandon_payout`, `set_risk_params`, the `RiskState` share-price change in
`deposit` / `withdraw`, the `allocate` caps and the `create_touch_market` guards. Regression
tests: `tests/payout.test.ts` (the "UP02" cases and the extended creation-guard case).
Date: Nov 11, 2026.

## Findings and fixes

| ID | Severity | Finding | Fix |
|---|---|---|---|
| U1 | Medium | The creation guard compared only the Pyth mid price with the barrier. Pyth's `conf` is its own statement of how far the true price may be from `price`; in a fast or thin market the band widens, and a barrier inside it may already be crossed. A keeper (honest one in a wick, or a stolen key choosing among the last 120 s of prints) could open a market that is touched within seconds, seeded at a low YES price, with vault liquidity allocated to it. | `create_touch_market` also checks the edge of the band (`price - conf` for Down, `price + conf` for Up) against the barrier and rejects with `BarrierWithinConfidence` (new error 6055, appended so earlier codes keep their numbers). No account or argument changes. |

No other issue found. What was attacked, and why it holds:

1. **Wrong token, fake `TouchMarket`, fake vault accounts.** `holder_yes` must have mint
   `yes_mint`, and `yes_mint` must equal the YES mint stored in the pm-AMM `Market`, which must
   be `touch_market.pm_market`, and `touch_market` must be this program's PDA for that market.
   A copy of a touched `TouchMarket` owned by anyone else fails the owner check; market A's
   `TouchMarket` with market B's pm-AMM market fails the seeds. `payout_yes` is the ATA of
   `PayoutAuthority`, `vault_usdc` is pinned by `vault.usdc_account`, `holder_usdc` is the ATA
   of `holder_yes.owner`. The PDAs themselves cannot be the holder (`InvalidHolder`). Test:
   "UP02: refuses another market's YES ...".
2. **A YES that might not pay.** `payout` needs `touched` and both the `TouchMarket` and the
   pm-AMM market unresolved. `touched` is never cleared and `resolve` resolves a touched market
   YES; only `MarketAuthority` can resolve, and only through `resolve`. So every YES the vault
   buys pays 1 USDC at `collect_payout`, unless pm-AMM itself fails (trust assumption; then
   `abandon_payout` after 7 days).
3. **Draining the reserve.** A payout moves `usdc_paid` out and adds `amount >= usdc_paid` to
   `payouts_outstanding`, so vault value never falls; the fee (rounded down, at most 1%) stays.
   Loops of "buy YES from the pool after the touch, sell it to the vault" do not lower vault
   value either; they are the existing LP adverse-selection risk (A4), only faster. Test:
   "UP02: buy-YES-after-touch and payout loops ...". Payouts are capped by liquid USDC
   (`ReserveEmpty`); when it runs out holders still claim from pm-AMM at expiry.
4. **Delegation abuse.** Without the holder's signature, `holder_yes.delegate` must be
   `PayoutAuthority` with `delegated_amount >= amount`; the SPL transfer by the delegate
   also decrements the allowance, so nobody can pull more than approved. USDC always goes to
   the ATA of the YES account's owner, never to the caller. Nothing can be pulled before a
   touch (`NotTouched`) or after resolution. A delegation does not reach other markets: each
   YES mint has its own token account.
5. **Share price around payout, collect, settle, end_epoch.** Value = liquid USDC +
   `payouts_outstanding`. `payout` raises it by the fee, `collect_payout` swaps outstanding
   for the same USDC (YES pays exactly 1), `settle` and `end_epoch` do not touch either term.
   Deposits and withdrawals only run while Open and price on the same value, so there is no
   step to sandwich. Donations of YES to the payout ATA or of USDC to the payout USDC ATA end
   up in the vault (a gift to holders) and inflate the `total_collected` statistic only.
   `withdraw` needs liquid USDC (`InsufficientLiquidity`), so a large withdrawal can wait for a
   collect but never takes more than its share.
6. **Settings at extremes.** `reserve_bps` 0..10000 (10000 blocks every allocation),
   `max_allocation_bps` 1..10000, `payout_fee_bps` 0..100, `deposit_cap` 0 = none; all
   admin-only. The epoch base for the caps is taken at the first `allocate` of the epoch and
   cannot move afterwards except by fees swept in, which only add liquid USDC.
7. **Migration on devnet data.** `Config`, `Vault`, `TouchMarket` and `Allocation` layouts are
   unchanged; `RiskState` and `PayoutLedger` are new PDAs. Until the admin calls
   `set_risk_params`, `deposit`, `withdraw`, `allocate` and `payout` fail with
   `AccountNotInitialized`, which is safe. `tests/upgrade.test.ts` runs the new binary against
   dumped devnet accounts. Clients built from the pre-UP01 IDL leave out the `risk` account and
   fail on deposit and withdraw, so the site must be redeployed with the new IDL.

## What a stolen keeper key can do now

New limits since WP11: the creation guards (fresh price, barrier and confidence band not
crossed, `end_ts` within 30 days), one allocation per market, `max_allocation_bps` per
allocation and `reserve_bps` kept liquid. `payout`, `collect_payout` and `abandon_payout` give
the keeper nothing: payouts are permissionless and pay holders at par.

The remaining attack is mispricing: the keeper seeds a market far from fair value (any
`initial_price_bps` in 100..9900) and trades against the vault's liquidity in it. With
`V` the vault value at the first `allocate` of an epoch, `r = reserve_bps / 10000` and
`m = max_allocation_bps / 10000`:

- one market loses at most its allocation: `L_market <= m * V`;
- one epoch loses at most `L_epoch <= (1 - r) * V`, which takes `ceil((1 - r) / m)` markets;
- an epoch cannot end before its markets resolve (at least 300 s after creation, plus
  `grace_secs` for NO), so after `k` attacked epochs at least `r^k * V` is left.

With devnet settings (`r` = 0.3, `m` = 0.2): 20% per market, 70% per epoch. The limits slow
an attacker down but do not cap total loss; rotating the keeper (`set_config`) is still the
answer, and UP08 should add one of the mainnet items below.

## Accepted risks (new)

- **A10 Confidence at the touch.** `record_touch` still uses the mid price (A3); only creation
  looks at the band. Changing the touch rule would change the product (SPEC 9).
- **A11 120 s creation window.** A market can still be touched within seconds if the price
  moves past the barrier and the band between the posted print and the next one. Keeper
  barriers are at least 5% from spot (`PCT_STEPS`), which SOL, BTC and ETH do not move in 120 s
  outside extreme events.
- **A12 Payout liquidity.** Payouts and withdrawals share liquid USDC; when it is gone,
  payouts stop (`ReserveEmpty`) and traders fall back to claiming at expiry.
- **A13 Statistic inflation.** Anyone can donate tokens that `collect_payout` counts in
  `total_collected`. Display `total_payouts` for "paid at the touch".

## Before mainnet (UP08)

1. Admin key on a hardware wallet (or a multisig); deployer = upgrade authority = admin.
2. Separate keeper key, funded only with SOL for rent; never holds vault authority.
3. `set_risk_params` immediately after `initialize` / `init_vault`, with a `deposit_cap`
   sized to the budget, `reserve_bps` >= 3000 and `max_allocation_bps` <= 2000.
4. Start with `LIQUIDITY_SOURCE=wallet` or a small vault until the keeper has run a week;
   then pick one: admin co-signs `start_epoch`, or add a minimum epoch length in `RiskState`
   (it has 64 reserved bytes), so a stolen keeper key loses at most one epoch.
5. Run `tests/upgrade.test.ts` against dumped mainnet accounts before any in-place upgrade.
6. Redeploy the site from the same commit as the program (IDL must match).
7. Re-check pm-AMM's upgrade authority and program hash on mainnet the day of launch.

# HW04 review: Keep me covered (cover plans)

Scope: `programs/backstop/src/plan/`, the `execute_payout` refactor in `vault/payout.rs`, the
swap CPI in `oracle/pm_amm_cpi.rs`. Done as a separate pass after the tests passed, against
the threat list above plus the four HW04 threats. Tests: `tests/plan.test.ts`.

## Findings and fixes

| # | Threat | Finding | Fix / status |
|---|---|---|---|
| H1 | Delegation abuse | `PlanAuthority` is one delegate shared by every owner, so the program is the only thing that separates them. `renew_cover` requires `owner_usdc.owner == plan.owner` and moves the USDC only into that plan's own ATA; the plan PDA's seeds bind it to the owner, so an attacker's plan cannot draw on a victim's approval. | Checked in code; test "rejects every wrong market, price and funding" (Mallory's account under Carol's plan: `NotPlanOwner`). |
| H2 | Delegation abuse | Spend per renewal is capped by `max_premium_usdc`, at most one renewal per expiry (`last_end_ts`, kept across close and reopen), and only while the plan is active and before `plan.end_ts`. Total exposure is bounded by the approved amount, which the app sets to the plan budget. Revoking stops everything. | By design; replay and revoke tested. |
| H3 | Wrong market | A market must have a Backstop `TouchMarket` (only `create_touch_market` makes one, and it creates the pm-AMM market itself), match the plan's feed and side, be untouched and unresolved, sit on the 08:00 UTC daily grid and be the next expiry. Mints and vault are checked against the pm-AMM market data; `dao_usdc` must be owned by pm-AMM's protocol DAO and `creator_usdc` must be `MarketAuthority`'s ATA, so a caller cannot redirect the swap fee. | Checked in code; each rejection tested. |
| H4 | Griefing by a caller: wrong size | A permissionless caller picks `amount_in`. Without a check it could renew with 1 unit and use up the day's renewal. Now the YES received must be within 2% of `cover_usdc` unless exactly `max_premium_usdc` was spent; over-buying is refused too. | Fixed in design (`CoverTooSmall`, `CoverTooLarge`), tested. |
| H5 | Griefing by a caller: blocking accounts | The plan's NO ATA address is predictable. Closing it unconditionally after the swap would let anyone block renewals by sending it 1 NO. | Closed only when empty; otherwise left open. |
| H6 | Integer edges | `cover_usdc * 1.02` could exceed `u64` for an absurd cover and wrap. | `bps_of` saturates. `min_output` uses checked conversion. Distance math is `i128`. |
| H7 | Keeper key theft | `renew_cover`, `payout_plan` take no keeper signature; the keeper has no power over plans. A stolen keeper key can do what any caller can (H8) and nothing more. | By design. |
| H8 | Sandwich by a caller | A caller can buy YES first, renew at the worse price, and sell back. The owner overpays up to `max_price_bps`; the attacker pays pm-AMM's 2% fee each way. | Accepted (A14). The app sets `max_price_bps` to the quoted price plus 25% headroom, not a flat cap, which bounds the loss to about a fifth of one day's premium per renewal. |
| H9 | Payout redirection | `payout_plan` takes the plan's YES ATA (seeded by the plan) as the holder and pays only `plan.owner`'s USDC ATA; the caller gets nothing. Books go through the same `execute_payout` as `payout`. | Tested ("pays only the plan owner"). The `payout` refactor keeps all 13 UP01 tests green. |
| H10 | Stuck funds | Plan YES of a market resolved YES without a payout (empty reserve) would sit in a PDA account. | `release_cover` (owner) moves it to the owner, who claims from pm-AMM. The plan's USDC transit account is empty after each renewal (exact-in swap; tested). |

## Accepted risks (new)

- **A14 Sandwich within the owner's caps** (H8). Moving renewals to a keeper-only signer would
  remove it but make the keeper key matter again (H7); the plan's price cap is the bound.
- **A15 Caller choice inside the band.** Anyone can renew before the keeper with another market
  that also fits the owner's distance band and caps; the owner still gets cover they agreed to.
- **A16 Rent.** `renew_cover` costs the caller about 0.002 SOL for the plan's YES ATA, which is
  not closed (it may still hold YES to pay out or release).
- **A17 One delegate per token account.** An SPL account has a single delegate, so another app's
  `approve` on the same USDC account replaces ours and renewals stop (`PlanNotFunded`); the
  Portfolio shows the plan as unfunded.
