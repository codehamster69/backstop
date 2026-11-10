# Backstop

Liquidation insurance for Solana perp traders, built on pm-AMM prediction markets and resolved from Pyth prices.
Built for the Solana "Perps and Prediction Markets" hackathon.

- Contract between packages: [docs/SPEC.md](docs/SPEC.md)
- How the pieces fit: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Work packages: [docs/wp/](docs/wp/)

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
