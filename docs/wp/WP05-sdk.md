# WP05: `@backstop/sdk` TypeScript client
**Model:** Sonnet 5.5. **Depends on:** WP02 and WP03 merged. Vault methods need WP04. **Blocks:** WP07, WP09, WP10.

Read `SPEC.md` sections 2, 5 and 6, and the pm-AMM SDK reference `packages/sdk/llms.txt`.

## Goal
Implement `BackstopClient` exactly as in SPEC section 6, in `packages/sdk/`.

## Do
1. Ship in two PRs. PR A: reads, trader and oracle keeper methods (needs WP03 only). PR B: vault methods (after WP04).
2. Use `@pm-amm/sdk` for every pm-AMM call (swap, claim, market reads). First verify its `PROTOCOL_DAO` constant as described in SPEC section 2.
3. `fetchTouchMarkets` loads all `TouchMarket` accounts, joins each with its pm-AMM market, and fills `yesPrice` and `liquidityUsd` from pool state. Map feed id to asset with the table in SPEC section 2.
4. `quoteCover(market, tokens)`: find the smallest USDC `amountIn` whose YES output is at least `tokens`, by binary search over the pm-AMM SDK's own swap estimate. Do not re-derive the pm-AMM curve. Include the 2% fee. Set `min_output` from `maxSlippageBps` in `buyCover`.
5. `createTouchMarket` picks `market_id` from a random u64, builds the name with `marketName`, converts the barrier to e8.
6. `recordTouch` takes an already posted price update account. Also export a helper `postAndRecordTouch(touchMarket, hermesUpdateBase64)` that uses `@pythnetwork/pyth-solana-receiver` to post the update and call `record_touch` in one transaction.
7. Export PDA derivation helpers and typed account decoders.

## Done when
- Integration tests in the WP01 harness, driven only through `BackstopClient`: create market, quote, buy cover, record touch, resolve, claim. Then the full vault epoch from WP04 test 3.
- `quoteCover` output matches the tokens actually received on chain within 0.5%.
- `pnpm --filter @backstop/sdk build` emits ESM and CJS with types.
