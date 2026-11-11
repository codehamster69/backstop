/**
 * The hero's GL runtime: mount, pick up the SVG's moment, run the clock, the watchdog,
 * pausing and context loss. Lives in the lazy GL chunk with three.js; CatchHero only
 * imports it dynamically.
 */
import { CATCH } from "../brand/catch";
import { buildHud } from "./hud";
import { applyRightInset, containerInsets, mountScene } from "./load";
import { urlMode, urlTime, type FallbackReason } from "./support";
import type { SceneInfo, UnderwaterScene } from "./UnderwaterScene";
import { pixelRatioFor, watchdogStart, watchdogStep } from "./watchdog";
import { tFromDashOffset } from "./world";

const CONTEXT_RESTORE_MS = 3000;
/** Lab: a forced slow device adds this to every frame. */
const SLOW_PENALTY_MS = 30;
/** If the SVG's moment cannot be read for this long on screen, start the story from 0. */
const SYNC_GIVE_UP_MS = 10_000;
const T_REST = CATCH.T_END + 900;

export type HeroRuntimeOptions = {
  /** The CatchHero root: holds the SVG poster. */
  host: HTMLElement;
  /** The hero section (the layer's containing block on a laptop). */
  section: HTMLElement;
  /** The full-bleed layer that holds the canvas. */
  layer: HTMLElement;
  canvas: HTMLCanvasElement;
  force: FallbackReason | null;
  /** The scene shows the SVG's moment and may be faded in. */
  onShown: () => void;
  onFallback: (reason: FallbackReason) => void;
};

export type HeroRuntime = { stop: () => void; info: () => (SceneInfo & { frameMs: number }) | null };

export function startHero(o: HeroRuntimeOptions): HeroRuntime {
  const { host, section, layer, canvas: cv, force } = o;
  const url = urlMode();
  // `?gl=force` (screenshots, software GPUs) skips the watchdog, unless the lab forces a slow device.
  const noWatchdog = url === "force" && force !== "slow";
  const fixed = urlTime();
  let scene: UnderwaterScene | null = null;
  let dead = false;
  let lostTimer = 0;
  let raf = 0;
  let last = 0;
  let elapsed = 0;
  let running = false;
  let onScreen = true;
  let frameMs = 0;
  let wd = watchdogStart();
  let lowered = false;
  let synced = false;
  let waited = 0;

  const { hud, remove: removeHud } = buildHud(layer, () => {
    elapsed = 0;
  });

  const layout = () => {
    // Containing block of the layer: the section on a laptop, the stage block on a phone.
    const cb = getComputedStyle(host).position === "static" ? section : host;
    const ins = containerInsets(cb);
    layer.style.left = `${-ins.left}px`;
    layer.style.width = `${ins.width}px`;
    hud.insetLeft = ins.left;
    hud.insetRight = ins.right;
    // On a laptop the copy sits over the scene's left; labels start just right of it.
    const copy = cb === section ? section.firstElementChild : null;
    const copyRight = copy && copy !== host ? copy.getBoundingClientRect().right : null;
    hud.labelLeft = copyRight !== null ? Math.max(ins.left, copyRight + 32) : ins.left;
    // PX05: the price line fades out behind the copy instead of crossing the headline.
    scene?.setCopyFade(copyRight !== null ? copyRight + 24 : null);
    applyRightInset(layer, ins.right);
    const ro = hud.readout;
    hud.topClear = ro ? ro.offsetTop + ro.offsetHeight + 12 : 0;
  };
  const dpr = () => (lowered ? 1 : pixelRatioFor(window.devicePixelRatio, layer.clientWidth));
  const svgPath = () => host.querySelector<SVGPathElement>("svg path[stroke-dasharray]");

  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };
  const resume = () => {
    if (!running || raf || !onScreen || document.hidden || dead) return;
    last = 0;
    raf = requestAnimationFrame(tick);
  };

  function teardown() {
    pause();
    running = false;
    cv.removeEventListener("webglcontextlost", onLost);
    cv.removeEventListener("webglcontextrestored", onRestored);
    scene?.dispose();
    scene = null;
  }
  function giveUp(r: FallbackReason, msg?: string) {
    if (dead) return;
    stop();
    if (msg) console.info(`[hero] ${msg}`);
    o.onFallback(r);
  }

  function tick(now: number) {
    raf = 0;
    const sc = scene;
    if (!sc || dead) return;
    const frame = last ? now - last : 0;
    last = now;
    if (!synced) {
      // Pick up the moment the SVG is showing, so the hand-over is seamless.
      waited += frame;
      const t = waited > SYNC_GIVE_UP_MS ? 0 : tFromDashOffset(Number(svgPath()?.getAttribute("stroke-dashoffset")));
      if (t !== null) {
        elapsed = t;
        synced = true;
        o.onShown();
      }
    } else {
      elapsed += frame;
      if (elapsed >= CATCH.T_LOOP) elapsed = 0;
      if (frame > 0) frameMs = frameMs ? frameMs * 0.9 + frame * 0.1 : frame;
      if (!noWatchdog && frame > 0) {
        const r = watchdogStep(wd, frame + (force === "slow" ? SLOW_PENALTY_MS : 0));
        wd = r.state;
        const avg = r.closedAvg.toFixed(1);
        if (r.action === "lower-dpr" && sc.info().pixelRatio <= 1) {
          // PX05: already at pixel ratio 1, so a second window cannot help; give up now (2 s, not 4 s)
          return giveUp("slow", `GL dropped for the SVG: ${avg} ms a frame at pixel ratio 1`);
        } else if (r.action === "lower-dpr") {
          lowered = true;
          sc.setPixelRatio(1);
        } else if (r.action === "ok") {
          console.info(`[hero] GL kept: ${avg} ms a frame at pixel ratio ${sc.info().pixelRatio}`);
        } else if (r.action === "fallback") {
          return giveUp("slow", `GL dropped for the SVG: ${avg} ms a frame (pixel ratio ${lowered ? 1 : "device"})`);
        }
      }
    }
    sc.setTime(synced ? elapsed : T_REST);
    if (running && onScreen && !document.hidden) raf = requestAnimationFrame(tick);
  }

  function onLost() {
    pause();
    lostTimer = window.setTimeout(() => giveUp("context-lost", "GL context lost and not restored; showing the SVG"), CONTEXT_RESTORE_MS);
  }
  function onRestored() {
    clearTimeout(lostTimer);
    resume();
  }

  const ro = new ResizeObserver(() => {
    layout();
    scene?.setPixelRatio(dpr());
  });
  const io = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
    if (onScreen) resume();
    else pause();
  });
  const onVis = () => (document.hidden ? pause() : resume());
  const onMove = (e: PointerEvent) => {
    if (e.pointerType !== "mouse") return;
    scene?.setPointer((e.clientX / window.innerWidth) * 2 - 1, (e.clientY / window.innerHeight) * 2 - 1);
  };

  function stop() {
    if (dead) return;
    dead = true;
    clearTimeout(lostTimer);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    window.removeEventListener("pointermove", onMove);
    teardown();
    removeHud();
  }

  try {
    layout();
    scene = mountScene(cv, hud, dpr());
    layout();
  } catch (e) {
    queueMicrotask(() => giveUp("error", `GL failed, showing the SVG: ${e instanceof Error ? e.message : String(e)}`));
    return { stop, info: () => null };
  }
  cv.addEventListener("webglcontextlost", onLost);
  cv.addEventListener("webglcontextrestored", onRestored);
  ro.observe(section);
  io.observe(section);
  document.addEventListener("visibilitychange", onVis);
  window.addEventListener("pointermove", onMove, { passive: true });

  if (fixed !== null) {
    // Held at one moment (screenshots): no clock, no watchdog.
    scene.setWaterClock(() => 4000);
    scene.setTime(fixed);
    queueMicrotask(o.onShown);
  } else {
    scene.setTime(T_REST);
    running = true;
    resume();
    if (force === "context-lost") {
      window.setTimeout(() => (scene?.context as WebGL2RenderingContext | null)?.getExtension("WEBGL_lose_context")?.loseContext(), 1500);
    }
  }

  return { stop, info: () => (scene ? { ...scene.info(), frameMs } : null) };
}

/** Lab: the scene held at `getT()`, drawn every frame, with its quality readout. */
export function startControlled(
  layer: HTMLElement,
  canvas: HTMLCanvasElement,
  getT: () => number,
  onQuality: (q: SceneInfo & { frameMs: number }) => void,
): () => void {
  const { hud, remove } = buildHud(layer);
  hud.insetLeft = 16;
  hud.insetRight = 16;
  applyRightInset(layer, 16);
  hud.topClear = hud.readout ? hud.readout.offsetTop + hud.readout.offsetHeight + 8 : 0;
  const scene = mountScene(canvas, hud, pixelRatioFor(window.devicePixelRatio, layer.clientWidth));
  let raf = 0;
  let last = 0;
  let avg = 0;
  let lastReport = 0;
  const tick = (now: number) => {
    if (last) avg = avg ? avg * 0.9 + (now - last) * 0.1 : now - last;
    last = now;
    scene.setTime(getT());
    if (now - lastReport > 400) {
      lastReport = now;
      onQuality({ ...scene.info(), frameMs: avg });
    }
    raf = requestAnimationFrame(tick);
  };
  raf = requestAnimationFrame(tick);
  const ro = new ResizeObserver(() => scene.resize());
  ro.observe(layer);
  return () => {
    cancelAnimationFrame(raf);
    ro.disconnect();
    scene.dispose();
    remove();
  };
}
