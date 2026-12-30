// Runs Daughter's page: the clicks that wake it, the passage there and back, the tree and its breeze, the petals that carry
// a verse to the page, and the change from day to night. One clock drives it all, and everything drawn is read off that
// clock (film.ts and, for a verse, `Performance`), so a passage turned round half way goes back the way it came.
import { flushSync, mount, tick, unmount, untrack } from "svelte";
import { theme } from "../../lib/theme";
import { Name, between, placeOf, soft, strewn } from "../ui/name";
import { site } from "../ui/passage";
import Daughter from "./Daughter.svelte";
import { FIRED } from "./bloom.svelte";
import { Bows, type Bow } from "./bows";
import { Cursor } from "./cursor";
import { COVERED, END, arrival, front, growth } from "./film";
import { KINDS } from "./kinds";
import { compact, lying, pair, upright } from "./layout";
import { daughter } from "./mind/client.svelte";
import { phaseOf } from "./moon";
import { BLOSSOMS, glossed, neurons } from "./neurons";
import { lettered, paint, write } from "./paint";
import { GLYPHS, MIST, PLACES } from "./shaders";
import { Stage, type Flight, type Mote, type Fallen } from "./stage";
import { grow, growing, nearest, seeded, type Seat, type Tree } from "./tree";
import { Water } from "./water";

/** Petals that only pass through. */
const SPARE = 220;
/** The way back runs a little quicker than the way there. */
const BACK = 1.48;
/** What each click from the third on does: how far the red has spread in the name (px), how hard the name beats, how far
 * its ring goes (a share of the screen's diagonal), how far the page is pushed (px), and the petals shaken loose. */
/** How much larger the name is here than in a header, where these are measured: on the home page it is the first picture. */
const wide = (box: DOMRect) => Math.max(1, box.width / 150);
const BEATS: Record<number, { seep: number; beat: number; ring: number; push: number; petals: number }> = {
  3: { seep: 26, beat: 1, ring: 0, push: 0, petals: 0 },
  4: { seep: 38, beat: 1.05, ring: 0.26, push: 2, petals: 1 },
  5: { seep: 54, beat: 1.09, ring: 0.45, push: 4, petals: 3 },
  6: { seep: 72, beat: 1.14, ring: 0.7, push: 7, petals: 6 },
  7: { seep: 96, beat: 1.2, ring: 1, push: 12, petals: 11 },
  8: { seep: 180, beat: 1, ring: 0, push: 0, petals: 0 },
};
const SPRING = "linear(0, 0.5 9%, 1.05 20%, 1.16 27%, 1.08 37%, 0.96 50%, 0.985 63%, 1.01 76%, 1)";
const RED = { light: "#a43b2c", dark: "#e07a64" };
/** The site's name is large on the home page and small in the corner here, and goes from the one place to the other as one drawing. In the
 * film's time, s: how long the page's own takes to give way to that, or that to the page's own; and when it is in the corner. */
const GIVES = 0.14, LANDS = 1.5;
/** How large something is seen at the moment that a press has moved. */
const seen = (el: Element | null | undefined) => { const now = el ? getComputedStyle(el).transform : "none"; return now === "none" ? 1 : new DOMMatrixReadOnly(now).a; };
/** How long the tree takes to draw back for a conversation, or to move over; and to make room on a phone, where it is in the way, in s. */
const DRAWS = 1.7, RISES = 1.05;
/** How far awake the flowers are with nothing to do in a conversation, and while others fire. */
const DOZING = 0.52, ASLEEP = 0.1;
/** How far open those are that haven't fired. */
const BUD = 0.5;

export const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
/** What gives its place up to something else pales where it is (`out:fade={yields()}`). */
export const yields = () => ({ duration: still() ? 0 : 170 });
const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
const breath = () => pause(0);
const nextFrame = () => new Promise((done) => requestAnimationFrame(done));
const smooth = (from: number, to: number, v: number) => { const t = Math.max(0, Math.min(1, (v - from) / (to - from))); return t * t * (3 - 2 * t); };
const ease = (from: number, to: number, dt: number, takes: number) => { const next = from + (to - from) * (1 - Math.exp((-dt * 4) / takes)); return Math.abs(next - to) < 0.002 ? to : next; };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** A puff of air the pointer has pushed: where it is, how fast it goes (px a second), how hard and how old. */
interface Puff { x: number; y: number; vx: number; vy: number; hard: number; age: number }
type Camera = readonly [scale: number, x: number, y: number, /** How far down the screen the tree is seen. */ foot: number];
type Moon = readonly [x: number, y: number, r: number];

/** What the page hands over once it's mounted. */
interface Set_ {
  root: HTMLElement;
  /** The words the tree grows round, the name in the corner, and the controls. */
  words: HTMLElement;
  mark: HTMLElement;
  tools: HTMLElement;
  /** Where the tree stands while they talk. */
  corner: HTMLElement;
  lamp: () => HTMLElement | null;
}

/** A verse as it is played: petals that leave their flowers and land one after another, each with a character. */
interface Performance {
  flights: Flight[];
  /** For each character: when the flowers fire for it, and how hard each does (0 to 1). */
  fires: { at: number; act: Float32Array; lead: number }[];
  /** They only open, and aren't lit as they do: the verse goes by too quickly for that. */
  dark?: boolean;
  /** When the last thing in it is over. */
  ends: number;
  /** Where the sheet's corner is on the screen now. */
  where: () => readonly [x: number, y: number];
  /** Draw the page's part of it, `pen` seconds in. */
  draw: (pen: number) => void;
  done: () => void;
}

/** A word that the wind takes: where it is on the screen, how large a petal it makes and of which kind (under 0: the page's own red), and
 * how long until the wind is there, in s. */
export interface Swept { x: number; y: number; size: number; kind: number; wait: number }

class Director {
  private cursor = new Cursor();
  tree = $state.raw<Tree | null>(null);
  /** The passage is done and the page can be used. */
  resting = $state(false);
  /** The tree has drawn back, and the page is a conversation. */
  talking = $state(false);
  /** The window is being dragged: how much wider the page is than the one the tree was grown for. */
  across = $state(1);
  /** No WebGL here: the page has no tree, and characters soak in by themselves. */
  plain = $state(false);
  /** A verse is being written. */
  playing = $state(false);
  /** How hard it blows: the temperature that Daughter writes at. */
  wind = 0.85;

  private stage: Stage | null = null;
  private readying: Promise<void> | null = null;
  private set: Set_ | null = null;
  private page: Record<string, unknown> | null = null;
  private host: HTMLElement | null = null;
  private there = false;
  private turn = 0;

  private film = 0;
  private way: -1 | 0 | 1 = 0;
  /** The page came in on the wind, with no wash (its own address). */
  private blown = false;
  private far = 1;
  private origin: [number, number] = [0, 0];
  private time = 0;
  private last = 0;
  private running = 0;
  private night = 0;
  private rings: { born: number; reach: number; strength: number; width: number }[] = [];
  /** Until when petals are falling that a click shook loose. */
  private falling = 0;
  private hand = { x: 0, y: 0, at: 0, run: 0, let_: 0 };
  private puffs: Puff[] = [];
  /** How far the air has moved each flower's head (across, down, in gaps) and how hard its petals tremble; and how fast it goes. */
  private air = new Float32Array(PLACES * 3);
  private sway = new Float32Array(PLACES * 2);
  private move: { tree: Tree; from: Float32Array; to: Float32Array; wide: [number, number]; t: number; grow: number; planted: boolean } | null = null;
  private wood = growth(END);
  private stale = false;
  private settling = 0;
  private fitting = 0;
  private shown = new Float32Array(PLACES).fill(1);
  private lift = new Float32Array(PLACES);
  private wake = new Float32Array(PLACES).fill(1);
  private open = new Float32Array(PLACES).fill(1);
  /** In what order the flowers open as Daughter arrives: from the fork out (0 to 1). */
  private order = new Float32Array(PLACES);
  private raised = new Set<number>();
  /** The flowers that wrote for the character being read, and how much each did (0 to 1). */
  private meant: Map<number, number> | null = null;
  private phase = phaseOf(new Date());
  private entrances: Animation[] = [];
  /** Where the tree is seen from, and the way there: from where, to where, and how far along (0 to 1). */
  private camera: Camera = [1, 0, 0, 1e4];
  private pan: { from: Camera; to: Camera; t: number } | null = null;
  private sent = -99;
  private verse: (Performance & { pen: number; rate: number; led: number }) | null = null;

  // --- the clicks ---------------------------------------------------------------------------------------------------

  /** The `n`th click in a row on the site's name. (One made with a key has no place.) */
  knock(n: number, mark: HTMLElement, click: MouseEvent) {
    this.cursor.see(click);
    const beat = BEATS[n];
    if (!beat) return;
    const box = mark.getBoundingClientRect();
    if (n === 3) this.dip(mark, click.detail || click.type === "pointerup" ? click.clientX - box.left : box.width / 2, box.height / 2);
    this.ready();
    this.seep(mark, beat.seep * wide(box));
    if (still()) return;
    // (The heading that it is in: a word in a line can't be made larger. By less, the larger it is, and never past the window's edge.)
    if (beat.beat > 1) {
      const grows = Math.min((beat.beat - 1) / Math.sqrt(wide(box)), Math.max(0, (innerWidth - 12) / box.width - 1));
      (mark.closest("h1") ?? mark).animate({ transform: ["scale(1)", `scale(${1 + grows})`, `scale(${1 - grows * 0.12})`, "scale(1)"], offset: [0, 0.2, 0.6, 1], easing: ["cubic-bezier(.2,.7,.3,1)", "cubic-bezier(.4,0,.4,1)", "ease-out"] }, { duration: 520 + n * 30 });
    }
    if (beat.ring) this.ring(box, beat, n);
  }

  /** The clicks stopped: the red draws back out of the name, and the page that was made ready is put away. */
  lapse() {
    if (this.there || this.way) return;
    const mark = site.mark();
    if (mark) this.ebb(mark, 900);
    this.drop();
  }

  private dip(mark: HTMLElement, x: number, y: number) {
    try { CSS.registerProperty({ name: "--seep", syntax: "<length>", inherits: false, initialValue: "0px" }); } catch { /* registered already, or it can't be */ }
    const red = RED[theme.mode];
    Object.assign(mark.style, { backgroundImage: `radial-gradient(circle at ${x}px ${y}px, ${red} calc(var(--seep) - 16px), var(--ink) calc(var(--seep) + 4px))`, webkitBackgroundClip: "text", backgroundClip: "text", webkitTextFillColor: "transparent" });
  }
  private seep(mark: HTMLElement, to: number, takes = 620) {
    const from = getComputedStyle(mark).getPropertyValue("--seep") || "0px";
    mark.style.setProperty("--seep", `${to}px`);
    return mark.animate({ "--seep": [from, `${to}px`] } as PropertyIndexedKeyframes, { duration: takes, easing: "cubic-bezier(.2,.6,.3,1)" });
  }
  private ebb(mark: HTMLElement, takes: number) {
    this.seep(mark, 0, takes).finished.then(() => { if (mark.style.getPropertyValue("--seep") === "0px") for (const name of ["background-image", "-webkit-background-clip", "background-clip", "-webkit-text-fill-color", "--seep"]) mark.style.removeProperty(name); }).catch(() => {});
  }

  /** A beat's ring: drawn on the page as wet colour, and felt by the page, which it pushes outward as it passes. */
  private ring(box: DOMRect, { ring, push, petals }: (typeof BEATS)[number], n: number) {
    const x = box.left + box.width / 2, y = box.top + box.height / 2, reach = Math.hypot(innerWidth, innerHeight) * ring;
    if (this.stage) {
      this.stage.origin = [x, y];
      this.rings.push({ born: this.time, reach, strength: 0.3 + (n - 4) * 0.22, width: 16 + (n - 4) * 9 });
      this.stage.shake(box, petals, 90 + n * 22, this.time);
      this.falling = this.time + 3.3;
      this.run();
    }
    pushed(site.blocks(), x, y, reach, push, (near) => near / 1900);
  }

  // --- the presses that lead home -----------------------------------------------------------------------------------

  private water: Water | null = null;
  /** The last press has been made: the way out is through the water; and it is on, or is being turned round. */
  private parting = false;
  private wet = false;
  private pool() {
    if (this.water) return this.water;
    const water = (this.water = new Water()), find = (from: ParentNode | undefined, what: string) => from?.querySelector<HTMLElement>(what);
    water.dark = () => this.night;
    water.moon = () => [this.moonAt[0], this.moonAt[1]];
    water.spare = () => find(this.set?.root, ".more-presses")?.getBoundingClientRect() ?? null;
    // (The name that is pressed stays as it is while the page round it clears.)
    water.lies = (over) => { if (this.wet || this.way) return; if (over) this.carry(LANDS); else if (this.name) this.carried(); };
    water.parts = () => [find(this.set?.root, ".exchange:last-child .sheet") ?? find(this.set?.root, ".words"), find(this.set?.root, ".composer")].filter((part) => part) as HTMLElement[];
    return water;
  }
  /** One of the presses in a row on the site's name here that show: a stone let fall into the page (water.ts), the `n`th; and whether it is the last. */
  splash(n: number, last: boolean) {
    const { set, stage, tree } = this;
    if (!set) return;
    this.ready();
    this.parting = last;
    if (still()) return;
    const box = set.mark.getBoundingClientRect(), [x, y] = [box.left + box.width / 2, box.top + box.height / 2], water = this.pool(), far = Math.hypot(innerWidth - x, innerHeight - y);
    water.drop(n, [x, y]);
    set.mark.animate({ transform: ["scale(1)", "scale(0.94)", `scale(${1.01 + n * 0.015})`, "scale(1)"], offset: [0, 0.16, 0.5, 1], easing: ["ease-out", "cubic-bezier(.3,0,.4,1)", "ease-out"] }, { duration: 520 + n * 50 });
    if (!tree || !stage) return;
    const { camera: [scale, ox, oy] } = this, random = seeded(Math.round(this.time * 1000)), fast = (1300 + n * 340) / scale;
    for (const turn of [0.03, 0.16, 0.36]) this.puffs.push({ x: (x - ox) / scale, y: (y - oy) / scale, vx: Math.cos(turn) * fast, vy: Math.sin(turn) * fast, hard: 0.3 + n * 0.13, age: 0 });
    for (let k = 0; k < [2, 5, 9, 15, 26][n - 1]; k += 1) {
      const { f, x: px, y: py } = tree.seats[Math.floor(random() * tree.seats.length)], sx = px * this.across * scale + ox, sy = py * scale + oy, d = Math.max(1, Math.hypot(sx - x, sy - y));
      if (sx > -20 && sx < innerWidth + 20) stage.loose(sx, sy, ((sx - x) / d) * (60 + random() * 36 * n), ((sy - y) / d) * 90 + 20 + random() * 24 * n, Math.max(12, tree.gap * scale * 0.34) * (0.8 + 0.4 * random()), neurons[f].kind, this.time + (d / far) * 1.3 + random() * 0.15);
    }
    this.run();
  }
  /** Make ready what it is drawn with, while nothing else goes on; */
  brim() { if (!still()) this.pool().prepare(); }
  /** and at the presses that show nothing yet, the site's page and the water over it. */
  hush() {
    this.ready();
    if (still()) return;
    void site.lay().then(() => {
      if (!this.set || !this.resting) return;
      const box = this.set.mark.getBoundingClientRect();
      this.pool().wake([box.left + box.width / 2, box.top + box.height / 2]);
    }).catch(() => {});
  }
  /** No more came, and the page is still again. */
  calm() { this.parting = false; this.water?.calm(); }

  // --- getting ready ------------------------------------------------------------------------------------------------

  /** The page has mounted (or gone, with null). */
  hold(set: Set_ | null) { this.set = set; }

  /** The second click, or a hand on the page's name: do all that can be done ahead, a little at a time, so that the passage
   * has nothing to wait for. */
  ready() {
    void (async () => {
      const { there } = this;
      if (there) { if (!this.resting) return; await site.lay(); } else { void daughter.open().catch(() => {}); await this.raise(6); }
      await breath();
      if (this.there !== there || this.way || still() || !this.stage || !this.tree || scrollY > 200) return;
      this.sow(false);
    })().catch(() => {});
  }

  private prepare() {
    return (this.readying ??= (async () => {
      this.night = theme.mode === "dark" ? 1 : 0;
      this.cursor.watch();
      const face = lettered(), sheet = paint();
      await breath();
      // (On a line that has stalled, the page opens in the device's own face.)
      await Promise.race([face, pause(4000)]);
      const glyphs = write(glossed, GLYPHS);
      await breath();
      try {
        const stage = (this.stage = new Stage(sheet, glyphs));
        while (!stage.ready()) await pause(16);
        this.plain = false;
      } catch (error) {
        console.warn("Daughter's tree can't be drawn here:", error);
        this.stage = null;
        this.plain = true;
        return;
      }
      const { canvas } = this.stage;
      canvas.setAttribute("aria-hidden", "true");
      canvas.className = "daughter-stage";
      canvas.addEventListener("webglcontextlost", () => this.lose());
      this.size();
      document.body.append(canvas);
      addEventListener("resize", () => { if (!this.tree) this.size(); });
      const denser = () => matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener("change", () => { this.size(); this.run(); denser(); }, { once: true });
      denser();
      new MutationObserver(() => this.run()).observe(document.documentElement, { attributeFilter: ["data-theme"] });
      matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => this.run());
      document.addEventListener("visibilitychange", () => { if (!document.hidden) this.run(); });
    })());
  }

  /** The graphics are gone: go on without them, from wherever this was. */
  private lose() {
    this.bows?.canvas.remove();
    this.bows = null;
    this.stage?.canvas.remove();
    this.stage = this.readying = this.move = null;
    this.plain = true;
    this.finish();
    if (this.way) this.settle();
  }

  private size() {
    const wide = document.documentElement.clientWidth, high = Math.max(document.documentElement.clientHeight, this.set?.root.clientHeight ?? 0);
    this.stage?.resize(wide, high);
    this.bows?.resize(wide, high);
  }

  /** Put the page in, unseen, and grow its tree, for no more than `slice` ms at a stretch. */
  private raising: Promise<void> | null = null;
  private round = 0;
  private raise(slice: number) {
    return (this.raising ??= (async () => {
      const round = ++this.round;
      await this.prepare();
      // (Given up meanwhile: there is no page to put in.)
      if (round !== this.round) return;
      await nextFrame();
      if (!this.page) {
        this.resting = false;
        this.host = document.createElement("div");
        document.body.append(this.host);
        this.page = mount(Daughter, { target: this.host });
      }
      await tick();
      await Promise.race([document.fonts.ready, pause(1000)]);
      await breath();
      if (round !== this.round) return;
      const grown = await this.grown(slice);
      if (!grown || round !== this.round) return;
      this.take(grown);
      await breath();
      if (round !== this.round || !this.stage) return;
      this.stage.plant(grown);
      await breath();
      if (!this.way && !this.resting) this.stage?.warm();
    })().catch((error) => { this.raising = null; throw error; }));
  }
  /** Take the page's things away with it. */
  private drop() {
    this.finish();
    const { page, host } = this;
    this.page = this.host = null;
    if (page) void unmount(page);
    host?.remove();
    this.tree = this.move = this.meant = null;
    this.stale = this.talking = false;
    this.camera = [1, 0, 0, 1e4];
    this.pan = this.rises = null;
    this.wood = growth(END);
    this.stretch(1);
    clearTimeout(this.settling);
    this.raising = null;
    this.round += 1;
    this.puffs = [];
    for (const list of [this.air, this.sway, this.lift]) list.fill(0);
    for (const list of [this.shown, this.wake]) list.fill(1);
    this.raised.clear();
    this.sown = "";
    if (!this.rings.length && this.time > this.falling) this.stage?.clear();
  }

  private take(tree: Tree) {
    this.stretch(1);
    this.tree = tree;
    const order = [...tree.seats].sort((a, b) => a.reach - b.reach);
    order.forEach(({ f }, i) => { this.order[f] = (i + 0.5) / order.length; });
    this.size();
    this.look(true);
  }
  private async grown(slice: number) {
    const { set } = this;
    if (!set) return null;
    const { clientWidth: width, clientHeight: height } = set.root, over = !lying(), within = (of: HTMLElement) => { const { left, top, right, bottom } = of.getBoundingClientRect(); return { left, top, right, bottom }; }, words = within(set.words);
    // (Where there is room for it, with some paper between its lowest flowers and the page's name.)
    if (over) words.top -= upright() ? Math.min(28, height * 0.022) : Math.min(44, height * 0.045);
    const grown = await grow(slice, growing(width, height, words, within(set.tools), over));
    return this.set === set ? grown : null;
  }
  /** Where the tree belongs: as it was grown; or, while they talk and over the loom, as a bough across the top, its lowest flowers at
   * the foot of the room the page keeps for it; or, over what is opened on a phone, all of it, where there is room for that. */
  private get post(): Camera {
    const all = document.documentElement.clientHeight + 60;
    if (!(this.talking || this.aside) || !this.tree || !this.set) return [1, 0, 0, all];
    const { box, gap } = this.tree, { clientWidth: width } = this.set.root, to = this.set.corner.getBoundingClientRect(), wide = box.right - box.left, high = box.bottom - box.top;
    if (this.loomed || !upright() || !this.aside || to.height < high * 0.85) {
      // (Its flowers are as large there as they are where there is room, and it comes in from the right.)
      const scale = Math.max(0.8, Math.min(1.4, (width * 1.06) / wide), Math.min(1.7, 46 / gap) * (upright() ? 0 : 1)), foot = this.loomed === "high" ? 62 : to.bottom, over = wide * this.across * scale - width * 1.06;
      return [scale, ...this.brought(width / 2 - ((box.left + box.right) / 2) * this.across * scale - over / 2, foot - box.bottom * scale, scale, to), all];
    }
    const scale = Math.min(1, to.width / wide, this.aside ? 1 : to.height / high), spare = to.height - high * scale;
    return [scale, ...this.brought(to.right - box.right * this.across * scale, to.top + spare * (spare < 0 ? 1 : 0.4) - box.top * scale, scale, to), this.aside ? to.bottom + 26 : all];
  }
  /** Moved as far as it must be for the flower in the visitor's hand to be seen in the room there is, and a ribbon under it. Beside a
   * page of words it only goes along: its lowest flowers stay above them, and a ribbon from out of sight is long enough to be seen. */
  private brought(x: number, y: number, scale: number, { top, bottom, height }: DOMRect): [x: number, y: number] {
    const own = this.aside && !this.loomed && bottom > top && bottom > 60 && this.asked !== null ? this.home(this.asked) : null;
    if (!own) return [x, y];
    const across = own.x * this.across * scale, down = own.y * scale, edge = 30, wide = document.documentElement.clientWidth;
    const seen = down + y > top + 24 && down + y < bottom - Math.min(66, height * 0.36);
    return [x + Math.max(0, edge - across - x) - Math.max(0, across + x - wide + edge), seen || !upright() ? y : Math.min(top + height * 0.4 - down, top - this.tree!.box.top * scale)];
  }
  /** Where a neuron has its place on the tree as that was grown: its blossom, or for one of attention, a leaf. */
  private home(n: number) { const { seats, leaves } = this.tree!; return n < BLOSSOMS ? seats.find(({ f }) => f === n) ?? null : leaves[(n * 7) % leaves.length] ?? null; }
  private asked: number | null = null;
  /** Bring the flower that is in the visitor's hand into view. */
  bring(n: number | null) { if (n === this.asked) return; this.asked = n; this.look(); }
  /** Go there: at once, or on a slow pan. */
  look(now = false) {
    const to = this.post, { camera } = this;
    this.keeps = this.written;
    const moon = this.hangs(to), at = this.rises?.to ?? this.moonAt;
    if (now || still() || this.plain || !this.resting) { this.camera = to; this.moonAt = moon; this.pan = this.rises = null; this.run(); return; }
    if (moon.some((one, i) => Math.abs(one - at[i]) > 0.5)) this.rises = { from: this.moonAt, to: moon, t: 0 };
    if ((this.pan?.to ?? camera).every((one, i) => Math.abs(one - to[i]) < 0.002 * (i ? 400 : 1))) return;
    this.pan = { from: camera, to, t: 0 };
    this.run();
  }
  /** Where what is written begins, for no petal to drift behind it: beside the tree, or under it. */
  private keep: [right: number, top: number] = [0, 1e4];
  private keeps: [right: number, top: number] = [0, 1e4];
  private get written(): [right: number, top: number] {
    if (!this.set) return this.keeps;
    const { words, corner, root } = this.set, { clientWidth: width } = root;
    if (this.loomed) return [width + 90, (this.loomed === "high" ? 62 : corner.getBoundingClientRect().bottom) + 40];
    if (this.talking || this.aside) return [width + 90, corner.getBoundingClientRect().bottom + 22];
    return lying() ? [words.getBoundingClientRect().right, 0] : [width + 90, words.getBoundingClientRect().top - 2];
  }
  private glide(dt: number) {
    const by = 1 - Math.exp(-dt * 4), on = dt / (this.aside && !this.loomed || upright() ? RISES : DRAWS), eased = (t: number) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
    this.keep = [mix(this.keep[0], this.keeps[0], by), mix(this.keep[1], this.keeps[1], by)];
    const { pan, tree, rises } = this;
    if (rises) {
      rises.t = Math.min(1, rises.t + on);
      const { from, to } = rises, t = eased(rises.t);
      this.moonAt = [mix(from[0], to[0], t), mix(from[1], to[1], t), mix(from[2], to[2], t)];
      if (rises.t === 1) this.rises = null;
    }
    if (!pan || !tree) return;
    pan.t = Math.min(1, pan.t + on);
    const { from, to } = pan, t = eased(pan.t), scale = from[0] * (to[0] / from[0]) ** t, { right, top } = tree.box;
    // The corner the bough comes in at moves in a line, while the tree shrinks evenly to the eye.
    const px = mix(right * from[0] + from[1], right * to[0] + to[1], t), py = mix(top * from[0] + from[2], top * to[0] + to[2], t);
    this.camera = [scale, px - right * scale, py - top * scale, mix(from[3], to[3], t)];
    if (pan.t === 1) { this.camera = to; this.pan = null; }
  }

  /** How far down the bough comes over a conversation and the loom. */
  get eave() { return this.set ? this.set.corner.offsetTop + this.set.corner.offsetHeight : 0; }
  /** Draw the tree back for a conversation, or to make room for what is beside it; or bring it forward again. */
  converse(on: boolean, aside: boolean) {
    this.talking = on;
    this.aside = aside;
    this.look();
  }
  private aside = false;
  private loomed: boolean | "high" = false;
  /** Bring the bough over the loom; or draw it up nearly out of sight, for all of that to be seen. */
  weave(on: boolean | "high") { this.loomed = on; this.look(); }

  private stretch(across: number) {
    this.across = across;
    if (this.stage) this.stage.across = across;
  }
  /** The window is changing size. The tree stretches with it, and grows again to fit once it has stopped. */
  resized() {
    if (!this.set) return;
    if (!this.tree) { this.stale = true; return; }
    // Made ready and not on yet: put away, to be made again at the new size.
    if (this.waiting) { this.drop(); this.size(); return; }
    this.stale = true;
    this.size();
    this.stretch(document.documentElement.clientWidth / this.tree.width);
    if (this.resting) this.look(true);
    this.run();
    clearTimeout(this.settling);
    this.settling = window.setTimeout(() => void this.refit(), 140);
  }
  /** Move to the tree the page's new size asks for: the wood draws in, the flowers glide to their new places, and the
   * branches grow back out to them. */
  private async refit() {
    if (!this.set || !this.resting) return;
    const turn = ++this.fitting, grown = await this.grown(8);
    if (!grown || turn !== this.fitting || !this.resting) return;
    this.stale = false;
    const { stage } = this;
    if (!stage || still()) { this.take(grown); if (stage) this.replant(grown); return; }
    const wide = document.documentElement.clientWidth;
    this.move = { tree: grown, from: stage.places(), to: stage.places(grown), wide: [wide, grown.width], t: 0, grow: this.wood, planted: false };
    this.run();
  }
  private replant(tree: Tree, stay = false) {
    this.stage!.plant(tree, stay);
    this.sown = "";
    this.cast([]);
    this.tell(true);
    this.run();
  }
  /** A tree of its own, hung over the top of a picture and down to `foot`: the flowers in full colour that had a part in what is written
   * under it, each as much as it had, and the rest asleep; and some petals that have fallen from it. */
  async print(width: number, height: number, sharp: number, foot: number, awake: ArrayLike<number>, fallen: readonly Fallen[], night: boolean): Promise<ImageData | null> {
    const line = { left: 0, right: width }, tree = await (this.framed ??= grow(8, growing(width, foot, { ...line, top: foot, bottom: foot }, { ...line, top: 0, bottom: 6 }, true)));
    while (this.move || this.way) await pause(80);
    if (!this.stage || this.plain || !this.tree) return null;
    const { moon } = tree, wake = new Float32Array(BLOSSOMS + 1), near = 1.1, [x, y] = [width * (1 - near) + 4, -foot * (near - 1) + 2];
    // (Of a long one nearly all had some part: then it is those that had most.)
    const most = Math.max(0.42, Array.from(awake).sort((a, b) => b - a)[Math.floor(awake.length * 0.22)]);
    for (const { f, reach } of tree.seats) { const base = 0.3 * (1 - MIST[1] * smooth(MIST[0], 1, reach)); wake[f] = base + (1 - base) * smooth(most * 0.25, most, awake[f]); }
    // (Come near enough for it to go off the paper at the top and the side it grows from.)
    const picture = this.stage.print(tree, width, height, sharp, { ...this.scene(), film: END, time: 21, front: -1, moon: -1, grow: growth(END), rings: [], night: night ? 1 : 0, calm: 0, camera: [near, x, y, 1e6], wind: [0.35, -99], pen: -1, moonAt: [moon.x * near + x, moon.y * near + y, moon.r * near] }, wake, fallen);
    this.replant(this.tree);
    return picture;
  }
  private framed: Promise<Tree> | null = null;
  private step(dt: number) {
    const { move, stage } = this;
    if (!move || !stage) return;
    const DRAWN = 0.28, OUT = 0.95;
    move.t += dt;
    if (!move.planted && move.t >= DRAWN) {
      move.planted = true;
      const across = document.documentElement.clientWidth / move.tree.width, { stale } = this;
      flushSync(() => { this.take(move.tree); this.stretch(across); });
      this.replant(move.tree, true);
      this.stale = stale;
    }
    this.wood = move.planted ? growth(1 + 1.75 * Math.min(1, (move.t - DRAWN) / OUT)) : move.grow * (1 - smooth(0, DRAWN, move.t)) ** 1.4;
    const width = document.documentElement.clientWidth, t = Math.min(1, move.t / 1);
    stage.between(move.from, move.to, t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2, [width / move.wide[0], width / move.wide[1]]);
    this.tell(true);
    if (move.t < DRAWN + OUT) return;
    this.move = null;
    this.wood = growth(END);
  }

  /** Cast the petals from the site's page as it stands, unless they have been already; or on the wind (`blown`). */
  private sown = "";
  private sow(blown: boolean) {
    const now = `${innerWidth} ${innerHeight} ${theme.mode} ${blown || site.size()} ${scrollY}`;
    if (now === this.sown) return;
    this.sown = now;
    this.cast(blown ? [] : specks());
  }

  private cast(motes: Mote[]) {
    if (!this.stage || !this.set) return;
    // (From the site's name, wherever the page that is on screen has it.)
    const box = ((motes.length && site.mark()) || this.set.mark).getBoundingClientRect();
    this.origin = [box.left + box.width / 2, box.top + box.height / 2];
    this.far = Math.max(...[[0, 0], [1, 0], [0, 1], [1, 1]].map(([x, y]) => Math.hypot(x * this.stage!.width - this.origin[0], y * innerHeight - this.origin[1])));
    const random = seeded(5), { width } = this.stage;
    const from = motes.length ? motes : Array.from({ length: 200 }, (): Mote => ({ x: -40 - random() * width * 0.25, y: innerHeight * (0.1 + random() * 0.9), size: 10, tone: [0.86, 0.56, 0.48] }));
    this.stage.cast(from, this.origin, this.far, motes.length ? SPARE : SPARE / 2, !motes.length);
  }

  // --- there and back -----------------------------------------------------------------------------------------------

  /** To the page or from it: with the passage, or for an address opened directly. */
  cross(there: boolean, how: "film" | "address") {
    if (this.there === there) return;
    this.there = there;
    const turn = ++this.turn;
    if (this.wet) { this.water!.turn(!there); return; }
    // Under way already: turn it round where it is.
    if (this.way) { this.way = there ? 1 : -1; this.resting = false; if (!there) site.show(); this.run(); return; }
    // On its way back, but still whole.
    if (there && this.film === END) return this.settle();
    void (there ? this.arrive(how, turn) : this.leave(turn));
  }

  private async arrive(how: "film" | "address", turn: number) {
    const film = how === "film";
    void daughter.open().catch(() => {});
    await this.raise(film ? 8 : 14);
    if (turn !== this.turn) return;
    if (film && scrollY) await glide();
    if (turn !== this.turn) return;
    if (!this.stage || still()) return this.settle();
    this.blown = !film;
    this.sow(this.blown);
    this.enter();
    this.film = this.blown ? 0.72 : 0;
    this.begin(1);
  }

  private async leave(turn: number) {
    // Turned back before anything had begun.
    if (!this.resting) return this.away();
    this.finish();
    this.resting = false;
    const { set, parting } = this, film = this.stage && !still();
    this.parting = false;
    if (set && film && !parting) set.mark.animate({ transform: ["scale(1)", "scale(1.12)", "scale(1)"] }, { duration: 460, easing: "ease-out" });
    // (On a line that has gone meanwhile, the address is asked for as any other would be.)
    try { await site.lay(); } catch { location.reload(); return; }
    if (turn !== this.turn) { if (this.there) this.settle(); return; }
    if (parting && !still() && this.water?.able) { this.wade(); return; }
    this.water?.drain();
    if (!film) return this.away();
    this.blown = false;
    site.show();
    this.redden();
    this.sow(false);
    this.enter();
    this.film = END;
    this.begin(-1);
  }

  /** Out through the water, which clears from the name until the site's page is all there is; or back again, if it is turned round. */
  private wade() {
    const { stage, water } = this;
    if (stage) this.sow(false);
    this.redden();
    this.wet = true;
    site.still(true);
    document.documentElement.toggleAttribute("data-leaving", true);
    // The leaf goes and the pointer comes home on the same wind as ever.
    water!.open((along) => { this.carry(LANDS * (1 - along)); if (stage) this.cursor.drift(1.9 * (1 - smooth(0.04, 0.96, along) ** 0.9), stage.spine); }, (clear) => { this.wet = false; document.documentElement.toggleAttribute("data-leaving", false); if (clear) this.away(); else this.settle(); });
    this.run();
  }

  /** The site's name, as red as the page's, where the wash will leave it. */
  private redden() {
    const mark = site.mark();
    if (!mark) return;
    const box = mark.getBoundingClientRect();
    this.dip(mark, box.width / 2, box.height / 2);
    mark.style.setProperty("--seep", `${260 * wide(box)}px`);
  }

  private name: Name | null = null;
  /** The name on its way, `at` s after it set out from the home page. It is drawn over the one page's own, which is put away under it, and
   * where it arrives the other's comes over it: there is always one, and never less than all of its letters. */
  private carry(at: number) {
    const own = site.mark(), mark = this.set?.mark;
    if (!own || !mark) return;
    const from = placeOf(own, seen(own.closest("h1")) * seen(site.root())), to = placeOf(mark, seen(mark));
    if (!from || !to) return;
    const { el } = (this.name ??= new Name()), u = soft((at - GIVES) / (LANDS - GIVES));
    this.name.stand(between(from, to, u));
    Object.assign(el.style, { opacity: `${Math.max(0, Math.min(1, at / GIVES))}`, visibility: at < LANDS + GIVES ? "" : "hidden", fill: `color-mix(in oklab, ${getComputedStyle(mark).color} ${u * 100}%, ${RED[theme.mode]})` });
    own.style.visibility = at < GIVES ? "" : "hidden";
    // (Its corner is the home page's menu's there, which makes room for it.)
    const header = site.header();
    if (header) header.style.opacity = `${1 - smooth(0.1, 0.5, at)}`;
    mark.style.opacity = `${Math.max(0, Math.min(1, (at - LANDS) / GIVES))}`;
  }
  /** It has arrived, and each page has its own. */
  private carried() {
    this.name?.gone();
    this.name = null;
    site.mark()?.style.removeProperty("visibility");
    site.header()?.style.removeProperty("opacity");
    this.set?.mark.style.removeProperty("opacity");
  }

  /** Whether the page is only made ready, and the site is on. */
  get waiting() { return !this.there && !this.way && !this.wet; }

  private begin(way: 1 | -1) {
    this.way = way;
    site.still(true);
    this.clip();
    this.run();
  }

  /** The page's parts come in as the wash reaches them, each held at the film's own time. (Moved by `transform`: some are set
   * on their mark by `translate`, and would jump to it once the page is at rest.) */
  private enter() {
    this.entrances.forEach((one) => one.cancel());
    this.entrances = [];
    for (const part of this.set?.root.querySelectorAll<HTMLElement>("[data-in]") ?? []) {
      const box = part.getBoundingClientRect(), d = Math.hypot(box.left + Math.min(box.width, 240) / 2 - this.origin[0], box.top + box.height / 2 - this.origin[1]);
      // (Where the name was large there is nothing until it has left.)
      const from = (this.blown ? 0.85 + (d / this.far) * 0.9 : Math.max(arrival(d, this.far) + 0.12, 0.66 + (d / this.far) * 0.3)) + Number(part.dataset.in || 0);
      const one = part.animate({ opacity: [0, 1], filter: ["blur(7px)", "blur(0px)"], transform: ["translateY(8px)", "none"] }, { duration: 900, delay: Math.min(from, END - 1) * 1000, fill: "both", easing: "cubic-bezier(.2,.5,.3,1)" });
      one.pause();
      this.entrances.push(one);
    }
  }

  /** Cut the page to the wash's edge, and time its parts. */
  private clip() {
    const { set } = this;
    if (!set) return;
    const out = front(this.film, this.far), clear = Math.max(0, out - Math.min(out * 0.3, 74) * 1.13), whole = clear >= this.far;
    if (this.way > 0 && (whole || this.blown)) site.hide();
    // (Cut, the page lies under the tree as one; whole, what is written on it stands over that, and it is so before the tree grows.)
    set.root.style.clipPath = this.blown || whole ? "none" : `circle(${clear}px at ${this.origin[0]}px ${this.origin[1]}px)`;
    document.documentElement.toggleAttribute("data-daughter", this.blown || this.film >= COVERED);
    for (const one of this.entrances) one.currentTime = this.film * 1000;
    if (!this.blown) this.carry(this.film);
    if (this.blown) this.cursor.is("leaf"); else this.cursor.drift(this.film, this.stage!.spine);
  }

  /** The page alone, at rest. */
  private settle() {
    this.film = END;
    this.way = 0;
    if (!this.there) return this.away();
    this.entrances.forEach((one) => one.cancel());
    this.entrances = [];
    if (this.set) this.set.root.style.clipPath = "none";
    this.carried();
    document.documentElement.setAttribute("data-daughter", "");
    site.hide();
    this.cursor.is("leaf");
    if (this.stage && still()) this.sow(true);
    if (this.stale) this.settling = window.setTimeout(() => void this.refit(), 60);
    flushSync(() => { this.resting = true; });
    this.phase = phaseOf(new Date());
    this.run();
  }

  /** The site alone. */
  private away() {
    this.way = 0;
    this.film = 0;
    this.entrances.forEach((one) => one.cancel());
    this.entrances = [];
    document.documentElement.removeAttribute("data-daughter");
    this.cursor.is(null);
    this.resting = false;
    site.show();
    this.carried();
    this.drop();
    this.size();
    this.stage?.clear();
    site.still(false);
    const mark = site.mark();
    if (mark?.style.backgroundImage) this.ebb(mark, 1600);
  }

  /** The pointer takes the colour of a kind of neuron. */
  colour(kind: number) { this.cursor.colour(KINDS[kind].pigment); }

  // --- a verse ------------------------------------------------------------------------------------------------------

  /** A line goes up into the tree: the wind takes it through the branches, and shakes some petals loose. */
  gust() {
    this.sent = this.time;
    const { tree, stage } = this;
    if (tree && stage && !still()) {
      // (They come from the flowers that the line has woken, where it has.)
      const [scale, x, y] = this.camera, random = seeded(Math.round(this.time * 1000)), { heard } = this, woken = heard && this.time - heard.at < 9 ? tree.seats.filter(({ f }) => heard.act[f] >= FIRED) : [], from = woken.length > 4 ? woken : tree.seats;
      for (let k = 0; k < 16; k += 1) {
        const { f, x: px, y: py } = from[Math.floor(random() * from.length)];
        stage.loose(px * this.across * scale + x, py * scale + y, -90 - random() * 190, -30 + random() * 40, Math.max(12, tree.gap * scale * 0.34) * (0.8 + 0.4 * random()), neurons[f].kind, this.time + 0.18 + (1 - px / tree.width) * 0.7 + random() * 0.3);
      }
    }
    this.run();
  }
  /** Petals come away from what is written there, and drift down with it. */
  shed(words: readonly Swept[]) {
    if (!this.stage || still()) return;
    this.sent = this.time;
    for (const { x, y, size, kind, wait } of words.slice(0, 120)) this.stage.loose(x, y, -50 - Math.random() * 130, -22 + Math.random() * 40, size, kind, this.time + wait);
    this.run();
  }
  /** Play a verse: its petals go, its flowers fire, and the page draws its own part in step. */
  perform(verse: Performance) {
    this.finish();
    this.verse = { ...verse, pen: 0, rate: 1, led: -1 };
    this.sprouts = this.levels?.slice() ?? null;
    this.playing = true;
    this.stage?.send(verse.flights);
    this.run();
  }
  /** Get through what is left of it quickly. */
  hurry() { if (this.verse) this.verse.rate = 6; }
  /** Have done with it at once. */
  finish() {
    const { verse } = this;
    if (!verse) return;
    this.verse = null;
    this.playing = false;
    this.settleFlowers(verse);
    verse.draw(verse.ends);
    verse.done();
  }
  /** What has opened stays open. */
  private settleFlowers({ fires }: Performance) {
    if (!this.sprouts) return;
    for (const { act } of fires) act.forEach((much, n) => { if (much > this.sprouts![n]) this.sprouts![n] = much; });
    this.levels = this.sprouts;
    this.sprouts = null;
  }
  private recite(dt: number) {
    const { verse } = this;
    if (!verse) return;
    verse.pen = Math.min(verse.ends, verse.pen + dt * verse.rate);
    while (verse.led + 1 < verse.fires.length && verse.fires[verse.led + 1].at <= verse.pen) { verse.led += 1; verse.fires[verse.led].act.forEach((much, n) => { if (this.sprouts && much > this.sprouts[n]) this.sprouts[n] = much; }); }
    verse.draw(verse.pen);
    if (verse.pen < verse.ends) return;
    this.verse = null;
    this.playing = false;
    this.settleFlowers(verse);
    verse.done();
  }

  // --- the page's own life ------------------------------------------------------------------------------------------

  /** Light the flowers that wrote for a character, each as much as it did, and let the rest fade; or, with null, none. */
  mean(credits: Map<number, number> | null) { this.meant = credits; this.run(); }
  /** Open each flower as far as its neuron fired, 0 to 1; or, with null, all of them. */
  waken(levels: Float32Array | null) { this.levels = levels; this.run(); }
  private levels: Float32Array | null = null;
  /** The flowers open as a verse is written, and stay so: as far as each has fired by now. */
  private sprouts: Float32Array | null = null;
  /** What is being written to it is taken in as it comes: each flower stirs as hard as its neuron fires for that. */
  hear(act: Float32Array) { if (still() || this.verse) return; this.heard = { act, at: this.time }; this.run(); }
  private heard: { act: Float32Array; at: number } | null = null;
  /** Lift the flowers that are pointed at. */
  raiseUp(which: Iterable<number>) { this.raised = new Set(which); this.run(); }

  /** Where a flower is on the screen now, and how large. */
  seat(f: number): [x: number, y: number, r: number] | null {
    const { tree, stage } = this, [scale, x, y] = this.camera, own = tree?.seats.find((seat) => seat.f === f);
    if (!own || !stage) return null;
    const [ax, ay] = stage.at(f);
    return [ax * scale + x, ay * scale + y, own.r * scale];
  }
  /** The flower under a point of the screen, if there is one. */
  under(x: number, y: number, slack = 0.72): Seat | null {
    const [scale, dx, dy, foot] = this.camera;
    if (!this.tree || this.move || this.plain || y > foot - 14) return null;
    return nearest(this.tree, (x - dx) / scale / this.across, (y - dy) / scale, slack);
  }
  /** The moon: where it stands and how large; and where it is on its way to. */
  private moonAt: Moon = [0, -99, 1];
  private rises: { from: Moon; to: Moon; t: number } | null = null;
  /** Where it belongs when the tree is seen so: in the gap that leaves it; beside what is written, low under the bough; or, where there is no
   * room for it, off the page by its right edge. (It is far off, so it grows less than the tree does, and it never goes behind the page's
   * controls.) */
  private hangs([scale, x, y]: Camera): Moon {
    const { tree, across, set } = this;
    if (!tree || !set) return this.moonAt;
    const { moon } = tree, r = moon.r * scale ** 0.8, over = moon.x * across * scale + x, down = moon.y * scale + y, high = 74 + r, { clientWidth: width } = set.root;
    if (!this.talking && !this.aside) return [over, down, r];
    if (!this.loomed && !compact()) { if (!this.aside) { const edge = (width + pair(width, 40).own) / 2, wide = Math.max(32, Math.min(58, width * 0.038)); return [edge + (width - edge) * 0.56, this.eave + wide * 0.5, wide]; } }
    else if (!this.loomed && this.aside) { const foot = set.corner.getBoundingClientRect().bottom; if (foot > high + r) return [over, Math.max(high, down), r]; }
    return [width + r * 2.6, Math.max(this.moonAt[1], high), r];
  }
  /** The moon, if a point of the screen is on it. */
  onMoon(x: number, y: number) { const at = this.moonAt; return theme.mode === "dark" && this.tree && !this.plain && !this.loomed && y > 60 && Math.hypot(x - at[0], y - at[1]) < at[2] ? at : null; }

  /** The flowers that are tied, each with how far open (1) or shut (-1). */
  tie(tied: ReadonlyMap<number, number>) { this.tied = tied; this.run(); }
  private tied: ReadonlyMap<number, number> = new Map();
  private bows: Bows | null = null;
  /** Where the ribbons are to hang, from the foot of a blossom or the stalk of a leaf, and how long they are: none hangs down over what
   * is written, and those that are tied higher up than can be seen come down as far as that. */
  private *knots(): Generator<Bow> {
    const { tree, across, camera: [scale, x, y, foot] } = this, shown = (at: number) => 1 - smooth(foot - 36, foot, at);
    const long = (at: number, r: number) => { const room = Math.max(26, this.keep[1] - 12 - at); return mix(room, Math.min(Math.max(30, Math.min(104, r * 5)), room), smooth(24, 84, at)); };
    if (!tree || this.move || this.way) return;
    for (const n of this.tied.keys()) {
      const seat = this.seat(n);
      if (seat) { const down = seat[1] + seat[2] * 0.62; yield { n, x: seat[0], y: down, r: seat[2], long: long(down, seat[2]), shown: shown(seat[1]) }; continue; }
      const leaf = n >= BLOSSOMS ? this.home(n) : null, at = leaf && leaf.y * scale + y, r = tree.gap * 0.42 * scale;
      if (leaf && at !== null) yield { n, x: leaf.x * across * scale + x, y: at, r, long: long(at, r), shown: shown(at) };
    }
  }

  private tell(now = false, dt = 0) {
    const { tree, verse } = this;
    if (!tree) return;
    const { talking, meant } = this, levels = verse && this.sprouts ? this.sprouts : this.levels, fire = verse && verse.led >= 0 ? verse.fires[verse.led] : null, since = fire ? verse!.pen - fire.at : 9;
    const { heard } = this, stirs = heard && !verse ? smooth(0, 0.14, this.time - heard.at) * (1 - smooth(0.4, 1.5, this.time - heard.at)) : 0;
    let moved = now;
    for (const { f, reach } of tree.seats) {
      const hears = stirs && stirs * smooth(FIRED * 0.6, 0.7, heard!.act[f]);
      // Asleep while they talk, but for those that fire and, less, those that have; and fainter toward the tips.
      const out = levels ? (levels[f] < FIRED ? 0 : 0.7 + 0.3 * smooth(FIRED, 0.7, levels[f])) : verse ? 0 : 1, grown = levels ? BUD + (1 - BUD) * out : 1, rests = (talking ? DOZING : 1) * (1 - MIST[1] * smooth(MIST[0], 1, reach));
      const base = verse ? ASLEEP + (rests - ASLEEP) * out * 0.7 : rests * (levels ? 0.5 + 0.5 * out : 1), much = fire && since < 0.5 && !verse!.dark ? Math.min(1, fire.act[f] * 1.5) : 0, own = meant?.get(f), held = this.tied.get(f) ?? 0;
      const wake = held > 0 ? 1 : meant ? (own === undefined ? ASLEEP : 1) : base + (1 - base) * much, lift = (this.raised.has(f) ? 1 : 0) || (own ? 0.25 + 0.75 * own : 0) || Math.max(0, held) * 0.7 || (fire && fire.lead === f && since < 0.24 && !verse!.dark ? 1 : 0), shown = meant && own === undefined && !held ? 0.55 : 1;
      const open = held < 0 ? 1 + held * 0.86 : !(daughter.ready || daughter.arrived >= this.order[f]) ? 0.26 : held > 0 || own !== undefined ? 1 : grown;
      const next = [ease(this.wake[f], Math.max(wake, hears), dt, Math.max(wake, hears) > this.wake[f] ? 0.2 : 1.1), ease(this.lift[f], Math.max(lift, hears * 0.8), dt, 0.28), ease(this.shown[f], shown, dt, 0.45), ease(this.open[f], Math.max(open, hears), dt, Math.max(open, hears) > this.open[f] ? (hears ? 0.3 : levels ? 0.55 : 1.4) : 0.8)];
      if (next[0] !== this.wake[f] || next[1] !== this.lift[f] || next[2] !== this.shown[f] || next[3] !== this.open[f]) moved = true;
      [this.wake[f], this.lift[f], this.shown[f], this.open[f]] = next;
    }
    if (this.blow(dt) || moved) this.stage?.mood(this.shown, this.lift, this.wake, this.open, this.air);
  }

  /** The pointer moves the air it passes through: a quick hand sends a puff ahead of it, a slow one none. */
  stir(clientX: number, clientY: number) {
    const now = performance.now(), dt = now - this.hand.at, { hand, tree } = this, [scale, ox, oy] = this.camera, x = (clientX - ox) / scale, y = (clientY - oy) / scale, [dx, dy] = [x - hand.x, y - hand.y];
    Object.assign(hand, { x, y, at: now });
    if (!tree || dt <= 0 || dt > 90 || still()) { hand.run = 0; return; }
    const speed = Math.hypot(dx, dy) / dt;
    if (speed < 0.3) { hand.run *= 0.5; return; }
    hand.run += speed * dt;
    if (hand.run < tree.gap * 0.8) return;
    hand.run = 0;
    const hard = smooth(0.2, 2.4, speed), ux = dx / (speed * dt), uy = dy / (speed * dt);
    this.puffs.push({ x, y, vx: ux * tree.gap * (3 + 7 * hard), vy: uy * tree.gap * (3 + 7 * hard), hard: 0.35 + 0.65 * hard, age: 0 });
    if (this.puffs.length > 14) this.puffs.shift();
    // A brisk one takes a petal with it now and then.
    const from = hard > 0.45 && this.time - hand.let_ > 0.45 ? nearest(tree, x, y) : null;
    if (from && from.open > 0.4) {
      hand.let_ = this.time;
      this.stage?.loose(from.x * scale + ox, from.y * scale + oy, ux * (60 + 130 * hard), uy * (60 + 130 * hard) - 24, Math.max(10, tree.gap * 0.32 * scale), neurons[from.f].kind, this.time);
    }
  }
  /** The puffs travel, spread and die away, and each flower swings on its stalk and trembles as they pass, in its own
   * time. Says whether any did. */
  private blow(dt: number) {
    const { tree, puffs, air, sway } = this;
    if (!tree || !dt) return false;
    const { gap } = tree;
    for (const puff of puffs) { puff.age += dt; puff.x += puff.vx * dt; puff.y += puff.vy * dt; const slow = Math.exp(-dt * 1.7); puff.vx *= slow; puff.vy *= slow; }
    this.puffs = puffs.filter(({ age }) => age < 1.1);
    let moved = false;
    for (const seat of tree.seats) {
      const { f } = seat, [x, y, z] = [air[f * 3], air[f * 3 + 1], air[f * 3 + 2]];
      let fx = 0, fy = 0;
      for (const puff of this.puffs) {
        const wide = gap * (1.1 + 2.1 * puff.age), dx = (seat.x - puff.x) / wide, dy = (seat.y - puff.y) / wide, near = dx * dx + dy * dy;
        if (near > 4) continue;
        const run = Math.hypot(puff.vx, puff.vy) || 1, much = Math.exp(-near * 1.4) * puff.hard * smooth(0, 0.1, puff.age) * (1 - smooth(0.25, 1.1, puff.age));
        fx += (puff.vx / run) * much;
        fy += (puff.vy / run) * much;
      }
      const push = Math.hypot(fx, fy);
      if (!push && Math.abs(x) + Math.abs(y) + z < 1e-4 && Math.abs(sway[f * 2]) + Math.abs(sway[f * 2 + 1]) < 1e-4) { air[f * 3] = air[f * 3 + 1] = air[f * 3 + 2] = sway[f * 2] = sway[f * 2 + 1] = 0; continue; }
      moved = true;
      const own = (f * 0.618) % 1, stiff = 24 + 30 * own, drag = 2.3 + 1.5 * ((f * 0.382) % 1), cap = push > 1.3 ? 1.3 / push : 1;
      sway[f * 2] += (fx * cap * 2.5 - x * stiff - sway[f * 2] * drag) * dt;
      sway[f * 2 + 1] += (fy * cap * 1.9 - y * stiff - sway[f * 2 + 1] * drag) * dt;
      air[f * 3] = x + sway[f * 2] * dt;
      air[f * 3 + 1] = y + sway[f * 2 + 1] * dt;
      air[f * 3 + 2] = z + (Math.min(1, push) - z) * (1 - Math.exp(-dt * (push > z ? 12 : 2.6)));
    }
    return moved;
  }

  /** A neuron's flower by itself, painted once by day and once by night. */
  private blooms = new Map<string, HTMLCanvasElement>();
  bloom(flower: number): HTMLCanvasElement | null {
    const night = theme.mode === "dark" ? 1 : 0, key = `${flower} ${night}`, had = this.blooms.get(key);
    if (had) return had;
    if (!this.stage) return null;
    const canvas = document.createElement("canvas"), size = 128;
    canvas.width = canvas.height = size * 2;
    if (!this.stage.portrait(canvas.getContext("2d")!, size, flower, { r: 54, open: 0.55 + 0.4 * neurons[flower].open, night })) return null;
    this.blooms.set(key, canvas);
    this.frame(performance.now(), true);
    return canvas;
  }

  /** Paint one onto a canvas of the page's, open as far as is asked. */
  paint(onto: HTMLCanvasElement, flower: number, open: number) {
    if (this.stage?.portrait(onto.getContext("2d")!, 128, flower, { r: 54, open: 0.1 + 0.85 * open, night: theme.mode === "dark" ? 1 : 0 })) this.frame(performance.now(), true);
  }

  clear() { this.bows?.canvas.remove(); this.stage?.canvas.remove(); if (this.page) void unmount(this.page); this.host?.remove(); }

  /** The theme button on the page. At rest the new light spreads from it like water through paper, and a second press
   * while it spreads draws it back. During a passage the colours only ease, and the petals fly on. */
  readonly light = { next: () => theme.next(), set: (choice: ReturnType<typeof theme.next>) => this.relight(choice) } as typeof theme;
  private tide: { run: Animation; back: boolean; was: ReturnType<typeof theme.next> } | null = null;

  private relight(choice: ReturnType<typeof theme.next>) {
    const mode = choice === "auto" ? theme.system : choice, start = document.startViewTransition?.bind(document);
    if (this.tide) { this.tide.back = !this.tide.back; this.tide.run.reverse(); return; }
    if (mode === theme.mode) return theme.set(choice);
    if (this.way || !this.resting || still() || !start) { this.turnOver(choice); return; }
    const lamp = this.set?.lamp()?.getBoundingClientRect(), root = document.documentElement, was = theme.choice;
    const x = lamp ? lamp.left + lamp.width / 2 : innerWidth, y = lamp ? lamp.top + lamp.height / 2 : 0;
    const far = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
    root.style.setProperty("--lamp-x", `${x}px`);
    root.style.setProperty("--lamp-y", `${y}px`);
    root.dataset.vt = "tide";
    const change = start(() => {
      flushSync(() => this.turnOver(choice));
      this.night = mode === "dark" ? 1 : 0;
      this.frame(performance.now(), true);
    });
    void change.ready.then(() => {
      const run = root.animate({ "--tide": ["0px", `${far * 1.35 + 160}px`] } as PropertyIndexedKeyframes, { duration: 1500, easing: "cubic-bezier(.3,.1,.4,1)", fill: "both", pseudoElement: "::view-transition-new(root)" });
      const tide = (this.tide = { run, back: false, was });
      run.onfinish = () => {
        this.tide = null;
        // Drawn back: the old light is all that shows, so the page can take it again unseen.
        if (tide.back) { flushSync(() => this.turnOver(tide.was)); this.night = theme.mode === "dark" ? 1 : 0; this.frame(performance.now(), true); }
      };
    }).catch(() => {});
    void change.finished.finally(() => { this.tide = null; delete root.dataset.vt; });
  }
  /** Set the theme with no cross-fade of its own. */
  private turnOver(choice: ReturnType<typeof theme.next>) {
    const own = Object.getOwnPropertyDescriptor(document, "startViewTransition");
    Object.defineProperty(document, "startViewTransition", { configurable: true, value: undefined });
    theme.set(choice);
    if (own) Object.defineProperty(document, "startViewTransition", own); else delete (document as { startViewTransition?: unknown }).startViewTransition;
  }

  // --- the clock ----------------------------------------------------------------------------------------------------

  /** Long frames in a row. */
  private late = 0;
  private run() {
    if (this.running || !(this.stage || this.verse)) return;
    this.late = 0;
    this.last = performance.now();
    this.next();
  }
  /** On to the next frame. (The clock runs on from the start of this one, so the time it took to draw isn't lost.) */
  private next() { this.running = requestAnimationFrame((now) => this.frame(now)); }

  private scene(on = true) {
    const { verse } = this;
    return {
      film: this.film, time: this.time, front: this.blown || this.film >= END ? -1 : front(this.film, this.far), moon: this.film >= END ? -1 : Math.max(0, front(this.film, this.far)), grow: this.move ? this.wood : on ? growth(this.film) : 0,
      rings: this.rings.map(({ born, reach, strength, width }) => { const t = (this.time - born) / 0.95; return { radius: reach * (1 - (1 - Math.min(1, t)) ** 1.8), strength: strength * (1 - t) ** 1.4, width: width * (1 + t) }; }),
      night: this.night, stains: [], text: [-9, -9, -9, -9] as const, calm: still() ? 0 : 1, keep: this.keep, phase: this.phase,
      camera: this.camera, wind: [still() ? 0 : 0.35 + this.wind * 0.76, this.sent] as const, pen: verse ? verse.pen : -1, sheet: verse ? verse.where() : ([0, 0] as const), moonAt: this.moonAt,
    };
  }

  private wear(dt: number) {
    // (They hang in the tree: there is none on the site's own pages.)
    if (this.waiting || (!this.tied.size && (!this.bows || this.bows.bare))) return;
    if (!this.bows) { const { canvas } = this.stage!; this.bows = new Bows(); canvas.after(this.bows.canvas); this.bows.resize(canvas.clientWidth, canvas.clientHeight); }
    this.bows.draw([...this.knots()], this.time, dt, still() ? 0 : this.wind, this.night);
  }

  private frame(now: number, once = false) {
    const { stage } = this;
    if (!once) this.running = 0;
    if (document.hidden) return;
    // (A single long frame is left out, or what moves would jump. Where every frame is long, as without a graphics card, the film keeps to
    // the clock: its four seconds would take minutes there.)
    const passed = once ? 0 : Math.max(0, (now - this.last) / 1000), dt = Math.min(0.05, passed);
    if (!once) { this.last = now; this.late = passed > 0.2 ? this.late + 1 : 0; }
    const pace = this.late > 2 ? Math.min(0.4, passed) : dt;
    if (!still()) this.time += pace;
    this.recite(dt);
    if (stage) {
      this.night = ease(this.night, theme.mode === "dark" ? 1 : 0, dt, 0.7);
      this.rings = this.rings.filter(({ born }) => this.time - born < 0.95);
      if (this.way) {
        this.film = Math.max(0, Math.min(END, this.film + pace * this.way * (this.way < 0 ? BACK : 1)));
        this.clip();
      }
      this.glide(dt);
      this.tell(false, dt);
      this.step(dt);
      // (Petals that were still in the air when the site's page came up have gone under with the page they fell on.)
      if (this.waiting && !this.rings.length && this.time > this.falling) stage.clear(); else stage.draw(this.scene(Boolean(this.way) || this.wet || this.resting));
      this.wear(dt);
    }
    if (once) return;
    if (this.way > 0 && this.film >= END || this.way < 0 && this.film <= 0) { if (this.way > 0) this.settle(); else this.away(); }
    if (!this.running && (this.verse || this.stage && (this.way || this.wet || this.move || this.rings.length || this.resting || this.time < this.falling))) this.next();
  }
}
export const director = untrack(() => new Director());
// (While it is being worked on: a new director makes a canvas of its own, and the old one's would stay over the page.)
if (import.meta.hot) import.meta.hot.dispose(() => director.clear());

/** How far a box is from a place, px. */
const near = ({ left, right, top, bottom }: DOMRect, x: number, y: number) => Math.hypot(Math.max(0, left - x, x - right), Math.max(0, top - y, y - bottom));
/** Push some parts of a page out from a place as a ring goes by, no farther out than `reach`: how far (px), and when it is there (s). They come
 * back by themselves. */
function pushed(parts: Iterable<Element>, x: number, y: number, reach: number, push: number, when: (near: number) => number) {
  for (const part of parts) {
    const at = part.getBoundingClientRect(), dx = at.left + at.width / 2 - x, dy = at.top + at.height / 2 - y, d = Math.max(1, Math.hypot(dx, dy)), off = near(at, x, y);
    if (off > reach) continue;
    const by = push * (1 - 0.6 * (off / reach));
    part.animate({ transform: ["none", `translate(${(dx / d) * by}px, ${(dy / d) * by}px)`, "none"], offset: [0, 0.24, 1], easing: ["cubic-bezier(.2,.7,.3,1)", SPRING] }, { duration: 760, delay: when(off) * 1000, composite: "add" });
  }
}

/** Glide to the top of the page, where the passage begins. */
function glide() {
  if (still()) { scrollTo({ top: 0, behavior: "instant" }); return Promise.resolve(); }
  const from = scrollY, takes = Math.min(700, 260 + from * 0.18), began = performance.now();
  return new Promise<void>((done) => {
    const step = (now: number) => {
      const t = Math.min(1, (now - began) / takes), eased = t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
      scrollTo({ top: from * (1 - eased), behavior: "instant" });
      if (t < 1) requestAnimationFrame(step); else done();
    };
    requestAnimationFrame(step);
  });
}

/** What the site's page is made of, as specks: its words, wherever they stand, in their own colours. */
function specks(): Mote[] {
  const random = seeded(11), out: Mote[] = [], wanted = 1500 + SPARE, texts: Mote[] = [], walker = document.createTreeWalker(site.root(), NodeFilter.SHOW_TEXT), range = document.createRange();
  const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
  paint.canvas.width = paint.canvas.height = 1;
  // (The name is large, and red by then: they come off all of its letters.)
  const name = site.mark(), place = name && placeOf(name), red = RED[theme.mode].match(/\w\w/g)!.map((two) => Number.parseInt(two, 16) / 255) as [number, number, number];
  if (place) for (const [x, y] of strewn(place, Math.max(3, place.size / 34), random)) if (y > 0 && y < innerHeight) texts.push({ x, y, size: Math.min(9, place.size * 0.32), tone: red });
  for (let node = walker.nextNode(); node && texts.length < 3000; node = walker.nextNode()) {
    if (!node.nodeValue?.trim() || !node.parentElement || node.parentElement === name) continue;
    range.selectNodeContents(node);
    const rects = [...range.getClientRects()].filter(({ top, bottom, width, height }) => width > 1 && height > 4 && top < innerHeight && bottom > 0);
    if (!rects.length) continue;
    paint.fillStyle = getComputedStyle(node.parentElement).color;
    paint.fillRect(0, 0, 1, 1);
    const [r, g, b] = paint.getImageData(0, 0, 1, 1).data;
    for (const { left, top, width, height } of rects) for (let x = 3; x < width; x += 7) texts.push({ x: left + x, y: top + height * (0.35 + random() * 0.35), size: Math.min(9, height * 0.32), tone: [r / 255, g / 255, b / 255] });
  }
  while (out.length < wanted && texts.length) out.push(texts[Math.floor(random() * texts.length)]);
  return out;
}
