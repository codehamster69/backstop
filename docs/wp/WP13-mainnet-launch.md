# WP13: Mainnet launch
**Model:** Sonnet 5.5. **Depends on:** WP10 and WP11 done, and Rohan's explicit go-ahead in the thread. **Parallel with:** WP12.

This package spends real money and cannot be undone. Do nothing on mainnet until Rohan has approved in this thread and funded the wallets. Private keys for mainnet stay on Rohan's device. Never copy them into project files, the repo, or a message.

## Needs from Rohan
- A deployer wallet with enough SOL for program rent (estimate it from the built `.so` size with `solana rent`, and report the number before asking).
- A keeper wallet with a little SOL for fees and market creation (each market costs rent plus two Metaplex metadata fees, measure it on devnet and report).
- USDC for seed liquidity. Suggested start: 50 USDC per market, three to five SOL markets.

## Do
1. Report the exact SOL and USDC needed, then wait for approval.
2. Deploy with a fresh mainnet program keypair generated on Rohan's device. Initialize. Set upgrade authority to Rohan's wallet.
3. Run the keeper with `ASSETS=SOL`, daily expiries, `LIQUIDITY_SOURCE=wallet` first. Switch to the vault only after one full epoch has passed cleanly on devnet.
4. Point a second Vercel deployment at mainnet. Add a clear "unaudited, use small amounts" notice.
5. Write `/mnt/project-files/backstop/deploy/mainnet.json` with public addresses only.

## Done when
One market has gone through its full life on mainnet with at least one real cover purchase, and `scripts/stats.ts` reports it.
