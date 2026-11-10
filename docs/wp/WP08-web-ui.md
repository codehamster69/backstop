# WP08: Web app UI with mock data
**Model:** Sonnet 5.5. **Depends on:** WP02. **Parallel with:** WP04, WP05.

Read `SPEC.md` sections 1, 5 and 6.

## Goal
The complete Next.js interface in `apps/web/`, running against a mock data layer, so wiring it to chain later is a swap of one module.

## Do
1. Next.js App Router, TypeScript, Tailwind, Solana wallet adapter. Dark, trading-terminal look. Desktop first, usable on mobile.
2. Put all data access behind one interface in `apps/web/lib/data.ts` whose methods have the same names and types as `BackstopClient` reads and actions, plus `getPerpPositions`. Provide `MockData` implementing it with realistic fixtures. Select it with `NEXT_PUBLIC_DATA=mock`.
3. Pages:
   - `/` Protect. Input: connected wallet, or paste any wallet address, or enter a position by hand (asset, side, size, collateral, entry, liquidation price). Shows each position as a card with liquidation price and distance to it. Each card has a coverage slider (25 to 100% of collateral) and shows the selected market, premium in USDC, premium as % of collateral, payout, expiry, and a "Protect position" button. If no market fits, say which barrier is missing.
   - `/markets` Table of all touch markets: asset, direction, barrier, expiry countdown, YES price as implied touch probability, liquidity, status (active, touched, resolved YES or NO). Row opens a detail view with buy and sell.
   - `/portfolio` Covers held, current value, status, and "Claim" for resolved YES.
   - `/underwrite` Vault: TVL, share price, epoch state, the user's shares, deposit and withdraw. Explain in two sentences that deposits open between epochs and that underwriters lose when barriers are touched.
   - `/how-it-works` One page: the touch rule, Pyth resolution, the grace period, payout at expiry, risks.
4. Every action shows pending, success with an explorer link, and error states. Slippage setting defaults to 1%.
5. A banner states the cluster. On devnet include a "Get test USDC" link to the pm-AMM faucet.

## Done when
- `pnpm --filter web build` passes and all five pages work with `NEXT_PUBLIC_DATA=mock`.
- Playwright tests cover: manual position to quote, paste wallet to positions, buy flow to success state, claim flow.
- Screenshots of each page are attached to the PR.

## Not in scope
Real chain calls. That is WP09.
