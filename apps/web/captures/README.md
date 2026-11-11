# Captures for the submission video (WP12)

Recorded by `scripts/capture.mjs` (PX05) from a local production build with mock data, 1920×1080, 30 fps, VP9 webm.

| File | What it shows |
|---|---|
| `hero-loop.webm` | The Protect page from a fresh load: the SVG poster hands over to the Underwater scene, then one full loop of the Catch (the price falls, strikes the brass bar, the wick goes under, the payout counts up). Open the video on this. |
| `protect-flow.webm` | Connect the demo wallet, scroll to the SOL position, drag the coverage slider from 50% to about 85%, press Protect position, the cover slip prints with its Covered stamp. |
| `how-it-works-film.webm` | One steady scroll through the five chapters of the How it works film. |
| `markets.webm` | Markets arriving (skeleton, rows, ladder), a filter change to BTC and back, hovering ladder lines. |

`sizes.json` lists the file sizes (all well under 20 MB).

**How they were recorded.** The session that made them has no GPU: Chromium draws WebGL with SwiftShader at well under
30 fps, so a real-time screen recording stutters. The script records at a fixed time step instead: Playwright's clock
fakes `Date`, `performance.now`, timers and `requestAnimationFrame`, CSS animations are paused and stepped by hand, and
each frame is a screenshot, encoded by ffmpeg at a steady 30 fps. Timing is exact; the scene itself is the same one a
real GPU draws, at pixel ratio 1.

Re-record (needs ffmpeg):

```bash
pnpm --filter web build                      # with NEXT_PUBLIC_DATA=mock
NEXT_PUBLIC_DATA=mock pnpm --filter web exec next start -p 3100 &
cd apps/web && node scripts/capture.mjs captures                  # all four, fixed time step
node scripts/capture.mjs captures --only=hero-loop                # one clip
node scripts/capture.mjs captures --realtime                      # Playwright recordVideo, on a machine with a GPU
```

## Trial flow (UP07)

`try-flow.webm` and `try-flow.png` come from `scripts/e2e-try.mjs`: a brand new wallet goes from the landing page to a bought cover on Solana devnet
(Try link, test funds from the faucet, sample line, Buy cover, Portfolio) in about 25 seconds. Real browser, real devnet, real-time recording.
Re-record: `SITE=<devnet site> node scripts/e2e-try.mjs` (the faucet allows 3 claims per network per day; set `FAUCET_PER_IP` on a local server to test more).
