
## HW03: cover links (Solana Actions / Blinks), built Dec 1, 2026

| What | Where |
|---|---|
| Action endpoint (GET metadata, POST unsigned buy transaction, OPTIONS/CORS, `X-Action-Version`, `X-Blockchain-Ids` devnet) | `apps/web/app/api/actions/cover/[market]/route.ts`, helpers in `apps/web/lib/coverAction.ts` |
| `actions.json` mapping `/c/*` to the Action API | `apps/web/app/actions.json/route.ts` |
| Share page and OG image | `apps/web/app/c/[market]/` |
| Stable daily links, for example `/c/sol-daily-10x-long` | `parseDailySlug` and `resolveDaily` in `coverAction.ts` |
| Same buy as the site | `BackstopClient.buyCoverInstructions` in the SDK, used by both `buyCover` and the Action |
| First devnet buy through the Action POST | signature `2e9NVT2pwrFJJwLmk3PFiBUP3ApdtHrtfSjNPGjXTAUBZm3QquTfBSr1k1RsNUeayRc7TLPDU15udfa1349Qr3JC` (our own test trader wallet, not outside traction) |
