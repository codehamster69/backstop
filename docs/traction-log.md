# Traction log (devnet)

Source: `pnpm --filter @backstop/scripts stats` (reads chain only). Devnet money is test money. Backstop is devnet-only; there are no mainnet figures.

Counting rule: a wallet is **outside** only if it is not in `docs/self-wallets.txt` and we have no reason to think it is ours. Wallets we cannot attribute yet are listed as **unattributed** and are not claimed as users in the submission until Rohan or the wallet owner confirms. Trial-faucet claimants from our own test runs are ours.

**Hackathon split (from Dec 1):** the hackathon opened Dec 1 2026, 13:30 UTC and only activity after that counts as built during it. From Dec 1 on, log two numbers per row: before and during (`pnpm --filter @backstop/scripts stats` prints both blocks, split at `--since`, default 2026-12-01T13:30:00Z). Rows up to Nov 13 are all "before". Never sum the two into one headline.

Daily snapshots, fast: `pnpm --filter @backstop/scripts stats --during-only` reads only transactions from `--since` on (cached on disk in `scripts/.stats-cache.json`, retries with backoff on 429) and takes the "before" block from `docs/stats-before.json`. That file is written once, by a slow full run: `pnpm --filter @backstop/scripts stats --write-before docs/stats-before.json`. Do not hand-write it. Wallets not in `docs/self-wallets.txt` count as outside, so confirm any new one before quoting it.

Targets by Dec 2 (goals, not promises): 25 outside wallets that bought cover, 100 swaps, 1 outside underwriter deposit.

| Date (UTC) | Markets | Swaps | Volume | Fees | Wallets (ours / unattributed / outside) | Touches paid (claims) | Vault TVL | Keeper SOL |
|---|---|---|---|---|---|---|---|---|
| Nov 11 | 93 (15 touched, 30 resolved) | 56 | $438.19 | $8.76 | 8 / 0 / 0 confirmed | 2 ($23) | $743.25 | 5.91 |
| Nov 12 | 125 (34 touched, 67 resolved) | 59 | $468.29 | $9.37 | 8 / 1 / 0 confirmed | 2 ($23) | $743.25 | 4.73 |
| Nov 13 | 182 (88 touched, 133 resolved) | 59 | $468.29 | $9.37 | 8 / 1 / 0 confirmed | 2 ($23) | $743.25 | 6.62 |

## Notes
- Nov 11: baseline. No unattributed wallets left: `8S8e2RnFhK5rWMJH4KPn9cD3psUV5dTCbJHVVGDNgZVN` (16 swaps, $49) is not Rohan's, matches the buy-and-sell pattern of our e2e runs, and is counted as ours. `6P1rVA23…` is Rohan's own test wallet (confirmed Nov 11), so it is ours. The 15:03 UTC trial claim (`AgqsD9iS…`) was the UP07 production end-to-end test, so it is ours.
- Keeper health ok (47 ticks, no failed ticks); `/api/keeper` matches. Trial treasury holds 12.4 SOL.
- Nov 12: new wallet `5AR4ciVyQWWQ8duQRENS4EvhUpQ8Qxfi6Je7AzYkcVRh` claimed from /try at 15:14 UTC Nov 11 (unique IP hash, 3 swaps, $30, last tx 16:04 UTC). Unattributed: could be Rohan or a test run; not counted as outside until confirmed. Keeper ok (2848 ticks, 0 failed, one Hermes 429 on catch-up, retried). Keeper SOL fell from 5.91 to 4.73 (about 0.036 SOL per market, 32 new markets): needs a top-up from the deployer (12.4 SOL on the trial treasury is separate) within about 4 days.
- Nov 13: no new swaps since Nov 12; still 0 confirmed outside wallets (no new trial claims since Nov 11 15:14 UTC; nothing posted publicly yet). Keeper ok (7460 ticks, 0 failed). Keeper SOL burn is about 2 SOL/day, not 0.36: 57 new markets in 26 hours at ~0.036 SOL rent each (8.73 SOL on Nov 12 08:32 to 6.62 now). At this rate it runs out around Nov 16.
