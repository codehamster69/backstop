# WP02: `@backstop/core` math and types
**Model:** Haiku 5.5. **Depends on:** WP01. **Parallel with:** WP03, WP06.

Read `SPEC.md` section 5. That section is the full interface. Implement exactly those exports in `packages/core/`.

## Do
1. Export the types exactly as written.
2. Implement `touchProbability`, `seedPriceBps`, `barrierLadder`, `selectCoverMarket`, `coverTokens`, `marketName`.
   - `Phi` is the standard normal CDF. Use an erf approximation accurate to 1e-7.
   - `barrierLadder(spot, pctSteps, tick)`: for each step `s` (for example 0.05) emit a Down barrier at `spot*(1-s)` and an Up barrier at `spot*(1+s)`, each rounded to the nearest `tick`. Drop duplicates.
   - `selectCoverMarket`: ignore markets that are resolved, touched, of the wrong asset or direction, or with `endTs <= now`. Apply the barrier rule in the spec comment.
   - `coverTokens`: `coveragePct` is 0..1. Round down to 2 decimals.
3. No dependencies on Solana libraries. No I/O.

## Done when
- Unit tests cover every row of the test vector table in SPEC section 5 (tolerance 1e-5 on p, exact on bps).
- Tests cover: long picks a Down market at or above liq price, short picks an Up market at or below liq price, null when nothing qualifies, `marketName` never exceeds 64 bytes for prices up to 9,999,999.99.
- `pnpm --filter @backstop/core test` passes.
