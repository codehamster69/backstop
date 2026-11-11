# Backstop web app

Next.js app: Protect, Markets, Portfolio, Underwrite, How it works. All data goes through `lib/data.ts`
(`NEXT_PUBLIC_DATA=mock` for fixtures, `live` for devnet). Commands are in the root `CLAUDE.md`.

## Premium pass

The premium pass (PX01 to PX05, Nov 2026) added depth and motion on top of the DS01 to DS07 design. Plan and
reasoning: `PREMIUM-PLAN.md` in the project's design folder. Its rule changes, which amend BRAND section 1 and
DESIGN-SYSTEM sections 1 and 5, are copied here because the repo has no copy of the design system:

1. **Lit, not decorated.** Inside a WebGL scene materials are physically lit (water reflects and has fog, brass has
   highlights). Interface chrome (panels, buttons, tables) stays flat: no shadows, no blur, no new gradients.
2. **Where 3D may appear:** the hero of `/`, the stage of `/how-it-works`, `/brand/sting` and `/brand/lab`. Nowhere else.
3. **Motion allowed:** the route fade (`app/template.tsx`), one-time reveals on the story sections of `/` and
   `/how-it-works`, first-load arrival of data, and the scroll-driven camera on `/how-it-works`.
4. **Still forbidden:** bloom or any post-processing glow, neon, parallax on interface elements, hover lift on cards,
   cursor trails, smooth-scroll libraries (scrolling stays native), autoplay sound, anything that replays on refetch.
5. **Colour meanings are unchanged** in 2D and 3D: Brass is cover, Flare is liquidation, Tide is gain, Paper is a document.
6. **Performance is a brand rule.** three.js never enters a route's first-load JS. Every scene has the SVG Catch as
   its server-rendered poster and its fallback.

### The scene

`components/gl/` holds one three.js scene, `UnderwaterScene`: the water's surface is the liquidation price, a brass
bar just above it is the cover line, and the price is a Bone line with the mark's ball at its head. It falls, strikes
the bar, the bar rings, the wick goes under and comes back, and the payout counts up. Every moment comes from
`world.ts` (`catchFrame` from `components/brand/catch.ts` in scene units), so the scene and the SVG agree at any t.

- **Protect hero** (`components/brand/CatchHero.tsx`, runtime `components/gl/runtime.ts`): the SVG Catch is
  server-rendered; after fonts, the route fade and an idle callback, the `underwater` chunk loads, picks up the SVG's
  moment and cross-fades in over 400ms. On a laptop the price line fades out over the page copy so it never crosses
  the headline (`UnderwaterScene.setCopyFade`).
- **How it works film** (`components/ScrollStory.tsx`, `components/gl/story/`): the static story is server-rendered;
  the film adds a sticky full-bleed stage whose time and camera follow native scroll through five chapters.
- Budget: at most 12 draw calls and 60k triangles a frame, pixel ratio capped at 2 (1.5 below 760px wide), no
  shadow maps, render targets or post passes. three.js is about 146 kB gzipped, loaded only by those chunks.

### Fallback rules

The SVG stays (or comes back) when any of these is true:

| Reason (`data-hero-reason` / `data-story-reason`) | When |
|---|---|
| `reduced-motion` | `prefers-reduced-motion: reduce` (also switched on while the scene runs). three.js is never loaded. |
| `save-data` | `navigator.connection.saveData`. three.js is never loaded. |
| `no-webgl2` | No WebGL2 context, or only a software renderer (SwiftShader, llvmpipe: blocklisted GPUs, VMs, `--disable-gpu`). |
| `slow` | Watchdog: average frame over 24ms for 2s drops the pixel ratio to 1; still over 24ms for 2s more switches to the SVG. |
| `context-lost` | WebGL context lost and not restored within 3s. |
| `error` | The chunk fails to load or the scene throws. |
| `off` | `?gl=off`. |

### Forcing each path

| To see | Do |
|---|---|
| The SVG only | `?gl=off`, or turn on reduced motion in the OS / DevTools Rendering panel. |
| Save-Data | DevTools, Network conditions, or launch Chrome with `--force-save-data` (not on all builds); the lab can force it. |
| No WebGL2 | Launch Chrome with `--disable-webgl` (`node scripts/walk.mjs out --no-webgl`). |
| A software GPU drawing the scene | `?gl=force` (also skips the watchdog). Headless Chromium in CI sessions always needs this. |
| The watchdog | `/brand/lab` "slow device", or DevTools CPU throttling on a device whose GPU passes the check. |
| Context loss | `/brand/lab` "context lost", or in the console: `document.querySelector("canvas").getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()`. |
| One moment held | `?gl=force&hero_t=3650` (the touch) on `/`; `?gl=force&story_c=2` (chapter 3) on `/how-it-works`. |

### Scripts

All expect `next start -p 3100` of a mock build unless noted.

| Script | What it does |
|---|---|
| `scripts/walk.mjs` | Every screen at 1440, 1024 and 390, connected and not; `--reduced`, `--gl=force`, `--no-webgl`. |
| `scripts/perf.mjs` | LCP and CLS with scene and fallback, draw calls and triangles, pixel ratio caps, 4x CPU throttle with the watchdog on, forced context loss, GL resource leaks after navigating away. `--trace=<dir>` saves Chrome traces. |
| `scripts/live-check.mjs` | Against a `NEXT_PUBLIC_DATA=live` build: leaves each page open and lists every animation that starts after arrival. |
| `scripts/capture.mjs` | The four 1920x1080 clips for the submission video into `captures/` (fixed time step, see `captures/README.md`). |
| `scripts/hero-capture.mjs`, `scripts/story-capture.mjs` | Stills of the hero and the film. |
| `scripts/og.mjs` | The social card `app/opengraph-image.png`, from a frame of the hero at the touch. |
