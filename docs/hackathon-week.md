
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
| Dec 1 | "Keep me covered": cover plans that renew every day inside a signed budget and price cap, paid at the touch (program `plan` module, SDK, keeper `renewPlans`, `/plan` page, Portfolio) | #72 | [program upgrade](https://explorer.solana.com/tx/5WJjQA1J15W2zv4AEb1p5YTP477hcQtoNk37DKA9M4y8Qe5ogZbaY7uTzT9rosro3PBMiCZ5EBte3r6FSLVUyPk9?cluster=devnet) |
| Dec 1 | First plan opened on devnet (SOL, 20 USDC a day) | #72 | [open_plan](https://explorer.solana.com/tx/5WRjMc8SibAgQyy1nPQaSEeMya3oLvizSsF68N4r5jKRZENp1siQApuZr9CjzNDkrhr5oT4guJPUkzAXRdsXH8sJ?cluster=devnet) |
| Dec 1 | First renewal by the keeper's `renewPlans` job (0.50 USDC premium for 20 USDC of cover on the Dec 2 line) | #72 | [renew_cover](https://explorer.solana.com/tx/3gUYcBUTj1joVPTE7yZHBYDVBt9s3Tv9LMcrhwAsi72F5jBqFFZmrDm73yyFNZFdBLA35ELEDxf1hobfLP7xiSqJ?cluster=devnet) |
| Dec 2 | The site reads devnet through a same-site `/api/rpc` proxy (OrbitFlare first, key stays server-side) after the Helius browser key ran out | #76 | none |
| Dec 2 | "Keep me covered" plan set from the live site, then renewed by the hosted keeper with no click | #77 | [update_plan](https://explorer.solana.com/tx/sHWYhV826xLHa2x3MYSUkNG4oHKYHNjVF55BDhgTpwvGELxMUZFTMNZyzyfcHpNvda3B2W4UjF6VqrSb8ZY5ABo?cluster=devnet), [keeper renew_cover](https://explorer.solana.com/tx/4R1ozKBJkBvu3TkiDFi7K7xEsxDSah5DaXsys9P7T75CwkxbN1xeeZaJdF9LWs3zpKhTMrPprHAh79YBMuXf6XgE?cluster=devnet) |
| Dec 6 | "Cover my perp" Blink (`/perp/<wallet>`): reads a wallet's Jupiter Perps positions on mainnet (read only) and offers devnet cover on the line inside each liquidation price; first buy through it (local build of this PR, our trader wallet, $2 cover on the SOL $55.50 line for a 13.1x SOL long liquidating at $51.73) | #88 | [buy](https://explorer.solana.com/tx/5rcLd4VdLsZzesnhS5JLeAW2VJ8CQizvDrpTcJ9v5jkmAsYgLTVFpthpoJbPg1KTGHQmPCdp6JgQECgMZ7MAGq2i?cluster=devnet) |
| Dec 6 | "Cover my perp" Blink live on backstop.hokora.xyz: same buy run against the production site after the merge ($2 cover for $0.54, our trader wallet) | #88 | [buy](https://explorer.solana.com/tx/3W7GVQuUqrfPHsFvTqVSNwfLNJaiYZn66oWBhFxnL4pNxoXSK3hb2bJr6oB3JpxWdn5iHEBrCZm8zfVWvLjcGzTS?cluster=devnet) |
# Hackathon week log

- 2026-12-01: HW05 public Telegram touch feed in the keeper (publishFeed job, payout hook; off until TELEGRAM_* env is set). PR link in the PR list.

## HW05: public Telegram touch feed, built Dec 1, 2026

Keeper job `publishFeed` and a payout hook (`services/keeper/src/feed.ts`) post each touch, payout and resolution to a public channel. Off until `TELEGRAM_BOT_TOKEN` and `TELEGRAM_FEED_CHANNEL` are set. PR #67.
- FN02 (Dec 6): live proof page. The keeper counts the hackathon window every 30 minutes (`snapshotStats`, served at its `GET /stats`) and the site shows it at `/proof`, split before and during, with an explorer link per action and the asset feed status. Also fixes the `renewPlans: Body is unusable` error (the RPC failover wrapper now reads each response once). Counting code moved to `@backstop/sdk/usage`, shared with `scripts/stats.ts`.
