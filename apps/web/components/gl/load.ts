/**
 * Mounts the scene. Part of the lazy GL chunk: nothing in the first-load bundle imports this
 * except through a dynamic import.
 */
import { readTokens } from "./support";
import { SCENE_TOKENS, UnderwaterScene, type SceneHud } from "./UnderwaterScene";

export function mountScene(canvas: HTMLCanvasElement, hud: SceneHud, pixelRatio: number): UnderwaterScene {
  const scene = new UnderwaterScene(readTokens(SCENE_TOKENS));
  try {
    scene.mount(canvas, hud, pixelRatio);
  } catch (e) {
    scene.dispose();
    throw e;
  }
  return scene;
}

/** Container insets of the page, relative to a full-bleed layer at the viewport's left edge. */
export function containerInsets(el: Element): { left: number; right: number; width: number } {
  const r = el.getBoundingClientRect();
  const width = document.documentElement.clientWidth;
  return { left: r.left, right: width - r.right, width };
}

/** Write the right inset onto the overlay elements that hang off the right edge. */
export function applyRightInset(root: Element | null, right: number) {
  root?.querySelectorAll<HTMLElement>("[data-inset=right]").forEach((n) => (n.style.right = `${right}px`));
}
