# @backstop/positions

Read-only Jupiter Perps position reader (mainnet). `getPerpPositions(wallet, { rpcUrl })` returns open SOL, BTC and ETH positions as `PerpPosition[]` (SPEC section 5/7). Never signs or sends.

```
pnpm --filter @backstop/positions demo <wallet>   # RPC from NEXT_PUBLIC_MAINNET_RPC_URL
pnpm --filter @backstop/positions test
```

Errors are `PositionsError` with `code`: `RPC_FAILED`, `INVALID_WALLET`, `DECODE_FAILED`. A wallet with no positions returns `[]`.

## How it works
1. `getProgramAccounts` on `PERPHjGBqRHArX4DySjwM6UJHiR3sWAatqfdBS2qQJu`, filtered by the `Position` discriminator and `owner` (offset 8). Closed positions have `sizeUsd = 0` and are dropped.
2. `getMultipleAccounts` for the `custody` and `collateralCustody` of each position. The asset comes from the custody's mint (wSOL, wBTC, wETH); anything else is skipped.
3. `liqPrice`: liquidated when `collateral - borrowFee - closeFee < size / maxLeverage`. With `k = (collateral - borrowFee - closeFee - size/maxLeverage) / size`: long `entry * (1 - k)`, short `entry * (1 + k)`. `maxLeverage` and the close fee (`decreasePositionBps`) come from the custody, the borrow fee from `collateralCustody.fundingRateState.cumulativeInterestRate` minus the position's snapshot (rate power 1e9). Accrual since the custody's last update is not included. `leverage = sizeUsd / collateralUsd`.

## Sources
- Account pages: https://developers.jup.ag/docs/perps/position-account, /custody-account, /pool-account, /position-request-account
- IDL and parsing samples (linked from Jupiter's docs): https://github.com/julianfssen/jupiter-perps-anchor-idl-parsing
- Jupiter Perps API, used as ground truth for fixtures: https://perps-api.jup.ag/v1/docs

Jupiter's docs do not publish the liquidation formula; it was derived from the account fields and checked against `liquidationPrice` from the API. Live accounts are 216 bytes against the IDL's 210, but all offsets we read matched byte for byte, so the extra bytes are ignored. If Jupiter changes the prefix layout, `DECODE_FAILED` or the fixture test will catch it.

## Fixtures
`fixtures/jupiter-positions.json` holds raw bytes of three real mainnet positions (SOL long, SOL short, BTC short) and their custodies, plus the API's values at capture time. Tests assert entry, size and collateral within 0.5%, liquidation price within 1%. Refresh with `node scripts/capture-fixtures.mjs <wallet>:<positionPubkey> ...`.

## Note
`PerpPosition` and `Asset` are declared locally in `src/types.ts` (identical to SPEC section 5) because `@backstop/core` is built in parallel in WP02. Replace with an import once it merges.
