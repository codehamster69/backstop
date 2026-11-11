/**
 * The Underwater scene: the Catch staged in depth. Plain three.js, driven imperatively.
 *
 * The water's surface is the liquidation price, a brass bar just above it is the cover line,
 * and the price is a Bone line with a ball at its head. Every moment comes from `worldFrame(t)`,
 * which is `catchFrame(t)` mapped into scene units, so this and the SVG Catch agree for any t.
 *
 * Cost: no shadow maps, no render targets, no post passes. The reflection is mirrored copies
 * under a translucent water plane. 9 draw calls, about 22k triangles.
 *
 * This module is only ever loaded with a dynamic import (see CatchHero).
 */
import {
  AmbientLight,
  BoxGeometry,
  BufferGeometry,
  Color,
  CurvePath,
  DirectionalLight,
  DoubleSide,
  Float32BufferAttribute,
  Fog,
  Group,
  LineBasicMaterial,
  LineCurve3,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  MeshPhongMaterial,
  NoToneMapping,
  PerspectiveCamera,
  Plane,
  PlaneGeometry,
  RingGeometry,
  SRGBColorSpace,
  Scene,
  ShaderMaterial,
  SphereGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
  WebGLRenderer,
} from "three";
import { CATCH, easeOutCubic } from "@/components/brand/catch";
import { COVER_Y, LEVELS, PATH, TOUCH, barDipAt, worldFrame, type WorldFrame } from "./world";

/** Colour tokens the scene reads from CSS (see support.readTokens). */
export const SCENE_TOKENS = ["deep", "hull", "hull-2", "seam", "seam-strong", "bone", "fog", "brass", "brass-hi", "brass-lo"] as const;
export type SceneTokens = Record<(typeof SCENE_TOKENS)[number], string>;

/** HTML overlay the scene positions from projected points. All optional. */
export type SceneHud = {
  cover?: HTMLElement | null;
  liq?: HTMLElement | null;
  note?: HTMLElement | null;
  levels?: (HTMLElement | null)[];
  readout?: HTMLElement | null;
  label?: HTMLElement | null;
  figure?: HTMLElement | null;
  /** Class toggled on the readout once the cover pays. */
  paidClass?: string;
  /** CSS px from the canvas edges where left and right labels sit (the page container). */
  insetLeft?: number;
  insetRight?: number;
  /** CSS px from the left where the cover and liquidation labels start (right of the copy). */
  labelLeft?: number;
  /** CSS px from the top the level labels must stay below (the readout). */
  topClear?: number;
};

export type SceneInfo = { calls: number; triangles: number; pixelRatio: number; width: number; height: number };

/** A camera framing in scene units. */
export type CameraShot = { pos: Vector3; look: Vector3; fov: number };
/** Overrides the hero's camera (PX03's scroll film): given the stage aspect, where to look from. */
export type CameraRig = (aspect: number) => CameraShot;

/** What `extend` hands a caller that adds its own objects (PX03). */
export type SceneExtension = {
  scene: Scene;
  tokens: SceneTokens;
  /** Register something to be disposed with the scene. */
  own: <M extends { dispose(): void }>(m: M) => M;
};

const TUBE_SEG = 640;
const RAD_SEG = 6;
const TUBE_R = 0.028;
const HEAD_R = 0.11;
const BAR_W = 64;
const BAR_SEG = 480;
const BAR_H = 0.09;
const BAR_D = 0.16;
const BAR_TOP = COVER_Y - HEAD_R; // the ball rests on the bar at the touch
const FOG_NEAR = 17;
const FOG_FAR = 50;
const LEVEL_Z = -3.2;

/** Camera framings. Wide is the 1440 hero, tall is a phone stage. Interpolated by aspect. */
const WIDE = { aspect: 2.2, pos: new Vector3(1.9, 3.3, 16.5), look: new Vector3(2.6, 2.95, 0), fov: 30 };
const TALL = { aspect: 0.95, pos: new Vector3(5.4, 2.9, 14.5), look: new Vector3(5.2, 1.55, 0), fov: 33 };

const LABEL_WATCHING = "Watching Pyth";
const LABEL_TOUCHED = "Touched. Cover pays";
const fmtUsd = (n: number) =>
  n.toLocaleString("en-US", { style: "currency", currency: "USD", minimumFractionDigits: 2, maximumFractionDigits: 2 });

const clamp01 = (k: number) => Math.min(1, Math.max(0, k));
const easeInOut = (k: number) => 0.5 - 0.5 * Math.cos(Math.PI * clamp01(k));

const WATER_VERT = /* glsl */ `
  varying vec3 vW;
  void main() {
    vec4 w = modelMatrix * vec4(position, 1.0);
    vW = w.xyz;
    gl_Position = projectionMatrix * viewMatrix * w;
  }`;

const WATER_FRAG = /* glsl */ `
  precision highp float;
  varying vec3 vW;
  uniform float uTime, uRipple, uWarm, uFogNear, uFogFar;
  uniform vec2 uTouch;
  uniform vec3 uCam, uDeep, uHull, uSheen, uBrass;

  // Calm water: long slow swells, fine ripples on top, and the touch ripple.
  float h(vec2 p) {
    float t = uTime;
    float v = sin(p.x * 0.31 + t * 0.30) * 0.55
            + sin(p.y * 0.47 - t * 0.24 + p.x * 0.16) * 0.42
            + sin(p.x * 0.74 + p.y * 1.05 + t * 0.46) * 0.16
            + sin(p.x * 2.6 - p.y * 1.9 - t * 1.05) * 0.035
            + sin(p.x * 4.3 + p.y * 3.7 + t * 1.5) * 0.02;
    if (uRipple >= 0.0) {
      float d = distance(p, uTouch);
      float front = uRipple * 2.7;
      float env = exp(-uRipple * 0.75) * (1.0 - smoothstep(2.3, 3.1, uRipple));
      env *= smoothstep(front + 0.9, front - 0.3, d) * smoothstep(0.0, 0.35, d);
      v += sin(d * 6.0 - uRipple * 17.0) * 0.55 * env / (1.0 + d * 0.3);
    }
    return v;
  }

  void main() {
    vec2 p = vW.xz;
    float e = 0.05;
    float gx = (h(p + vec2(e, 0.0)) - h(p - vec2(e, 0.0))) / (2.0 * e);
    float gz = (h(p + vec2(0.0, e)) - h(p - vec2(0.0, e))) / (2.0 * e);
    vec3 n = normalize(vec3(-gx * 0.22, 1.0, -gz * 0.22));
    vec3 v = normalize(uCam - vW);
    float fres = pow(1.0 - max(dot(n, v), 0.0), 4.0);
    // a low light far behind the scene gives the long glints on the swells
    vec3 l = normalize(vec3(-0.2, 0.42, -1.0));
    float spec = pow(max(dot(reflect(-l, n), v), 0.0), 70.0);
    vec3 col = mix(uDeep * 0.9, uHull, clamp(fres * 1.5, 0.0, 1.0));
    float dist = distance(uCam, vW);
    // glints live on the far swells; close to the camera the water stays dark and calm
    col += uSheen * spec * 0.42 * smoothstep(6.0, 16.0, dist);
    col += uHull * 0.28 * smoothstep(0.5, 1.0, n.x * 3.0 + 0.5) * (1.0 - fres);
    // the brass bar lights the water just under it, more at the touch
    float under = exp(-abs(vW.z + n.x * 1.1) * 1.7);
    float along = mix(0.05, 0.05 + 0.26 * uWarm, exp(-abs(vW.x - uTouch.x) * 0.16));
    col += uBrass * under * along;
    float fog = smoothstep(uFogNear, uFogFar, dist);
    col = mix(col, uDeep, fog);
    float a = mix(0.8, 1.0, fog);
    a = mix(a, 0.97, clamp(fres * 1.4, 0.0, 1.0));
    gl_FragColor = vec4(col, a);
    #include <colorspace_fragment>
  }`;

export class UnderwaterScene {
  private renderer!: WebGLRenderer;
  private scene = new Scene();
  private camera = new PerspectiveCamera(30, 2, 0.1, 220);
  private canvas!: HTMLCanvasElement;
  private hud: SceneHud = {};
  private tokens: SceneTokens;

  private tubeGeo!: TubeGeometry;
  private lineMat!: MeshBasicMaterial;
  private head!: Mesh;
  private mHead!: Mesh;
  private mLineMat!: MeshBasicMaterial;
  private barGeo!: BoxGeometry;
  private barBase!: Float32Array;
  private barWeight!: Float32Array;
  private brass!: MeshPhongMaterial;
  private brassColor = new Color();
  private waterMat!: ShaderMaterial;
  private ring!: Mesh;
  private ringMat!: MeshBasicMaterial;
  private disposables: { dispose(): void }[] = [];

  private t = CATCH.T_END + 900;
  private lastDip = 0;
  private pointer = { x: 0, y: 0 };
  private eased = { x: 0, y: 0 };
  private lastWall = 0;
  private waterClock: (() => number) | null = null;
  private dpr = 1;
  private width = 1;
  private height = 1;
  private paid: boolean | null = null;
  private lastFigure = "";
  private mounted = false;
  private rig: CameraRig | null = null;

  constructor(tokens: SceneTokens) {
    this.tokens = tokens;
  }

  /** Create the renderer on the canvas and build the scene. Throws if WebGL2 is not available. */
  mount(canvas: HTMLCanvasElement, hud: SceneHud = {}, pixelRatio = 1): void {
    this.canvas = canvas;
    this.hud = hud;
    this.dpr = pixelRatio;
    const renderer = new WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: "high-performance" });
    if (!renderer.capabilities.isWebGL2) throw new Error("WebGL2 required");
    renderer.toneMapping = NoToneMapping;
    renderer.outputColorSpace = SRGBColorSpace;
    renderer.localClippingEnabled = true;
    renderer.shadowMap.enabled = false;
    this.renderer = renderer;
    this.build();
    this.mounted = true;
    this.resize();
  }

  private build() {
    const T = this.tokens;
    const deep = new Color(T.deep);
    const scene = this.scene;
    scene.background = deep;
    scene.fog = new Fog(deep, FOG_NEAR, FOG_FAR);

    scene.add(new AmbientLight(0xffffff, 1.1));
    const key = new DirectionalLight(0xfff3dc, 1.5);
    key.position.set(-3, 8, 5);
    scene.add(key);
    const front = new DirectionalLight(0xffffff, 0.8);
    front.position.set(1, 0.6, 8);
    scene.add(front);

    const clipBelow = [new Plane(new Vector3(0, -1, 0), 0)];
    const own = <M extends { dispose(): void }>(m: M) => (this.disposables.push(m), m);

    // ---- the price line and its ball ----
    const path = new CurvePath<Vector3>();
    for (let i = 1; i < PATH.length; i++) {
      const a = PATH[i - 1]!;
      const b = PATH[i]!;
      path.add(new LineCurve3(new Vector3(a.x, a.y, a.z), new Vector3(b.x, b.y, b.z)));
    }
    this.tubeGeo = own(new TubeGeometry(path, TUBE_SEG, TUBE_R, RAD_SEG, false));
    this.lineMat = own(new MeshBasicMaterial({ color: T.bone, transparent: true, fog: false }));
    this.withCopyFade(this.lineMat);
    const line = new Mesh(this.tubeGeo, this.lineMat);
    line.renderOrder = 1;
    const headGeo = own(new SphereGeometry(HEAD_R, 24, 16));
    this.head = new Mesh(headGeo, this.lineMat);
    this.head.renderOrder = 1;

    // ---- the cover line: a brass bar ----
    this.barGeo = own(new BoxGeometry(BAR_W, BAR_H, BAR_D, BAR_SEG, 1, 1));
    const posAttr = this.barGeo.attributes.position!;
    this.barBase = Float32Array.from(posAttr.array as ArrayLike<number>);
    this.barWeight = new Float32Array(posAttr.count);
    const barY = BAR_TOP - BAR_H / 2;
    for (let i = 0; i < posAttr.count; i++) this.barWeight[i] = barDipAt(this.barBase[i * 3]!, 1);
    this.brassColor.set(T.brass);
    this.brass = own(
      new MeshPhongMaterial({ color: T.brass, specular: new Color(T["brass-lo"]), shininess: 60, emissive: new Color(0x000000) }),
    );
    const bar = new Mesh(this.barGeo, this.brass);
    bar.position.set(0, barY, 0);

    scene.add(line, this.head, bar);

    // ---- mirror images under the surface: the reflection ----
    const mirror = new Group();
    mirror.scale.y = -1;
    this.mLineMat = own(new MeshBasicMaterial({ color: T.bone, transparent: true, opacity: 0.42, fog: false, clippingPlanes: clipBelow }));
    this.withCopyFade(this.mLineMat);
    const mLine = new Mesh(this.tubeGeo, this.mLineMat);
    this.mHead = new Mesh(headGeo, this.mLineMat);
    const mBarMat = own(new MeshBasicMaterial({ color: T["brass-lo"], transparent: true, opacity: 0.75, clippingPlanes: clipBelow }));
    const mBar = new Mesh(this.barGeo, mBarMat);
    mBar.position.copy(bar.position);
    mirror.add(mLine, this.mHead, mBar);
    scene.add(mirror);

    // ---- the water: its surface is the liquidation price ----
    this.waterMat = own(
      new ShaderMaterial({
        transparent: true,
        depthWrite: false,
        uniforms: {
          uTime: { value: 0 },
          uTouch: { value: new Vector2(TOUCH.x, 0) },
          uRipple: { value: -1 },
          uWarm: { value: 0 },
          uCam: { value: new Vector3() },
          uDeep: { value: deep.clone() },
          uHull: { value: new Color(T.seam) },
          uSheen: { value: new Color(T.fog) },
          uBrass: { value: new Color(T.brass) },
          uFogNear: { value: FOG_NEAR },
          uFogFar: { value: FOG_FAR },
        },
        vertexShader: WATER_VERT,
        fragmentShader: WATER_FRAG,
      }),
    );
    const water = new Mesh(own(new PlaneGeometry(260, 180)), this.waterMat);
    water.rotation.x = -Math.PI / 2;
    water.position.set(0, 0, -60);
    water.renderOrder = 2;
    scene.add(water);

    // ---- the ring pulse on the surface ----
    this.ringMat = own(new MeshBasicMaterial({ color: T["brass-hi"], transparent: true, opacity: 0, side: DoubleSide, fog: false, depthWrite: false }));
    this.ring = new Mesh(own(new RingGeometry(0.96, 1.0, 96)), this.ringMat);
    this.ring.rotation.x = -Math.PI / 2;
    this.ring.position.set(TOUCH.x, 0.012, 0);
    this.ring.renderOrder = 3;
    scene.add(this.ring);

    // ---- price levels, far back like marks on a tide gauge (one draw call) ----
    const lv: number[] = [];
    for (const l of LEVELS) lv.push(-40, l.y, LEVEL_Z, 48, l.y, LEVEL_Z);
    const levelGeo = own(new BufferGeometry());
    levelGeo.setAttribute("position", new Float32BufferAttribute(lv, 3));
    const levels = new LineSegments(levelGeo, own(new LineBasicMaterial({ color: T["seam-strong"], transparent: true, opacity: 0.6 })));
    scene.add(levels);
  }

  /** Match the canvas's CSS size. Call when the stage changes size. */
  resize(): void {
    if (!this.mounted) return;
    const w = Math.max(1, this.canvas.clientWidth);
    const h = Math.max(1, this.canvas.clientHeight);
    this.width = w;
    this.height = h;
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.setSize(w, h, false);
    this.camera.aspect = w / h;
    this.applyCopyFade();
    this.render();
  }

  setPixelRatio(dpr: number): void {
    this.dpr = dpr;
    this.resize();
  }

  /** Pointer in -1..1 over the stage; the camera follows it, eased, by at most half a unit. */
  setPointer(x: number, y: number): void {
    this.pointer.x = Math.max(-1, Math.min(1, x));
    this.pointer.y = Math.max(-1, Math.min(1, y));
  }

  /** Freeze the water at one moment (screenshots), or pass null to follow the clock. */
  setWaterClock(clock: (() => number) | null): void {
    this.waterClock = clock;
  }

  /** Show the story at `ms` and draw. */
  setTime(ms: number): void {
    this.t = ms;
    this.render();
  }

  get time(): number {
    return this.t;
  }

  /**
   * Add objects to the scene (PX03). Called once after mount; whatever is passed to `own`
   * is disposed with the scene. The hero never calls this.
   */
  extend(build: (x: SceneExtension) => void): void {
    if (!this.mounted) return;
    build({ scene: this.scene, tokens: this.tokens, own: (m) => (this.disposables.push(m), m) });
  }

  /**
   * PX05: the price line fades out over the page copy (left of `x` CSS px, over `width` px), so it never
   * crosses the headline's glyphs on a laptop. Pass null to draw it everywhere (the film, the lab).
   */
  setCopyFade(x: number | null, width = 128): void {
    this.copyFadeCss = x === null ? null : [x, width];
    this.applyCopyFade();
  }

  private copyFade = { value: new Vector2(-1, 1) };
  private copyFadeCss: [number, number] | null = null;
  private applyCopyFade(): void {
    const c = this.copyFadeCss;
    this.copyFade.value.set(c ? c[0] * this.dpr : -1, c ? Math.max(1, c[1] * this.dpr) : 1);
  }

  private withCopyFade(m: MeshBasicMaterial): void {
    m.onBeforeCompile = (sh) => {
      sh.uniforms.uCopyFade = this.copyFade;
      sh.fragmentShader = sh.fragmentShader
        .replace("void main() {", "uniform vec2 uCopyFade;\nvoid main() {")
        .replace(
          "#include <dithering_fragment>",
          "#include <dithering_fragment>\n  if (uCopyFade.x >= 0.0) gl_FragColor.a *= smoothstep(uCopyFade.x - uCopyFade.y, uCopyFade.x, gl_FragCoord.x);",
        );
    };
  }

  /** Replace the hero's camera move with a rig, or pass null for the hero's camera. */
  setCameraRig(rig: CameraRig | null): void {
    this.rig = rig;
  }

  /** Fog range for the scene and the water (PX03 pulls it back for the wide shot). */
  setFog(near: number, far: number): void {
    if (!this.mounted) return;
    const fog = this.scene.fog as Fog | null;
    if (fog) {
      fog.near = near;
      fog.far = far;
    }
    this.waterMat.uniforms.uFogNear!.value = near;
    this.waterMat.uniforms.uFogFar!.value = far;
  }

  /** A scene point in CSS px from the canvas's top left, with the camera of the last frame. */
  toScreen(x: number, y: number, z: number): [number, number] {
    return this.project(x, y, z);
  }

  info(): SceneInfo {
    const r = this.renderer.info.render;
    return { calls: r.calls, triangles: r.triangles, pixelRatio: this.dpr, width: this.width, height: this.height };
  }

  /** The WebGL context, so a caller can watch for loss. */
  get context(): WebGL2RenderingContext | WebGLRenderingContext | null {
    return this.mounted ? this.renderer.getContext() : null;
  }

  private render() {
    if (!this.mounted) return;
    const now = performance.now();
    const wall = this.waterClock ? this.waterClock() : now;
    const step = this.lastWall ? Math.min(100, now - this.lastWall) : 16;
    this.lastWall = now;
    const f = worldFrame(this.t);
    this.apply(f, step);
    this.waterMat.uniforms.uTime!.value = wall / 1000;
    this.renderer.render(this.scene, this.camera);
    this.layoutHud(f);
  }

  private apply(f: WorldFrame, stepMs: number) {
    const t = this.t;
    const dt = t - CATCH.T_TOUCH;

    // line and ball
    const segs = Math.min(TUBE_SEG, Math.max(0, Math.floor(f.progress * TUBE_SEG)));
    this.tubeGeo.setDrawRange(0, segs * RAD_SEG * 6);
    this.head.position.set(f.head.x, f.head.y, f.head.z);
    this.mHead.position.copy(this.head.position);
    this.head.visible = this.mHead.visible = f.drawn > 0 || t > 0;
    this.lineMat.opacity = f.storyOpacity;
    this.mLineMat.opacity = 0.42 * f.storyOpacity;

    // the bar dips where it is struck, and rings
    const dip = f.dip;
    if (dip !== 0 || this.lastDip !== 0) {
      const pos = this.barGeo.attributes.position!;
      const arr = pos.array as Float32Array;
      for (let i = 0; i < pos.count; i++) arr[i * 3 + 1] = this.barBase[i * 3 + 1]! - dip * this.barWeight[i]!;
      pos.needsUpdate = true;
      this.barGeo.computeVertexNormals();
      this.lastDip = dip;
    }
    this.brass.emissive.copy(this.brassColor).multiplyScalar(0.32 * f.flash);

    // ring pulse and water
    this.ring.scale.setScalar(Math.max(0.001, f.ringRadius));
    this.ringMat.opacity = f.ringOpacity;
    this.ring.visible = f.ringOpacity > 0.001; // PX05: no draw call while the ring is invisible
    this.waterMat.uniforms.uWarm!.value = f.warm;
    this.waterMat.uniforms.uRipple!.value = f.ripple;

    if (this.rig) {
      const shot = this.rig(this.camera.aspect);
      this.placeCamera(shot.pos, shot.look, shot.fov);
      return;
    }

    // camera: framing by aspect, a slow push toward the touch, a short settle, pointer parallax
    const a = this.camera.aspect;
    const k = clamp01((a - TALL.aspect) / (WIDE.aspect - TALL.aspect));
    const pos = TALL.pos.clone().lerp(WIDE.pos, k);
    const look = TALL.look.clone().lerp(WIDE.look, k);
    const fov = TALL.fov + (WIDE.fov - TALL.fov) * k;
    let push = 0.9 * easeInOut(t / CATCH.T_TOUCH) + (f.touched ? 0.4 * easeOutCubic(dt / 1400) : 0);
    if (t > CATCH.T_HOLD) push *= 1 - easeInOut((t - CATCH.T_HOLD) / (CATCH.T_LOOP - CATCH.T_HOLD));
    const toTouch = new Vector3(TOUCH.x, TOUCH.y, 0).sub(pos).normalize();
    pos.addScaledVector(toTouch, push * 1.25);
    look.lerp(new Vector3(TOUCH.x, TOUCH.y, 0), 0.08 * push);
    pos.y -= 0.35 * f.dip; // the impact settles the camera a touch
    const ease = 1 - Math.exp(-stepMs / 260);
    this.eased.x += (this.pointer.x - this.eased.x) * ease;
    this.eased.y += (this.pointer.y - this.eased.y) * ease;
    pos.x += this.eased.x * 0.4;
    pos.y -= this.eased.y * 0.3;
    this.placeCamera(pos, look, fov);
  }

  private placeCamera(pos: Vector3, look: Vector3, fov: number) {
    this.camera.position.copy(pos);
    if (this.camera.fov !== fov) {
      this.camera.fov = fov;
      this.camera.updateProjectionMatrix();
    }
    this.camera.lookAt(look);
    this.camera.updateMatrixWorld();
    this.waterMat.uniforms.uCam!.value.copy(pos);
  }

  /** Project a scene point to CSS px in the canvas. */
  private project(x: number, y: number, z: number): [number, number] {
    const v = new Vector3(x, y, z).project(this.camera);
    return [(v.x * 0.5 + 0.5) * this.width, (-v.y * 0.5 + 0.5) * this.height];
  }

  /** Screen y of a horizontal scene line (y, z) at screen x. */
  private lineYAt(y: number, z: number, sx: number): number {
    const [x0, y0] = this.project(-6, y, z);
    const [x1, y1] = this.project(14, y, z);
    if (Math.abs(x1 - x0) < 1e-3) return y0;
    return y0 + ((sx - x0) / (x1 - x0)) * (y1 - y0);
  }

  private layoutHud(f: WorldFrame) {
    const H = this.hud;
    const left = H.insetLeft ?? 24;
    const right = this.width - (H.insetRight ?? 24);
    const lx = H.labelLeft ?? left;
    if (H.cover) {
      const yTop = this.lineYAt(BAR_TOP, BAR_D / 2, lx + 60);
      H.cover.style.transform = `translate(${lx}px, ${yTop - 26}px)`;
    }
    if (H.liq) {
      const yW = this.lineYAt(0, BAR_D, lx + 60);
      H.liq.style.transform = `translate(${lx}px, ${yW + 2}px)`;
    }
    if (H.note) {
      const p = PATH[CATCH.liqIndex]!;
      const [nx, ny] = this.project(p.x, 0, 0.4);
      H.note.style.transform = `translate(${Math.min(nx + 26, right - 130)}px, ${ny + 12}px)`;
      H.note.style.opacity = String(f.liqNoteOpacity * f.storyOpacity);
    }
    H.levels?.forEach((el, i) => {
      const l = LEVELS[i];
      if (!el || !l) return;
      const y = this.lineYAt(l.y, LEVEL_Z, right - 20);
      el.style.transform = `translate(${right - 24}px, ${y - 9}px)`;
      el.style.visibility = y - 9 < (H.topClear ?? 0) ? "hidden" : "visible";
    });
    if (H.figure) {
      const s = fmtUsd(f.payout);
      if (s !== this.lastFigure) {
        H.figure.textContent = s;
        this.lastFigure = s;
      }
    }
    if (f.touched !== this.paid) {
      this.paid = f.touched;
      if (H.readout && H.paidClass) H.readout.classList.toggle(H.paidClass, f.touched);
      if (H.label) H.label.textContent = f.touched ? LABEL_TOUCHED : LABEL_WATCHING;
    }
  }

  dispose(): void {
    if (!this.mounted) return;
    this.mounted = false;
    for (const d of this.disposables) d.dispose();
    this.disposables = [];
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
  }
}

