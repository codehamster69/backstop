# Why Backstop is built on pm-AMM (bounty write-up)

Backstop sells a cover that pays 1 USDC if a Pyth price touches a barrier before expiry. That payoff is a binary touch option, and it needs a market that can quote it, hold it, and settle it without us picking the winner. pm-AMM is that market. This page says why, what Backstop adds, and what the chain shows so far.

## Why a pm-AMM fits threshold markets on a random-walk price

A touch market on SOL/USD is a bet on a path of a price that behaves like a random walk. Its fair price is not fixed: it falls toward 0 or rises toward 1 as the clock runs and as the price moves. The pm-AMM is designed for exactly this kind of market (the Paradigm pm-AMM, Moallemi and Robinson, 2024, as implemented by the pm-AMM program). Its liquidity decays as `L_eff = L0 * sqrt(time remaining)`, which is what a Brownian price implies, so the pool's loss versus rebalancing is uniform over the life of the market instead of piling up at the end.

How that compares for this product:

| Design | Problem for a touch cover |
|---|---|
| Order book | Needs a market maker per barrier, per expiry. Backstop lists a ladder of barriers every day, and most of them would sit with no quote. A pool always quotes. |
| LMSR | Its liquidity parameter is fixed. Near expiry, when a touch market's price jumps toward 0 or 1, a fixed depth either leaves the maker exposed or the market too thin to trade. |
| Parimutuel pool | Payout is unknown until the end, so a trader cannot be told "pay this, get that". A cover needs a quoted payout at purchase. |
| pm-AMM | Always quotes, depth follows the time left, and each YES token pays exactly 1 USDC at resolution. The quote is a sentence with numbers: pay a premium now, get a known payout if the line is touched. |

These are design arguments, not measurements. We did not run a head-to-head test against the other designs.

## What Backstop adds to pm-AMM

1. **Trustless oracle resolution.** pm-AMM lets one `market.authority` resolve a market. Backstop makes that authority a program-derived address (`MarketAuthority`) that only the Backstop program can sign for. The program resolves from a verified Pyth price update (`record_touch` checks the Pyth receiver as the account owner, Full verification, the feed id, the time window and the barrier), and then `resolve` calls pm-AMM's `resolve_market`. No person can resolve a Backstop market. pm-AMM refuses early resolution, so touches are latched and applied at expiry, with a grace period for late proofs.
2. **Creator fees routed to the people carrying the risk.** pm-AMM pays no swap fees to liquidity providers. Half of the 2% swap fee goes to the market creator's USDC account. Because the creator is our PDA, that half lands in its token account, and `sweep_fees` moves it into the underwriter vault, which raises the share price. Fees are only swept while the vault is Live, so nobody can deposit, sweep, and withdraw to snipe them (security finding F3).
3. **A vault over pm-AMM liquidity.** Underwriters hold shares of one USDC vault. The keeper allocates it as pm-AMM liquidity into Backstop markets only, and `settle` claims the residual tokens and winnings after resolution.
4. **A ladder generator.** The keeper prices each barrier with `touchProbability` and seeds the market at that probability, so a new market opens near a sensible price instead of 50%.

Backstop is not in the trade path. A buy is a plain pm-AMM `swap`, so Backstop markets are visible to anything that already reads pm-AMM.

## Usage from chain

All figures are from `scripts/stats.ts` run on Nov 11, 2026 at 03:57 UTC. The raw output is saved in [stats-snapshot.txt](stats-snapshot.txt). To refresh it: `pnpm --filter @backstop/scripts stats`.

| Metric (devnet) | Value |
|---|---|
| Backstop markets created | 13 |
| Markets touched | 2 |
| Markets resolved | 7 |
| Markets active at the time | 6 |
| Swaps | 6 (5 buys, 1 sell) |
| Swap volume, USDC leg | $26.17 |
| Swap fees (2%) | $0.52 |
| Creator half of fees (routed to the vault) | $0.26 |
| Unique swapping wallets | 1 |
| Swaps from wallets that are not ours | 0 |
| Vault | open, epoch 5, TVL $655.13, share price 1.0085 |

Read these honestly:

- **They are devnet figures in pm-AMM's mock USDC.** It is test money.
- **Every swap is ours.** The single wallet is our own test trader. There are no outside users and no organic volume yet.
- **Mainnet: not deployed.** `scripts/stats.ts` checks mainnet for the program account and reports it missing, so there are no mainnet figures. We make no traction claim for mainnet.

What the devnet runs do show is that the whole path works with pm-AMM unchanged: markets created through a PDA authority, trades, a verified-price touch, resolution by our program, winnings claimed, and the vault's allocation settled, for both a paid and a lapsed outcome. The transaction signatures are in the README.

## Risks that come with building on pm-AMM

- pm-AMM is unaudited and upgradeable by a single key that we do not control. Backstop cannot defend against a malicious upgrade. Any mainnet launch must stay small.
- `withdraw_liquidity` returns YES and NO tokens, not USDC, and is rejected after resolution. The vault therefore leaves markets only through `settle`.
- After a touch the pool keeps trading until resolution, and arbitrageurs buy cover from it. This is a loss for liquidity providers by design, which is why the vault is kept small.

The full list, with the security review of the Backstop program, is in [SECURITY.md](SECURITY.md).
