# WP04: Vault module of the `backstop` program
**Model:** Opus 5.5. **Depends on:** WP03 merged. **Parallel with:** WP05, WP08.

Read `SPEC.md` sections 2 and 4.2, then pm-AMM `deposit_liquidity.rs`, `claim_lp_residuals.rs`, `claim_winnings.rs` and the LP section of `doc/api-reference.md`.

## Goal
Implement the seven vault instructions in SPEC 4.2 in `programs/backstop/src/vault/`, with tests. Do not change oracle module behaviour.

## Details that matter
- `VaultAuthority` is a system-owned PDA. It signs `deposit_liquidity`, pays rent for the pm-AMM `lp_position`, and owns the vault USDC account and the per-market YES and NO token accounts. The keeper funds its lamports inside `allocate`.
- Share math uses u128 intermediates and rounds against the user on both deposit and withdraw.
- First-deposit rule from the spec (minimum 10 USDC, 1 USDC of shares locked forever) must be enforced on chain.
- `allocate` must verify the `TouchMarket` PDA for that pm-AMM market exists, is owned by this program and is unresolved.
- `settle` reads the pm-AMM market's `winning_side`, claims residuals, then claims winnings for the vault's full balance of the winning token. If that balance is zero, skip the second CPI.
- Deposits and withdrawals are rejected while Live. That is the design. Share price is only computed when all capital is idle USDC.

## Tests
1. First deposit locks 1 USDC of shares. Second depositor gets proportional shares.
2. Deposit and withdraw fail while Live.
3. Full epoch, NO outcome: deposit, `start_epoch`, create a market, `allocate`, a trader buys YES, market resolves NO, `settle`, `end_epoch`, `sweep_fees` into the vault, withdraw. Assert the vault's USDC balance equals the sum of what pm-AMM paid back plus fees, and shares redeem proportionally.
4. Same with a YES outcome. The vault takes a loss and share price drops. No instruction fails.
5. Two markets in one epoch. `end_epoch` fails until both are settled.
6. `allocate` fails for a pm-AMM market that has no `TouchMarket`.
7. Share inflation attempt (tiny first deposit plus a direct token transfer) does not let the attacker take a later depositor's funds.

## Done when
All tests pass in CI, the IDL is regenerated, and the program README is updated.
