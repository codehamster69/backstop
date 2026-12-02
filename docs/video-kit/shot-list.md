# Video kit: shot list

Two videos, one take each: the 3 minute pitch ([pitch-script.md](../pitch-script.md)) and the 5 minute code walkthrough ([walkthrough-script.md](../walkthrough-script.md)). Read the script aloud while following this list. Anything that depends on outside users (UP07, UP09) is filled in only if it becomes real.

## Pitch video

| # | Scene | Where | Click / action | Clip fallback |
|---|---|---|---|---|
| 1 | The number | https://backstop.hokora.xyz | Load the landing page; hold on the opening number (20x SOL long, 28 of 180 days). | `hero-loop.webm` |
| 2 | The wick | same page, top | Let the 3D hero play one loop. | `apps/web/captures/hero-loop.webm` |
| 3 | Cover in two clicks | https://backstop.hokora.xyz (Protect) | Connect the test wallet, or paste a wallet with a real Jupiter Perps position. Drag the slider to about 85%, press **Protect position**, approve in the wallet, hold two seconds on the slip. | `protect-flow.webm` |
| 3b | This week's work (**NOT YET BUILT**, HW03 to HW05) | the cover link (`/c/...` or dial.to), `/plan`, the Telegram alert and public feed | Open a cover link from a post, approve; open Keep me covered, set a budget; show an alert arriving. Film only merged features. | none; record live |
| 4 | Touch and payout | https://backstop.hokora.xyz/portfolio | Before recording, buy cover on a short test market (see rehearsal). Film its status turning to Paid, then the wallet balance, then the transaction in the explorer. | none; record live |
| 5 | The proof | landing page proof panel, then /status | Scroll to the proof panel; open `/status`. | none |
| 6 | Underwriters | /underwrite | Show the vault, the deposit box and the share price. | `markets.webm` |
| 7 | Where it runs today | terminal | `pnpm --filter @backstop/scripts stats` (devnet) | none |
| 8 | Ask and close | end card | Hold three seconds. | n/a |

## Walkthrough video

Follow the scene list in [walkthrough-script.md](../walkthrough-script.md). Terminal first: `git diff --stat pre-hackathon..main`. Open these in the editor beforehand, in tab order: `programs/backstop/README.md`, `oracle/create_touch_market.rs`, `record_touch.rs`, `resolve.rs`, `vault/payout.rs`, `vault/collect_payout.rs`, `docs/SECURITY.md`, `vault/allocate.rs`, `settle.rs`, `services/keeper/src/tick.ts`. Last scene: browser tab on `/status`.

## Rehearsal checklist

- [ ] Test wallet funded: devnet SOL for fees and mock USDC from pm-AMM's faucet (one claim per wallet per hour, claim early).
- [ ] Wallet set to devnet in the extension; the site says devnet in its banner.
- [ ] A **demo line ready to touch**: run `pnpm --filter @backstop/scripts exec tsx short-markets-devnet.ts 10 0.002 20` (a market just beyond spot), buy cover on it with the delegation on, and keep a keeper loop running (`pnpm keeper run`, public devnet RPC) so the payout lands while you film. Do a dry run the day before.
- [ ] Site built or deployed with `NEXT_PUBLIC_DATA=live NEXT_PUBLIC_INSTANT_PAYOUT=1`.
- [ ] Browser zoom 100%, window 1920x1080, recording at 1080p 30 fps, notifications off, bookmarks bar hidden.
- [ ] Test wallet has a Keep me covered plan open and a Telegram chat linked; the demo line is near spot.
- [ ] Re-read the live hackathon page; length limits are 3:00 and 5:00.
- [ ] Say "devnet" and "test money" out loud in scenes 3 and 4.
- [ ] Keep any key, `.env` and wallet seed out of frame. Close the terminal tab that shows env vars.
- [ ] Run the word-count check: pitch under 3:00, walkthrough under 5:00 when read at normal pace.

## Existing clips to cut in

All in `apps/web/captures/`, 1920x1080, 30 fps, recorded from mock data (no GPU, fixed time step): `hero-loop.webm` (scenes 1 and 2), `protect-flow.webm` (scene 3), `how-it-works-film.webm` (use if you want a scene on the five-step explainer), `markets.webm` (scene 6). Prefer a live recording of the hero on a real GPU if you have one; the 3D hero on a laptop GPU is still unchecked.

## Captions

[captions-draft.srt](captions-draft.srt) matches the pitch script voice lines. Timings are drafts from the scene windows; retime them against your recording.
