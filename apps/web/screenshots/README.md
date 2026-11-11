# Screenshots

Refreshed by DS07 (finish pass), mock data, deviceScaleFactor 2. `<name>.png` is 1440×900, `<name>-390.png` is 390×844 (full page).
Regenerate: `pnpm --filter web build`, then `NEXT_PUBLIC_DATA=mock pnpm --filter web exec next start -p 3100` and `node apps/web/scripts/walk.mjs apps/web/screenshots-new --dpr=2` (it writes `-1440`, `-1024` and `-390` files).

| File | Screen |
|---|---|
| `protect` | Protect, wallet disconnected, the Catch in the hero |
| `protect-connected` | Protect with the demo wallet's three positions |
| `protect-slip` | Protect after "Protect position": the cover slip with the Covered stamp |
| `markets` | Markets: stats strip, barrier ladder, table |
| `market-active`, `market-touched`, `market-resolved` | Market detail in each state |
| `portfolio`, `portfolio-empty`, `portfolio-disconnected` | Portfolio with covers, with none, and without a wallet |
| `underwrite`, `underwrite-live`, `underwrite-disconnected` | Underwrite with the epoch Open, Live, and without a wallet |
| `how-it-works` | How it works: the scroll film (PX03) |
| `sting` | Logo sting end frame (`/brand/sting`, for the video) |

PX02 (Underwater hero): `protect`, `protect-390`, `protect-connected` and `protect-connected-390` now show the GL hero at t = 6000; `hero-touch` / `hero-touch-390` are the touch (t = 3650); `px02-svg-vs-gl-1440` / `-390` put the SVG Catch (left) beside the GL scene (right) at t ≈ 3900. Regenerate with `node apps/web/scripts/hero-capture.mjs apps/web/screenshots` (it uses `?gl=force&hero_t=…` so a software GPU renders the scene).

PX03 (How it works scroll film): `how-it-works` and `how-it-works-390` are the page top with the film's stage (viewport shots, not full page, since the stage is pinned); `how-it-works-1` to `-5` hold the film on each chapter at 1440×900; `how-it-works-scroll.webm` is one full mouse-wheel scroll down and back up at 1280×800 (rendered by a software GPU, so about 18 fps). Regenerate with `node apps/web/scripts/story-capture.mjs apps/web/screenshots` (it uses `?gl=force&story_c=…`).

PX05 (finish pass, Nov 11 2026): every file above was re-shot from the final build. The 2D screens come from `node apps/web/scripts/walk.mjs <dir> --dpr=2 --gl=force` (the `-1440` and `-390` files, renamed); `protect*` and `hero-touch*` from `hero-capture.mjs`; `how-it-works*` from `story-capture.mjs`. They show the PX05 fixes: the price line fades out behind the hero copy, scale labels in Mist on a flat Deepwater backing. The submission video clips are in `apps/web/captures/` (see its README).

Kept from DS02: `ds02-catch-t*.png` (frames of the Catch), `ds02-catch-vs-reference.png`, `ds02-sting-sequence.png`.

The social card is `app/opengraph-image.png` (source `scripts/og.html`, render with `node apps/web/scripts/og.mjs`).
