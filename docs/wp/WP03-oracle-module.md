# WP03: Oracle module of the `backstop` program
**Model:** Opus 5.5. **Depends on:** WP01. **Parallel with:** WP02, WP06. **Blocks:** WP04, WP05, WP10.

Read `SPEC.md` sections 2 and 4.1, then the pm-AMM files `doc/api-reference.md` and `anchor/programs/pm_amm/src/instructions/{initialize_market,resolve_market}.rs`.

## Goal
Implement the six oracle instructions in SPEC 4.1 in `programs/backstop/src/oracle/`, with tests.

## Details that matter
- Call pm-AMM by CPI using the vendored IDL (`declare_program!` or hand-built instructions). Do not copy pm-AMM source into our program.
- `MarketAuthority` is a system-owned PDA with no data. It must hold lamports before the CPI because pm-AMM uses it as `payer` for the market, two mints, the vault token account and two Metaplex metadata accounts. Compute the amount needed, transfer it from the keeper in the same instruction, and leave the PDA rent exempt (a zero-data account still needs the minimum balance).
- Check CPI depth: backstop, pm-AMM, Metaplex, System is four levels and must stay within the limit. Prove it in a test.
- `record_touch` must not trust the price account. Check owner equals the Pyth receiver program, discriminator, verification level Full, feed id, publish time window, then compare. Prefer `pyth-solana-receiver-sdk` if it compiles with Anchor 1.0.1. If it does not, define a local Borsh struct that mirrors `PriceUpdateV2` from Pyth's source and link the source file you mirrored in a comment.
- Normalize the Pyth price to e8 using its exponent with checked math. Reject on overflow.
- `resolve` has two valid paths (touched after `end_ts`, or untouched after `end_ts + grace_secs`). Any other call fails.
- All arithmetic checked. No `unwrap` on user-controlled data.

## Tests (in the WP01 harness)
Build `PriceUpdateV2` accounts in tests by writing account data directly with the Pyth receiver as owner. Do not add any test-only instruction or feature flag to the program.
1. Create a Down market, check `TouchMarket` fields and that pm-AMM `market.authority` equals the `MarketAuthority` PDA.
2. `record_touch` succeeds with a price at or below the barrier inside the window.
3. `record_touch` fails for: wrong owner, wrong feed, publish time before start, publish time after end, price above barrier, partial verification, already touched.
4. Up market mirrors 2 and 3.
5. `resolve` fails before `end_ts`. Untouched: fails during grace, then resolves NO. Touched: resolves YES right at `end_ts`.
6. A trader swaps USDC to YES through pm-AMM, the creator fee lands in the authority's USDC ATA, `sweep_fees` moves it to `fee_destination`.
7. After a YES resolution the trader's `claim_winnings` pays 1 USDC per token.
8. Non-keeper cannot create a market. Non-admin cannot `set_config`.

## Done when
All tests pass in CI, the IDL is generated to `packages/sdk/src/idl/backstop.json`, and `programs/backstop/README.md` lists instructions, accounts, errors and events.

## Not in scope
The vault module, the TS client, deployment.
