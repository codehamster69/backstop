# Code walkthrough script (5 minutes maximum)

Voice lines are the quoted paragraphs that start with `>`. They total about 500 words, which is 3 minutes 20 seconds at 150 words per minute, leaving time for scrolling and for the terminal. The word count is checked in the WP12 pull request.

Record the screen in an editor with the repo open. Each scene names the file to show.

## 1. Layout (0:00 to 0:30)

Show: the repo tree, then `programs/backstop/README.md`.

> Backstop is one Anchor program with two modules, oracle and vault, plus a TypeScript core, SDK, keeper, and web app. The program README lists every account, instruction, error and event. The contract between all packages is SPEC dot md, and the security review is in docs slash SECURITY.

## 2. create_touch_market (0:30 to 1:20)

Show: `programs/backstop/src/oracle/create_touch_market.rs` and the CPI in `pm_amm_cpi.rs`.

> The keeper calls create touch market. The program moves lamports to the MarketAuthority PDA to cover rent, then calls pm-AMM's initialize market, signed by that PDA. So the PDA, not a person, is the market's authority, and only this program can ever resolve it. Then it writes a TouchMarket account: the Pyth feed, the direction, the barrier, and the time window. A TouchMarket only exists for markets made this way, and every later instruction relies on that.

## 3. record_touch (1:20 to 2:10)

Show: `record_touch.rs` and the price normalization in `pyth.rs`.

> Record touch is permissionless. It takes a Pyth price update account and checks, in order: the account is owned by the Pyth receiver, verification level is Full, the feed matches, and the publish time is inside the window. Then it normalizes the price to eight decimals with checked math and compares it to the barrier. Rounding can never create a touch. If it passes, the program latches the touched flag and stores the price and time. We use the raw price, not the confidence band, and we say that in the risk section.

## 4. resolve (2:10 to 2:50)

Show: `resolve.rs`.

> Pm-AMM refuses to resolve before the end time, so touches are latched and applied at expiry. Resolve is also permissionless. It is allowed once the end time has passed, and either the market was touched, or a grace period has also passed. The grace period lets anyone post a late proof of a touch that happened inside the window. Then the program calls pm-AMM's resolve market, YES if touched, NO if not.

## 5. Vault epoch (2:50 to 3:35)

Show: `vault/allocate.rs`, `settle.rs`, `end_epoch.rs` and `oracle/sweep_fees.rs`.

> The vault is share based. The first deposit locks a small amount of shares forever to block inflation attacks. An epoch starts, the vault is Live, and deposits and withdrawals close. Allocate puts vault USDC into one pm-AMM market as liquidity, and refuses markets that are already touched or expired. Settle claims the liquidity back after resolution. When every allocation is settled, end epoch reopens the vault. Fees swept from the MarketAuthority only move while the vault is Live, so nobody can snipe them.

## 6. Keeper (3:35 to 4:10)

Show: `services/keeper/src/tick.ts` and `jobs/` (listMarkets, watchTouches, catchUp, resolveExpired, settleAndSweep).

> The keeper is a stateless loop. It lists markets from a volatility based barrier ladder, records touches from Pyth, catches up from price history after downtime, resolves, settles, and sweeps fees. It has no special power over outcomes. The security doc is direct about its real risk: a stolen keeper key can create mispriced markets and drain allocated vault money, so that key must be protected before mainnet.

## 7. Tests (4:10 to 4:40)

Show: the tests folder, then a terminal running the tests.

> Integration tests run in LiteSVM against the real pm-AMM, Pyth receiver and Metaplex binaries, vendored from devnet. There is a regression test for every security finding, and an end-to-end script that ran both outcomes on devnet. Build and test with pnpm.

## 8. Close (4:40 to 5:00)

> That is Backstop. Everything shown is on devnet. The docs list what is untested, and the pull requests show every decision.
