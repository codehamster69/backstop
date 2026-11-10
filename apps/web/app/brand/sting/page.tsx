"use client";

import { useCallback, useEffect, useRef } from "react";
import { easeOutCubic, ringDip } from "@/components/brand/catch";
import { prefersReducedMotion } from "@/components/brand/useReducedMotion";

/*
 * Logo sting for the demo video (BRAND section 8). 3.2s, plays on load and on click.
 * Sized as the BRAND section 2 lockup: the mark box is 1.3x the wordmark's font size and the
 * gap is a third of the mark's height. The mark is drawn at 5x its 32 grid (160px box,
 * bar 130x20, ball 75px) next to a 123px wordmark.
 * Header, banner and footer are hidden on this route by the <style> below, which is
 * server rendered with the page, so nothing shifts once it loads.
 */

const SCALE = 5;
const BOX = 32 * SCALE; // 160
const WORD_PX = Math.round(BOX / 1.3); // 123
const BAR = { x0: 3 * SCALE, x1: 29 * SCALE, y0: 21.5 * SCALE, y1: 25.5 * SCALE, r: 1 * SCALE };
const BALL = { cx: 16 * SCALE, cy: 13 * SCALE, r: 7.5 * SCALE };
const CX = BOX / 2;

const T_BAR = 200; // bar fades in over 0..200
const T_DROP = 200; // ball starts falling
const DROP_MS = 420;
const T_CONTACT = T_DROP + DROP_MS;
const DROP_PX = 300;
const FLEX_PX = 7;
const BOUNCE_PX = 4;
const BOUNCE_MS = 280;
const T_WORD = 1200;
const WORD_MS = 400;
const WORD_SLIDE = 12;
const T_TAG = 1900;
const TAG_MS = 400;
const T_DONE = 3200;

type Frame = { barOpacity: number; barPath: string; ballOpacity: number; ballY: number; wordOpacity: number; wordX: number; tagOpacity: number };

/** The bar as a filled shape whose top and bottom edges bend down by `d` at the centre. */
function barPath(d: number): string {
  const { x0, x1, y0, y1, r } = BAR;
  const q = 2 * d;
  return [
    `M${x0 + r} ${y0}`,
    `Q${CX} ${y0 + q} ${x1 - r} ${y0}`,
    `A${r} ${r} 0 0 1 ${x1} ${y0 + r}`,
    `L${x1} ${y1 - r}`,
    `A${r} ${r} 0 0 1 ${x1 - r} ${y1}`,
    `Q${CX} ${y1 + q} ${x0 + r} ${y1}`,
    `A${r} ${r} 0 0 1 ${x0} ${y1 - r}`,
    `L${x0} ${y0 + r}`,
    `A${r} ${r} 0 0 1 ${x0 + r} ${y0}`,
    "Z",
  ].join(" ");
}

const clamp01 = (k: number) => Math.min(1, Math.max(0, k));

function stingFrame(t: number): Frame {
  const dt = t - T_CONTACT;
  const contact = dt >= 0;
  const dip = contact ? ringDip(dt, FLEX_PX) : 0;
  let ballY: number;
  if (!contact) {
    const k = clamp01((t - T_DROP) / DROP_MS);
    ballY = -DROP_PX * (1 - k * k); // gravity: ease-in
  } else {
    const bounce = dt < BOUNCE_MS ? BOUNCE_PX * Math.sin((Math.PI * dt) / BOUNCE_MS) : 0;
    ballY = dip - bounce; // rides the bar, with one small bounce
  }
  const w = easeOutCubic((t - T_WORD) / WORD_MS);
  return {
    barOpacity: clamp01(t / T_BAR),
    barPath: barPath(dip),
    ballOpacity: clamp01((t - T_DROP) / 120),
    ballY,
    wordOpacity: t < T_WORD ? 0 : w,
    wordX: t < T_WORD ? WORD_SLIDE : WORD_SLIDE * (1 - w),
    tagOpacity: clamp01((t - T_TAG) / TAG_MS),
  };
}

const START = stingFrame(0);

const HIDE_CHROME = `
  [data-testid="cluster-banner"], body header, body footer { display: none !important; }
  body { overflow: hidden; }
`;
const NO_JS = `[data-sting] [data-part] { opacity: 1 !important; transform: none !important; }`;

export default function StingPage() {
  const bar = useRef<SVGPathElement>(null);
  const ball = useRef<SVGCircleElement>(null);
  const word = useRef<HTMLDivElement>(null);
  const tag = useRef<HTMLDivElement>(null);
  const raf = useRef(0);

  const apply = useCallback((f: Frame) => {
    if (bar.current) {
      bar.current.setAttribute("d", f.barPath);
      bar.current.style.opacity = String(f.barOpacity);
    }
    if (ball.current) {
      ball.current.style.opacity = String(f.ballOpacity);
      ball.current.style.transform = `translateY(${f.ballY}px)`;
    }
    if (word.current) {
      word.current.style.opacity = String(f.wordOpacity);
      word.current.style.transform = `translateX(${f.wordX}px)`;
    }
    if (tag.current) tag.current.style.opacity = String(f.tagOpacity);
  }, []);

  const play = useCallback(() => {
    cancelAnimationFrame(raf.current);
    if (prefersReducedMotion()) {
      apply(stingFrame(T_DONE));
      return;
    }
    let t0 = 0;
    const step = (now: number) => {
      if (!t0) t0 = now;
      const t = Math.min(T_DONE, now - t0);
      apply(stingFrame(t));
      if (t < T_DONE) raf.current = requestAnimationFrame(step);
    };
    raf.current = requestAnimationFrame(step);
  }, [apply]);

  useEffect(() => {
    play();
    return () => cancelAnimationFrame(raf.current);
  }, [play]);

  return (
    <div
      data-sting
      data-testid="brand-sting"
      role="button"
      tabIndex={0}
      aria-label="Backstop. Liquidation, covered. Click to play again."
      onClick={play}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          play();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-deep outline-none"
      style={{ cursor: "default" }}
    >
      <style>{HIDE_CHROME}</style>
      <noscript>
        <style>{NO_JS}</style>
      </noscript>
      <div className="flex origin-center scale-[.42] items-center sm:scale-75 lg:scale-100" style={{ gap: Math.round(BOX / 3) }}>
        <svg width={BOX} height={BOX} viewBox={`0 0 ${BOX} ${BOX}`} overflow="visible" aria-hidden className="shrink-0">
          <path data-part ref={bar} d={START.barPath} fill="#e8b04a" style={{ opacity: START.barOpacity }} />
          <circle
            data-part
            ref={ball}
            cx={BALL.cx}
            cy={BALL.cy}
            r={BALL.r}
            fill="#efe9dc"
            style={{ opacity: START.ballOpacity, transform: `translateY(${START.ballY}px)` }}
          />
        </svg>
        <div>
          <div
            data-part
            ref={word}
            className="font-display text-bone"
            style={{
              fontSize: WORD_PX,
              lineHeight: 1,
              fontWeight: 500,
              letterSpacing: "-0.03em",
              fontVariationSettings: '"opsz" 144',
              opacity: START.wordOpacity,
              transform: `translateX(${START.wordX}px)`,
            }}
          >
            Backstop
          </div>
          <div data-part ref={tag} className="text-mist" style={{ fontSize: 24, marginTop: 16, opacity: START.tagOpacity }}>
            Liquidation, covered.
          </div>
        </div>
      </div>
    </div>
  );
}
