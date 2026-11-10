/**
 * The HTML labels over the GL scene, built as plain DOM inside the lazy GL chunk.
 * The scene positions them each frame from projected points.
 */
import { CATCH } from "../brand/catch";
import s from "./hero.module.css";
import type { SceneHud } from "./UnderwaterScene";

const usd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

function el<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string, parent?: Element): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  n.className = cls;
  if (text !== undefined) n.textContent = text;
  parent?.appendChild(n);
  return n;
}

/** Build the overlay into `layer`. Returns the scene's handles and a remover. */
export function buildHud(layer: HTMLElement, onReplay?: () => void): { hud: SceneHud; remove: () => void } {
  const root = el("div", s.hud!, undefined, layer);
  root.setAttribute("aria-hidden", "true");
  const cover = el("div", `${s.tag} ${s.cover}`, `Cover line ${usd(CATCH.coverPrice)}`, root);
  const liq = el("div", `${s.tag} ${s.liq}`, `Liquidation ${usd(CATCH.liqPrice)}`, root);
  const note = el("div", `${s.tag} ${s.note}`, "Position liquidated", root);
  note.style.opacity = "0";
  const levels = CATCH.gridPrices.map((p) => el("div", `${s.tag} ${s.level}`, String(p), root));
  const readout = el("div", `${s.readout} ${s.paid}`, undefined, root);
  readout.dataset.testid = "gl-readout";
  readout.dataset.inset = "right";
  const label = el("small", "", "Touched. Cover pays", readout);
  const figure = el("strong", "", usd(CATCH.payout), readout);
  figure.dataset.testid = "gl-payout";
  el("div", s.who!, `SOL-PERP, long 5x, covered for ${usd(CATCH.payout)}`, readout);
  let replay: HTMLButtonElement | null = null;
  if (onReplay) {
    replay = el("button", s.replay!, "Replay", layer);
    replay.type = "button";
    replay.dataset.inset = "right";
    replay.dataset.testid = "gl-replay";
    replay.addEventListener("click", onReplay);
  }
  return {
    hud: { cover, liq, note, levels, readout, label, figure, paidClass: s.paid },
    remove: () => {
      root.remove();
      replay?.remove();
    },
  };
}
