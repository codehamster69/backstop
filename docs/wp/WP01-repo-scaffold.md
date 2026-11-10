# WP01: Repository scaffold
**Model:** Sonnet 5.5. **Depends on:** nothing. **Blocks:** everything.

Read `SPEC.md` sections 2, 3 and 8 first.

## Goal
An empty but fully working monorepo that every later package can build and test in.

## Do
1. Create the layout in SPEC section 3 with pnpm workspaces. Each package gets `package.json`, `tsconfig.json`, a placeholder `src/index.ts` and one passing placeholder test (vitest).
2. Set up the Anchor 1.0.1 workspace with an empty `backstop` program that builds. Pin Solana 3.0.14 and the Rust toolchain in the repo. Generate a devnet program keypair locally, put only its public key in `Anchor.toml` and `declare_id!`, and save the keypair file to `/mnt/project-files/backstop/keys/backstop-devnet.json` (never in git).
3. Vendor what local tests need under `tests/fixtures/`: the pm-AMM IDL (`idl/pm_amm.json` from the pm-AMM repo), and program binaries dumped from devnet with `solana program dump` for pm-AMM, Metaplex Token Metadata (`metaqbxxUerdq28cj1RbAWkYQm3ybzjb6a8bt518x1s`) and the Pyth receiver.
4. Add a test harness in `tests/` that boots those three programs (LiteSVM or solana-bankrun, whichever works with Anchor 1.0.1), creates a mock USDC mint, and has one passing test that calls pm-AMM `initialize_market` directly with a normal keypair.
5. Add `.env.example` from SPEC section 8, `.gitignore`, a root `README.md` with setup commands, and a GitHub Actions workflow that runs `pnpm install`, `anchor build`, `pnpm -r build`, `pnpm -r test`.
6. Copy `SPEC.md` and the `wp/` folder into `docs/`.

## Done when
- A fresh clone passes `pnpm install && anchor build && pnpm -r build && pnpm -r test`.
- CI is green on the PR.
- The harness test creates a pm-AMM market locally.
- The README lists the exact tool versions and commands.

## Not in scope
Any Backstop program logic, any UI.
