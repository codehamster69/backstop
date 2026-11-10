# Motion primitives (PX01)

Rules: PREMIUM-PLAN section 5. Every primitive renders its final state on the server and with JavaScript off, and
with `prefers-reduced-motion: reduce` shows the end state at once. Nothing here replays when data refetches.
Import from `@/components/motion`. Durations are tokens in `app/globals.css` (`--t-arrive` 480ms, `--t-headline` 700ms, `--stagger` 60ms).

| Primitive | Props | Where it may be used |
|---|---|---|
| `<Reveal>` | `delay` (ms), `as`, `className` | Story sections: hero of `/` and `/how-it-works` only. Rises 12px and fades in once on entering view. |
| `<RevealGroup>` | `as`, `className`, `step`, `cap` | Same places. Staggers children 60ms, max 8 steps, later ones arrive together. |
| `<HeadlineReveal>` | `lines: string[]`, `as` (h1), `className` (t-hero) | `.t-hero` headlines only. Lines slide up from a mask 90ms apart; one accessible heading. |
| `<Arrive>` | `ready`, `skeleton`, `className`, `list` | Any data that loads (rows, bars, chart lines). Skeleton cross-fades to content over 200ms, list children stagger 20ms (12 max). Once per mount; never returns to the skeleton on refetch. |
| `<Tick>` | `value`, `children?`, `className` | Live numbers. Brightens Mist to Bone over 600ms when the value changes after first render; nothing on equal values. Never Brass, Flare or Tide. |
| `useInView()` | options | `[ref, seen]`, once. |
| `useFirstVisit(key)` | key | True on the first mount of `key` in this page session, false after (skip an arrival when navigating back). |
| `useRevealPhase()` | none | `[ref, "ssr" \| "armed" \| "shown"]`, the engine under Reveal. |
| `staggerDelay`, `shouldTick` | pure | Unit tested in `stagger.test.ts`. |

Shell (not primitives): `app/template.tsx` fades each new page in (240ms, CSS only, no exit); `Header` has a sliding Brass
underline and turns sticky after 8px of scroll; `LineLoader` in `ui.tsx` sits on the bottom edge of a `.btn` for transactions.
