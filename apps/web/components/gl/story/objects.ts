/**
 * The film's extra objects, added to PX02's scene once at mount and then shown or hidden.
 * Three draw calls at most: the Pyth notches with the expiry hairline (one LineSegments with RGBA
 * vertex colours), the grace band, and the ladder of other cover lines (one InstancedMesh).
 * Lazy GL chunk only.
 */
import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  Color,
  DoubleSide,
  Float32BufferAttribute,
  InstancedMesh,
  LineBasicMaterial,
  LineSegments,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  PlaneGeometry,
  Quaternion,
  Vector3,
} from "three";
import type { SceneExtension } from "../UnderwaterScene";
import type { WorldFrame } from "../world";
import { EXPIRY_TOP, EXPIRY_X, GRACE_W, LADDER, notches, type FilmWeights } from "./film";

const NOTCH_H = 0.22;
const TOUCH_NOTCH_H = 0.5;
const BAR_H = 0.09;
const BAR_D = 0.16;
/** How far below its height a ladder bar starts as it rises out of the water. */
const RISE = 1.6;

export type StoryObjects = { update(w: FilmWeights, f: WorldFrame): void };

export function addStoryObjects(x: SceneExtension): StoryObjects {
  const { scene, tokens: T, own } = x;
  const fog = new Color(T.fog);
  const bone = new Color(T.bone);
  const brass = new Color(T["brass-hi"]);

  // ---- notches and the expiry hairline: one draw call ----
  const list = notches();
  const pos: number[] = [];
  for (const n of list) {
    // the touch notch stands up from the bar, in front of it
    if (n.touch) pos.push(n.at.x, n.at.y, n.at.z + 0.12, n.at.x, n.at.y + TOUCH_NOTCH_H, n.at.z + 0.12);
    else pos.push(n.at.x, n.at.y - NOTCH_H / 2, n.at.z + 0.03, n.at.x, n.at.y + NOTCH_H / 2, n.at.z + 0.03);
  }
  pos.push(EXPIRY_X, 0, 0, EXPIRY_X, EXPIRY_TOP, 0);
  pos.push(EXPIRY_X + GRACE_W, 0, 0, EXPIRY_X + GRACE_W, EXPIRY_TOP * 0.82, 0);
  const lineGeo = own(new BufferGeometry());
  lineGeo.setAttribute("position", new Float32BufferAttribute(pos, 3));
  const colors = new Float32Array((pos.length / 3) * 4);
  // BufferAttribute keeps this array (Float32BufferAttribute would copy it)
  const colorAttr = new BufferAttribute(colors, 4);
  lineGeo.setAttribute("color", colorAttr);
  const lines = new LineSegments(
    lineGeo,
    own(new LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, fog: false })),
  );
  lines.renderOrder = 4;
  scene.add(lines);
  const setSeg = (i: number, c: Color, a: number) => {
    for (const j of [i * 2, i * 2 + 1]) {
      colors[j * 4] = c.r;
      colors[j * 4 + 1] = c.g;
      colors[j * 4 + 2] = c.b;
      colors[j * 4 + 3] = a;
    }
  };
  const touchColor = new Color();

  // ---- the grace band after expiry ----
  const bandMat = own(new MeshBasicMaterial({ color: T.fog, transparent: true, opacity: 0, depthWrite: false, side: DoubleSide, fog: false }));
  const band = new Mesh(own(new PlaneGeometry(GRACE_W, EXPIRY_TOP * 0.82)), bandMat);
  band.position.set(EXPIRY_X + GRACE_W / 2, (EXPIRY_TOP * 0.82) / 2, -0.01);
  band.renderOrder = 3;
  scene.add(band);

  // ---- the ladder: other cover lines the vault funds ----
  const ladderMat = own(new MeshPhongMaterial({ color: T.brass, specular: new Color(T["brass-lo"]), shininess: 60, transparent: true, opacity: 0 }));
  const ladder = new InstancedMesh(own(new BoxGeometry(1, BAR_H, BAR_D, 1, 1, 1)), ladderMat, LADDER.length);
  const m = new Matrix4();
  const q = new Quaternion();
  const p = new Vector3();
  const sc = new Vector3();
  ladder.frustumCulled = false;
  scene.add(ladder);

  let lastKey = "";

  return {
    update(w: FilmWeights, f: WorldFrame) {
      // notches show where the line has been drawn
      list.forEach((n, i) => {
        const drawn = n.s <= f.drawn + 1e-3;
        if (n.touch) {
          touchColor.copy(bone).lerp(brass, w.touchNotch);
          setSeg(i, touchColor, drawn ? Math.max(w.notches * 0.85, w.touchNotch) : 0);
        } else {
          setSeg(i, fog, drawn ? w.notches * 0.85 : 0);
        }
      });
      const base = list.length;
      setSeg(base, bone, 0.9 * w.expiry);
      setSeg(base + 1, fog, 0.6 * w.expiry);
      const key = `${w.notches.toFixed(3)}|${w.touchNotch.toFixed(3)}|${w.expiry.toFixed(3)}|${f.drawn.toFixed(3)}`;
      if (key !== lastKey) {
        lastKey = key;
        colorAttr.needsUpdate = true;
      }
      lines.visible = w.notches > 0 || w.touchNotch > 0 || w.expiry > 0;

      bandMat.opacity = 0.1 * w.expiry;
      band.visible = w.expiry > 0;

      ladder.visible = w.ladder > 0;
      if (ladder.visible) {
        ladderMat.opacity = Math.min(1, w.ladder * 1.4);
        LADDER.forEach((b, i) => {
          // the far ones arrive a little later
          const k = Math.min(1, Math.max(0, w.ladder * 1.5 - i * 0.07));
          const e = 1 - Math.pow(1 - k, 3);
          p.set(b.x, b.y - RISE * (1 - e), b.z);
          sc.set(b.w, 1, 1);
          m.compose(p, q, sc);
          ladder.setMatrixAt(i, m);
        });
        ladder.instanceMatrix.needsUpdate = true;
      }
    },
  };
}
