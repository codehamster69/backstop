/**
 * Who gets the GL hero. No three.js here: this runs in the first-load bundle.
 */
import { prefersReducedMotion } from "@/components/brand/useReducedMotion";

export type FallbackReason = "reduced-motion" | "save-data" | "no-webgl2" | "context-lost" | "slow" | "error" | "off";

export const FALLBACK_LABEL: Record<FallbackReason, string> = {
  "reduced-motion": "reduced motion",
  "save-data": "Save-Data",
  "no-webgl2": "no WebGL2",
  "context-lost": "WebGL context lost",
  slow: "slow frames (watchdog)",
  error: "scene error",
  off: "turned off",
};

type NavigatorWithConnection = Navigator & { connection?: { saveData?: boolean } };

/** Checks that need no GPU: reduced motion and Save-Data. */
export function preflight(): FallbackReason | null {
  if (prefersReducedMotion()) return "reduced-motion";
  if (typeof navigator !== "undefined" && (navigator as NavigatorWithConnection).connection?.saveData) return "save-data";
  return null;
}

/** Renderer strings of software rasterisers: WebGL works there, but far too slowly for the hero. */
const SOFTWARE = /swiftshader|llvmpipe|softpipe|software|basic render driver/i;

/**
 * True when a WebGL2 context can be created. Strict also refuses software renderers
 * (`--disable-gpu`, blocklisted GPUs, VMs). Uses a throwaway canvas.
 */
export function hasWebGL2(strict = true): boolean {
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2", { failIfMajorPerformanceCaveat: strict });
    if (!gl) return false;
    let ok = true;
    if (strict) {
      const info = gl.getExtension("WEBGL_debug_renderer_info");
      const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER) ?? "");
      ok = !SOFTWARE.test(name);
    }
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return ok;
  } catch {
    return false;
  }
}

/** Debug switch from the URL: `?gl=off` forces the SVG, `?gl=force` disables the watchdog. */
export function urlMode(): "off" | "force" | null {
  if (typeof location === "undefined") return null;
  const v = new URLSearchParams(location.search).get("gl");
  return v === "off" || v === "force" ? v : null;
}

/** Debug: `?hero_t=3900` holds the hero at one moment (for screenshots). */
export function urlTime(): number | null {
  if (typeof location === "undefined") return null;
  const v = new URLSearchParams(location.search).get("hero_t");
  if (v === null) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** Read colour tokens once from :root. */
export function readTokens<K extends string>(names: readonly K[]): Record<K, string> {
  const cs = getComputedStyle(document.documentElement);
  const out = {} as Record<K, string>;
  for (const n of names) out[n] = cs.getPropertyValue(`--${n}`).trim();
  return out;
}
