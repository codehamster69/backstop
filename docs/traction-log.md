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

Split at the hackathon start (Dec 1 13:30 UTC). `stats --since` is not merged yet (HW01), so the during-window figures below come from per-wallet first and last transaction times, checked by hand.

| Date (UTC) | Window | Swaps | Volume | Wallets outside (confirmed) / unattributed | Touches paid |
|---|---|---|---|---|---|
| Dec 1 18:04 | before Dec 1 13:30 | 66 to 68 | about $538 | 0 / 4 (3LELc…, 5pQ8e…, 5AR4c…, 8G2Dk…) | 2 ($23) |
| Dec 1 18:04 | during (since 13:30) | 1 to 3 | $10 to $25 | 0 / 2 (FgWzN… 1 buy at 15:05; 8G2Dk… last swap 16:12) | 0 |

Cumulative on Dec 1 18:04: 187 markets (89 touched, 172 resolved), 69 swaps, $553.45 volume, $11.07 fees, vault TVL $744.72, 2 claims ($23), keeper SOL 6.46, trial treasury 10.39 SOL (keep 9).

| Dec 6 07:41 | before Dec 1 13:30 | 67 | $543.29 | 0 / 4 (unchanged) | 2 ($23) |
| Dec 6 07:41 | during (since 13:30), `stats --during-only` | 9 (8 buys, 1 sell) | $46.42 | 0 confirmed / 4 unattributed (`FgWzN…`, `2zwkq…`, `2TtA8…`, `GHQpg…`); 1 ours (trader) | 0 |

Cumulative Dec 6 07:41: 239 markets (113 touched, 220 resolved), vault TVL $744.88, 2 claims ($23). The 4 unattributed wallets made 6 of the 9 swaps in the window ($45 volume); the ours wallet made 3 ($1.42).


## Notes
- Nov 11: baseline. No unattributed wallets left: `8S8e2RnFhK5rWMJH4KPn9cD3psUV5dTCbJHVVGDNgZVN` (16 swaps, $49) is not Rohan's, matches the buy-and-sell pattern of our e2e runs, and is counted as ours. `6P1rVA23…` is Rohan's own test wallet (confirmed Nov 11), so it is ours. The 15:03 UTC trial claim (`AgqsD9iS…`) was the UP07 production end-to-end test, so it is ours.
- Keeper health ok (47 ticks, no failed ticks); `/api/keeper` matches. Trial treasury holds 12.4 SOL.
- Nov 12: new wallet `5AR4ciVyQWWQ8duQRENS4EvhUpQ8Qxfi6Je7AzYkcVRh` claimed from /try at 15:14 UTC Nov 11 (unique IP hash, 3 swaps, $30, last tx 16:04 UTC). Unattributed: could be Rohan or a test run; not counted as outside until confirmed. Keeper ok (2848 ticks, 0 failed, one Hermes 429 on catch-up, retried). Keeper SOL fell from 5.91 to 4.73 (about 0.036 SOL per market, 32 new markets): needs a top-up from the deployer (12.4 SOL on the trial treasury is separate) within about 4 days.
- Nov 13: no new swaps since Nov 12; still 0 confirmed outside wallets (no new trial claims since Nov 11 15:14 UTC; nothing posted publicly yet). Keeper ok (7460 ticks, 0 failed). Keeper SOL burn is about 2 SOL/day, not 0.36: 57 new markets in 26 hours at ~0.036 SOL rent each (8.73 SOL on Nov 12 08:32 to 6.62 now). At this rate it runs out around Nov 16.
- Dec 1: baseline for the window. 10 swaps ($85) appeared since Nov 13: wallets `3LELc…` (Nov 26), `5pQ8e…` (Nov 29), `8G2Dk…` (from Nov 30), `FgWzN…` (Dec 1 15:05). None is in `self-wallets.txt`, none is confirmed as outside: they stay unattributed until Rohan or the owner confirms (sandbox test runs from other build threads today are possible). Confirmed outside wallets: 0. Keeper `/status` shows degraded (67 failed ticks in a row; `payoutTouched` scan aborted by the RPC), handed to HW02. OrbitFlare has no transaction history, Helius server key is exhausted, so stats runs on the public devnet RPC (slow, 429s); HW02 should give the stats script a history-capable RPC.
- Dec 1 (attribution check): none of the four unattributed wallets is one of our keypairs (deployer, keeper, trader, faucet treasury, program key checked against `/mnt/project-files/backstop/keys`). `3LELc…`, `FgWzN…` and `8G2Dk…` were each created by a first transaction signed by `EftrgEw3B744jSihxjrWcX7pW7Y6WTxBJw7RhrGbU2vi` (not ours; looks like a shared faucet or sponsor). `5pQ8e…` signed its own first transaction. HW03's test buy used the test trader, which is already in `self-wallets.txt`. So they are not ours by key, but they are not confirmed outside users either: they stay "unattributed" until the owner confirms or `EftrgEw…` is identified.
- Dec 6 07:41 (FN01): three wallets are new since Dec 1 18:04: `2zwkqP2c…` (46 txs, last Dec 2 11:41), `2TtA8xhQ…` (3 txs, Dec 2 11:57), `GHQpgJDp…` (4 txs, Dec 4 to Dec 5, 2 buys, $20). None is one of our keypairs (all files in `/mnt/project-files/backstop/keys` checked). All three, like `3LELc…`, `FgWzN…` and `8G2Dk…`, were first funded by `EftrgEw3B744jSihxjrWcX7pW7Y6WTxBJw7RhrGbU2vi`. That address is not ours: it is a public mint authority that mints mock USDC and creates token accounts for a stream of wallets (1,000 transactions in the last 20 hours, one every minute or two), so it is pm-AMM's public devnet mUSDC faucet, not a Backstop sponsor. Meaning: these wallets came through pm-AMM's own tooling, which is evidence they are not our test runs, but there is still no proof they are people who found Backstop. They stay "unattributed" and are never counted as confirmed outside users.
- Dec 6 (FN01 funnel check): `/try` was broken for everyone. `GET` and `POST /api/faucet` answered "Could not read the faucet right now" because the faucet reads claim history from the first RPC in `PROOF_RPC_URL` (OrbitFlare, which has no transaction history: error -32011). That has been the case since PR #76 (Dec 2). Fixed on branch `wp/fn01-traction-sprint` by reading history through the failover list; needs a merge to deploy. No claims have been possible since Dec 2, which also explains why nobody new has claimed from /try.
- Dec 6 (FN01): the cover links (`/api/actions/cover/*`, so the Blink and share pages) also answered 502 for every key since HW02. `serverConnection()` in `apps/web/lib/coverServer.ts` passed `PROOF_RPC_URL` straight to `new Connection`, but the production value is a comma list (OrbitFlare, then public). Same branch fixes it by taking the first entry of the failover list. Cause is inferred from the code and the symptoms (a market-address key also 502s, OrbitFlare itself answers fine from here), and is confirmed only once the deploy shows 200.
- Dec 6 08:45 (FN01, after PR #89 deployed): `/api/faucet` answers 200 again and a claim from the build sandbox sent 0.02 SOL + 50 test USDC to a throwaway wallet (`AFdPxgLW…`, in `self-wallets.txt`). Cover links answer again (`sol-daily-10x-long` returns the "SOL touches $55.50 or lower" line; `sol-daily-20x-long` is 404 because no funded line sits that far out right now). Browser run on the live site with that wallet: connect, buy $5 cover and sell half both confirmed. The run stopped at the `/underwrite` deposit step (button stayed disabled; not part of the first-time buyer path, not investigated). Portfolio view was not re-walked.
