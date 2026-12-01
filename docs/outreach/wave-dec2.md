# Wave 1 (Dec 2): build in public

For Rohan to post from his own accounts. Nothing here is automated. Fill `[ ]` from `docs/traction-log.md` right before posting; every number must come from the chain. Backstop is devnet only: no mainnet lines.

**When:** post 1 at 13:00 to 15:00 UTC (US morning, Europe afternoon), the community posts within the next two hours so replies land while the thread is live.
**Before posting:** open https://backstop.hokora.xyz/status and check that the keeper is green. Do not post while it shows degraded.

## 1. X thread (post from your account, 4 posts)

**1/** Day 2 of the Solana Perps and Prediction Markets hackathon. I'm building Backstop in public this week: liquidation insurance for perp traders, built on pm-AMM prediction markets and resolved from Pyth.
You can use it now with free test money: https://backstop.hokora.xyz/try

**2/** The problem: a 20x SOL long opened each morning for 180 days would have touched its liquidation price on 28 days. On 13 of those the price was back above the line an hour later. Backstop sells cover on that line, so a wick that would liquidate you pays you instead.

**3/** What is new since the hackathon started (all on GitHub, `git diff pre-hackathon..main`): [list only what is merged by posting time, e.g. a restored keeper, cover links]. Live numbers so far: [N] swaps and [N] outside wallets since Dec 1 13:30 UTC, from the chain, no padding.

**4/** Try it in 2 minutes: 1) https://backstop.hokora.xyz/try 2) connect a wallet on Devnet 3) Get test funds, Buy cover. Tell me what breaks. Code: https://github.com/codehamster69/backstop

## 2. pm-AMM / Spark (confirmed channel from the hackathon page)
Spark support chat linked from the hackathon page: https://t.me/sparkdotfun/4496
> Hi, I'm building Backstop, liquidation cover for perp traders on top of pm-AMM touch markets (devnet, hackathon entry). It is live with test money: https://backstop.hokora.xyz/try. Would you try one cover and tell me what is confusing or broken? I'm especially interested in how the pool depth feels on short markets.

Also file the issue draft from `posts.md` ("direct message to the pm-AMM builders") at https://github.com/EwanBorgPad/pm-amm/issues if not yet filed.

## 3. Superteam and developer communities
Use the "Longer post" in `posts.md`, in `#proof-of-work` on the Superteam Discord. Read the channel rules first; lead with the trial and the question.

## After posting
Send the links of the posts to the thread so the daily check can match new wallets to the source. When a stranger replies with feedback, paste it verbatim into `docs/feedback.md`.
