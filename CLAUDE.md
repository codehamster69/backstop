# Backstop

Liquidation insurance for Solana perp traders, built on pm-AMM prediction markets and resolved from Pyth.
Hackathon: Solana "Perps and Prediction Markets", deadline Dec 5, 2026 (main track + pm-AMM bounty).

Architecture: see docs/ARCHITECTURE.md. The binding contract between packages is docs/SPEC.md
(a copy of the project plan's SPEC.md). Work packages: docs/wp/.

## Stack
- Anchor 1.0.1, Solana 3.0.14, Rust toolchain pinned in repo (match pm-AMM's versions exactly)
- pnpm workspaces monorepo, Node 20+, TypeScript strict, vitest
- Next.js (apps/web)
- External programs: pm-AMM `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y`, Pyth receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ`, Metaplex Token Metadata
- `@pm-amm/sdk` 0.2.0 (check its `PROTOCOL_DAO` constant first, see SPEC section 2)

## Commands
- Install: `pnpm install`
- Build program: `anchor build --ignore-keys` (Anchor 1.0.1 + Solana 3.0.14), then copy `target/idl/backstop.json` to `packages/sdk/src/idl/` if the interface changed
- Refresh fixtures from devnet: `pnpm fixtures`
- Build packages: `pnpm -r build`
- Test all: `pnpm -r test`
- Test one package: `pnpm --filter @backstop/core test` (web: `pnpm --filter web build`; harness: `pnpm --filter @backstop/tests test`)
- Keeper: `pnpm keeper tick` (all jobs once) / `pnpm keeper run` (loop every 20s)
- Wallet flow in a real browser (buy, sell, vault; MetaMask-like test wallet, throwaway devnet key you fund, never committed): `TEST_WALLET_KEYPAIR=<json> SITE=<url> node apps/web/scripts/e2e-wallet.mjs [market]`. Site RPC key is domain-restricted, so run it against the deployed site or a local build on the public devnet RPC
- Payout scenarios in the browser: `MODE=autopay|manual|claim node apps/web/scripts/e2e-wallet.mjs <marketA>,<marketB>` (build the site with `NEXT_PUBLIC_DATA=live NEXT_PUBLIC_INSTANT_PAYOUT=1`, run a keeper loop alongside). Short test markets just beyond spot: `pnpm --filter @backstop/scripts exec tsx short-markets-devnet.ts [minutes] [pct] [usdc]`; timeline of paid covers: `payout-report-devnet.ts`
- Seed devnet demo markets: `FIRST_WEEK=0 LIQ=200,150 pnpm --filter @backstop/scripts exec tsx seed-demo-devnet.ts` (keeper wallet needs mUSDC; use the public RPC)
- Devnet demo upkeep (no always-on keeper): `keeper-maintain-devnet.ts` (resolve expired, settle, sweep; run after each expiry), `deepen-devnet.ts` (ASSET, DAY, BARRIERS, USDC), both in `scripts/`; run with the public devnet RPC because the Helius key is domain-restricted
- Single test: `pnpm --filter @backstop/core exec vitest run -t "<name>"`
- CI runs exactly: `pnpm install && anchor build --ignore-keys && pnpm -r build && pnpm -r test` (workflow is manual-only; verify locally)

## Directory map
- `programs/backstop/` Anchor program, modules `oracle` (create/touch/resolve) and `vault` (underwriters)
- `packages/core/` `@backstop/core`: pure math and shared types, no chain deps
- `packages/sdk/` `@backstop/sdk`: TS client over the generated IDL + pm-AMM SDK
- `packages/positions/` `@backstop/positions`: reads Jupiter Perps positions (mainnet, read only)
- `services/keeper/` creates markets, records touches, resolves, runs vault epochs
- `apps/web/` Next.js app: Protect, Markets, Portfolio, Underwrite, How it works; all data behind `apps/web/lib/data.ts` (`NEXT_PUBLIC_DATA=mock` for fixtures)
- `tests/` program integration tests (LiteSVM or bankrun); `tests/fixtures/` vendored pm-AMM IDL and dumped program binaries
- `scripts/` deploy and end-to-end scripts
- `docs/` SPEC.md, wp/ briefs, this architecture doc

## Conventions
- One work package per branch: `wp/<id>-<slug>`, PR to `main`, stay inside your package's directories (say so in the PR if you can't).
- Do not change an interface in SPEC.md on your own. If it can't work as written, stop and report the smallest fix.
- On chain: amounts are raw 6-decimal USDC units; prices are `i64` scaled 1e8 (`_e8` suffix).
- Off chain: human-facing numbers are USD / token floats; raw units never leave the SDK.
- Every `require!` uses a named Anchor error; every state change emits an event; list both in the program README.
- Config comes only from env vars in `.env.example`.

## Gotchas
- Never commit keypairs, seed phrases or `.env`. The devnet program keypair lives at `/mnt/project-files/backstop/keys/backstop-devnet.json`.
- Keeper extra env: `ASSETS`, `PCT_STEPS`, `EXPIRY_SCHEDULE`, `LIQUIDITY_PER_MARKET_USDC`, `LIQUIDITY_SOURCE=wallet|vault`, `DRY_RUN` (WP07).
- Payout at the touch: the buy approves `PayoutAuthority` on the wallet's YES (opt-out revokes it); the keeper's `payoutTouched` pays delegated holders from the vault's liquid USDC, `collectPayouts` claims after resolution. `create_touch_market` needs a posted Pyth price, which the keeper's `listMarkets` posts in the same batch. `NEXT_PUBLIC_INSTANT_PAYOUT=1` switches the web wording and shows the opt-out.
- Prices without a Hermes key (HW02): the keeper falls back to Pyth's sponsored on-chain `PriceUpdateV2` accounts (devnet: SOL fresh, BTC/ETH stale, so they pause). RPC failover via `RPC_URLS`. See ARCHITECTURE "Hosted keeper".
- Env: `NEXT_PUBLIC_CLUSTER`, `NEXT_PUBLIC_RPC_URL`, `NEXT_PUBLIC_MAINNET_RPC_URL`, `NEXT_PUBLIC_BACKSTOP_PROGRAM_ID`, `KEEPER_KEYPAIR` (keeper only), `HERMES_URL`.
- Devnet only unless a work package says otherwise. Mainnet (WP13) needs Rohan's explicit approval.
- pm-AMM `resolve_market` fails before `end_ts`: touches are latched in `TouchMarket` and applied at expiry.
- pm-AMM `withdraw_liquidity` returns YES/NO tokens, not USDC, and is rejected after resolution.
- After deploying or upgrading the program on a cluster, the admin must call `set_risk_params` once (creates `RiskState`); `deposit`/`withdraw`/`allocate`/`payout` fail until then. Keep new on-chain state in new PDAs so devnet upgrades in place (`tests/upgrade.test.ts` loads dumped devnet accounts).
- `create_touch_market` needs a posted Pyth `PriceUpdateV2` (Full, <=120 s old, barrier not crossed even at `price -/+ conf`) and `end_ts` <= 30 days out. Payout helpers over the raw IDL: `scripts/lib/payout.ts`.
- Swap fee is 2%; half goes to `market.authority` (our `MarketAuthority` PDA ATA, swept to the vault).
- `market_id`/`end_ts`: `end_ts` must be > 300s ahead; market `name` is 1..64 bytes; `initial_price_bps` is 0 or 100..=9900.
- The IDL under `target/` is generated by `anchor build`; don't hand-edit it. The committed copy is `packages/sdk/src/idl/backstop.json` (a test checks they match).
- Don't `cargo update` blindly: the anchor macro crates must stay at 1.0.1 in Cargo.lock.
- LiteSVM 0.8.0 crashes (std::bad_alloc) after a failed BPF tx; the harness uses 1.6.x through `tests/harness/svm.ts`. pm-AMM deposit/swap need a compute budget ix over 200k CU.
- Read pm-AMM's `doc/api-reference.md` and `llms.txt` before touching pm-AMM CPIs.

## Compact instructions
When compacting, keep: the current work package ID and its "Done when" list, any SPEC interface
you're implementing or found broken, the e8/6-decimal unit rules, and test/CI status.
