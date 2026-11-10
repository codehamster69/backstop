# WP11: Security review of the `backstop` program
**Model:** Opus 5.5. **Depends on:** WP04 merged. **Parallel with:** WP07, WP10.

## Goal
Find and fix bugs that could lose funds or mis-resolve a market, before any mainnet use.

## Review against this list
1. `record_touch`: can any account not produced by the Pyth receiver pass the checks? Can a price outside the window, from another feed, or with partial verification pass? Exponent handling and overflow.
2. `resolve`: can a market resolve NO while a valid touch proof still could be posted? Can it resolve twice or early?
3. PDA seeds and bumps: any account substitution between markets, vaults, allocations or token accounts? Every token account's mint and owner constrained?
4. Vault share math: rounding direction, first-depositor attack, donation attack, deposits or withdrawals during Live through any path.
5. `allocate` and `settle`: can the keeper allocate to a market it controls outside Backstop? Can `settle` be called with the wrong market or token accounts to strand funds? Can `end_epoch` be blocked forever (for example by a market that can never resolve)?
6. `sweep_fees`: can the destination be redirected by a non-admin?
7. Lamport handling of the two system-owned PDAs: can they fall below rent exemption or be drained?
8. Keeper key compromise: list exactly what an attacker with the keeper key can and cannot do.

## Do
- Write a failing test for every real finding, then fix it, in one PR.
- Write `docs/SECURITY.md`: findings, fixes, accepted risks, and the trust assumptions (pm-AMM upgrade key, Pyth, keeper).
- If `end_epoch` can be blocked forever, add an admin-only escape hatch and document it.

## Done when
All new tests pass, `docs/SECURITY.md` exists, and the PR lists each checklist item as "no issue" or "fixed in commit X".
