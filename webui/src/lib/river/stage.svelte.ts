// Where the light is at work. A view opens a scene in an element of its own and lays its courses there, in that element's
// px. There is one engine and one canvas: it stands in the scene that was opened last, and a scene that had it before keeps
// a still picture while it goes. So the lights of one picture become the next one's, wherever on the page that is.
//
// It draws only while there is something to see move: less often at rest, not at all once nobody has touched the page for a
// while, when the page is hidden, or for someone who asked for less motion. Where a device can't keep up it is given less.
import { Soft, reducedMotion } from "@stdlogits/logprob";
import { River, through, type Built, type Course, type Mark, type Model } from "./engine";
import { plain } from "./plain";
import { places, type Given } from "./given";
import { look } from "../look.svelte";
import { night, onNight } from "../night";
import { cssColor } from "../cssColor";
import { panes, same, uncovered, type Glazed } from "./panes";
import { dim, shed, standing } from "./shed";

export type { Course, Model };
export interface Edge { left: number; top: number; right: number; bottom: number }
/** A unit that is looked at by itself. It leaps from its stem's foot to its place. */
export interface Spot extends Omit<Mark, "stem"> { key: string; foot?: readonly [x: number, y: number]; /** The lights about it make way for it. */ apart?: boolean; /** It is on the loom's own ground, as a course can be. */ world?: boolean; /** Whoever lays it out moves it themselves: it is where it is said to be at once. */ set?: boolean }
export interface Lens { x: number; y: number; r: number; /** How much it magnifies. */ strength?: number; /** Clear glass, round all that is in it: it magnifies nothing. */ clear?: boolean; /** What it is held over was made for the model: the light about it is gold. */ gold?: boolean }
/** Marks on their way along a stream: where each is, so many seconds after they set out. */
export interface Riders { /** By the page's clock, in ms. */ since: number; /** When all of them have arrived, in s. */ lasts: number; at: (seconds: number) => { marks: readonly Rider[]; /** Where the lights of the stream make way for them: x, y, how far around, and how much of it is there. */ stones?: readonly (readonly [number, number, number, number])[] } }
export interface Rider extends Omit<Mark, "seed" | "rides"> { key: string }
export interface Lay { /** How long the lights take to get there. */ seconds?: number; /** How far they bow on their way. */ swerve?: number }
export type Act = (layer: number, kind: number, index: number) => number;

interface Leap { spot: Spot; from: { x: number; y: number; size: number; light: number; stem: number }; now: { x: number; y: number; size: number; light: number; stem: number }; begins: number; takes: number; going: boolean; fresh: boolean }

/** They go out where they are, in a third of a second. */
const parting = (riders: Riders): Riders => {
  const now = performance.now(), { marks } = riders.at(Math.min(riders.lasts, (now - riders.since) / 1000));
  return { since: now, lasts: 0.3, at: (t) => { const left = 1 - t / 0.3; return { marks: left > 0 ? marks.map((one) => ({ ...one, light: (one.light ?? 1) * left, stem: undefined })) : [] }; } };
};

/** Its own grain, whenever it is drawn. */
const grainOf = (key: string): number => { let n = 2166136261; for (let i = 0; i < key.length; i += 1) n = Math.imul(n ^ key.charCodeAt(i), 16777619); return ((n ^ (n >>> 15)) >>> 0) / 4294967296; };

/** How long the lights run on for someone who isn't touching anything, in ms. */
const PATIENCE = 75_000;
/** What a device is given, best first: the share of the lights, and at most how many px of the canvas to one of the page's. */
const GRADES = [{ lights: 1, dpr: 2, rate: 60 }, { lights: 0.6, dpr: 1.5, rate: 60 }, { lights: 0.36, dpr: 1.25, rate: 40 }, { lights: 0.2, dpr: 1, rate: 30 }] as const;

const outward = (u: number) => 1 - (1 - u) ** 3;
/** A leap: it goes a little past its place and comes back to it. */
const leap = (u: number) => { const v = u - 1; return 1 + 2.3 * v * v * v + 1.3 * v * v; };

export class Scene {
  courses: readonly Course[] = [];
  spots: readonly Spot[] = [];
  lens: Lens | null | ((now: number) => Lens | null) = null;
  riders: Riders | null = null;
  act: Act | null = null;
  dim = 0;
  /** From where down, and how far down, its light goes, where that is not all of it. */
  ceiling: number | null = null;
  floor: number | null = null;
  /** How far to the right it goes, where that is not all the way. */
  wall: number | null = null;
  /** Over how many px it goes out on each side, where that is not told by its edge. */
  rim: Edge | null = null;
  /** The loom's ground is looked at through this. */
  view: Float32Array | null = null;
  zoom = 1;
  still: HTMLCanvasElement | null = null;
  readonly #stage: Stage;
  constructor(stage: Stage, readonly host: HTMLElement, public edge: Edge) { this.#stage = stage; }

  /** Another picture: the lights go from where they are into it. */
  lay(courses: readonly Course[], how: Lay = {}): void { this.courses = courses; this.#stage.turned(this, how); }
  /** The same courses a little elsewhere, because what they belong to has moved. */
  shift(courses: readonly Course[]): void {
    const same = courses.length === this.courses.length && courses.every(({ key }, i) => key === this.courses[i].key);
    this.courses = courses;
    if (same) this.#stage.moved(this); else this.#stage.turned(this, { seconds: 0.5 });
  }
  /** The units that stand out by themselves. */
  mark(spots: readonly Spot[]): void { this.spots = spots; this.#stage.marked(this); }
  /** Marks that ride along a stream, or none. */
  ride(riders: Riders | null): void { this.riders = riders ?? (this.riders && parting(this.riders)); this.#stage.wake(this); }
  /** Where the glass is to be, or none; or, asked anew at every picture, where it is by then. */
  glass(lens: Scene["lens"], dim = 0): void { this.lens = lens; this.dim = dim; this.#stage.wake(this); }
  /** Light each unit by how strongly it fired, or (null) all of them alike. */
  fire(act: Act | null): void { this.act = act; this.#stage.fired(this); }
  /** Look at world courses through this. */
  look(view: Float32Array, zoom: number): void { this.view = view; this.zoom = zoom; this.#stage.wake(this); }
  /** Their ground is numbered anew, and is looked at accordingly: nothing of that is seen. */
  along(dx: number, dy: number, view: Float32Array): void { this.view = view; this.#stage.along(this, dx, dy); }
  /** Nothing is drawn here now: what there was goes out where it is. */
  clear(): void { this.floor = null; this.mark([]); this.ride(null); this.glass(null); this.fire(null); this.lay([], { seconds: 0.4, swerve: 0 }); }
  /** Everything is where it is to be at once. */
  settle(): void { this.#stage.settled(this); }
  close(): void { this.#stage.close(this); }
}

/** When the page has a moment. Returns how to call it off. */
function quiet(run: () => void): () => void {
  if ("requestIdleCallback" in window) { const own = requestIdleCallback(run, { timeout: 900 }); return () => cancelIdleCallback(own); }
  const own = setTimeout(run, 60);
  return () => clearTimeout(own);
}

export class Stage {
  /** Whether it draws with light; with plain lines otherwise. Until something has been drawn nobody knows. */
  able = $state<boolean | null>(null);
  /** How many units each light stands for. */
  each = $state(1);

  private readonly most: { large: number; small: number };
  private river: River | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private scenes: Scene[] = [];
  private model: Model = { layers: 1, units: [1, 0, 0] };
  private turn: (Required<Lay> & { fresh: boolean }) | null = null;
  private slid = false;
  private stale = true;
  private frame = 0;
  private last = 0;
  private seen = 0;
  private touched = 0;
  private pace = 1;
  private grade = 0;
  private late: number[] = [];
  private leaps = new Map<string, Leap>();
  private pointed = new Soft([0, 0], 0.2);
  private held = new Soft([0, 0], 0.26);
  private leaf = new Soft([0], 0.34);
  private clear = false;
  private corner: readonly [number, number] | null = null;
  /** How far its light went at the left and at the top, and the ground it was seen on, as it was last drawn. */
  private rim: readonly [number, number] = [0, 0];
  private ground: Float32Array | null = null;
  /** When the light last went over from one picture into another that goes on with it. */
  private passed = -1e4;
  private box = { w: 1, h: 1 };
  private dpr = 1;
  /** The canvas has just got another size, and there is nothing on it. */
  private bare = false;
  /** When the window's size last changed. */
  private sized = -1e4;
  private window = [globalThis.innerWidth ?? 0, globalThis.innerHeight ?? 0];
  /** The window has just got another size. (Whoever lays a picture out for it may hear of that before this does.) */
  private anew(): boolean {
    if (innerWidth !== this.window[0] || innerHeight !== this.window[1]) { this.window = [innerWidth, innerHeight]; this.sized = performance.now(); }
    return performance.now() - this.sized < 260;
  }
  /** Where the light is whole now, in px of the canvas. */
  private room: [number, number, number, number] | null = null;
  /** It is out of sight, on a page that scrolls: nothing is drawn, and what is to happen there waits. */
  private hidden = false;
  private stop: (() => void) | null = null;
  private readonly unheard: (() => void) | null = null;
  /** The model is writing: the graphics card has other work. */
  busy = false;

  /** `always`: it is drawn in light, or in plain lines, whatever was chosen. `own`: it belongs to one picture on a page, and nothing is kept of it when that goes. */
  constructor(most: { large: number; small: number }, model?: Model, private readonly always: "light" | "lines" | null = null, private readonly own = false) { this.most = most; if (model) this.model = model; if (!always) this.unheard = look.heard(() => this.renew()); }

  private get top(): Scene | null { return this.scenes.at(-1) ?? null; }

  /** The model whose units the lights are. */
  take(model: Model): void {
    if (model.layers === this.model.layers && model.units.every((n, i) => n === this.model.units[i])) return;
    this.model = model;
    this.fill();
  }
  private fill(): void {
    if (!this.river) return;
    const small = matchMedia("(max-width: 820px), (pointer: coarse)").matches;
    this.river.take(this.model, Math.round((small ? this.most.small : this.most.large) * GRADES[this.grade].lights));
    this.each = this.river.each;
    if (this.top?.act) this.river.fire(this.top.act);
    this.stale = true;
  }

  /** What the next picture of the model goes on from, if something else has drawn its lights until now: asked for as it is laid. */
  private given: (() => Given | null) | null = null;
  /** Until when the lights it was given are on their way. */
  private flying = 0;
  goOn(from: (() => Given | null) | null): void { this.given = from; }
  /** At a moment when the page has nothing else to do, and in more than one: starting takes as long as several frames. */
  private soon(then: (/** It was not started by somebody else meanwhile. */ own: boolean) => void): () => void {
    const start = (canvas?: HTMLCanvasElement, built?: Built) => { const own = !this.canvas; if (own) this.start(canvas, built); then(own); };
    let leave = quiet(() => {
      if (this.canvas || this.plain) return start();
      const canvas = this.sheet();
      leave = River.ahead(canvas, (built) => { leave = quiet(() => start(canvas, built)); });
    });
    return () => leave();
  }
  private readying: (() => void) | null = null;
  /** What it draws with is there before there is anything to draw. */
  ready(): void {
    if (this.canvas || this.readying) return;
    this.readying = this.soon(() => {
      this.readying = null;
      const { river } = this;
      if (!this.top) { river?.night(night()); river?.resize(innerWidth, innerHeight, Math.min(GRADES[this.grade].dpr, devicePixelRatio || 1)); river?.warm(); }
    });
  }

  /** What a page that is being made ready behind the one that is shown has opened. */
  private waiting: Scene[] | null = null;
  /** From now on a scene that is opened waits behind the one that is shown … */
  prepare(): void { this.waiting ??= []; }
  /** … and now the last of them is shown. The lights go over into it from where they are. */
  present(): void {
    const own = this.waiting ?? [], next = own.at(-1), before = this.top;
    this.waiting = null;
    if (!next) return;
    if (before) this.leave(before, true);
    this.scenes.push(...own);
    this.enter(next, before !== null);
    if (before) this.turn = { seconds: 0.7, swerve: 0, fresh: false };
  }

  /** Open a scene in an element: it fills it, and its light goes out over `edge` px at each side, which are not counted in the courses' px. */
  open(host: HTMLElement, edge: Edge = { left: 0, top: 0, right: 0, bottom: 0 }): Scene {
    const scene = new Scene(this, host, edge), before = this.top;
    if (this.waiting) { this.waiting.push(scene); return scene; }
    if (before) this.leave(before);
    this.scenes.push(scene);
    this.enter(scene, before !== null);
    return scene;
  }
  close(scene: Scene): void {
    const was = this.top === scene;
    if (this.waiting) this.waiting = this.waiting.filter((one) => one !== scene);
    this.scenes = this.scenes.filter((one) => one !== scene);
    scene.still?.remove();
    if (!was) return;
    this.dull();
    this.canvas?.remove();
    this.stop?.();
    this.stop = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    if (this.top) this.enter(this.top, true); else { this.corner = null; this.leaps.clear(); dim(this); if (this.own) { this.unheard?.(); this.river?.dispose(); this.river = this.canvas = null; } }
  }

  /** What the canvas shows is left standing where it was. (`handed`: a pane that stands in its light stays in it, until the next scene's takes over.) */
  private leave(scene: Scene, handed = false): void {
    this.stop?.();
    this.stop = null;
    if (!handed) this.dull();
    if (!this.canvas || !scene.host.isConnected) return;
    this.river?.draw(0);
    const still = document.createElement("canvas");
    still.width = this.canvas.width;
    still.height = this.canvas.height;
    try { still.getContext("2d")?.drawImage(this.canvas, 0, 0); } catch { /* (Only a picture on its way out.) */ }
    Object.assign(still.style, { position: "absolute", inset: "0", width: "100%", height: "100%" });
    scene.still?.remove();
    scene.still = still;
    scene.host.append(still);
  }

  private enter(scene: Scene, going: boolean): void {
    const away = () => { const { top, bottom } = scene.host.getBoundingClientRect(); return bottom < -40 || top > innerHeight + 40; };
    this.hidden = away();
    // (One that is still to come into sight is made ready when there is a moment for it.)
    if (this.own && this.hidden && !this.canvas) {
      this.stop = this.soon((own) => { this.stop = null; if (this.top === scene && own) this.enter(scene, going); });
      return;
    }
    if (!this.canvas) this.start();
    const canvas = this.canvas!;
    for (const pane of panes) pane.looked = -1e9;
    scene.still?.remove();
    scene.still = null;
    delete scene.host.dataset.over;
    scene.host.append(canvas);
    const size = () => {
      const w = scene.host.clientWidth || 1, h = scene.host.clientHeight || 1, dpr = devicePixelRatio || 1, same = w === this.box.w && h === this.box.h && dpr === this.dpr;
      this.box = { w, h };
      this.dpr = dpr;
      this.river?.resize(w, h, Math.min(GRADES[this.grade].dpr, dpr));
      if (this.river) this.river.blur = Math.min(3, Math.max(1.3, Math.min(w, h) / 240));
      this.wake(scene);
      // (A canvas is empty once its size has changed, and this comes just before the page is shown: it is drawn again at once.)
      if (!same && this.frame && !this.turn) this.atOnce(); else if (!same) this.bare = true;
    };
    const window_ = () => { this.window = [innerWidth, innerHeight]; this.sized = performance.now(); };
    const theme = () => { this.river?.night(night()); this.wake(scene); };
    const touch = () => { this.touched = performance.now(); this.wake(scene); };
    const sized = new ResizeObserver(size), themed = onNight(theme), sight = new IntersectionObserver(([one]) => { this.hidden = !one.isIntersecting; if (this.hidden) dim(this); else this.wake(scene); }, { rootMargin: "40px 0px" });
    sized.observe(scene.host);
    sight.observe(scene.host);
    // (Zooming a page changes how fine it is, and not always how large anything on it.)
    let fine: MediaQueryList | null = null;
    const finer = () => { fine?.removeEventListener("change", finer); fine = matchMedia(`(resolution: ${devicePixelRatio}dppx)`); fine.addEventListener("change", finer); if (devicePixelRatio !== this.dpr) size(); };
    finer();
    const events = ["pointermove", "pointerdown", "keydown", "wheel", "touchstart"] as const;
    for (const event of events) addEventListener(event, touch, { passive: true, capture: true });
    document.addEventListener("visibilitychange", touch);
    addEventListener("resize", window_);
    this.stop = () => {
      removeEventListener("resize", window_);
      sized.disconnect(); sight.disconnect(); themed(); fine?.removeEventListener("change", finer);
      for (const event of events) removeEventListener(event, touch, { capture: true });
      document.removeEventListener("visibilitychange", touch);
    };
    if (!going) { this.corner = null; this.leaps.clear(); this.room = null; }
    // (How far its light went is told from the corner of what it was in.)
    else if (this.corner) {
      const at = scene.host.getBoundingClientRect(), dx = this.corner[0] - at.left, dy = this.corner[1] - at.top, ground = this.ground;
      if (this.room) { const [left, top, right, bottom] = this.room; this.room = [left + dx, top + dy, right + dx, bottom + dy]; }
      // (And what stood in it goes out where it stood on the screen.)
      const mx = dx - scene.edge.left, my = dy - scene.edge.top, [left, top] = this.rim;
      for (const one of this.leaps.values()) {
        const on = one.spot.world && ground, near = on ? Math.hypot(ground[0], ground[1]) : 1, put = <P extends { x: number; y: number; size: number }>(p: P): P => ({ ...p, x: (on ? ground[0] * p.x + ground[6] : p.x + left) + mx, y: (on ? ground[4] * p.y + ground[7] : p.y + top) + my, size: p.size * near });
        one.spot = { ...put(one.spot), foot: one.spot.foot && [one.spot.foot[0] + left + mx, one.spot.foot[1] + top + my], world: false };
        one.from = put(one.from); one.now = put(one.now);
      }
      if (ground) { this.river?.part(); this.passed = performance.now(); }
      this.ground = null;
    }
    this.river?.fire(scene.act);
    // (Said first: a canvas that gets another size here is not drawn before its lights have been brought along.)
    this.turn = { seconds: going ? 1.1 : 1.5, swerve: 1, fresh: !going };
    size(); theme(); touch();
    this.marked(scene);
  }

  private get plain(): boolean { return this.always ? this.always === "lines" : look.plain; }
  private sheet(): HTMLCanvasElement {
    const canvas = document.createElement("canvas");
    Object.assign(canvas.style, { position: "absolute", inset: "0", width: "100%", height: "100%", pointerEvents: "none" });
    canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); if (this.canvas === canvas) this.again(); });
    return canvas;
  }
  private start(canvas = this.sheet(), built?: Built): void {
    this.canvas = canvas;
    if (this.plain) this.river = null; else try { this.river = new River(canvas, built); } catch (error) { console.warn("[river] could not start", error); this.river = null; }
    if (this.river && !this.river.able) this.river = null;
    this.able = this.river !== null;
    if (!this.river) { this.canvas = document.createElement("canvas"); this.canvas.style.cssText = canvas.style.cssText; }
    this.fill();
  }
  /** With light from now on, or with lines. */
  private renew(): void {
    const scene = this.top;
    this.dull();
    dim(this);
    this.stop?.();
    this.stop = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.canvas?.remove();
    this.river?.dispose();
    this.canvas = null;
    this.river = null;
    if (scene) this.enter(scene, false);
  }
  /** What was drawn with has been taken away, as a phone does with a page it has put to sleep: a new one, when someone looks. */
  private again(): void {
    const scene = this.top;
    this.dull();
    dim(this);
    this.stop?.();
    this.stop = null;
    cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.canvas?.remove();
    this.canvas = null;
    this.river = null;
    if (!scene) return;
    const back = () => { document.removeEventListener("visibilitychange", back); if (document.hidden) document.addEventListener("visibilitychange", back); else if (this.top === scene && !this.canvas) this.enter(scene, false); };
    setTimeout(back, 400);
  }

  turned(scene: Scene, { seconds = 1.1, swerve = 1 }: Lay): void {
    if (scene !== this.top) return;
    // (Lights that are on their way from another picture keep to it: only where they arrive is moved.)
    if (performance.now() < this.flying && scene.courses.some(({ units }) => units)) { this.moved(scene); return; }
    // (Where a window gets another size, everything on it is at its new place at once.)
    if (this.anew() && !this.turn?.fresh && this.river && !this.river.empty) { this.turn = { seconds: 0.001, swerve: 0, fresh: false }; this.wake(scene); return; }
    this.turn = { seconds: Math.max(seconds, this.turn?.fresh ? 1.5 : 0), swerve, fresh: this.turn?.fresh ?? false };
    this.wake(scene);
    // (Where lights are brought along, they are to be seen at every moment.)
    if (this.bare && this.frame && !this.turn.fresh) this.atOnce();
  }
  /** Drawn now, and not with the page's next picture. */
  private atOnce(): void { cancelAnimationFrame(this.frame); this.seen = 0; this.step(performance.now()); }
  along(scene: Scene, dx: number, dy: number): void { if (scene === this.top) { this.river?.along(dx, dy); this.wake(scene); } }
  moved(scene: Scene): void { if (scene === this.top) { this.slid = true; this.wake(scene); } }
  settled(scene: Scene): void { if (scene === this.top) { this.turn = { seconds: 0.001, swerve: 0, fresh: false }; this.wake(scene); } }
  fired(scene: Scene): void { if (scene === this.top) { this.river?.fire(scene.act); this.wake(scene); } }
  /** The glass of a field as it is seen at this moment, for what the field becomes to take along: the picture draws it no longer. */
  glassOf(el: HTMLElement): HTMLCanvasElement | null {
    const { canvas, river } = this, pane = [...panes].find((one) => one.el === el && (one.by as unknown) === this);
    if (!canvas || !river || !pane || pane.much < 0.5) return null;
    const all = canvas.getBoundingClientRect(), box = el.getBoundingClientRect(), by = canvas.width / all.width, copy = document.createElement("canvas");
    copy.width = Math.round(box.width * by);
    copy.height = Math.round(box.height * by);
    river.draw(0);
    copy.getContext("2d")?.drawImage(canvas, (box.left - all.left) * by, (box.top - all.top) * by, copy.width, copy.height, 0, 0, copy.width, copy.height);
    Object.assign(copy.style, { position: "absolute", width: `${box.width}px`, height: `${box.height}px` });
    Object.assign(pane, { not: pane.scene, much: 0, light: 0 });
    return copy;
  }
  /** Something was done at this place of the window: a ring of light goes out from it. */
  stir(x: number, y: number, much: number): void {
    if (!this.river || !this.canvas || !this.top || this.hidden || reducedMotion()) return;
    const at = this.canvas.getBoundingClientRect();
    this.river.stir(x - at.left, y - at.top, much);
    this.touched = performance.now();
    this.wake(this.top);
  }
  /** The panes of glass that stand over this picture, and whether any of them is still coming or going. */
  private glaze(scene: Scene, now: number, dt: number): boolean {
    const { river, canvas } = this;
    if (!river || !canvas) return false;
    if (!panes.size) { river.slabs = []; return false; }
    const all = canvas.getBoundingClientRect(), slabs = [], middle = all.top + (this.room ? (this.room[1] + this.room[3]) / 2 : all.height / 2);
    let on = false;
    for (const pane of panes) {
      const box = pane.el.getBoundingClientRect(), mine = pane.not !== scene && box.width > 1 && box.left > all.left - 1 && box.right < all.right + 1 && box.top > all.top - 1 && box.bottom < all.bottom + 1 && uncovered(pane, box, now);
      if (mine && pane.scene !== scene) {
        // (Where another stood just here on the page before, this one goes on in its light.)
        let was: Glazed | null = null;
        for (const one of panes) if (one !== pane && (one.by as unknown) === this && one.scene !== scene && same(one.el.getBoundingClientRect(), box)) was = one;
        Object.assign(pane, { by: this, scene, much: was?.much ?? 0, light: was?.light ?? 0, since: was ? now - 500 : now });
        if (was) Object.assign(was, { by: null, scene: null });
      }
      if (pane.scene !== scene) continue;
      // (A field that is coming to light takes its glass along.)
      const to = mine ? Number(getComputedStyle(pane.el).opacity) : 0, near = pane.el.matches(":focus-within, :hover") ? 1 : 0, step = (from: number, aim: number, slow: number) => (Math.abs(aim - from) < 0.01 ? aim : from + (aim - from) * (1 - Math.exp(-dt / slow)));
      pane.much = step(pane.much, to, 0.07);
      pane.near = step(pane.near, near, 0.34);
      // (Its light comes from when the page's own pane has gone from before it, and slower: there all at once, it would flash.)
      pane.light = Math.max(0, Math.min(1, pane.light + (mine ? ("lit" in pane.el.dataset ? dt / 1.1 : 0) : -dt / 0.35)));
      if (pane.much !== to || pane.near !== near || pane.light !== (mine && to > 0 ? 1 : 0) || (mine && now - pane.since < 500)) on = true;
      // (The page's own pane goes once this one is there: whatever the picture stands in may still be fading in.)
      if (mine && pane.much > 0.98 && now - pane.since > 420) pane.el.dataset.lit = ""; else if (!mine) delete pane.el.dataset.lit;
      if (pane.much > 0.004) slabs.push({ x: box.left - all.left, y: box.top - all.top, w: box.width, h: box.height, round: pane.round, much: pane.much, near: pane.near, lit: pane.light ** 2 * (3 - 2 * pane.light), reach: Math.max(210, Math.min(420, Math.abs(middle - box.top - box.height / 2) * 1.05)) });
      else if (!mine) Object.assign(pane, { by: null, scene: null });
    }
    if (slabs.length) { const own = getComputedStyle(document.documentElement), [paper, wash] = ["--paper", "--wash"].map((name) => cssColor(own.getPropertyValue(name).trim())), much = night() ? 0.8 : 0; river.ground = [0, 1, 2].map((i) => paper[i] + (wash[i] - paper[i]) * much) as [number, number, number]; }
    river.slabs = slabs;
    return on;
  }
  /** What stands about this picture is told where there is light in it, so often a second, and more often while it changes. */
  private sheds(now: number, much: boolean): void {
    const { river, canvas } = this;
    if (!river || !canvas || river.asking || now - this.told < (much ? 40 : 90)) return;
    const bodies = standing(canvas);
    this.owed = false;
    if (!bodies.length) { dim(this); return; }
    this.told = now;
    const { left, top } = canvas.getBoundingClientRect();
    river.ask(Math.max(12, Math.min(24, Math.ceil(Math.max(this.box.w, this.box.h) / 60))), (glow) => { if (this.river === river && this.top) shed(this, glow, left, top, bodies); });
  }
  private told = -1e4;
  /** The picture has changed since that was told last. */
  private owed = false;
  /** What stood in this picture's light is the page's again. */
  private dull(): void { for (const pane of panes) if ((pane.by as unknown) === this) { delete pane.el.dataset.lit; Object.assign(pane, { by: null, scene: null, much: 0, light: 0 }); } }

  /** A pass goes through the model: a word is being written. */
  beat(): void { if (this.river && !reducedMotion()) { this.river.beat(); this.touched = performance.now(); if (this.top) this.wake(this.top); } }

  marked(scene: Scene): void {
    if (scene !== this.top) return;
    // (Where a window gets another size, they are at their new places at once too.)
    const now = performance.now(), still = reducedMotion(), put = still || this.anew(), wanted = new Map(scene.spots.map((spot) => [spot.key, spot]));
    for (const [key, one] of this.leaps) if (!wanted.has(key) && !one.going) Object.assign(one, { from: { ...one.now }, begins: now, takes: still ? 1 : 300, going: true });
    let n = 0;
    for (const [key, spot] of wanted) {
      const old = this.leaps.get(key);
      if (old) Object.assign(old, { spot, from: { ...old.now }, begins: now, takes: put ? 1 : old.fresh && now < old.begins + old.takes ? Math.max(1, old.begins + old.takes - now) : 420, going: false, fresh: false });
      else {
        const [x, y] = spot.foot ?? [spot.x, spot.y], from = { x, y, size: spot.size * 0.4, light: 0, stem: 0 };
        this.leaps.set(key, { spot, from, now: { ...from }, begins: now + (still || spot.set ? 0 : 260 + 46 * n), takes: still ? 1 : spot.set ? 420 : 640, going: false, fresh: true });
        n += 1;
      }
    }
    this.wake(scene);
  }
  /** Where every mark is now, and whether any is on its way. */
  private leapt(now: number): boolean {
    let on = false;
    for (const [key, one] of this.leaps) {
      const u = Math.max(0, Math.min(1, (now - one.begins) / one.takes)), { spot, from } = one, [fx, fy] = spot.foot ?? [spot.x, spot.y];
      const to = one.going ? { x: fx, y: fy, size: spot.size * 0.4, light: 0, stem: 0 } : { x: spot.x, y: spot.y, size: spot.size, light: spot.light ?? 1, stem: spot.foot ? 1 : 0 };
      const v = one.fresh ? leap(u) : outward(u), w = outward(u);
      if (spot.set) { from.x = to.x; from.y = to.y; }
      one.now = { x: from.x + (to.x - from.x) * w, y: from.y + (to.y - from.y) * v, size: from.size + (to.size - from.size) * w, light: from.light + (to.light - from.light) * w, stem: from.stem + (to.stem - from.stem) * w };
      if (u >= 1 && one.going) this.leaps.delete(key); else if (u < 1) on = true;
    }
    return on;
  }

  wake(scene: Scene): void {
    if (scene !== this.top) return;
    this.stale = true;
    if (!this.frame && this.canvas && !document.hidden && !this.hidden) { this.last = performance.now(); this.frame = requestAnimationFrame(this.step); }
  }

  /** A device that can't keep up is given less to do. */
  private weigh(ms: number): void {
    if (this.busy || document.hidden) { this.late.length = 0; return; }
    this.late.push(ms);
    if (this.late.length < 40) return;
    const middle = this.late.sort((a, b) => a - b)[20];
    this.late.length = 0;
    if (middle < 1000 / GRADES[this.grade].rate + 9 || this.grade >= GRADES.length - 1) return;
    this.grade += 1;
    this.fill();
    this.river?.resize(this.box.w, this.box.h, Math.min(GRADES[this.grade].dpr, devicePixelRatio || 1));
    this.turn = { seconds: 0.5, swerve: 0, fresh: false };
  }

  private step = (now: number): void => {
    this.frame = 0;
    const { river, top: scene, canvas } = this;
    if (!scene || !canvas || document.hidden || this.hidden) return;
    river?.answer();
    const still = reducedMotion(), { left, top, right, bottom } = scene.edge;
    const placed = (course: Course): Course => {
      if (course.world || (!left && !top)) return course;
      const at = course.at.slice();
      for (let i = 0; i < at.length; i += 4) { at[i] += left; at[i + 1] += top; }
      return { ...course, at };
    };
    // (Its view is of the scene. The canvas begins farther up and to the left where the light goes out over the scene's sides.)
    const v = scene.view, ground = v && (left || top) ? new Float32Array([v[0] + left * v[2], v[1] + top * v[2], v[2], v[3] + left * v[5], v[4] + top * v[5], v[5], v[6] + left * v[8], v[7] + top * v[8], v[8]]) : v;
    /** Where a course that lies on the loom's ground is on the screen, for the plain lines. */
    const seen = (course: Course): Course => (!course.world || !ground ? placed(course) : { ...course, at: through(ground, course.at) });
    const lens = typeof scene.lens === "function" ? scene.lens(now) : scene.lens, dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    const { riders } = scene, rode = riders ? (still ? riders.lasts : Math.min(riders.lasts, Math.max(0, (now - riders.since) / 1000))) : 0, riding = riders !== null && rode < riders.lasts, rides = riders?.at(rode) ?? { marks: [] };
    const marks = (): Mark[] => [...[...this.leaps.values()].map(({ spot, now: at }) => { if (spot.world && ground) { const near = Math.hypot(ground[0], ground[1]); return { ...spot, x: ground[0] * at.x + ground[6], y: ground[4] * at.y + ground[7], size: at.size * near, light: at.light, seed: grainOf(spot.key) }; } const [fx, fy] = spot.foot ?? [0, 0]; return { ...spot, x: at.x + left, y: at.y + top, size: at.size, light: at.light, seed: grainOf(spot.key), stem: [fx + left, fy + top, at.stem] as const }; }), ...rides.marks.map((one) => ({ ...one, rides: true, x: one.x + left, y: one.y + top, seed: grainOf(one.key), stem: one.stem && ([one.stem[0] + left, one.stem[1] + top, one.stem[2]] as const) }))];
    if (!river) {
      this.leapt(Infinity);
      plain(canvas, scene.courses.map(seen), marks(), { ...this.box, dpr: Math.min(3, devicePixelRatio || 1), dark: night(), layers: this.model.layers, lens: lens && { x: lens.x + left, y: lens.y + top, r: lens.r }, ...(scene.view ? { ends: scene.rim && scene.wall !== null ? [scene.rim.left, left + scene.wall, left + scene.wall + scene.rim.right] as const : [left, this.box.w - right, this.box.w] as const } : {}) });
      this.stale = false;
      this.turn = null;
      if (typeof scene.lens === "function" || riding) this.frame = requestAnimationFrame(this.step);
      return;
    }
    const resting = now - this.touched > PATIENCE;
    this.pace += ((still || resting ? 0 : 1) - this.pace) * Math.min(1, (now - this.last) / 700);
    if (still) this.pace = 0;
    const leaping = this.leapt(now);
    // The glass goes after what it is to show, and opens and closes.
    if (lens) { if (this.held.at[1] < 0.02) this.pointed.snap([lens.x, lens.y]); this.pointed.aim([lens.x, lens.y]); this.held.aim([lens.r, lens.clear ? 0.05 : lens.strength ?? 5.5]); this.clear = lens.clear ?? false; } else this.held.aim([Math.max(1, this.held.to[0]), 0]);
    this.leaf.aim([lens?.gold ? 1 : 0]);
    if (still || this.anew()) for (const one of [this.pointed, this.held, this.leaf]) one.snap([...one.to]);
    const sliding = [this.pointed, this.held, this.leaf].map((one) => one.step(dt)).some(Boolean);
    // Where there is more room for the light than there was it has it at once. Where there is less, what still stands there goes out first.
    const wanted = [left, top + (scene.ceiling ?? 0), scene.wall === null ? this.box.w - right : left + scene.wall, scene.floor === null ? this.box.h - bottom : top + scene.floor] as [number, number, number, number], was = this.room ?? wanted, narrowing = 1 - Math.exp(-Math.min(200, now - this.last) / 170);
    // (Unless the light has just come over from another picture: then what lay beyond that one's edge comes to light by and by.)
    this.room = wanted.map((to, i) => (((i < 2 ? to <= was[i] : to >= was[i]) && now - this.passed > 900) || still || Math.abs(to - was[i]) < 0.7 ? to : was[i] + (to - was[i]) * narrowing)) as [number, number, number, number];
    const closing = this.room.some((at, i) => at !== wanted[i]), glazing = this.glaze(scene, now, dt);
    const hurried = river.busy || this.slid || this.turn !== null || leaping || riding || sliding || closing || glazing || this.stale;
    const every = this.busy ? 32 : hurried ? 1000 / GRADES[this.grade].rate - 4 : 28;
    if (now - this.seen >= every) {
      const at = scene.host.getBoundingClientRect(), from = this.corner;
      if (this.turn) {
        const shift = from ? ([from[0] - at.left, from[1] - at.top] as const) : ([0, 0] as const), courses = scene.courses.map(placed), own = courses.find(({ units }) => units), given = own && !still ? this.given?.() : null;
        if (own) this.given = null;
        if (own && given) {
          river.put(places(river, this.model.layers, own, given, at.left, at.top, river.clock + given.seconds));
          river.run(courses, { seconds: given.seconds, swerve: 0, call: { ...given.call, x: given.call.x - at.left, y: given.call.y - at.top }, flow: given.flow && { x: given.flow.x - at.left, y: given.flow.y - at.top, much: given.flow.much * given.seconds } });
          this.flying = now + given.seconds * 1000;
        } else river.run(courses, { seconds: still ? 0.001 : this.turn.seconds, swerve: this.turn.swerve, pour: this.turn.fresh || !from, shift });
        this.turn = null;
        this.slid = false;
      } else if (this.slid) { river.move(scene.courses.map(placed)); this.slid = false; }
      this.corner = [at.left, at.top];
      this.rim = [left, top];
      this.ground = ground && new Float32Array(ground);
      this.bare = false;
      river.glass = { x: this.pointed.at[0] + left, y: this.pointed.at[1] + top, r: this.held.at[0] * (this.clear ? 1 : Math.min(1, 0.6 + 0.4 * (this.held.at[1] / 5.5))), strength: this.held.at[1] < 0.03 ? 0 : this.held.at[1], clear: this.clear };
      river.leaf = { x: river.glass.x, y: river.glass.y, r: this.held.at[0] * (night() ? 2.5 : 1.75), much: this.leaf.at[0] };
      river.marks = marks();
      river.stones = [...(rides.stones ?? []), ...[...this.leaps.values()].filter(({ spot }) => spot.apart).map(({ now: at }) => [at.x, at.y, at.size * 1.25, Math.min(1, at.light)] as const)].map(([x, y, r, much]) => [x + left, y + top, r, much] as const);
      river.dim = scene.dim;
      const all = left || top || right || bottom || scene.floor !== null || scene.ceiling !== null || scene.wall !== null;
      river.room = all || closing ? this.room : null;
      river.edge = scene.rim ? [scene.rim.left, scene.rim.top, scene.rim.right, scene.rim.bottom] : [left, scene.ceiling === null ? top : 44, scene.wall === null ? right : 56, Math.max(22, bottom)];
      if (ground) { river.view.set(ground); river.zoom = scene.zoom; }
      river.pace = this.pace;
      this.stale = false;
      const since = now - this.seen;
      if (hurried || this.pace > 0.01) this.owed = true;
      if (this.owed) this.sheds(now, hurried);
      river.draw(Math.min(0.05, since / 1000));
      if (hurried && since < 200) this.weigh(since);
      this.seen = now;
    }
    this.last = now;
    if (river.busy || river.asking || this.owed || this.pace > 0.01 || this.stale || this.turn || this.slid || leaping || riding || sliding || closing || glazing || typeof scene.lens === "function") this.frame = requestAnimationFrame(this.step);
  };
}

/** The pictures of a word, and the model on the first screen. */
export const pictures = new Stage({ large: 240_000, small: 64_000 });
/** The loom's threads: only light going by, none of it a unit of the model. */
export const threads = new Stage({ large: 90_000, small: 34_000 }, { layers: 1, units: [90_000, 0, 0] });
/** The same threads where they are read off like a chart (Technical). */
export const lines = new Stage({ large: 0, small: 0 }, undefined, "lines");
/** A picture on a page that scrolls has one of its own, for as long as it is there: nothing has to be carried from one to the next, and each is drawn only while it is in sight. */
export const onPage = (model?: Model): Stage => new Stage({ large: 240_000, small: 64_000 }, model, null, true);
/** What immersive graphics look like, for someone who is choosing. */
export const sample = new Stage({ large: 26_000, small: 14_000 }, { layers: 1, units: [26_000, 0, 0] }, "light");
