# Built during the hackathon

Backstop existed before the hackathon. The program, SDK, keeper, web app, trial faucet, payout at the touch and the submission drafts were built and merged in November 2026, and the devnet program, markets and trades carry November timestamps on chain.

This file lists **only what was added from Dec 1 2026, 13:30 UTC** (the hackathon opening) onward. The baseline is the git tag `pre-hackathon`, commit `94e1179` (Nov 13, the last commit before the opening; nothing was committed to `main` between it and the opening). To see everything new:

```
git diff pre-hackathon..main
git log pre-hackathon..main
```

Rules for this file: one row per merged change, dates in UTC as they really happened, nothing backdated, no November work listed. On-chain links are devnet (`?cluster=devnet`). Add a row in the same PR as the change. Traction is split at the opening time by `scripts/stats.ts`; the two blocks are never summed.

| Date (UTC) | What was added | PR | On-chain link |
|---|---|---|---|
| Dec 1 | SDK reads accounts in batches of 100 keys so it works on the OrbitFlare RPC (first change after the opening) | #65 | none |
| Dec 1 | This log, the `pre-hackathon` tag, split before/during stats (`scripts/stats.ts --since`), README section | HW01 PR | none |
