# Backstop

**Liquidation, covered.** Backstop is liquidation insurance for perp positions: pay a premium, and if the price touches your cover line before expiry, your cover pays.

Built for the Solana "Perps and Prediction Markets" hackathon (main track and the pm-AMM bounty).

| | |
|---|---|
| Live app | <!-- LIVE_URL: placeholder until the Vercel deploy is done (see "Wire web app to devnet") --> **not hosted yet.** Run it locally, see "Run it locally". |
| Network | Solana **devnet** only. Backstop is not deployed on mainnet. |
| Backstop program (devnet) | [`DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`](https://explorer.solana.com/address/DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa?cluster=devnet) |
| pm-AMM (not ours) | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Pyth receiver (not ours) | `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` |
| Config account | `5ya3QYnV3wodhHa4gWHL3G9qTMWU7K9rB7MiUmjdiZHQ` |
| Vault / share mint | `FqQ6tWA3m2tJFpnoogNGC6zDFGk7TrkuXajHnviudFcb` / `DiU7HsgdQLdrpKbSyTrocQfojws8489L2mtUvEA3KNcS` |
| Devnet collateral | pm-AMM's mock USDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (test money) |

## The pitch

A perp trader can lose a whole position to a brief wick, and nothing sells protection against it. Backstop does. A cover is the YES token of a binary prediction market on [pm-AMM](https://github.com/sparkfun-labs/pm-amm): it pays 1 USDC per token if a Pyth price touches a barrier near your liquidation price before expiry. Our program creates those markets, is their only resolver, and resolves them from Pyth prices with no human involved. Underwriters fund the markets through a vault and earn the creator half of the swap fees.

Paste a wallet, Backstop reads its Jupiter Perps positions, picks the market whose cover line sits at your liquidation price, and quotes the premium. Cover pays at expiry, not at the touch. After a touch the cover trades near 1 USDC, so you can also sell it early.

## How it works

```
 trader                       Backstop program                    pm-AMM            Pyth
   |                                 |                               |                |
   |                      keeper: create_touch_market ------------> initialize_market  |
   |                                 |  (MarketAuthority PDA signs, owns the market)   |
   |-- swap USDC -> YES (cover) -------------------------------------> swap            |
   |                                 |                               |                |
   |          anyone: record_touch(price_update) <------------------------------------ PriceUpdateV2
   |                                 |  owner, Full verification, feed, window, barrier checked
   |                                 |                               |                |
   |          anyone: resolve() -- YES if touched, else NO after grace -> resolve_market
   |                                 |                               |                |
   |-- claim_winnings -----------------------------------------------> pays 1 USDC / YES
   |                                 |                               |
   |   fees: creator half of the 2% swap fee -> MarketAuthority ATA -> sweep_fees -> vault -> underwriters
```

1. The keeper lists a ladder of barriers below and above spot for each asset and expiry, and seeds each market from a touch probability.
2. A trader buys YES tokens with a normal pm-AMM swap. Backstop is not in the trade path.
3. If the price crosses the barrier, anyone can post a verified Pyth price update to `record_touch`. pm-AMM cannot resolve before `end_ts`, so the touch is latched and applied at expiry.
4. `resolve` is permissionless. It resolves YES if touched, and NO only after `end_ts` plus a grace period, so a late proof of a touch inside the window still counts.
5. Underwriters deposit USDC in a share-based vault. The keeper allocates it to markets as pm-AMM liquidity, and `settle` claims it back after resolution.

The full contract is [docs/SPEC.md](docs/SPEC.md). How the pieces fit is [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What works today

Everything below is on devnet. Numbers come from [`scripts/stats.ts`](scripts/stats.ts); the run used here is saved in [docs/stats-snapshot.txt](docs/stats-snapshot.txt).

- The program (oracle and vault modules), the TypeScript SDK, the keeper, and the web app are built and merged.
- The keeper has created SOL touch markets on devnet, recorded touches from Pyth, and resolved them.
- An end-to-end script ran the full path on devnet for both outcomes, including the vault: [`scripts/e2e-devnet.ts`](scripts/e2e-devnet.ts) Proof on devnet:

  | Outcome | Step | Signature |
  |---|---|---|
  | Touched, paid | `record_touch` | [`3X9Ghe2Z...NBiM`](https://explorer.solana.com/tx/3X9Ghe2Z3P68ABYkwZbc3uwrw4MYYtE2pmG9ef6geBUxxBoe8TiXbK3SoU6waMg1pvyQwAigStjNegrJwMZZNBiM?cluster=devnet) |
  | Touched, paid | `resolve` | [`sTEXZUrt...Xq1r`](https://explorer.solana.com/tx/sTEXZUrthJo1bLTzK3zkkxx4vZK82i1UeXMhkAL2FVnh7mMKjwweSn3fsg4Uybuh1TD1xuXG9f4wNJ2xCsXXq1r?cluster=devnet) |
  | Touched, paid | `claim_winnings` | [`7BQLbEaH...PN1Y`](https://explorer.solana.com/tx/7BQLbEaHn3MY2XKYvWb1mRdMSevrHM9zPiNsK1AQjwUn2HKGfkxxYgwWMSEZKuE7iwNu9nRYxhR9wuSx6gPPN1Y?cluster=devnet) |
  | Lapsed | `resolve` | [`3q2x4z7T...eaNC`](https://explorer.solana.com/tx/3q2x4z7TdCo3jtjgRRWanZbQPbPKf3qZNSJYLQPRwTzwTyZ6Ee8GK4NhqfXzKwQzn8vqqanEmKLSvu6P3dPreaNC?cluster=devnet) |
  | Lapsed | vault `settle` | [`NAuUb5VS...njtS`](https://explorer.solana.com/tx/NAuUb5VSP1tp6inW1knKht7op23UFfMhY3tGqPNeb8MzyX5WYmhpQmAxeLQbaojKnvQNyxHurtPMyRRG4QWnjtS?cluster=devnet) |

- Usage so far is our own testing: at the last run, 13 markets, 6 swaps and about $26 of mock-USDC volume, all from our own wallets. There are no outside users yet and no mainnet figures, because there is no mainnet deployment.

## Honest limits

- **Devnet only.** No real money has moved through Backstop. A mainnet launch needs the owner's approval and has not happened.
- **Browser wallet signing is untested on devnet.** The buy, sell, deposit and withdraw flows were run through the SDK with a script, which is the same code path the UI calls, but nobody has clicked through them with a real wallet extension yet.
- **The 3D hero and the scroll film have not been watched on a real GPU or a phone.** They were built and captured on a machine without a GPU. A flat fallback exists.
- **A stolen keeper key is the biggest open risk.** It can create mispriced markets and allocate vault money into them, which can drain allocated vault capital. The admin can rotate the key, but a hardware wallet or multisig and the follow-ups in [docs/SECURITY.md](docs/SECURITY.md) should be settled before mainnet.
- **pm-AMM is unaudited and upgradeable by one key we do not control.** Its upgrade authority could change swap and claim logic. Backstop cannot defend against that, so mainnet amounts must stay small.
- **Underwriters can lose money.** A touch settles a market to 0 or 1 quickly, and the pool keeps trading until resolution, so arbitrageurs buy cover from it. The vault stays small on purpose.
- **A single Pyth wick can trigger a touch.** That matches how liquidations behave, so it is on purpose.
- **A touch only counts if someone posts the proof in time.** The keeper does, and so can any trader, but if nobody does before `end_ts` plus the grace period the market resolves NO.
- **Payout arrives at expiry, not at the touch.**

The program's security review, with findings and accepted risks, is in [docs/SECURITY.md](docs/SECURITY.md).

## Run it locally

```bash
pnpm install
pnpm --filter web dev                      # fixtures: NEXT_PUBLIC_DATA=mock (default in .env.example)
# against devnet:
NEXT_PUBLIC_DATA=live pnpm --filter web dev
pnpm keeper tick                           # one keeper pass (DRY_RUN=true by default)
pnpm --filter @backstop/scripts stats      # usage numbers from chain
```

Prices from Pyth Hermes need `HERMES_API_KEY` (a secret, never committed). The web app keeps it on the server in `/api/prices`. All configuration is in [`.env.example`](.env.example).

## Architecture

| Path | What |
|---|---|
| `programs/backstop/` | Anchor program: `oracle` (create, touch, resolve, sweep) and `vault` (underwriters). Errors and events are listed in its README. |
| `packages/core/` | Pure math: touch probability, seed price, barrier ladder, market selection |
| `packages/sdk/` | TypeScript client over the generated IDL and the pm-AMM SDK |
| `packages/positions/` | Read-only Jupiter Perps position reader |
| `services/keeper/` | Creates markets, records touches, resolves, runs vault epochs |
| `apps/web/` | Next.js app: Protect, Markets, Portfolio, Underwrite, How it works |
| `tests/` | LiteSVM integration tests against the real pm-AMM, Pyth receiver and Metaplex binaries |
| `docs/` | Spec, architecture, security review, and the submission pack |

## Submission pack

- [docs/pitch-script.md](docs/pitch-script.md): script for the 3 minute video
- [docs/walkthrough-script.md](docs/walkthrough-script.md): script for the 5 minute code walkthrough
- [docs/why-pm-amm.md](docs/why-pm-amm.md): the pm-AMM bounty write-up
- [docs/submission-form.md](docs/submission-form.md): draft answers for the hackathon form
- Video clips for the recording: [apps/web/captures/](apps/web/captures/)

## Credits

- [pm-AMM](https://github.com/sparkfun-labs/pm-amm) (MIT) provides the markets, the pool math and the swap. Backstop adds the oracle resolver and the vault.
- [Pyth](https://pyth.network) provides the prices and the on-chain receiver that makes resolution trustless.
- [Jupiter Perps](https://jup.ag) positions are read, read only, to size a cover.
- Metaplex Token Metadata names the outcome tokens.

---

# Developer notes

## Tool versions

| Tool | Version | Pinned in |
|---|---|---|
| Node.js | 20 or newer (CI uses 22) | `package.json` engines |
| pnpm | 10.28.0 | `package.json` packageManager |
| Rust | 1.89.0 | `rust-toolchain.toml` |
| Solana CLI (Agave) | 3.0.14 | `Anchor.toml` |
| Anchor | 1.0.1 | `Anchor.toml`, `programs/backstop/Cargo.toml` |
| Solana platform-tools | v1.52 (chosen by Anchor 1.0.1) | `anchor-cli` |
| LiteSVM (tests) | 1.6.x, wrapped to the web3.js v1 API by `tests/harness/svm.ts` | `tests/package.json` |

## Setup

```bash
# Rust is picked up from rust-toolchain.toml
cargo install anchor-cli --version 1.0.1 --locked
curl -sSfL -o /tmp/agave-install.sh https://release.anza.xyz/v3.0.14/install && sh /tmp/agave-install.sh

pnpm install
anchor build --ignore-keys   # builds programs/backstop, writes target/idl/backstop.json
pnpm -r build       # type-checks and builds every package
pnpm -r test        # unit tests plus the LiteSVM harness test
```

The CI workflow runs exactly `pnpm install && anchor build --ignore-keys && pnpm -r build && pnpm -r test`, but it is manual-only (`workflow_dispatch`) while Actions minutes are exhausted.

`anchor build` was first verified on Nov 10, 2026 (WP03) with Agave 3.0.14 and Anchor CLI 1.0.1. Notes:
- `--ignore-keys`: without the devnet program keypair in `target/deploy/`, Anchor generates a random one and refuses to build. With the keypair (deploys only) plain `anchor build` works.
- The Anchor macro crates (`anchor-syn`, `anchor-derive-*`, `anchor-attribute-*`) are pinned to 1.0.1 in `Cargo.lock`. Letting them float to 1.2.x breaks the build (their codegen calls functions anchor-lang 1.0.1 does not have). Don't run a blanket `cargo update`.
- Anchor 1.0.1 builds with platform-tools v1.52. `cargo-build-sbf` downloads it on first use, which needs api.github.com.

Copy `.env.example` to `.env` for local config. Never commit `.env` or keypairs.

## Devnet deployment (WP10)

Addresses and signatures live in `/mnt/project-files/backstop/deploy/devnet.json` (program id
`DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`). Keys (never committed) are in
`/mnt/project-files/backstop/keys/`: `backstop-devnet.json` (program), `deployer-devnet.json`
(upgrade authority and admin), `keeper-devnet.json`, `trader-devnet.json`.

```bash
# Redeploy or upgrade (safe to re-run): builds with the real program key, deploys/upgrades,
# then runs scripts/init-devnet.ts (funds keeper/trader, initialize + init_vault if missing,
# fee_destination = vault USDC, writes deploy/devnet.json).
./scripts/deploy-devnet.sh

# End-to-end proof on devnet (one market per run: vault deposit -> start_epoch -> create ->
# allocate -> buy cover -> Pyth -> record_touch -> resolve -> claim -> settle -> end_epoch -> withdraw).
pnpm --filter @backstop/scripts e2e:devnet -- --outcome yes   # barrier just above spot, ends YES
pnpm --filter @backstop/scripts e2e:devnet -- --outcome no    # far barrier, ends NO after the grace period
```

Notes: the deployer needs about 3.5 SOL free for an upgrade (temporary buffer, refunded). The
mock-USDC faucet allows one claim per wallet per hour. Pyth Hermes needs a key:
set `HERMES_API_KEY` (sent as a Bearer token) or put `HERMES_API_KEY=...` in
`$KEYS_DIR/hermes.env`. Scripts refuse any RPC URL containing "mainnet". `solana program deploy`
needs `--use-rpc` behind some proxies (already set in the script).

## Layout

```
programs/backstop/   Anchor program (oracle and vault modules, see SPEC section 4)
packages/core/       @backstop/core: pure math and shared types
packages/sdk/        @backstop/sdk: TypeScript client
packages/positions/  @backstop/positions: Jupiter Perps position reader
services/keeper/     market creation, touch recording, resolution
apps/web/            web app (package name `web`)
tests/               LiteSVM harness and program integration tests
scripts/             deploy and e2e scripts, fixture dumper
docs/                spec, architecture, work packages
```

## Test harness

`tests/harness/` boots LiteSVM with three real programs, vendored under `tests/fixtures/`:

| File | Program |
|---|---|
| `programs/pm_amm.so` | pm-AMM `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| `programs/mpl_token_metadata.so` | Metaplex Token Metadata `metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s` |
| `programs/pyth_receiver.so` | Pyth receiver `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` |
| `idl/pm_amm.json` | pm-AMM IDL, from the pm-AMM repo |

It also provides `createMockUsdc` (6 decimals), `send` and pm-AMM instruction builders. To refresh the binaries from devnet:

```bash
pnpm fixtures      # RPC_URL=https://api.devnet.solana.com by default
```

## Program id

The devnet program id is `DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa` (in `Anchor.toml` and `declare_id!`). Its keypair is kept outside git. To deploy, use that keypair as `--program-id`.
