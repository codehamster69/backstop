"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { CatchScene } from "@/components/brand/CatchScene";
import { CoverSlip } from "@/components/brand/CoverSlip";
import { INSTANT_PAYOUT } from "@/lib/instantPayout";
import { Reveal } from "@/components/motion";
import { CATCH } from "@/components/brand/catch";
import type { StoryStep } from "@/components/ScrollStory";
import type { FallbackReason } from "../support";
import type { StoryRuntime } from "./runtime";
import { C_MAX, PYTH_TAG, chapterCoord } from "./film";
import s from "./story.module.css";

const usd = (n: number) => `$${n.toFixed(2)}`;
/** Leave the first paints to the page (fonts, route fade) before loading three.js. */
const SETTLE_MS = 400;
const STAGE_PHONE = 0.46;

type Idle = (cb: () => void, o?: { timeout: number }) => number;

function whenIdle(cb: () => void): () => void {
  let dead = false;
  let timer = 0;
  const ric = (window as unknown as { requestIdleCallback?: Idle }).requestIdleCallback;
  void (document.fonts?.ready ?? Promise.resolve()).then(() => {
    if (dead) return;
    timer = window.setTimeout(() => !dead && (ric ? ric(cb, { timeout: 2500 }) : cb()), SETTLE_MS);
  });
  return () => {
    dead = true;
    clearTimeout(timer);
  };
}

/** `?story_c=2` holds the film at one chapter coordinate (screenshots). */
function urlChapter(): number | null {
  const v = new URLSearchParams(location.search).get("story_c");
  const n = v === null ? NaN : Number(v);
  return Number.isFinite(n) ? n : null;
}

type Props = {
  steps: StoryStep[];
  /** GL gave up (watchdog, context lost, error): show the static story instead. */
  onFallback: (r: FallbackReason) => void;
};

/**
 * The film: a tall section with a sticky full-bleed stage. The SVG Catch is the poster until the
 * Underwater scene (PX02's, lazy) has drawn its first frame; then scroll drives the scene's time
 * and camera continuously.
 */
export function StoryFilm({ steps, onFallback }: Props) {
  const section = useRef<HTMLDivElement>(null);
  const wrap = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const chapters = useRef<(HTMLLIElement | null)[]>([]);
  const hud = {
    cover: useRef<HTMLDivElement>(null),
    liq: useRef<HTMLDivElement>(null),
    note: useRef<HTMLDivElement>(null),
    tag: useRef<HTMLDivElement>(null),
    expiry: useRef<HTMLDivElement>(null),
    grace: useRef<HTMLDivElement>(null),
    readout: useRef<HTMLDivElement>(null),
    label: useRef<HTMLElement>(null),
    figure: useRef<HTMLElement>(null),
  };
  const geo = useRef({ centers: [] as number[], focus: 0, left: 16, right: 16, labelLeft: 16 });
  const [active, setActive] = useState(0);
  const [gl, setGl] = useState(false);
  const [slip, setSlip] = useState(false);
  const fallback = useRef(onFallback);
  fallback.current = onFallback;

  const progress = () => {
    const g = geo.current;
    return chapterCoord(window.scrollY + g.focus, g.centers);
  };

  // Measure: full-bleed layer, label insets, the reading line and each chapter's centre.
  useLayoutEffect(() => {
    const measure = () => {
      const w = wrap.current;
      const l = layer.current;
      const sec = section.current;
      if (!w || !l || !sec) return;
      const vw = document.documentElement.clientWidth;
      const vh = window.innerHeight;
      const r = w.getBoundingClientRect();
      const g = geo.current;
      g.left = r.left;
      g.right = vw - r.right;
      l.style.left = `${-r.left}px`;
      l.style.width = `${vw}px`;
      sec.style.setProperty("--story-right", `${g.right}px`);
      const laptop = vw >= 900;
      const header = document.querySelector<HTMLElement>(".site-header");
      const top = laptop ? 0 : header?.offsetHeight ?? 0;
      sec.style.setProperty("--story-top", `${top}px`);
      const copy = chapters.current[0]?.firstElementChild as HTMLElement | null;
      g.labelLeft = laptop && copy ? copy.getBoundingClientRect().right + 40 : r.left;
      const stageBottom = top + STAGE_PHONE * vh;
      g.focus = laptop ? vh / 2 : stageBottom + (vh - stageBottom) / 2;
      g.centers = chapters.current.map((n) => {
        const b = n?.getBoundingClientRect();
        return b ? b.top + window.scrollY + b.height / 2 : 0;
      });
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (section.current) ro.observe(section.current);
    window.addEventListener("resize", measure);
    void document.fonts?.ready.then(measure);
    // the nearest chapter, for the poster and the slip before GL runs
    const onScroll = () => setActive(Math.max(0, Math.min(C_MAX, Math.round(urlChapter() ?? progress()))));
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("scroll", onScroll);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load the Underwater scene once the page has settled.
  useEffect(() => {
    let rt: StoryRuntime | null = null;
    let dead = false;
    const cancelIdle = whenIdle(() => {
      import(/* webpackChunkName: "story" */ "./runtime")
        .then(({ startStory }) => {
          if (dead || !section.current || !layer.current || !canvas.current) return;
          const el = <T,>(r: { current: T | null }) => r.current;
          rt = startStory({
            section: section.current,
            layer: layer.current,
            canvas: canvas.current,
            hud: {
              cover: el(hud.cover),
              liq: el(hud.liq),
              note: el(hud.note),
              tag: el(hud.tag),
              expiry: el(hud.expiry),
              grace: el(hud.grace),
              readout: el(hud.readout),
              label: el(hud.label),
              figure: el(hud.figure),
              paidClass: s.paid!,
            },
            progress,
            insets: () => {
              const g = geo.current;
              return { left: g.left, right: g.right, labelLeft: g.labelLeft };
            },
            fixed: urlChapter(),
            onShown: () => !dead && setGl(true),
            onFallback: (r) => !dead && fallback.current(r),
            onSlip: (v) => !dead && setSlip(v),
          });
          (window as unknown as { __story?: StoryRuntime }).__story = rt;
        })
        .catch((e) => {
          console.info(`[story] GL chunk failed to load, showing the SVG: ${e instanceof Error ? e.message : String(e)}`);
          if (!dead) fallback.current("error");
        });
    });
    return () => {
      dead = true;
      cancelIdle();
      rt?.stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div ref={section} className={s.film} data-testid="scroll-story" data-story-mode="film" data-story-gl={gl ? "on" : "poster"}>
      <div ref={wrap} className={s.stageWrap}>
        <div ref={layer} className={s.stage}>
          <div className={`${s.poster} ${gl ? s.posterHidden : ""}`}>
            <CatchScene mode="controlled" t={steps[active]?.t} showReplay={false} />
          </div>
          <canvas ref={canvas} className={`${s.canvas} ${gl ? s.shown : ""}`} aria-hidden />
          <div className={s.shade} />
          <div className={`${s.hud} ${gl ? s.shown : ""}`} aria-hidden>
            <div ref={hud.cover} className={`${s.label} ${s.coverTag}`}>Cover line {usd(CATCH.coverPrice)}</div>
            <div ref={hud.liq} className={`${s.label} ${s.liqTag}`}>Liquidation {usd(CATCH.liqPrice)}</div>
            <div ref={hud.note} className={`${s.label} ${s.noteTag}`} style={{ opacity: 0 }}>
              Position liquidated
            </div>
            <div ref={hud.tag} className={`${s.label} ${s.proof}`} data-testid="story-proof">
              <small>Pyth price update</small>
              <span>
                {PYTH_TAG.feed} {usd(PYTH_TAG.price)}
              </span>
              <em>published {PYTH_TAG.published}</em>
            </div>
            <div ref={hud.expiry} className={`${s.label} ${s.expiry}`}>Expiry</div>
            <div ref={hud.grace} className={`${s.label} ${s.grace}`}>10 minute grace period</div>
            <div ref={hud.readout} className={s.readout} data-testid="story-readout">
              <small ref={hud.label}>Watching Pyth</small>
              <strong ref={hud.figure}>$0.00</strong>
            </div>
          </div>
          {gl && slip && (
            <div className={s.slip}>
              <CoverSlip
                title="Position protected"
                slipNo="7Hq2xK9d"
                stamp="Covered"
                rows={[
                  { label: "Insured", value: "SOL-PERP, long 5x" },
                  { label: "If", value: `SOL touches ${usd(CATCH.coverPrice)} on Pyth` },
                  { label: "Touched", value: PYTH_TAG.published },
                  { label: INSTANT_PAYOUT ? "Paid at touch" : "Paid at expiry", value: usd(CATCH.payout) },
                ]}
              />
            </div>
          )}
        </div>
      </div>
      <ol className={s.chapters}>
        {steps.map((st, i) => (
          <li
            key={st.title}
            ref={(n) => {
              chapters.current[i] = n;
            }}
            data-step={i}
            className={s.chapter}
          >
            <Reveal className={`${s.copy} flex gap-4`}>
              <span className="num font-display text-[30px] leading-[1.1] text-fog" aria-hidden>
                {i + 1}
              </span>
              <div>
                <h2 className="t-title">{st.title}</h2>
                <div className="mt-3 max-w-[62ch] space-y-3 text-mist">{st.body}</div>
              </div>
            </Reveal>
          </li>
        ))}
      </ol>
    </div>
  );
}
