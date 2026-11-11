# Traction log (devnet)

Source: `pnpm --filter @backstop/scripts stats` (reads chain only). Devnet money is test money. Backstop is devnet-only; there are no mainnet figures.

Counting rule: a wallet is **outside** only if it is not in `docs/self-wallets.txt` and we have no reason to think it is ours. Wallets we cannot attribute yet are listed as **unattributed** and are not claimed as users in the submission until Rohan or the wallet owner confirms. Trial-faucet claimants from our own test runs are ours.

Targets by Dec 2 (goals, not promises): 25 outside wallets that bought cover, 100 swaps, 1 outside underwriter deposit.

| Date (UTC) | Markets | Swaps | Volume | Fees | Wallets (ours / unattributed / outside) | Touches paid (claims) | Vault TVL | Keeper SOL |
|---|---|---|---|---|---|---|---|---|
| Nov 11 | 93 (15 touched, 30 resolved) | 56 | $438.19 | $8.76 | 5 / 3 / 0 confirmed | 2 ($23) | $743.25 | 5.91 |

## Notes
- Nov 11: baseline. The three unattributed wallets are `6P1rVA23…` (5 swaps, $185), `8S8e2RnF…` (16 swaps, $49) and `AgqsD9iS…` (a trial claim at 15:03 UTC, 1 swap). Probably Rohan's wallet and e2e test wallets; to confirm with Rohan.
- Keeper health ok (47 ticks, no failed ticks); `/api/keeper` matches. Trial treasury holds 12.4 SOL.
