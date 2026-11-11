"use client";

import { useEffect, useRef, useState } from "react";
import { CatchScene } from "./CatchScene";
import { useReducedMotion } from "./useReducedMotion";
import { hasWebGL2, preflight, urlMode, type FallbackReason } from "@/components/gl/support";
import type { HeroRuntime } from "@/components/gl/runtime";
import type { SceneInfo } from "@/components/gl/UnderwaterScene";
import s from "@/components/gl/hero.module.css";

export type HeroMode = "svg" | "loading" | "gl" | "fallback";
export type HeroStatus = { mode: HeroMode; reason: FallbackReason | null; info: (SceneInfo & { frameMs: number }) | null };

type Props = {
  /** Lab only: force one fallback path. */
  force?: FallbackReason | null;
  /** Lab only: status and quality readout. */
  onStatus?: (s: HeroStatus) => void;
};

type Idle = (cb: () => void, opts?: { timeout: number }) => number;

/** Leave the first paints to the page: the route fade-in and the headline's font swap. */
const SETTLE_MS = 400;

/** After the page has settled (fonts in, route fade done), when the browser is idle. */
function whenIdle(cb: () => void): () => void {
  let id = 0;
  let timer = 0;
  let dead = false;
  const ric = (window as unknown as { requestIdleCallback?: Idle }).requestIdleCallback;
  const fonts = document.fonts?.ready ?? Promise.resolve();
  void fonts.then(() => {
    if (dead) return;
    timer = window.setTimeout(() => {
      if (!dead) id = ric ? ric(cb, { timeout: 2500 }) : window.setTimeout(cb, 200);
    }, SETTLE_MS);
  });
  return () => {
    dead = true;
    clearTimeout(timer);
    const cic = (window as unknown as { cancelIdleCallback?: (n: number) => void }).cancelIdleCallback;
    if (id) (cic ?? clearTimeout)(id);
  };
}

/**
 * The Protect hero. Server-renders the SVG Catch as the poster. Once the page has painted and
 * settled, when the browser is idle, it loads the Underwater scene (three.js, its own chunk), picks up the SVG's
 * moment and cross-fades to it over 400ms. Anything that fails, or a device too slow, keeps the SVG.
 */
export function CatchHero({ force = null, onStatus }: Props) {
  const reduce = useReducedMotion();
  const [mode, setMode] = useState<HeroMode>("svg");
  const [reason, setReason] = useState<FallbackReason | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const rt = useRef<HeroRuntime | null>(null);
  const statusCb = useRef(onStatus);
  statusCb.current = onStatus;

  const settle = (m: HeroMode, r: FallbackReason | null) => {
    setMode(m);
    setReason(r);
    statusCb.current?.({ mode: m, reason: r, info: rt.current?.info() ?? null });
  };

  // Decide, then ask for the canvas after first paint and idle. Reduced motion and
  // Save-Data stop here and never load three.js.
  useEffect(() => {
    const pre: FallbackReason | null =
      force === "reduced-motion" || force === "save-data" ? force : reduce ? "reduced-motion" : urlMode() === "off" ? "off" : preflight();
    if (pre) {
      settle("fallback", pre);
      return;
    }
    return whenIdle(() => {
      if (force === "no-webgl2" || !hasWebGL2(urlMode() !== "force")) settle("fallback", "no-webgl2");
      else settle("loading", null);
    });
  }, [reduce, force]);

  // Once the canvas exists: load the GL chunk and start it.
  const wanted = mode === "loading" || mode === "gl";
  useEffect(() => {
    if (!wanted) return;
    const host = root.current;
    const section = host?.parentElement;
    if (!host || !section || !layer.current || !canvas.current) return;
    let cancelled = false;
    import(/* webpackChunkName: "underwater" */ "@/components/gl/runtime")
      .then(({ startHero }) => {
        if (cancelled || !layer.current || !canvas.current) return;
        rt.current = startHero({
          host,
          section,
          layer: layer.current,
          canvas: canvas.current,
          force,
          onShown: () => !cancelled && settle("gl", null),
          onFallback: (r) => !cancelled && settle("fallback", r),
        });
      })
      .catch((e) => {
        console.info(`[hero] GL chunk failed to load, showing the SVG: ${e instanceof Error ? e.message : String(e)}`);
        if (!cancelled) settle("fallback", "error");
      });
    return () => {
      cancelled = true;
      rt.current?.stop();
      rt.current = null;
    };
    // Starts once per load; "loading" -> "gl" must not restart it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [wanted, force]);

  // Reduced motion switched on while GL runs: back to the SVG.
  useEffect(() => {
    if (reduce && wanted) settle("fallback", "reduced-motion");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reduce, wanted]);

  // Lab quality readout.
  useEffect(() => {
    if (!onStatus || mode !== "gl") return;
    const id = window.setInterval(() => statusCb.current?.({ mode: "gl", reason: null, info: rt.current?.info() ?? null }), 500);
    return () => clearInterval(id);
  }, [onStatus, mode]);

  const gl = mode === "gl";
  return (
    <div
      ref={root}
      className={s.stage}
      data-hero-mode={mode}
      data-hero-reason={reason ?? undefined}
    >
      <div className={`${s.poster} ${gl ? s.posterHidden : ""}`}>
        <CatchScene paused={gl} />
      </div>
      {wanted && (
        <div ref={layer} className={`${s.bleed} ${gl ? s.shown : ""}`} data-testid="hero-gl">
          <canvas ref={canvas} className={s.canvas} aria-hidden />
          <div className={s.shade} />
        </div>
      )}
    </div>
  );
}
