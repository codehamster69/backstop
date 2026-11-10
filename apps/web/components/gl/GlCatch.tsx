"use client";

import { useEffect, useRef, useState } from "react";
import { hasWebGL2, urlMode } from "./support";
import type { SceneInfo } from "./UnderwaterScene";
import s from "./hero.module.css";

export type GlQuality = SceneInfo & { frameMs: number };

/**
 * Lab: the Underwater scene held at a given t, beside the SVG. Loads the GL chunk lazily,
 * draws every frame (the water moves) and reports draw calls, triangles, frame time, pixel ratio.
 */
export function GlCatch({ t, onQuality }: { t: number; onQuality?: (q: GlQuality) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const layer = useRef<HTMLDivElement>(null);
  const tRef = useRef(t);
  tRef.current = t;
  const cb = useRef(onQuality);
  cb.current = onQuality;
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!hasWebGL2(urlMode() !== "force")) {
      setError("No hardware WebGL2 here. Add ?gl=force to the URL to allow a software GPU.");
      return;
    }
    let stop: (() => void) | null = null;
    let dead = false;
    import(/* webpackChunkName: "underwater" */ "./runtime")
      .then(({ startControlled }) => {
        if (dead || !layer.current || !canvas.current) return;
        stop = startControlled(layer.current, canvas.current, () => tRef.current, (q) => cb.current?.(q));
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
    return () => {
      dead = true;
      stop?.();
    };
  }, []);

  return (
    <div className={s.labFrame} data-testid="lab-gl">
      <div ref={layer} className={`${s.bleed} ${s.shown}`}>
        <canvas ref={canvas} className={s.canvas} aria-hidden />
      </div>
      {error && <p className="t-fine absolute inset-x-4 bottom-3">{error}</p>}
    </div>
  );
}
