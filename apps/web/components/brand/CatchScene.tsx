"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { usd } from "@/lib/format";
import { CATCH, T_REST, Y, catchFrame, easeOutCubic, type CatchFrame } from "./catch";
import { useReducedMotion } from "./useReducedMotion";
import s from "./brand.module.css";

type Props = {
  mode?: "loop" | "controlled";
  /** ms into the story, used when mode is "controlled" */
  t?: number;
  /** top left, default "SOL-PERP, long 5x" / "Covered for $450.00" */
  caption?: { title: string; sub: string };
  /** default true in loop mode */
  showReplay?: boolean;
  className?: string;
  /** Loop mode: hold the loop (the GL hero covers it). */
  paused?: boolean;
};

const PAID = s.paid ?? "paid";
const LABEL_WATCHING = "Watching Pyth";
const LABEL_TOUCHED = "Touched. Cover pays";
const START_DELAY = 900;
const TWEEN_MS = 600;
const UI_FONT = '"Geist Variable", Geist, sans-serif';
const ARIA =
  "A price line falls, touches the cover line just above the point of liquidation, and the cover pays out.";

type Refs = {
  svg: SVGSVGElement | null;
  price: SVGPathElement | null;
  head: SVGCircleElement | null;
  ring: SVGCircleElement | null;
  cover: SVGPathElement | null;
  zone: SVGRectElement | null;
  liq: SVGGElement | null;
  readout: HTMLDivElement | null;
  label: HTMLElement | null;
  figure: HTMLElement | null;
};

/**
 * The Catch: a price falls, touches the cover line just above liquidation, the line rings and pays.
 * Every frame is written to the DOM through refs; React renders once.
 */
export function CatchScene({ mode = "loop", t, caption, showReplay, className, paused = false }: Props) {
  const reduce = useReducedMotion();
  const uid = useId().replace(/[^a-zA-Z0-9_-]/g, "");
  const fadeId = `catch-fade-${uid}`;
  const zoneId = `catch-zone-${uid}`;
  const controlled = mode === "controlled";
  const replayVisible = showReplay ?? !controlled;
  const cap = caption ?? { title: "SOL-PERP, long 5x", sub: `Covered for ${usd(CATCH.payout)}` };

  // What the server and first paint show. Never changes after mount, so React never
  // overwrites the attributes the animation writes.
  const [initial] = useState<CatchFrame>(() => catchFrame(controlled ? t ?? T_REST : T_REST));

  const r = useRef<Refs>({
    svg: null, price: null, head: null, ring: null, cover: null, zone: null, liq: null,
    readout: null, label: null, figure: null,
  });
  const root = useRef<HTMLDivElement>(null);
  const touchedRef = useRef(initial.touched);

  const apply = useCallback((f: CatchFrame) => {
    const e = r.current;
    e.price?.setAttribute("stroke-dashoffset", String(f.dashOffset));
    e.head?.setAttribute("cx", String(f.head.x));
    e.head?.setAttribute("cy", String(f.head.y));
    e.cover?.setAttribute("d", f.coverPath);
    e.cover?.setAttribute("stroke-width", String(f.coverWidth));
    e.ring?.setAttribute("r", String(f.ringR));
    e.ring?.setAttribute("opacity", String(f.ringOpacity));
    e.zone?.setAttribute("opacity", String(f.zoneOpacity));
    e.liq?.setAttribute("opacity", String(f.liqNoteOpacity));
    if (e.svg) e.svg.style.opacity = String(f.sceneOpacity);
    if (e.figure) e.figure.textContent = usd(f.payout);
    if (f.touched !== touchedRef.current) {
      touchedRef.current = f.touched;
      e.readout?.classList.toggle(PAID, f.touched);
      if (e.label) e.label.textContent = f.touched ? LABEL_TOUCHED : LABEL_WATCHING;
    }
  }, []);

  // ---- loop mode ----
  const loop = useRef({ raf: 0, timer: 0 as ReturnType<typeof setTimeout> | 0, elapsed: 0, last: 0, running: false, onScreen: true, started: false });

  const stopLoop = useCallback(() => {
    const L = loop.current;
    cancelAnimationFrame(L.raf);
    L.raf = 0;
    L.last = 0;
  }, []);

  const tick = useCallback(
    (now: number) => {
      const L = loop.current;
      if (L.last) L.elapsed += now - L.last;
      L.last = now;
      if (L.elapsed >= CATCH.T_LOOP) L.elapsed = 0;
      apply(catchFrame(L.elapsed));
      L.raf = requestAnimationFrame(tick);
    },
    [apply],
  );

  const pausedRef = useRef(paused);
  pausedRef.current = paused;

  const resumeLoop = useCallback(() => {
    const L = loop.current;
    if (!L.running || L.raf || !L.onScreen || document.hidden || pausedRef.current) return;
    L.last = 0;
    L.raf = requestAnimationFrame(tick);
  }, [tick]);

  const play = useCallback(() => {
    const L = loop.current;
    stopLoop();
    L.elapsed = 0;
    L.running = true;
    L.started = true;
    resumeLoop();
  }, [resumeLoop, stopLoop]);

  useEffect(() => {
    if (controlled) return;
    const L = loop.current;
    if (reduce) {
      L.running = false;
      clearTimeout(L.timer);
      stopLoop();
      apply(catchFrame(T_REST));
      return;
    }
    if (!L.started) L.timer = setTimeout(play, START_DELAY);
    else play();

    const node = root.current;
    let io: IntersectionObserver | undefined;
    if (node && "IntersectionObserver" in window) {
      io = new IntersectionObserver((entries) => {
        L.onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
        if (L.onScreen) resumeLoop();
        else stopLoop();
      });
      io.observe(node);
    }
    const onVis = () => (document.hidden ? stopLoop() : resumeLoop());
    document.addEventListener("visibilitychange", onVis);
    return () => {
      clearTimeout(L.timer);
      L.running = false;
      stopLoop();
      io?.disconnect();
      document.removeEventListener("visibilitychange", onVis);
    };
  }, [controlled, reduce, apply, play, resumeLoop, stopLoop]);

  // PX05: hidden under the GL hero, the loop stops (it kept writing the SVG every frame); it picks up again
  // from where it was if the hero falls back to the SVG.
  useEffect(() => {
    if (controlled) return;
    if (paused) stopLoop();
    else resumeLoop();
  }, [paused, controlled, stopLoop, resumeLoop]);

  // ---- controlled mode ----
  const shownT = useRef(controlled ? t ?? T_REST : T_REST);
  const tween = useRef(0);
  useEffect(() => {
    if (!controlled) return;
    const to = t ?? T_REST;
    const from = shownT.current;
    cancelAnimationFrame(tween.current);
    if (reduce || from === to) {
      shownT.current = to;
      apply(catchFrame(to));
      return;
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const k = Math.min(1, (now - t0) / TWEEN_MS);
      shownT.current = from + (to - from) * easeOutCubic(k);
      apply(catchFrame(shownT.current));
      if (k < 1) tween.current = requestAnimationFrame(step);
    };
    tween.current = requestAnimationFrame(step);
    return () => cancelAnimationFrame(tween.current);
  }, [controlled, t, reduce, apply]);

  const onReplay = () => {
    if (reduce) apply(catchFrame(T_REST));
    else play();
  };

  const f = initial;
  const tx = CATCH.touch.x;
  return (
    <div ref={root} className={`${s.scene} ${className ?? ""}`} data-catch-mode={mode}>
      <div className={s.top}>
        <div className={s.who}>
          <b>{cap.title}</b>
          {cap.sub}
        </div>
        <div ref={(n) => { r.current.readout = n; }} className={`${s.readout} ${f.touched ? PAID : ""}`} data-testid="catch-readout">
          <small ref={(n) => { r.current.label = n; }}>{f.touched ? LABEL_TOUCHED : LABEL_WATCHING}</small>
          <strong ref={(n) => { r.current.figure = n; }} data-testid="catch-payout">{usd(f.payout)}</strong>
        </div>
      </div>
      <svg
        ref={(n) => { r.current.svg = n; }}
        viewBox={`0 0 ${CATCH.width} ${CATCH.height}`}
        role="img"
        aria-label={ARIA}
        style={{ opacity: f.sceneOpacity }}
      >
        <defs>
          <linearGradient id={fadeId} x1="0" x2="1">
            <stop offset="0" stopColor="#e8b04a" stopOpacity="0" />
            <stop offset=".12" stopColor="#e8b04a" />
            <stop offset=".88" stopColor="#e8b04a" />
            <stop offset="1" stopColor="#e8b04a" stopOpacity="0" />
          </linearGradient>
          <linearGradient id={zoneId} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#e8b04a" stopOpacity=".16" />
            <stop offset="1" stopColor="#e8b04a" stopOpacity="0" />
          </linearGradient>
        </defs>
        <g stroke="#1d3a42" strokeWidth="1" fill="#768e93" fontFamily={UI_FONT} fontSize="11">
          {CATCH.gridPrices.map((p) => (
            <g key={p}>
              <line x1="20" x2="548" y1={Y(p)} y2={Y(p)} />
              <text x="556" y={Y(p) + 4} stroke="none">
                {p}
              </text>
            </g>
          ))}
        </g>
        <rect ref={(n) => { r.current.zone = n; }} x="0" y={CATCH.coverY} width="600" height="60" fill={`url(#${zoneId})`} opacity={f.zoneOpacity} />
        <line x1="20" x2="560" y1={CATCH.liqY} y2={CATCH.liqY} stroke="#ff5c4a" strokeWidth="1.25" strokeDasharray="3 5" />
        <text x="20" y="336" fill="#ff5c4a" fontFamily={UI_FONT} fontSize="12">
          Liquidation {usd(CATCH.liqPrice)}
        </text>
        <path ref={(n) => { r.current.cover = n; }} d={f.coverPath} stroke={`url(#${fadeId})`} strokeWidth={f.coverWidth} fill="none" />
        <text x="20" y="291" fill="#ffd485" fontFamily={UI_FONT} fontSize="12">
          Cover line {usd(CATCH.coverPrice)}
        </text>
        <path
          ref={(n) => { r.current.price = n; }}
          d={CATCH.pricePath}
          fill="none"
          stroke="#efe9dc"
          strokeWidth="2"
          strokeLinejoin="round"
          strokeLinecap="round"
          strokeDasharray={CATCH.pathLength}
          strokeDashoffset={f.dashOffset}
        />
        <circle ref={(n) => { r.current.ring = n; }} cx={tx} cy={CATCH.coverY} r={f.ringR} fill="none" stroke="#ffd485" strokeWidth="1.5" opacity={f.ringOpacity} />
        <circle ref={(n) => { r.current.head = n; }} r="4.5" fill="#efe9dc" cx={f.head.x} cy={f.head.y} />
        <g ref={(n) => { r.current.liq = n; }} fontFamily={UI_FONT} fontSize="12" fill="#ff5c4a" opacity={f.liqNoteOpacity}>
          <text x="434" y="346">
            Position liquidated
          </text>
        </g>
      </svg>
      {replayVisible && (
        <button className={s.replay} type="button" onClick={onReplay}>
          Replay
        </button>
      )}
    </div>
  );
}
