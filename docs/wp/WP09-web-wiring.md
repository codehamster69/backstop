# WP09: Wire the web app to chain and deploy it
**Model:** Sonnet 5.5. **Depends on:** WP05 (both PRs), WP06, WP08, WP10.

## Goal
Replace the mock data layer with real data and ship the app on devnet.

## Do
1. Add `ChainData` in `apps/web/lib/data.ts` implementing the same interface with `BackstopClient` and `getPerpPositions`. Positions always read from `NEXT_PUBLIC_MAINNET_RPC_URL`. Markets read from `NEXT_PUBLIC_CLUSTER`.
2. Keep `MockData` working. Do not change page components except to fix bugs.
3. Cache market reads for 15 seconds and pause polling when the tab is hidden.
4. Add a small stats strip on `/markets`: number of markets, total liquidity, covers outstanding. Compute from accounts already fetched.
5. Deploy to Vercel with devnet settings from `/mnt/project-files/backstop/deploy/devnet.json`.

## Done when
On the deployed devnet URL, with a fresh wallet funded from the faucet:
- paste a mainnet wallet that has a Jupiter Perps position and see a real quote,
- buy cover, see it in Portfolio, sell part of it,
- deposit to and withdraw from the vault while it is Open,
- claim on a market the keeper resolved YES.
Record these in a short screen capture and attach it with the URL.
