# WP10: Devnet deployment and end-to-end script
**Model:** Sonnet 5.5. **Depends on:** WP03 and WP05 PR A. Re-run after WP04 and WP05 PR B.

## Goal
The program live on devnet, initialized, and a script that proves the whole flow on a real cluster.

## Do
1. `scripts/deploy-devnet.sh`: build, deploy with the keypair at `/mnt/project-files/backstop/keys/backstop-devnet.json`, run `initialize` and `init_vault`, set `fee_destination` to the vault USDC account. Safe to re-run (upgrade if deployed, skip init if initialized).
2. Create a keeper keypair at `/mnt/project-files/backstop/keys/keeper-devnet.json`, fund it with devnet SOL and faucet USDC. If the devnet SOL faucet refuses, stop and report the address that needs funding.
3. `scripts/e2e-devnet.ts`: create a market with a 6-minute window and a barrier just beyond the current Pyth price in the direction most likely to be touched, deposit liquidity, buy cover from a second wallet, wait for a real Pyth update that crosses (or time out and resolve NO), record the touch, resolve, claim. Print every signature and final balances. Exit non-zero on any mismatch.
4. Write `/mnt/project-files/backstop/deploy/devnet.json` with program id, config, vault and authority addresses, RPC used, and deploy signature.

## Done when
- `e2e-devnet.ts` passes twice in a row on devnet, once ending YES and once ending NO.
- `deploy/devnet.json` exists and the README documents redeploy.

## Not in scope
Mainnet. Never use a mainnet RPC for sending transactions in this package.
