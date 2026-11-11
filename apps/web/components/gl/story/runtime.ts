/**
 * The scroll film's GL runtime: mounts PX02's scene, adds the film's objects, reads native scroll
 * progress in a requestAnimationFrame loop, eases it, and drives the scene's time and camera from it.
 * Same watchdog, pausing and context-loss handling as the hero. Lazy GL chunk only.
 */
import { mountScene } from "../load";
import { urlMode, type FallbackReason } from "../support";
import type { SceneInfo, UnderwaterScene } from "../UnderwaterScene";
import { pixelRatioFor, watchdogStart, watchdogStep } from "../watchdog";
import { PATH, TOUCH, worldFrame } from "../world";
import { CATCH } from "../../brand/catch";
import { EXPIRY_TOP, EXPIRY_X, GRACE_W, fogAt, readout, shotAt, storyTime, weights } from "./film";
import { addStoryObjects } from "./objects";
import { Vector3 } from "three";

const CONTEXT_RESTORE_MS = 3000;
/** Time constant of the eased progress: a mouse wheel's steps become one glide. */
const EASE_MS = 140;
const LIQ = PATH[CATCH.liqIndex]!;

export type StoryHud = {
  cover: HTMLElement | null;
  liq: HTMLElement | null;
  note: HTMLElement | null;
  tag: HTMLElement | null;
  expiry: HTMLElement | null;
  grace: HTMLElement | null;
  readout: HTMLElement | null;
  label: HTMLElement | null;
  figure: HTMLElement | null;
  paidClass: string;
};

export type StoryRuntimeOptions = {
  /** The film section: watched for being on screen. */
  section: HTMLElement;
  /** The full-bleed layer that holds the canvas (sized by the component). */
  layer: HTMLElement;
  canvas: HTMLCanvasElement;
  hud: StoryHud;
  /** Target chapter coordinate from the current scroll position. */
  progress: () => number;
  /** Where labels may start and end, in CSS px of the layer. */
  insets: () => { left: number; right: number; labelLeft: number };
  /** Hold the film at this chapter coordinate (screenshots). */
  fixed: number | null;
  /** Lab only: a forced fallback. */
  force?: FallbackReason | null;
  onShown: () => void;
  onFallback: (r: FallbackReason) => void;
  /** The cover slip prints (true) or goes (false). Called on change only. */
  onSlip: (show: boolean) => void;
};

export type StoryRuntime = { stop: () => void; info: () => (SceneInfo & { frameMs: number; c: number }) | null };

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

export function startStory(o: StoryRuntimeOptions): StoryRuntime {
  const { layer, canvas: cv, hud: H } = o;
  const noWatchdog = urlMode() === "force" && o.force !== "slow";
  let scene: UnderwaterScene | null = null;
  let dead = false;
  let raf = 0;
  let last = 0;
  let onScreen = true;
  let shown = false;
  let lowered = false;
  let frameMs = 0;
  let wd = watchdogStart();
  let lostTimer = 0;
  let c = o.fixed ?? o.progress();
  let slip: boolean | null = null;
  let lastFigure = "";
  let lastLabel = "";
  let lastPaid: boolean | null = null;

  const dpr = () => (lowered ? 1 : pixelRatioFor(window.devicePixelRatio, layer.clientWidth));
  // Layout reads are cached and refreshed on resize, so a frame only writes styles.
  let layerW = layer.clientWidth;
  const widths = new Map<HTMLElement, number>();
  const widthOf = (el: HTMLElement) => {
    let w = widths.get(el);
    if (w === undefined) widths.set(el, (w = el.offsetWidth));
    return w;
  };
  /** Position a label, kept inside the stage's insets. */
  const place = (el: HTMLElement | null, x: number, y: number, alpha: number) => {
    if (!el) return;
    const ins = o.insets();
    const maxX = layerW - ins.right - widthOf(el);
    x = Math.max(ins.left, Math.min(x, maxX));
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
    el.style.opacity = alpha.toFixed(3);
    el.style.visibility = alpha > 0.01 ? "visible" : "hidden";
  };

  let objects: ReturnType<typeof addStoryObjects> | null = null;
  const sceneHud = { cover: H.cover, liq: H.liq, note: H.note, insetLeft: 24, insetRight: 24, labelLeft: 24 };

  function frame(stepMs: number) {
    const sc = scene;
    if (!sc) return;
    if (o.fixed === null) {
      const target = o.progress();
      const k = stepMs > 0 ? 1 - Math.exp(-stepMs / EASE_MS) : 1;
      c += (target - c) * k;
      if (Math.abs(target - c) < 1e-4) c = target;
    }
    const t = storyTime(c);
    const w = weights(c);
    const f = worldFrame(t);
    objects?.update(w, f);
    const fog = fogAt(c);
    sc.setFog(fog.near, fog.far);
    sc.setTime(t);

    // labels that belong to the film
    const narrow = layerW < 900;
    const ins = o.insets();
    sceneHud.insetLeft = ins.left;
    sceneHud.insetRight = ins.right;
    sceneHud.labelLeft = ins.labelLeft;
    const [tx, ty] = sc.toScreen(TOUCH.x + 0.18, TOUCH.y + 0.28, 0);
    // beside the touch on a laptop; on a phone at the left, where the camera leaves room
    place(H.tag, narrow ? ins.left : tx + 14, ty - 64, w.tag);
    // the scene places the level labels; the film fades them after chapter 2 (on a phone also while
    // the proof tag needs their space) and hides the liquidation note when it is off to the left
    const lv = (narrow ? Math.min(w.levels, 1 - w.tag) : w.levels).toFixed(3);
    if (H.cover) H.cover.style.opacity = lv;
    if (H.liq) H.liq.style.opacity = lv;
    // on a phone the printed slip covers the readout's corner
    if (H.readout) H.readout.style.opacity = narrow && w.slip ? "0" : "1";
    if (H.note) {
      const [nx] = sc.toScreen(LIQ.x, 0, 0.4);
      H.note.style.visibility = nx < ins.labelLeft || w.levels <= 0 ? "hidden" : "visible";
    }
    const [ex, ey] = sc.toScreen(EXPIRY_X, EXPIRY_TOP, 0);
    place(H.expiry, ex - 8, ey - 26, w.expiry);
    const [gx, gy] = sc.toScreen(EXPIRY_X + GRACE_W, EXPIRY_TOP * 0.82, 0);
    place(H.grace, gx + 10, gy - 4, w.expiry);

    const r = readout(c);
    if (H.label && r.label !== lastLabel) H.label.textContent = lastLabel = r.label;
    const fig = usd(r.figure);
    if (H.figure && fig !== lastFigure) H.figure.textContent = lastFigure = fig;
    if (H.readout && r.paid !== lastPaid) {
      lastPaid = r.paid;
      H.readout.classList.toggle(H.paidClass, r.paid);
    }
    if (w.slip !== slip) {
      slip = w.slip;
      o.onSlip(w.slip);
    }
  }

  function tick(now: number) {
    raf = 0;
    if (!scene || dead) return;
    const step = last ? now - last : 0;
    last = now;
    if (step > 0) frameMs = frameMs ? frameMs * 0.9 + step * 0.1 : step;
    if (!noWatchdog && step > 0 && o.fixed === null) {
      const r = watchdogStep(wd, step);
      wd = r.state;
      const avg = r.closedAvg.toFixed(1);
      if (r.action === "lower-dpr" && scene.info().pixelRatio <= 1) {
        // PX05: already at pixel ratio 1, so a second window cannot help; give up now (2 s, not 4 s)
        return giveUp("slow", `GL dropped for the SVG: ${avg} ms a frame at pixel ratio 1`);
      } else if (r.action === "lower-dpr") {
        lowered = true;
        scene.setPixelRatio(1);
      } else if (r.action === "ok") {
        console.info(`[story] GL kept: ${avg} ms a frame at pixel ratio ${scene.info().pixelRatio}`);
      } else if (r.action === "fallback") {
        return giveUp("slow", `GL dropped for the SVG: ${avg} ms a frame (pixel ratio ${lowered ? 1 : "device"})`);
      }
    }
    frame(Math.min(step, 100));
    if (!shown) {
      shown = true;
      o.onShown();
    }
    resume();
  }

  const pause = () => {
    cancelAnimationFrame(raf);
    raf = 0;
    last = 0;
  };
  function resume() {
    if (raf || !onScreen || document.hidden || dead) return;
    raf = requestAnimationFrame(tick);
  }

  function giveUp(r: FallbackReason, msg?: string) {
    if (dead) return;
    stop();
    if (msg) console.info(`[story] ${msg}`);
    o.onFallback(r);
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
    layerW = layer.clientWidth;
    widths.clear();
    scene?.setPixelRatio(dpr());
  });
  const io = new IntersectionObserver((entries) => {
    onScreen = entries[entries.length - 1]?.isIntersecting ?? true;
    if (onScreen) resume();
    else pause();
  });
  const onVis = () => (document.hidden ? pause() : resume());

  function stop() {
    if (dead) return;
    dead = true;
    pause();
    clearTimeout(lostTimer);
    ro.disconnect();
    io.disconnect();
    document.removeEventListener("visibilitychange", onVis);
    cv.removeEventListener("webglcontextlost", onLost);
    cv.removeEventListener("webglcontextrestored", onRestored);
    scene?.dispose();
    scene = null;
  }

  try {
    scene = mountScene(cv, sceneHud, dpr());
    scene.extend((x) => (objects = addStoryObjects(x)));
    const pos = new Vector3();
    const look = new Vector3();
    scene.setCameraRig((aspect) => {
      const s = shotAt(c, aspect);
      return { pos: pos.set(s.pos.x, s.pos.y, s.pos.z), look: look.set(s.look.x, s.look.y, s.look.z), fov: s.fov };
    });
    if (o.fixed !== null) scene.setWaterClock(() => 4000);
  } catch (e) {
    queueMicrotask(() => giveUp("error", `GL failed, showing the SVG: ${e instanceof Error ? e.message : String(e)}`));
    return { stop, info: () => null };
  }
  cv.addEventListener("webglcontextlost", onLost);
  cv.addEventListener("webglcontextrestored", onRestored);
  ro.observe(layer);
  io.observe(o.section);
  document.addEventListener("visibilitychange", onVis);
  if (o.force === "context-lost") {
    window.setTimeout(() => (scene?.context as WebGL2RenderingContext | null)?.getExtension("WEBGL_lose_context")?.loseContext(), 1500);
  }
  resume();

  return {
    stop,
    info: () => (scene ? { ...scene.info(), frameMs, c } : null),
  };
}
