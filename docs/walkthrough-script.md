# Code walkthrough script (5 minutes maximum)

Voice lines are the quoted paragraphs that start with `>`. They total about 450 words, about 3 minutes at 150 words per minute, leaving time for scrolling and the terminal. Record the screen in an editor with the repo open. Each scene names the file to show.

## 1. Layout (0:00 to 0:25)

Show: the repo tree, then `programs/backstop/README.md`.

> Backstop is one Anchor program with an oracle module and a vault module, plus a TypeScript core, SDK, keeper and web app. The program README lists every account, instruction, error and event. SPEC dot md is the contract between packages.

## 2. Create and latch (0:25 to 1:15)

Show: `oracle/create_touch_market.rs`, `record_touch.rs`, `pyth.rs`.

> The keeper calls create touch market. A PDA, not a person, becomes pm-AMM's market authority, so only this program can resolve it. Creation needs a fresh Pyth price and rejects a barrier already crossed, even at the edge of the price's confidence band. Record touch is permissionless. It checks the Pyth receiver owns the account, verification is Full, the feed and time window match, normalizes to eight decimals with checked math, and latches the touch.

## 3. Latch then resolve (1:15 to 1:55)

Show: `resolve.rs`.

> Pm-AMM refuses to resolve before the end time, so touches are latched and applied at expiry. Resolve is permissionless: YES if touched, otherwise NO after a grace period that lets a late proof of an in-window touch count.

## 4. Payout at the touch and why it is safe (1:55 to 3:00)

Show: `vault/payout.rs`, `collect_payout.rs`, then `docs/SECURITY.md` section "UP02 review".

> Because the touch is latched and only our PDA can resolve, a touched YES is certain to pay one dollar. So payout lets the vault buy it at one dollar from a liquid reserve. At purchase the trader approves our PDA as delegate, so the keeper pays with no click. The vault records the YES as outstanding at full value, so share price never drops, and collect payout claims it from pm-AMM after resolution. Payouts are capped by liquid USDC. If the reserve is empty, holders claim at expiry. Our review found one real issue here: a barrier inside the confidence band could open an already-touched market. It is fixed and tested.

## 5. Vault accounting (3:00 to 3:35)

Show: `allocate.rs`, `settle.rs`, `end_epoch.rs`, `set_risk_params.rs`.

> The vault is share based, and the first deposit locks shares forever against inflation attacks. An epoch makes the vault live and closes deposits. Allocate refuses touched or expired markets, leaves thirty percent liquid, and caps any market at twenty percent. Settle claims liquidity back after resolution, and fees only sweep while the vault is live, so nobody snipes them.

## 6. Security review (3:35 to 4:10)

Show: `docs/SECURITY.md` findings table.

> Two reviews, every finding has a regression test, and accepted risks are listed. The biggest is a stolen keeper key, now bounded by the caps and the creation guards, but a hardware wallet or multisig is still to settle before mainnet.

## 7. Keeper and status (4:10 to 4:40)

Show: `services/keeper/src/tick.ts`, then https://backstop.hokora.xyz/status.

> The keeper is a stateless loop: list markets, record touches, pay touched holders, resolve, settle, sweep. It cannot resolve any way except by the price. It runs always-on on Railway, and this page is its public health.

## 7b. This week's additions and the honest diff (**NOT YET BUILT**: show only merged items; if time is short, shorten sections 2 and 5)

Show: `git diff --stat pre-hackathon..main`, then `programs/backstop/src/plan/` (HW04), `apps/web/app/api/actions/` (HW03), the keeper failover config (HW02).

> The base was built in November; the tag pre-hackathon marks it. This week's diff is these files. Keep me covered adds a plan account and a permissionless renew instruction, with a premium cap and a price cap, and our review of it is in the security doc. The Action endpoint turns a link into a transaction to sign. The keeper now fails over from OrbitFlare to a public RPC, and from the keyed Hermes to the public one.

## 8. Close (4:40 to 5:00)

> Everything shown is on devnet unless the video says otherwise. The docs list what is unproven, and the pull requests show every decision.
