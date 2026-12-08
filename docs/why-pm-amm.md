# Why Backstop is built on pm-AMM (bounty write-up)

Backstop sells a cover that pays 1 USDC if a Pyth price touches a barrier before expiry. That payoff is a binary touch option. It needs a market that can quote it, hold it and settle it without us picking the winner. pm-AMM is that market. This page follows the bounty's six criteria in their order. Items marked **LATER PASS** depend on outside-user work (UP07, UP09) and will be filled with real numbers or left out.

## 1. Traction

**During the hackathon window (Dec 1 13:30 UTC onward) comes first and is never summed with the November figures below.** From [/proof](https://backstop.hokora.xyz/proof), Dec 8 06:38 UTC: 21 swaps, $69.26 volume, $1.39 fees (creator half about $0.70), 8 swaps from 6 wallets not in our project list (unverified, not claimed as independent users), 1 payout at the touch ($49.99). The table below is the November baseline.

Baseline facts as of Nov 11, 2026 (snapshot: [stats-snapshot.txt](stats-snapshot.txt), from `scripts/stats.ts`):

| Metric (devnet, test money) | Value |
|---|---|
| Backstop markets created | 13 |
| Swaps / volume | 6 / $26.17 mock USDC |
| Swap fees (2%) / creator half | $0.52 / $0.26 |
| Unique swapping wallets | 1 |
| Wallets that are not ours | 0 (**LATER PASS**: UP09 outside-user numbers, if any) |
| Paid at the touch on chain | 1 run, 19.999986 USDC |

Devnet is deliberate scope: it is pm-AMM's mock USDC, which is test money, and every swap so far is ours. We claim no outside usage and no mainnet usage. Mainnet is the step after the hackathon, only if Backstop wins.

Context that makes small numbers matter: pm-AMM's mainnet program had 134 transactions in total and none since mid October 2026 (checked Nov 11 on chain). Backstop has no mainnet transactions, so its share of pm-AMM's mainnet activity is zero by design until the post-hackathon launch.

## 2. Why pm-AMM, for a short-dated touch market specifically

A touch market on SOL/USD is a bet on a path of a price that behaves like a random walk. Its fair price falls toward 0 or rises toward 1 as the clock runs and as the price moves. The pm-AMM (Paradigm, Moallemi and Robinson, 2024) is built for this: liquidity decays as `L_eff = L0 * sqrt(time remaining)`, which is what a Brownian price implies, so the pool's loss against rebalancing is spread evenly over the life of the market instead of piling up at the end.

| Design | Problem for a daily touch cover |
|---|---|
| Order book | Needs a market maker per barrier per expiry. Backstop lists a ladder of barriers every day and most would have no quote. A pool always quotes. |
| LMSR | Fixed liquidity parameter. Near expiry the price jumps toward 0 or 1, and fixed depth either exposes the maker or leaves the market too thin. |
| Constant-product (x*y=k) | Built for a price that can wander without bound. A binary price lives between 0 and 1 and must converge, so liquidity wasted on far prices makes quotes expensive and the pool's loss is back-loaded. |
| Parimutuel | Payout unknown until the end. A cover needs a quoted payout at purchase. |
| pm-AMM | Always quotes, depth follows the time left, each YES pays exactly 1 USDC. A quote is a sentence with numbers. |

These are design arguments, not measurements. We did not run a head-to-head test.

## 3. Narrative

"Liquidation, covered." A 20x SOL long hit its liquidation price on 28 of the last 180 days, and on 13 of those the price was back above the line within an hour (wick report from Pyth 1-minute history, [method](../apps/web/lib/wick-report.json)). Nothing sold protection against that. A prediction market is the only instrument that pays on a path event, so the product is a prediction market with a perp trader as its customer.

## 4. Depth of integration

1. **PDA market authority.** pm-AMM lets one `market.authority` resolve. Ours is the `MarketAuthority` PDA, so only the Backstop program can resolve any Backstop market.
2. **Oracle resolution.** `record_touch` checks the Pyth receiver as account owner, Full verification, the feed id, the time window and the barrier (and creation rejects a barrier inside the price's confidence band). `resolve` calls pm-AMM's `resolve_market`. No person resolves.
3. **LP vault.** Underwriters hold shares of one USDC vault that the keeper allocates as pm-AMM liquidity into Backstop markets only, with a liquid reserve and a per-allocation cap. `settle` claims residual tokens and winnings.
4. **Fee routing.** Half the 2% swap fee goes to `market.authority`; `sweep_fees` moves it into the vault, only while the vault is Live so nobody can snipe it (finding F3).
5. **Payout at the touch, built around pm-AMM's no-early-resolution rule.** pm-AMM refuses `resolve_market` before `end_ts`, so a touch is latched and applied at expiry. A latched touch is certain, so the vault buys the YES at 1 USDC from its reserve (`payout`) and claims from pm-AMM at expiry (`collect_payout`). The buy approves a PDA delegate so the keeper pays with no click. This is the part that makes the pm-AMM product behave like insurance. Reviewed in [SECURITY.md](SECURITY.md) (UP02).

Backstop is not in the trade path: a buy is a plain pm-AMM `swap`, so Backstop markets are visible to anything that reads pm-AMM.

## 5. Product today

Live at https://backstop.hokora.xyz on devnet: paste a wallet or enter a position, get a quote, buy, sell, deposit to the vault, withdraw, a live price chart with cover lines, transaction history, a keeper status page, and risks, fees and terms pages. Buy, sell and vault flows pass in a real browser with a test wallet. Payout at the touch ran end to end on devnet (signatures in the README). The keeper runs always-on on Railway with a public status page; the one-click trial (UP07) is **LATER PASS**.

## 6. Standalone potential

The same primitive covers any asset with a Pyth feed: short squeezes, stablecoin depegs, borrow liquidations. The product needs only a barrier, an expiry and a feed. Daily expiries are the main product: covering a 10x long (line about 9% away) costs roughly 2.4% of the covered amount for one day at 80% volatility, against about 40% for a week.

## What we would ask of pm-AMM

An early-resolution hook: let `market.authority` resolve before `end_ts` when the outcome is already certain. It would remove the latch, the grace period and the vault's `payout` workaround, make touched cover pay by plain `claim_winnings` the moment a barrier is hit, and open the same design to every one-way-barrier market. We built the workaround to show the demand; the hook is the cleaner path.

## Risks that come with building on pm-AMM

- pm-AMM is unaudited and upgradeable by a single key we do not control. Any later mainnet launch must stay small.
- `withdraw_liquidity` returns YES and NO tokens, not USDC, and is rejected after resolution, so the vault leaves markets only through `settle`.
- After a touch the pool keeps trading until resolution and arbitrageurs buy cover from it. This is a loss for liquidity providers by design, which is why the vault is kept small and why `payout` never lowers vault value.

Full list and the program's security review: [SECURITY.md](SECURITY.md).
