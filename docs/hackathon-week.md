
## HW03: cover links (Solana Actions / Blinks), built Dec 1, 2026

| What | Where |
|---|---|
| Action endpoint (GET metadata, POST unsigned buy transaction, OPTIONS/CORS, `X-Action-Version`, `X-Blockchain-Ids` devnet) | `apps/web/app/api/actions/cover/[market]/route.ts`, helpers in `apps/web/lib/coverAction.ts` |
| `actions.json` mapping `/c/*` to the Action API | `apps/web/app/actions.json/route.ts` |
| Share page and OG image | `apps/web/app/c/[market]/` |
| Stable daily links, for example `/c/sol-daily-10x-long` | `parseDailySlug` and `resolveDaily` in `coverAction.ts` |
| Same buy as the site | `BackstopClient.buyCoverInstructions` in the SDK, used by both `buyCover` and the Action |
| First devnet buy through the Action POST | signature `2e9NVT2pwrFJJwLmk3PFiBUP3ApdtHrtfSjNPGjXTAUBZm3QquTfBSr1k1RsNUeayRc7TLPDU15udfa1349Qr3JC` (our own test trader wallet, not outside traction) |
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
| Dec 1 | This log, the `pre-hackathon` tag, split before/during stats (`scripts/stats.ts --since`), README section | #69 | none |
