# Backstop

**Liquidation, covered.** Backstop is liquidation insurance for perp positions: pay a premium, and if the price touches your cover line before expiry, your cover pays.

Built for the Solana "Perps and Prediction Markets" hackathon (main track and the pm-AMM bounty).

| | |
|---|---|
| Live app | https://backstop.hokora.xyz (devnet, test funds only) |
| Network | Solana **devnet** (test money), on purpose: Backstop goes to mainnet after the hackathon, only if it wins. |
| Backstop program (devnet) | [`DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa`](https://explorer.solana.com/address/DCBKZGTSiPreLRLfoeqUbph1ExzMJTfeM5ah3kzNqxTa?cluster=devnet) |
| pm-AMM (not ours) | `GV1FMGHRYBjQLaghE5fnGuYCuCcpdt3GD5xEX3TwN16y` |
| Pyth receiver (not ours) | `rec5EKMGg6MxZYaMdyBfgwp4d5rB9T1VQH5pJv5LtFJ` |
| Config account | `5ya3QYnV3wodhHa4gWHL3G9qTMWU7K9rB7MiUmjdiZHQ` |
| Vault / share mint | `FqQ6tWA3m2tJFpnoogNGC6zDFGk7TrkuXajHnviudFcb` / `DiU7HsgdQLdrpKbSyTrocQfojws8489L2mtUvEA3KNcS` |
| Devnet collateral | pm-AMM's mock USDC `3WQ8hCqTNwjrh8WzE2XyoZoUrd1miPcwWfMkmFPUMEWZ` (test money) |

## For judges

- **Live site (devnet, test money):** https://backstop.hokora.xyz. **Try in one tap:** https://backstop.hokora.xyz/try (free test funds) or a cover link such as `/c/sol-daily-10x-long`.
- **Live numbers:** `/proof` (**NOT YET BUILT**, FN02; remove this line if it does not ship). Otherwise `pnpm --filter @backstop/scripts stats`.
- **Baseline:** the base protocol predates the hackathon. Tag `pre-hackathon` (commit `94e1179`, Nov 13); see `git diff pre-hackathon..main`.
- **New Dec 1 to 8:** Keep me covered plans (program upgrade), cover links (Solana Actions), public Telegram feed, keeper failover on OrbitFlare, traction work. Dated list with PRs and transactions: [docs/hackathon-week.md](docs/hackathon-week.md).
- **Assets:** SOL live; BTC when Pyth's sponsored devnet feed is fresh; ETH paused (Pyth's public Hermes needs a paid key).
- **Devnet only.** No mainnet claim. Videos were recorded Dec 2; later features are listed above.

## Built during the hackathon

Backstop existed before the hackathon: the program, SDK, keeper, web app, trial faucet and payout at the touch were built in November 2026 (everything up to git tag [`pre-hackathon`](https://github.com/codehamster69/backstop/tree/pre-hackathon), commit `94e1179`). Only work added from Dec 1 2026, 13:30 UTC is claimed here; see it with `git diff pre-hackathon..main`.

- Full dated list with PRs and on-chain links: [docs/hackathon-week.md](docs/hackathon-week.md)
- Traction is reported in two blocks, before and during the hackathon, by `pnpm --filter @backstop/scripts stats` (never summed).
- <!-- HW07 fills this list on Dec 7 with what was actually built and merged. Do not list unbuilt work. -->

## The pitch

A 20x SOL long was liquidated by a wick on 28 of the last 180 days, and on 13 of those the price was back above the line within an hour. (Wick report from Pyth 1-minute history, method and caveats in [apps/web/lib/wick-report.json](apps/web/lib/wick-report.json); venues add fees and use their own mark price.) Nothing sells protection against that. Backstop does.

A cover is the YES token of a binary prediction market on [pm-AMM](https://github.com/sparkfun-labs/pm-amm): it pays 1 USDC per token if a Pyth price touches a barrier near your liquidation price before expiry. Our program creates those markets, is their only resolver, and resolves them from Pyth prices with no human involved. Underwriters fund the markets through a vault and earn the creator half of the swap fees.

Paste a wallet, Backstop reads its Jupiter Perps positions, picks the market whose cover line sits at your liquidation price, and quotes the premium. **Cover pays at the touch.** pm-AMM cannot resolve before expiry, so once a touch is latched the vault buys the now-certain YES from you at 1 USDC out of a reserve it keeps liquid, and claims the winnings at expiry. If the reserve is empty, cover pays at expiry as before, and you can always sell the YES early.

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
   |<- payout (vault buys touched YES at 1 USDC, keeper signs via delegate, no click)
   |-- claim_winnings -----------------------------------------------> pays 1 USDC / YES
   |                                 |                               |
   |   fees: creator half of the 2% swap fee -> MarketAuthority ATA -> sweep_fees -> vault -> underwriters
```

1. The keeper lists a ladder of barriers below and above spot for each asset and expiry, and seeds each market from a touch probability.
2. A trader buys YES tokens with a normal pm-AMM swap. Backstop is not in the trade path.
3. If the price crosses the barrier, anyone can post a verified Pyth price update to `record_touch`. pm-AMM cannot resolve before `end_ts`, so the touch is latched and applied at expiry.
4. `resolve` is permissionless. It resolves YES if touched, and NO only after `end_ts` plus a grace period, so a late proof of a touch inside the window still counts.
5. **Payout at the touch.** At purchase the buy approves the `PayoutAuthority` PDA as delegate on the trader's YES. After a touch, the keeper calls `payout`: the vault takes the YES and pays 1 USDC from its liquid reserve (30% of the vault is kept unallocated, no allocation may exceed 20%). After resolution, `collect_payout` claims the 1 USDC per YES from pm-AMM. Opting out revokes the delegation. Why it is safe: a latched touch cannot be undone and only our PDA can resolve, so every YES the vault buys is certain to pay ([docs/SECURITY.md](docs/SECURITY.md), UP02 review).
6. Underwriters deposit USDC in a share-based vault. The keeper allocates it to markets as pm-AMM liquidity, and `settle` claims it back after resolution.

The full contract is [docs/SPEC.md](docs/SPEC.md). How the pieces fit is [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

## What works today

Everything below is on devnet with test money. Usage numbers come from [`scripts/stats.ts`](scripts/stats.ts); the snapshot is [docs/stats-snapshot.txt](docs/stats-snapshot.txt).

- The program (oracle, vault and payout), the TypeScript SDK, the keeper and the web app are built and merged. The app is hosted at https://backstop.hokora.xyz and redeploys from `main`.
- Browser wallet flows (buy, sell, vault deposit and withdraw) pass on the live site with a MetaMask-like test wallet (`apps/web/scripts/e2e-wallet.mjs`), and Rohan bought cover from his own wallet.
- The landing page shows the wick report, live cover prices and a proof panel; risks, fees and terms pages and a keeper `/status` page are live.
- **Payout at the touch, proven on devnet.** Run of Nov 11, 2026: the trader bought cover and approved the delegate, `record_touch` latched the touch, and the keeper paid the trader 19.999986 USDC for 19.999986 YES with no trader signature; the vault later collected the same amount from pm-AMM. Signatures are in the table below.
- The older end-to-end script ([`scripts/e2e-devnet.ts`](scripts/e2e-devnet.ts)) ran both outcomes through the vault (touched and lapsed).

  | Outcome | Step | Signature |
  |---|---|---|
  | Touched, paid at the touch | `record_touch` | [`3z8698km...KNym`](https://explorer.solana.com/tx/3z8698kmpKiKqxPfYyyCDs2Y9an4bRrweucwrrUtSrg8TAZP79vj5D3guGRJF7jxPHmDjp1A3cLuHYESX4FFNKym?cluster=devnet) |
  | Touched, paid at the touch | `payout` (keeper, delegated) | [`pougngrE...4dbr`](https://explorer.solana.com/tx/pougngrERjv7bMqNNACM4Gn5YghECxGvQddRfTPS7YsH3M7UBQ6U1k1SrbY1ByBo2iHhkV4fqvCjBsd6YXT4dbr?cluster=devnet) |
  | Touched, paid at the touch | `resolve` | [`2QU34RHg...DJ8`](https://explorer.solana.com/tx/2QU34RHgpxJ34znyTrXXgbbnMPYxYk8KWhio8yS8Kf9JNMg1kXjWPwtVEcwzyFgwJLHvp5s8LeDFxJ9ny73mLDJ8?cluster=devnet) |
  | Touched, paid at the touch | `collect_payout` | [`V7gDRVJ8...bZ3p`](https://explorer.solana.com/tx/V7gDRVJ8mPaEHYMM8f1szML6NDDdxeMr3oqbCfZ2C9d1Lr5SGA7roHyCZUodMjdLqoAhPEHompkPKKU1YJtbZ3p?cluster=devnet) |
  | Touched (earlier run) | `claim_winnings` | [`7BQLbEaH...PN1Y`](https://explorer.solana.com/tx/7BQLbEaHn3MY2XKYvWb1mRdMSevrHM9zPiNsK1AQjwUn2HKGfkxxYgwWMSEZKuE7iwNu9nRYxhR9wuSx6gPPN1Y?cluster=devnet) |
  | Lapsed (earlier run) | `resolve` | [`3q2x4z7T...eaNC`](https://explorer.solana.com/tx/3q2x4z7TdCo3jtjgRRWanZbQPbPKf3qZNSJYLQPRwTzwTyZ6Ee8GK4NhqfXzKwQzn8vqqanEmKLSvu6P3dPreaNC?cluster=devnet) |

- Usage before the hackathon window (Dec 1 13:30 UTC): 66 to 68 swaps and about $538 of mock-USDC volume, with no confirmed outside wallets (Dec 1 18:04 snapshots, `scripts/stats.ts`). Numbers for the window are reported separately in the submission. **No mainnet figures exist.**

## Scope: devnet on purpose

Backstop is built and judged on devnet with test money. Mainnet is the step after the hackathon, not part of it, so there are no mainnet figures and none are claimed. Still open on devnet:

- **One-click test-money trial and outside users:** not started. No outside wallet has used Backstop yet.
- **Keeper:** hosted always-on on Railway; its health is public at [/status](https://backstop.hokora.xyz/status).

## Honest limits

- **Devnet only, by choice.** No real money has moved through Backstop. Mainnet comes after the hackathon.
- **Payout at the touch depends on the vault reserve.** The vault keeps 30% liquid and pays touched cover from it; if it runs out, cover pays at expiry, and the YES can always be sold on pm-AMM.
- **The 3D hero and the scroll film have not been confirmed on a laptop GPU.** They rendered on a phone; a flat fallback exists.
- **A stolen keeper key is the biggest open risk.** It can create mispriced markets (now bounded: creation needs a fresh Pyth price and a barrier outside its confidence band, allocation is capped at 20% of the vault) and trigger payouts. The admin can rotate the key; a hardware wallet or multisig should be settled before any mainnet launch. See [docs/SECURITY.md](docs/SECURITY.md).
- **pm-AMM is unaudited and upgradeable by one key we do not control.** Backstop cannot defend against that, so any mainnet amounts must stay small.
- **Underwriters can lose money.** A touch settles a market to 0 or 1 quickly, and arbitrageurs buy cover from the pool until resolution. The vault stays small on purpose.
- **A single Pyth wick can trigger a touch.** That matches how liquidations behave, so it is on purpose.
- **A touch only counts if someone posts the proof in time.** The keeper does, and so can any trader; if nobody does before `end_ts` plus the grace period the market resolves NO.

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
- [docs/video-kit/](docs/video-kit/): shot list, rehearsal checklist and captions for the two videos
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
