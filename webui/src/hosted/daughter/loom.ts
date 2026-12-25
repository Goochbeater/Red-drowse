// The loom as it is seen. weave.ts says where everything belongs; this carries it there, and draws it on a canvas over the
// tree: the threads, let down from the bough or blown out across the page; the characters that hang on them, each on the petal
// of the neuron that wrote it; and the English that runs along them. To be seen whole it is curled round, as a sheet of paper
// is, until its edges meet, and swells into a paper lantern on its red thread: the line it began with is written on that, and its
// verses are the petals round it (sphere.ts, silk.ts). It keeps no clock of its own.
import { OVER, hidden, isClear, kept, shown, stepAside, within, type Box } from "./clear";
import { columns } from "./columns";
import { KINDS } from "./kinds";
import { LETTERS, ends, isMark } from "./mind/letters";
import { SHAPES, half, petal } from "./petals";
import { pour } from "./pour";
import { AWAY, CUP, CURL, EACH, LOOKS, RISE as RISES, silk, spin, type Silk } from "./silk";
import { MIDDLE, Spin, TIP, arrange, cross, dot, round, sized, stands, sum, unit, upward, type Place, type V3, type Wants } from "./sphere";
import { DOWN, LINE, broken, type Bead, type Piece, type Run } from "./weave";

/** Numbers that go to others together, as if on a soft spring: they neither start nor stop with a jerk. */
class Soft {
  readonly at: Float64Array;
  readonly to: Float64Array;
  private speed: Float64Array;
  still = true;
  constructor(...from: number[]) { this.at = Float64Array.from(from); this.to = Float64Array.from(from); this.speed = new Float64Array(from.length); }
  head(...to: number[]) { for (let n = 0; n < to.length; n += 1) if (Math.abs(this.to[n] - to[n]) > 1e-3) { this.to[n] = to[n]; this.still = false; } }
  stay() { this.at.set(this.to); this.speed.fill(0); this.still = true; }
  /** One of them is counted otherwise from now on. */
  jump(n: number, to: number) { this.at[n] = to; this.speed[n] = 0; }
  /** (A spring that is damped just enough not to swing past.) */
  go(dt: number, takes: number) {
    if (this.still) return false;
    const { at, to, speed } = this, stiff = 2 / takes, x = stiff * dt, slow = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
    let off = 0;
    for (let n = 0; n < at.length; n += 1) {
      const away = at[n] - to[n], push = (speed[n] + stiff * away) * dt;
      speed[n] = (speed[n] - stiff * push) * slow;
      at[n] = to[n] + (away + push) * slow;
      off = Math.max(off, Math.abs(at[n] - to[n]), Math.abs(speed[n]) * 0.05);
    }
    if (off < 0.03) this.stay();
    return true;
  }
}

/** A character as it is now: where it hangs from its thread, how large it is, where it is on its petal once it is on one (from
 * the middle of that), and how far it has swung. */
interface Now { line: Line; soft: Soft; shown: number; wait: number; swing: number; run: number; lands: number }
/** A thread as it is now: where it comes in, where it goes on from and divides (both from there), and how far it runs; how far
 * it has grown from where it leaves the one before it, and how much of a verse that is being written has come (under 0 for any
 * other); how red it is, and how well its words can be read. */
interface Line {
  soft: Soft; grow: number; wait: number; takes: number; led: number; red: number; read: number; /** How plainly its words are written: faint while it goes across others to a place far off. */ plain: number; said: string; lines: string[]; lit: number; pluck: number; hum: number;
  /** The lantern it is part of; if it is what is written on that, where its own middle is; and where it stands now, and how it is
   * turned. */
  ring: string; heart: readonly [number, number] | null; x: number; y: number; turn: number; cos: number; sin: number;
  /** Its petal, once it is part of one: the two kinds of neuron that wrote most of it, how far it has opened, and how its words are
   * set there. */
  tones: readonly [number, number]; open: number; set: Set | null; /** How they are set there as they were written, and in English; how far they have gone from the one to the other (0 to 1), and how long it is until they do. */ own: Set | null; says: Set | null; spoken: number; pause: number; runs?: { set: Set; said: string[]; list: readonly { text: string; x: number; y: number; to: readonly [number, number] }[] };
  /** Where that has its foot, from the middle of the lantern; which way is up there and which way it points, as it is turned; how round
   * it lies; and how far off its front is. */
  foot: V3; up: V3; way: V3; lies: number; front: number;
  /** The plane its words are on, as the screen has it; how far that is turned to the reader; and how much of them is seen, for what may
   * lie over them. */
  plane: [number, number, number, number, number, number]; faces: number; whole: number;
  /** How far its words have gone aside from what lies over them, and how much smaller they are for that; and whether there is room for
   * them at all. */
  clears: Soft; free: boolean;
  /** How far it is lifted off to be read. */
  lift: number;
  /** It was never on a thread: what it says comes up on its petal as that opens. */
  flat: boolean;
  /** Which of its words and of its characters are on their way between a sheet and here. */
  words: globalThis.Set<number> | null;
  letters: globalThis.Set<number> | null;
}

const ease = (from: number, to: number, dt: number, takes: number) => { const next = from + (to - from) * (1 - Math.exp(-dt / takes)); return Math.abs(next - to) < 0.003 ? to : next; };
const smooth = (from: number, to: number, x: number) => { const t = Math.max(0, Math.min(1, (x - from) / (to - from))); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** The inks it is drawn in, by day and by night. */
const INKS = {
  day: { paper: "#f8f6f0", ink: "#322f29", soft: "#5e5950", red: "#a43b2c", faint: "#857f73", silk: "#c1b7a5", wood: "#6b5847", wash: "#ebe4d6", petal: 0.66 },
  night: { paper: "#1b1f2c", ink: "#ece4d4", soft: "#beb6a9", red: "#e88672", faint: "#948d85", silk: "#525970", wood: "#8d807b", wash: "#2a3043", petal: 0.55 },
} as const;
type Inks = { readonly [K in keyof (typeof INKS)["day"]]: K extends "petal" ? number : string };
/** What is written on a lantern that is lit is dark on it. */
const LIT = "#74190f";
const rgb = (of: string) => { if (of.startsWith("#")) return [1, 3, 5].map((from) => parseInt(of.slice(from, from + 2), 16)); const parts = of.slice(of.indexOf("(")).match(/[\d.]+(?:e-?\d+)?/g)!.slice(0, 3).map(Number); return of.startsWith("color") ? parts.map((one) => one * 255) : parts; };
const between = (a: string, b: string, t: number) => { if (t <= 0) return a; if (t >= 1) return b; const [x, y] = [rgb(a), rgb(b)]; return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join()})`; };

/** The first part of a curve, as far as `t`. */
function part([ax, ay, bx, by, cx, cy, dx, dy]: readonly number[], t: number) {
  const x1 = mix(ax, bx, t), y1 = mix(ay, by, t), mx = mix(bx, cx, t), my = mix(by, cy, t), x3 = mix(cx, dx, t), y3 = mix(cy, dy, t), x2 = mix(x1, mx, t), y2 = mix(y1, my, t), x4 = mix(mx, x3, t), y4 = mix(my, y3, t);
  return [x1, y1, x2, y2, mix(x2, x4, t), mix(y2, y4, t)] as const;
}
/** How many ways round a petal is painted. */
const TURNS = 10;
/** How near it can be looked at, and from how far: as it hangs, and as lanterns. */
export const NEAREST = 1.8, FARTHEST = 0.16, WHOLE = 0.06;
/** How much room there is between two lanterns; how far a petal leans over to the reader (less where there is little room to either side), how
 * round it lies to how round the lantern is, and how much larger it is when it is lifted off. */
const SHUT = 0.03, APART = 70, LEANS = [0.5, 0.44], FLATTER = 0.72, LIFTS = 0.26;
/** Which of the ways a petal is painted a passage's is. */
const shapeOf = ({ knot, first }: Piece) => (knot * 5 + first) % SHAPES;
/** Where a petal's edge is measured, to know what lies under it. */
/** How far a petal's rise and curl go either way as it stirs in the wind (silk.ts), and where along it its edge is reckoned. */
const STIRS = 0.045;
const EDGE = [0.03, 0.11, 0.21, 0.33, 0.46, 0.6, 0.73, 0.85, 0.94, 0.985];
/** How a passage is set on its petal, upright whichever way that points: its lines and its characters, and places along those, to ask
 * whether something covers them, all from the middle of its words; and how large a petal it takes. */
interface Set { lines: readonly { text: string; x: number; y: number }[]; at: ReadonlyMap<string, readonly [number, number]>; marks: readonly (readonly [number, number])[]; long: number; wide: number }
/** Places along either side of each line or column. */
const marks = (blocks: readonly Box[]) => blocks.flatMap(({ l, t, r, b }) => {
  const across = r - l > b - t, many = Math.max(1, Math.ceil(Math.max(r - l, b - t) / 45));
  return Array.from({ length: many + 1 }, (_, n) => n / many).flatMap((at) => (across ? [[l + (r - l) * at, t], [l + (r - l) * at, b]] : [[l, t + (b - t) * at], [r, t + (b - t) * at]]) as [number, number][]);
});
/** How far apart characters stand on a petal: down a column, a mark after them, and from column to column. */
const NEXT = 25, MARK = 15, BESIDE = 28;
/** How much larger what is written on a lantern is than what is on its petals, and how far apart its characters stand under the English. */
const PANEL = 1.12, UNDER = 20, ROW = 23;
/** How much of a petal's words is left where they run in under the bough. */
const TRACE = 0.36;
/** How large the English is, and how far above its thread. */
const WORDS = 17.5, RISE = 10;

/** How long the words of a petal take to go from the one language to the other, s. */
const CHANGES = 0.95;
/** How long a lantern takes to be let down from the bough, and to be drawn up to it again, s. */
const LOWERS = 1.75, HOISTS = 1.12;

export type { Box };
/** What stands on the page's sheets, there on the screen: each character by its middle, for the bead that it is here; and for a passage,
 * each word of what it says by the left end and the middle of its line, with how wide it is and whether it is written upright, or null
 * where that is out of sight. */
export interface Sheets { letters: Map<string, { x: number; y: number; size: number; tone: string }>; words: Map<string, ({ x: number; y: number; size: number; wide: number; upright: boolean } | null)[]> }
/** Where something is drawn: what its own across and down are, and where it begins. */
type Plane = readonly [number, number, number, number, number, number];
/** A word or a character that is on its way between a sheet and here: which of its passage's it is, where it stands there, as large as
 * that is to what it is here, and when it leaves. */
interface Aloft { key: string; n: number; bead: Bead | null; text: string; from: Plane; wide: number; upright: boolean; wait: number; takes: number; red: boolean; tone: string | null; /** Where it left from, on its way back. */ left: Plane | null }

export class Loom {
  private ctx: CanvasRenderingContext2D;
  private size: [number, number] = [1, 1];
  private dpr = 1;
  pieces: Piece[] = [];
  private run: Run = "across";
  private lines = new Map<string, Line>();
  private beads = new Map<string, Now>();
  /** Those that are gone, on their way out: cut, and falling; or only put away. */
  private gone: { piece: Piece; line: Line; beads: [Bead, Now][]; falls: boolean; /** Only what it said goes. */ words?: boolean; left: number }[] = [];
  /** Where the loom's own middle is on the screen, and how large everything is. */
  private eye = new Soft(0, 0, 1);
  /** What of the screen it has to itself. */
  room: Box = { l: 0, t: 0, r: 1, b: 1 };
  over: Piece | null = null;
  picked: string | null = null;
  /** The character that is held, by its key. */
  held: string | null = null;
  private dim = 0;
  private time = 0;
  private hand = { x: 0, y: 0, vx: 0, vy: 0 };
  private letters = new Map<string, HTMLCanvasElement>();
  private petals = new Map<string, HTMLCanvasElement>();
  private widths = new Map<string, number>();
  night = false;
  wind = 0.85;
  calm = false;
  /** 0 when its characters are on the page's sheets, 1 when they are on their threads. */
  up = 0;
  private rising: 1 | 0 = 0;
  /** 0 while the threads hang down, 1 once they run across. */
  private turn = 1;
  /** How long it has hung as a lantern, s. */
  private hung_ = 0;
  /** One of the lanterns is in the hand. */
  held_ = false;
  /** Whether it is curled round, how far that has come (evenly, in time), and how far round it is. */
  curled = false;
  private curling = 0;
  bent = 0;
  /** How much of a lantern it is by then: a flat ring at 0. */
  private domed = 0;
  /** The lanterns: for each, the middle of what it covers across its threads and how much that is, how far along them its ways divide,
   * how wide what is written on it is, where it hangs, and how large it is. */
  private rings = new Map<string, Soft>();
  private spins = new Map<string, Spin>();
  /** Where each is turned to now: its own right, bottom and front. */
  private turns = new Map<string, readonly [V3, V3, V3]>();
  /** Where on them each has its place. */
  private places = new Map<string, Map<string, Place>>();
  /** What they all take up, as they will be; and the one that is being talked about. */
  private bed: Box = { l: 0, t: 0, r: 1, b: 1 };
  private main = "";
  private silk: Silk | null = null;
  private rows = new Float32Array(EACH * 256);
  /** The petals to the front, as they are drawn, the undermost first. */
  private shapes: { piece: Piece; line: Line; edge: Float64Array; box: Box; least: Float64Array | null }[] = [];
  private frames = 0;
  /** What was there before it was turned, while that goes. */
  private past: { canvas: HTMLCanvasElement; left: number } | null = null;
  /** Where each stands on the sheets, for those that do. */
  private sheets: Sheets["letters"] = new Map();
  /** What is on its way from there, or back, and for how long it has been. */
  private aloft: Aloft[] = [];
  private flown = 0;
  /** How far the lanterns are let down, where that is going, and what that comes to on the screen. */
  private hoist = 1;
  private hoists: 0 | 1 = 1;
  private lifted = 0;
  private chinese = "serif";
  private words = "";
  private roman = "";

  constructor(readonly canvas: HTMLCanvasElement) {
    this.ctx = canvas.getContext("2d")!;
    const style = getComputedStyle(canvas);
    this.chinese = style.getPropertyValue("--chinese") || "serif";
    this.roman = `400 ${WORDS}px ${style.getPropertyValue("--serif") || "serif"}`;
    this.words = `italic ${this.roman}`;
  }

  resize(width: number, height: number) {
    this.dpr = Math.min(2.5, devicePixelRatio || 1);
    this.size = [width, height];
    this.canvas.width = Math.round(width * this.dpr);
    this.canvas.height = Math.round(height * this.dpr);
    this.silk?.resize(width, height, Math.min(2, this.dpr));
    this.letters.clear();
  }
  /** Make ready to be seen whole. (Without WebGL the petals are painted flat, and so they are if that is lost.) */
  ready() {
    while (spin(this.chinese));
    this.begin();
  }
  /** The page's silk is laid under it. */
  private begin() {
    const own = silk(this.chinese);
    if (own === this.silk) return;
    this.silk = own;
    if (!own) return;
    own.resize(...this.size, Math.min(2, this.dpr));
    own.canvas.className = this.canvas.className;
    this.canvas.before(own.canvas);
    own.canvas.addEventListener("webglcontextlost", () => { if (this.silk === own) this.silk = null; }, { once: true });
  }
  /** Make ready to be curled up, a little at a time, and say whether there is more to do. */
  warm(): boolean {
    if (this.curled || this.bent) return false;
    if (spin(this.chinese)) return true;
    this.begin();
    // (Its words are set for their petals, and it is left as it was.)
    const { places, spins, rings, bed, main } = this;
    this.curled = true;
    this.places = new Map();
    this.gather(true);
    this.curled = false;
    Object.assign(this, { places, spins, rings, bed, main });
    return false;
  }
  free() { this.silk?.canvas.remove(); this.silk = null; }
  repaint() { this.letters.clear(); this.petals.clear(); this.paints.clear(); }
  /** How long a line of English is. */
  measure = (text: string) => {
    let had = this.widths.get(text);
    if (had === undefined) { this.ctx.font = this.words; this.widths.set(text, (had = this.ctx.measureText(text).width)); }
    return had;
  };

  /** Hang everything up as it is now. What was there moves to its new place, and what is new grows out of what it goes on from.
   * `lands`: when each character of a verse that is being written arrives. */
  hang(pieces: Piece[], run: Run, lands: ReadonlyMap<string, number> = new Map()) {
    const turned = run !== this.run && this.pieces.length > 0, was = new Map(this.pieces.map((piece) => [piece.key, piece])), had = this.beads, before = this.lines, first = !this.pieces.length;
    // (A lantern stays what it is, and only its words change. While it is still closing or opening out, the one is laid over the other.)
    const keeps = turned && this.curled && this.bent === 1, ways = keeps ? new Map([...this.lines.values(), ...this.gone.map(({ line }) => line)].map((line) => [line, this.way(line)])) : null, stood = this.rings.get(this.main)?.to.slice(), about = this.main;
    if (turned && !keeps && this.bent && this.up > 0 && !this.calm) { const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!; [canvas.width, canvas.height] = [this.canvas.width, this.canvas.height]; this.lanterns(0, this.view.k, INKS[this.night ? "night" : "day"]); if (this.silk) ctx.drawImage(this.silk.canvas, 0, 0, canvas.width, canvas.height); ctx.drawImage(this.canvas, 0, 0); this.past = { canvas, left: 1 }; }
    // (Places are counted from the poem that is being talked about. When that is another, nothing on the screen moves for it.)
    const root = pieces.find(({ up, on }) => !up && on), old = root && was.get(root.key);
    if (old && !turned && !this.bent) this.shift(root.x - old.x, root.y - old.y);
    // (Turned on its side, it goes round what is being looked at.)
    const looked = turned && !this.bent ? this.looked() : null, now = looked && pieces.find(({ key }) => key === looked.key);
    if (looked && now) this.shift((now.box[0] + now.box[2] - looked.box[0] - looked.box[2]) / 2, (now.box[1] + now.box[3] - looked.box[1] - looked.box[3]) / 2);
    this.run = run;
    this.pieces = pieces;
    const out = this.gather(first || turned && this.bent > 0 && !keeps);
    if (stood && about === this.main) this.stay(stood);
    if (ways) {
      for (const { to, jump } of [...this.rings.values()].map((ring) => ({ to: ring.to, jump: ring.jump.bind(ring) }))) for (let n = 0; n < 3; n += 1) jump(n, to[n]);
      for (const { line } of this.gone) { const mid = this.rings.get(line.ring)?.to[0] ?? 0; line.soft.jump(0, run === "across" ? 0 : -mid); line.soft.jump(1, run === "across" ? mid : 0); line.soft.jump(10, ways.get(line)!); }
    }
    this.lines = new Map();
    this.beads = new Map();
    for (const piece of pieces) {
      const { key, x, y, end, fork, long, up, box } = piece, to = [x, y, end[0] - x, end[1] - y, (fork ?? end)[0] - x, (fork ?? end)[1] - y, long, out.get(piece)!.far, out.get(piece)!.long, out.get(piece)!.wide, out.get(piece)!.aside, out.get(piece)!.lean], said = piece.lines.join("\n");
      let line = before.get(key), from: readonly Bead[] = piece.beads;
      if (!line && piece.on && up) {
        // It is one of the ways that were only shown, and has been taken: it goes on from what was seen of it.
        const way = [...was.values()].find((one) => one.ghost >= 0 && one.up && this.follows(one, piece) && one.ids.every((id, i) => piece.ids[i] === id));
        if (way) { line = before.get(way.key); before.delete(way.key); from = way.beads; }
      }
      if (!line) {
        const near = up && this.lines.get(up.key), own = had.get(piece.beads[0]?.key), total = Math.abs(x - (up?.end[0] ?? x)) + Math.abs(y - (up?.end[1] ?? y)) + long;
        // (What hangs from something that is on its way itself starts out from where that is now.)
        const [ox, oy] = own ? [own.line.soft.at[0] + own.soft.at[0] - piece.beads[0].x, own.line.soft.at[1] + own.soft.at[1] - piece.beads[0].y] : near ? [near.soft.at[0] - up.x + x, near.soft.at[1] - up.y + y] : [x, y];
        line = { soft: new Soft(ox, oy, ...to.slice(2)), grow: own || first ? 1 : 0, wait: own || first ? 0 : 0.05 + Math.abs(piece.order - ((up?.kids.length ?? 1) - 1) / 2) * 0.03, takes: 0.5 + total / 1500, led: lands.has(piece.beads[0]?.key) ? 0 : -1, red: own?.line.red ?? 0, read: own ? -0.8 : 0, plain: 1, said, lines: piece.lines, lit: 0, pluck: 0, hum: 0, ring: "", heart: null, x: ox, y: oy, turn: 0, cos: 1, sin: 0, tones: [5, 5], open: 0, set: null, own: null, says: null, spoken: -1, pause: 0, foot: [0, 0, 1], up: [0, 0, 1], way: [0, 1, 0], lies: 1, front: 1, plane: [1, 0, 0, 1, 0, 0], faces: 1, whole: 1, clears: new Soft(0, 0, 1), free: true, lift: 0, flat: false, words: null, letters: null };
        // (On a lantern the one that is talked about opens first, and the others after it, one by one.)
        if (this.curled) { line.grow = 1; line.flat = true; line.whole = up ? 0 : 1; line.wait = this.late + (piece.on ? 0.05 : 0.6 + piece.order * 0.17); line.soft.stay(); }
      }
      line.ring = out.get(piece)!.ring;
      const tones = [0, 0, 0, 0, 0, 0];
      for (const { tone, id } of piece.beads) if (!isMark(id)) tones[tone] += 1;
      const [most, next] = [0, 1, 2, 3, 4, 5].sort((one, two) => tones[two] - tones[one]);
      line.tones = [most, tones[next] ? next : most];
      this.dress(piece, line, out.get(piece)!);
      line.heart = up ? null : [(box[0] + box[2]) / 2 - x, (box[1] + box[3]) / 2 - y];
      line.soft.head(...to);
      if (ways) {
        const { to: next } = line.soft, had_ = ways.get(line);
        for (let n = 0; n < 7; n += 1) line.soft.jump(n, next[n]);
        if (had_ !== undefined && !line.heart) { const off = had_ - (this.way(line) - line.soft.at[10]) - next[10]; line.soft.jump(10, next[10] + off - Math.round(off / (2 * Math.PI)) * 2 * Math.PI); }
      }
      if (this.curled && line.open <= SHUT) { const { at, to: next } = line.soft; for (let n = 7; n < 12; n += 1) at[n] = next[n]; }
      if (line.said !== said) {
        // (What it said until now pales before the new words come.)
        const pales = !this.bent && !this.calm && line.said !== "" && line.read > 0.3;
        if (pales) this.gone.push({ piece: was.get(key) ?? piece, line: { ...line }, beads: [], falls: false, words: true, left: 1 });
        line.read = pales ? -0.8 : this.curled && said && (turned || !line.said) ? 1 : Math.min(line.read, line.said && said ? 0.25 : 0);
        line.said = said;
        line.lines = piece.lines;
      }
      this.lines.set(key, line);
      for (const [n, bead] of piece.beads.entries()) {
        const one = had.get(from[n]?.key ?? "") ?? had.get(bead.key), land = lands.get(bead.key) ?? -1;
        if (!one) { const soft = new Soft(bead.x, bead.y, bead.size, bead.bloom); this.beads.set(bead.key, { line, soft, shown: first ? 1 : 0, wait: 0, swing: 0, run: 0, lands: land }); continue; }
        if (one.line !== line) {
          const [ax, ay] = one.line.soft.at, [bx, by] = line.soft.at;
          one.soft.at[0] += ax - bx; one.soft.at[1] += ay - by; one.soft.still = false;
          one.line = line;
        }
        one.soft.head(bead.x, bead.y, bead.size, bead.bloom);
        // (The wind takes the curtain from where it hangs to its hem.)
        if (turned && !keeps) one.wait = 0.05 + bead.at * 0.22;
        had.delete(from[n]?.key ?? "");
        had.delete(bead.key);
        this.beads.set(bead.key, one);
      }
    }
    for (const [key, piece] of was) {
      const line = before.get(key), left = piece.beads.flatMap((bead): [Bead, Now][] => { const now = had.get(bead.key); return now ? [[bead, now]] : []; });
      if (this.lines.has(key) || !line || first) continue;
      // (If all its characters are somewhere else now, it only divides at another place: it pales, and doesn't fall.)
      this.gone.push({ piece, line, beads: left, falls: piece.ghost < 0 && left.length > 0, left: 1 });
    }
    if (this.over) this.over = pieces.find(({ key }) => key === this.over!.key) ?? null;
    const looks = this.curled && this.looks ? pieces.find(({ key }) => key === this.looks) : undefined;
    if (looks) this.face(looks);
    if (turned && this.calm) this.turn = run === "across" ? 1 : 0;
    if (first || turned && this.bent) this.turn = run === "across" ? 1 : 0;
    if (this.calm || turned && this.bent && !keeps) for (const { soft } of this.lines.values()) soft.stay();
    if (this.calm || turned && this.bent) for (const { soft } of this.beads.values()) soft.stay();
  }
  /** Which way from the middle of its lantern a passage is. */
  private way({ soft: { at }, ring }: Line) { const of = this.rings.get(ring)?.at; return of ? (2 * Math.PI * ((this.run === "across" ? at[1] : -at[0]) - of[0])) / of[1] + at[10] : 0; }
  /** The lantern that is being talked about hangs where it did, wherever its poem has come to lie on the loom. */
  private stay([, , , , x, y]: Float64Array) {
    // (Let down, it has no lantern left to keep in its place.)
    const to = this.rings.get(this.main)?.to;
    if (!to) return;
    const dx = to[4] - x, dy = to[5] - y;
    if (!dx && !dy) return;
    for (const { at } of this.rings.values()) { at[4] += dx; at[5] += dy; }
    for (const of of [this.eye.at, this.eye.to]) { of[0] -= dx * of[2]; of[1] -= dy * of[2]; }
  }
  /** How a passage's words are set on its petal, as they were written and in English, and which of the two it is read in: in English once
   * that is known. */
  private dress(piece: Piece, line: Line, { own, says }: { own: Set | null; says: Set | null }) {
    const reads = this.run === "across" && says ? 1 : 0;
    [line.own, line.says, line.set] = [own, says, reads ? says : own];
    if (line.spoken < 0 || this.calm || !this.curled || this.up === 0) line.spoken = reads;
    else if (line.spoken !== reads && line.pause <= 0 && (line.spoken === 0 || line.spoken === 1)) { const { plane: [, , , , x, y], ring } = line, of = this.rings.get(ring)!.at; line.pause = 0.02 + 0.26 * Math.min(1, Math.hypot(x - of[4], y - of[5]) / of[6]); }
  }
  private shift(dx: number, dy: number) {
    if (!dx && !dy) return;
    for (const { soft: { at } } of [...this.lines.values(), ...this.gone.map(({ line }) => line)]) { at[0] += dx; at[1] += dy; }
    const { at, to } = this.eye;
    for (const of of [at, to]) { of[0] -= dx * of[2]; of[1] -= dy * of[2]; }
  }
  /** Lay the lanterns out: how large a petal each passage is, where it has its place, and where they hang. */
  private gather(now: boolean) {
    const across = this.run === "across", deep = ([x, y]: readonly [number, number]) => (across ? x : y), side = ({ x, y }: Piece) => (across ? y : -x), out = new Map<Piece, { ring: string; far: number; long: number; wide: number; aside: number; lean: number; own: Set | null; says: Set | null; least: number }>(), own = new Map<Piece, Piece[]>(), root = new Map<Piece, Piece>();
    for (const piece of this.pieces) {
      const of = piece.up ? root.get(piece.up)! : piece;
      root.set(piece, of);
      out.set(piece, { ring: of.key, far: 0, long: 0, wide: 0, aside: 0, lean: 0, own: null, says: null, least: 0 });
      if (piece.up) { if (piece.ghost < 0) own.get(of)!.push(piece); } else own.set(piece, []);
    }
    if (!this.curled && !this.bent) { this.rings.clear(); return out; }
    const had = this.places, before = this.spins, afresh = now || this.reshaped;
    this.places = new Map();
    this.spins = new Map();
    const lanterns = [...own].map(([heart, kids]) => {
      const sides = kids.map(({ box: [kl, kt, kr, kb] }) => (across ? [kt, kb] : [-kr, -kl]));
      const lo = Math.min(...sides.map(([one]) => one)), hi = Math.max(...sides.map(([, one]) => one)), span = kids.length ? hi - lo + 30 : 1, mid = kids.length ? (lo + hi) / 2 : side(heart), way = (piece: Piece) => (2 * Math.PI * (side(piece) - mid)) / span;
      // (All of it has room for its words in either language: so it is the same lantern in both.)
      const own_ = this.panel(heart, false), says = this.panel(heart, true), wide = Math.max(46, Math.max(own_.round, says.round) * PANEL + 9), index = new Map(kids.map((kid, n) => [kid, n]));
      // (While all its petals are shut they may still find better places, since what they say may only just have come.)
      let places = afresh || !kids.some((kid) => (this.lines.get(kid.key)?.open ?? 0) > SHUT) ? new Map<string, Place>() : had.get(heart.key) ?? new Map<string, Place>(), size = 1;
      // Which way a petal comes to point is known once it has its place, and how large it is depends on that: so it is done twice.
      for (let pass = 0; pass < 2; pass += 1) {
        // Each is as large as its words need, and none much smaller than those beside it.
        for (const [n, kid] of kids.entries()) { const it = out.get(kid)!, place = places.get(kid.key), turn = place ? this.points(place, it.long || this.lines.get(kid.key)?.soft.to[8] || 120, size > 1 ? size : this.rings.get(heart.key)?.to[6] ?? 300) : ((n + 0.5) / kids.length) * 2 * Math.PI, large = size > 1 ? size : this.rings.get(heart.key)?.to[6] ?? 300, sets = [this.setting(kid, false, turn, large), ...(kid.says ? [this.setting(kid, true, turn, large)] : [])]; it.long = Math.max(...sets.map(({ long }) => long)); it.wide = Math.max(...sets.map(({ wide: broad }) => broad)); }
        for (const up of [heart, ...kids]) { const most = Math.max(0, ...up.kids.map((kid) => out.get(kid)?.long ?? 0)); for (const kid of up.kids) { const it = out.get(kid)!; it.least = most * 0.6 > it.long ? Math.ceil(most * 0.6) : 0; it.wide *= Math.max(1, it.least / it.long); it.long = Math.max(it.long, it.least); } }
        const wants: Wants[] = kids.map((kid) => { const { long, wide: broad } = out.get(kid)!; return { key: kid.key, up: index.get(kid.up!) ?? -1, long, wide: broad, order: kid.up!.kids.filter(({ ghost }) => ghost < 0).indexOf(kid), on: kid.on }; });
        size = sized(wants, wide);
        const grown = !pass && places.size > 0 && kids.some((kid) => { const line = this.lines.get(kid.key); return line && places.has(kid.key) && out.get(kid)!.long > line.soft.to[8] * 1.05; });
        places = arrange(wants, wide, size, this.shape, places, grown);
      }
      // (Words have all the room of a petal that is larger than they need.)
      for (const kid of kids) { const it = out.get(kid)!, turn = this.points(places.get(kid.key)!, it.long, size), least = Math.ceil(it.long); it.own = this.setting(kid, false, turn, size, least); it.says = kid.says ? this.setting(kid, true, turn, size, least) : null; for (const { long, wide: broad } of [it.own, it.says ?? it.own]) { it.long = Math.max(it.long, long); it.wide = Math.max(it.wide, broad); } }
      Object.assign(out.get(heart)!, { own: own_, says });
      this.places.set(heart.key, places);
      const spin = before.get(heart.key) ?? new Spin();
      this.spins.set(heart.key, spin);
      // (It may be turned over before it has been drawn once.)
      if (!this.turns.has(heart.key)) this.turns.set(heart.key, spin.axes(0, 0));
      for (const kid of kids) { const it = out.get(kid)!, place = places.get(kid.key)!, off = place.way - way(kid); it.far = place.far - wide; it.aside = off - Math.round(off / (2 * Math.PI)) * 2 * Math.PI; it.lean = place.lean; }
      return { heart, to: [mid, span, deep(heart.fork ?? heart.end), wide], size, box: this.extent(size, kids.map((kid) => { const { long, wide } = out.get(kid)!; return { place: places.get(kid.key)!, long, wide }; })), x: 0, y: 0 };
    });
    // Side by side, each hung a little higher or lower than the last, the poem that is on the page staying where it is.
    let x = 0;
    lanterns.forEach((one, n) => { one.x = x - one.box.l; one.y = n % 2 ? 46 : 0; x += one.box.r - one.box.l + APART; });
    const main = lanterns.find(({ heart }) => heart.on) ?? lanterns.at(-1);
    if (!main) { this.rings.clear(); return out; }
    const [dx, dy] = [(main.heart.box[0] + main.heart.box[2]) / 2 - main.x, (main.heart.box[1] + main.heart.box[3]) / 2 - main.y], was = this.rings;
    this.main = main.heart.key;
    this.fits = this.shape;
    this.rings = new Map(lanterns.map(({ heart, to, size, x, y }) => { const at = [...to, x + dx, y + dy, size], ring = was.get(heart.key); if (!ring) return [heart.key, new Soft(...at)]; ring.head(...at); if (now) ring.stay(); return [heart.key, ring]; }));
    this.bed = { l: Math.min(...lanterns.map(({ x, box }) => x + box.l)) + dx, t: Math.min(...lanterns.map(({ y, box }) => y + box.t)) + dy, r: Math.max(...lanterns.map(({ x, box }) => x + box.r)) + dx, b: Math.max(...lanterns.map(({ y, box }) => y + box.b)) + dy };
    return out;
  }
  /** What shape of room its petals have found their places for, and whether it is in quite another by now. */
  private fits = 0;
  private get reshaped() { const { shape, fits } = this; return fits > 0 && (upward(shape) !== upward(fits) || Math.abs(Math.log(shape / fits)) > 0.34); }
  /** Its room has changed, as when a phone is turned on its side: if it must, its petals find new places. */
  refit() { if (!this.curled || !this.reshaped) return; this.hang(this.pieces, this.run); this.spins.get(this.main)?.rest(); }
  private sets = new Map<string, Set>();
  /** Set a passage for a petal that points some way, on a lantern of some size, in lines of English or in columns. */
  private setting(piece: Piece, across: boolean, turn: number, large: number, least = 0): Set {
    const step = Math.PI / 18, near = Math.round(turn / step), much = Math.round(Math.log(large) * 7), size = Math.exp(much / 7), text = piece.says, key = `${piece.key} ${piece.ids.length} ${near} ${much} ${least} ${across ? text : "|"}`, had = this.sets.get(key);
    if (had) return had;
    const at = new Map<string, readonly [number, number]>(), blocks: Box[] = [], take = (x: number, y: number, wide: number, high: number) => blocks.push({ l: x - wide / 2, t: y - high / 2, r: x + wide / 2, b: y + high / 2 });
    let set: Set;
    if (across) {
      const words = text.split(" ").filter(Boolean), { long, wide, rows } = pour(words.length ? words.map(this.measure) : [40], this.measure(" "), LINE, near * step, false, size, shapeOf(piece), new globalThis.Set(words.flatMap((word, n) => (/[.?!…]$/.test(word) ? [n] : []))), least), lines = words.length ? rows.map(({ from, to, x, y }) => ({ text: words.slice(from, to).join(" "), x, y })) : [];
      for (const { text: line, x, y } of lines) take(x, y, this.measure(line) - 4, 12);
      set = { lines, at, marks: marks(blocks), long, wide };
    } else {
      // (A mark goes with the character before it.)
      const parts: Bead[][] = [];
      for (const bead of piece.beads) if (isMark(bead.id) && parts.length) parts.at(-1)!.push(bead); else parts.push([bead]);
      const tall = (part: Bead[]) => NEXT + (part.length - 1) * MARK, { long, wide, rows } = pour(parts.length ? parts.map(tall) : [NEXT], 0, BESIDE, near * step, true, size, shapeOf(piece), new globalThis.Set(parts.flatMap((part, n) => (ends(part.at(-1)!.id) ? [n] : []))), least);
      for (const { from, to, x, y } of rows) {
        const list = parts.slice(from, to), high = list.reduce((sum, part) => sum + tall(part), 0);
        let top = y - high / 2;
        for (const part of list) { part.forEach((bead, n) => at.set(bead.key, [x, n ? top + NEXT + (n - 0.5) * MARK : top + NEXT / 2])); top += tall(part); }
        if (high) take(x, y, 18, high - 6);
      }
      set = { lines: [], at, marks: marks(blocks), long, wide };
    }
    if (this.sets.size > 9000) this.sets.clear();
    this.sets.set(key, set);
    return set;
  }
  /** Set what is written on the lantern itself, for it to take up the smallest round: English over its own characters, or those alone,
   * in columns. */
  private panel(piece: Piece, across: boolean): Set & { round: number } {
    const { beads, ids } = piece, many = beads.length, { measure } = this, text = piece.says, words = text ? measure(text) : 0;
    let best: (Set & { round: number }) | null = null, least = Infinity;
    const take = (lines: Set["lines"], at: Map<string, readonly [number, number]>, half: number, much: number) => {
      const reach = Math.max(0, ...lines.map(({ text: line, x, y }) => Math.hypot(Math.abs(x) + measure(line) / 2, Math.abs(y) + 8)), ...[...at.values()].map(([x, y]) => Math.hypot(Math.abs(x) + half, Math.abs(y) + half)));
      if (reach + much * 3 >= least) return;
      const blocks = [...lines.map(({ text: line, x, y }) => ({ l: x - measure(line) / 2, t: y - 6, r: x + measure(line) / 2, b: y + 6 })), ...[...at.values()].map(([x, y]) => ({ l: x - half, t: y - half, r: x + half, b: y + half }))];
      least = reach + much * 3;
      best = { lines, at, marks: marks(blocks), long: 0, wide: 0, round: reach };
    };
    if (across) for (let broad = 1; broad <= (words ? 5 : 1); broad += 1) for (let rows = 1; rows <= Math.min(4, Math.ceil(many / 3)); rows += 1) {
      const lines = words ? broken(text, Math.max(...text.split(" ").map(measure), (words / broad) * 1.08), measure) : [], each = Math.ceil(many / rows), high = lines.length * LINE + (lines.length ? 6 : 0) + rows * ROW, top = high / 2 - rows * ROW;
      take(lines.map((line, n) => ({ text: line, x: 0, y: (n + 0.5) * LINE - high / 2 })), new Map(beads.map((bead, n) => { const row = Math.floor(n / each); return [bead.key, [((n % each) - (Math.min(each, many - row * each) - 1) / 2) * UNDER, top + (row + 0.5) * ROW]]; })), 9, lines.length + rows);
    } else for (let rows = Math.min(3, many); rows <= Math.min(8, many); rows += 1) {
      const { cells, count } = columns(ids, rows, Math.ceil(many / rows)), deep = Math.max(1, ...cells.map(({ row }) => row + 1)), places = new Map(cells.map(({ i, col, row }) => [i, [((count - 1) / 2 - col) * 29, (row + 0.5 - deep / 2) * DOWN] as const]));
      take([], new Map(beads.flatMap(({ key, i }) => (places.has(i) ? [[key, places.get(i)!]] : []))), 11, count);
    }
    // (Of a poem that it began by itself there is no line.)
    return best ?? { lines: [], at: new Map(), marks: [], long: 0, wide: 0, round: 30 };
  }
  /** Curl it round into lanterns, or open it out. */
  /** (`to`: what is to the front of the lantern, if that isn't its heart.) */
  curl(on: boolean, to: Piece | null = null) {
    this.curled = on;
    this.over = null;
    this.hoist = this.hoists = 1;
    this.lifted = 0;
    this.land();
    for (const line of this.lines.values()) line.flat = false;
    if (on) this.ready();
    for (const spin of this.spins.values()) spin.rest(on);
    // (They find their places afresh each time.)
    if (on) { this.places.clear(); const pieces = this.pieces, out = this.gather(true); for (const piece of pieces) { const line = this.lines.get(piece.key)!, { far, long, wide, aside, lean } = out.get(piece)!, { at, to } = line.soft; [far, long, wide, aside, lean].forEach((one, n) => { at[7 + n] = to[7 + n] = one; }); line.spoken = -1; this.dress(piece, line, out.get(piece)!); line.whole = 1; } if (to) this.face(to, true); }
    if (this.calm) { this.curling = this.bent = this.domed = on ? 1 : 0; }
  }
  /** Which way a petal points on the screen when it is to the front. (The lantern hangs: its own up stays up.) */
  private points(place: Place, long: number, size: number) {
    const { at, to } = stands(place, size), a = (MIDDLE * long) / size, mid = sum(at, Math.cos(a), to, Math.sin(a)), on = sum(to, Math.cos(a), at, -Math.sin(a)), east = unit([mid[2], 0, -mid[0]]);
    return Math.atan2(dot(on, cross(mid, east)), dot(on, east));
  }
  /** What a lantern takes up from its middle, facing the reader or turned as it is: with its petals, what it hangs by, and its tassel. (`own`
   * is for what one of those petals does.) */
  private extent(size: number, petals: readonly { place: Place; long: number; wide: number; own?: Box }[], turned = (v: V3) => v): Box {
    const looks = size * LOOKS, u = size / 300, box: Box = { l: -looks - 4, t: -looks - 30 * u, r: looks + 4, b: looks + 96 * u }, at = Float64Array.of(0, 0, 0, 0, 0, 0, size);
    for (const { place, long, wide, own } of petals) {
      const { at: up, to } = stands(place, size), stood = this.leant(turned(up), turned(to), turned([0, 0, 1]), size, size, long, 1);
      if (stood.front > 0) for (const [along, aside] of [[0.55, 0.46], [0.55, -0.46], [0.82, 0.32], [0.82, -0.32], [0.98, 0]]) { const [x, y] = this.seen(this.skin({ ...stood, open: 1, lift: 0 }, long, wide, along, aside).p, at); box.l = Math.min(box.l, x - 4); box.r = Math.max(box.r, x + 4); box.t = Math.min(box.t, y - 4); box.b = Math.max(box.b, y + 4); if (own) { own.l = Math.min(own.l, x - 4); own.r = Math.max(own.r, x + 4); own.t = Math.min(own.t, y - 4); own.b = Math.max(own.b, y + 4); } }
    }
    return box;
  }
  /** How many times as wide as high the room for it is. */
  private get shape() { const { room: { l, t, r, b } } = this; return (r - l) / Math.max(1, b - t); }
  /** All that there is of it, as it is or is about to be; and the lantern that is being talked about as it will stand, with the petal of a
   * passage that is to be read. */
  get whole(): Box { return this.curled ? this.bed : this.cover(this.pieces)!; }
  lantern(of: Piece | null): { all: Box; own: Box | null; /** Where its middle is. */ axis: number; mid: number } {
    const { main } = this, [, , , , x, y, size] = this.rings.get(main)!.to, [X, Y, Z] = this.spins.get(main)!.ends, places = this.places.get(main)!, own: Box = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity }, there = ({ l, t, r, b }: Box): Box => ({ l: x + l, t: y + t, r: x + r, b: y + b });
    const petals = this.pieces.flatMap((piece) => { const place = places.get(piece.key), { to } = this.lines.get(piece.key)!.soft; return place ? [{ place, long: to[8], wide: to[9], own: piece === of ? own : undefined }] : []; });
    const all = this.extent(size, petals, (v) => [X[0] * v[0] + Y[0] * v[1] + Z[0] * v[2], X[1] * v[0] + Y[1] * v[1] + Z[1] * v[2], X[2] * v[0] + Y[2] * v[1] + Z[2] * v[2]]);
    return { all: there(all), own: own.r > own.l ? there(own) : null, axis: x, mid: y };
  }
  /** How many there are. */
  get many() { return this.rings.size; }

  // --- a lantern in the hand ----------------------------------------------------------------------------------------
  /** Which lantern is under a point of the screen. */
  on(sx: number, sy: number): string | null {
    const { x, y, k } = this.view, wx = (sx - x) / k, wy = (sy - y) / k;
    if (this.domed < 1) return null;
    for (const { line, edge, box } of this.shapes) if (within(edge, box, wx, wy)) return line.ring;
    for (const [ring, { at }] of this.rings) if (Math.hypot(wx - at[4], wy - at[5]) < at[6] * LOOKS) return ring;
    return null;
  }
  /** Turn one by hand, so far on the screen in so many seconds. */
  roll(ring: string, dx: number, dy: number, dt: number) { this.looks = ""; const size = this.rings.get(ring)!.at[6] * this.view.k; this.spins.get(ring)?.drag(dx / size, dy / size, dt); }
  grasp(ring: string) { this.spins.get(ring)?.hold(); }
  /** Bring a passage's petal to the front. */
  face(piece: Piece, now = false) {
    this.faced = this.looks = piece.key;
    const { ring, heart } = this.lines.get(piece.key)!, place = this.places.get(ring)?.get(piece.key), spin = this.spins.get(ring);
    this.main = ring;
    if (heart || !place) spin?.rest(now); else spin?.face(this.middle(ring, piece.key), 1, now);
  }
  /** The petal that was brought to the front last. */
  private faced = "";
  /** And the same until it is turned: as more of them open the lantern grows, and what is to the front has to be brought there again. */
  private looks = "";
  /** Where on the screen the middle of a petal's words is; and from there, where each of its characters is written, or the word that it
   * is a part of. */
  petalOf(piece: Piece): { at: [number, number]; spots: [number, number][] } {
    const { plane, set } = this.lines.get(piece.key)!, { x, y, k } = this.view, { k: to } = this.bound, words = set?.lines.flatMap(({ text, x: mid, y: down }) => { const from = mid - this.measure(text) / 2; let before = ""; return text.split(" ").map((word): [number, number] => { before += word; const at: [number, number] = [from + this.measure(before) - this.measure(word) / 2, down]; before += " "; return at; }); }) ?? [];
    return { at: [plane[4] * k + x, plane[5] * k + y], spots: piece.beads.map((bead, n) => { const own = set?.at.get(bead.key) ?? words[Math.min(words.length - 1, Math.floor((n / piece.beads.length) * words.length))] ?? [0, 0]; return [own[0] * to, own[1] * to]; }) };
  }
  /** Let the lantern that is being talked about turn by itself, or bring it to rest. */
  revolve(on: boolean) { this.alone = on; if (on) this.looks = ""; for (const [ring, spin] of this.spins) spin.turns = on && !this.calm && ring === this.main ? 0.075 : 0; }
  private alone = false;
  /** Where on its lantern the words of a petal are. */
  private middle(ring: string, key: string): V3 { const place = this.places.get(ring)!.get(key)!, { at, to } = stands(place, this.rings.get(ring)!.to[6]), by = (MIDDLE * this.lines.get(key)!.soft.to[8]) / this.rings.get(ring)!.to[6]; return sum(at, Math.cos(by), to, Math.sin(by)); }
  /** Left for a while with no words to the front, it turns on until there are some. */
  private settle(ring: string, spin: Spin) {
    const { front } = spin;
    let near = Math.acos(Math.min(1, front[2])), best: V3 = [0, 0, 1];
    for (const key of this.places.get(ring)!.keys()) { const at = this.middle(ring, key), off = Math.acos(Math.max(-1, Math.min(1, dot(at, front)))); if (off < near) { near = off; best = at; } }
    if (near > 0.62) spin.face(best, 1 - 0.24 / near);
  }
  /** Where a place on the sheet has come to, and how it is turned there: `d` along the threads from where its poem divides
   * (`far` once it is curled round), `s` across them. */
  private bend(ring: string, d: number, far: number, s: number, aside = 0): [number, number, number] {
    const [mid, span, from, wide, cx, cy] = this.rings.get(ring)!.at, { bent, run, time, wind } = this, across = run === "across", quarter = Math.PI / 2;
    // The sheet is part of a ring, wider the less it is curled; and that is turned as it closes, for its edges to meet at the top.
    const lean = across ? bent * quarter : quarter, go = (2 * Math.PI * bent * (s - mid)) / span + aside * bent * smooth(0, 1, bent), turn = go + lean + (this.calm ? 0 : Math.sin(time * 0.62 + go * 2) * 0.011 * wind * bent * (1 - this.domed)), inner = mix(span / (2 * Math.PI), wide, bent) / bent, reach = inner + mix(d, far, bent);
    const [px, py] = across ? [from, mid] : [-mid, from];
    return [px + reach * Math.cos(turn) - inner * Math.cos(lean) + (cx - px) * bent, py + reach * Math.sin(turn) - inner * Math.sin(lean) + (cy + wide - py) * bent, turn - (across ? 0 : quarter)];
  }
  /** Set a passage where it belongs just now. */
  private seat(line: Line) {
    const { soft: { at: [x, y, , , , , , far, , , aside, lean] }, heart, ring } = line, { bent } = this;
    if (!bent || !this.rings.has(ring)) { line.x = x; line.y = y; line.turn = line.sin = 0; line.cos = 1; return; }
    const { at } = this.rings.get(ring)!;
    if (heart) {
      line.x = mix(x, at[4] - heart[0], bent); line.y = mix(y, at[5] - heart[1], bent); line.turn = line.sin = 0; line.cos = 1;
    } else {
      const across = this.run === "across";
      [line.x, line.y, line.turn] = this.bend(ring, (across ? x : y) - at[2], far, across ? y : -x, aside);
      line.turn += lean * bent;
      line.cos = Math.cos(line.turn);
      line.sin = Math.sin(line.turn);
    }
    this.stand(line);
  }
  /** What of a petal is some way along it and to one side (-0.5 to 0.5), from the lantern's middle; and which way it faces along its
   * middle; at rest, or as far as it stirs. (As in silk.ts.) */
  private skin({ foot, up, way, lies, open, lift }: Pick<Line, "foot" | "up" | "way" | "lies" | "open" | "lift">, long_: number, wide_: number, along: number, aside = 0, stir = 0): { p: V3; n: V3 } {
    const larger = 1 + LIFTS * lift, long = long_ * larger, wide = wide_ * larger, rise = mix(RISES[0], RISES[1], open) + stir * 0.6, curl = mix(CURL[0], CURL[1], open) + stir, k = Math.abs(curl) < 0.02 ? 0.02 : curl, t = rise + k * along;
    const over = (long * (Math.sin(t) - Math.sin(rise))) / k, high = (long * (Math.cos(rise) - Math.cos(t))) / k + wide * CUP * 4 * aside * aside * (0.1 + 0.9 * along) * mix(2.4, 1, open), a = over / lies, b = (aside * wide * mix(0.25, 1, open)) / lies;
    const on = sum(up, Math.cos(a), way, Math.sin(a)), out = b ? sum(on, Math.cos(b), cross(up, way), Math.sin(b)) : on;
    return { p: sum(sum(foot, 1, up, -lies), 1, out, lies + high), n: sum(on, Math.cos(t), sum(way, Math.cos(a), up, -Math.sin(a)), -Math.sin(t)) };
  }
  /** Its own skin, that is. */
  private of(line: Line, along: number, aside = 0, stir = 0) { const { at } = line.soft; return this.skin(line, at[8], at[9], along, aside, stir); }
  /** How a petal stands whose foot is some way up from a lantern's middle (which is curved as `curve`), and points some way there: it leans
   * over to the reader, more the farther round the side it is. */
  private leant(up: V3, to: V3, front: V3, size: number, curve: number, long: number, domed: number) {
    const by = (MIDDLE * long) / curve, mid = sum(up, Math.cos(by), to, Math.sin(by)), middle = sum(front, size - curve, mid, curve), side = cross(mid, unit([-middle[0], -middle[1], AWAY * size - middle[2]])), much = Math.hypot(...side), leans = LEANS[upward(this.shape) ? 1 : 0] * much * domed, axis = unit(side), foot = sum(front, size - curve, up, curve + 2);
    return { foot, up: much > 1e-4 ? round(up, axis, leans) : up, way: much > 1e-4 ? round(to, axis, leans) : to, lies: curve / FLATTER, front: middle[2] / size };
  }
  /** Where something at some place from the middle of a lantern is on the loom, and how much smaller for being farther off. */
  private seen([x, y, z]: V3, at: Float64Array): [number, number, number] { const size = at[6], less = ((AWAY - 1) * size) / (AWAY * size - z); return [at[4] + x * less, at[5] + y * less, less]; }
  /** Stand a passage on its lantern, and lay the plane its words are on. */
  private stand(line: Line) {
    const { at } = this.rings.get(line.ring)!, [X, Y, Z] = this.turns.get(line.ring)!, size = at[6], curve = size / Math.max(this.domed, 0.04), turned = (v: V3): V3 => [X[0] * v[0] + Y[0] * v[1] + Z[0] * v[2], X[1] * v[0] + Y[1] * v[1] + Z[1] * v[2], X[2] * v[0] + Y[2] * v[1] + Z[2] * v[2]], eye = (p: V3) => unit([-p[0], -p[1], AWAY * size - p[2]]);
    let p: V3, n: V3, larger = 1;
    if (line.heart) {
      p = sum(Z, size, [line.x + line.heart[0] - at[4], line.y + line.heart[1] - at[5], 0], 1);
      n = Z;
      line.front = Z[2];
    } else {
      const dx = line.x - at[4], dy = line.y - at[5], a = Math.hypot(dx, dy) / curve, way = Math.atan2(dy, dx), off = line.turn + (this.run === "across" ? 0 : Math.PI / 2) - way, [c, s, ca, sa] = [Math.cos(way), Math.sin(way), Math.cos(a), Math.sin(a)];
      Object.assign(line, this.leant(turned([sa * c, sa * s, ca]), turned(sum([ca * c, ca * s, -sa], Math.cos(off), [-s, c, 0], Math.sin(off))), Z, size, curve, line.soft.at[8], this.domed));
      line.foot = sum(line.foot, 1, line.up, 30 * line.lift);
      larger = 1 + LIFTS * line.lift;
      ({ p, n } = this.of(line, MIDDLE));
    }
    const [x, y, less] = this.seen(p, at), front = eye(p), face = unit(sum(n, 0.86, front, 0.14)), one = unit(sum([1, 0, 0], 1, face, -face[0])), two = cross(face, one), k = less * larger;
    line.faces = dot(n, front);
    line.plane = [one[0] * k, one[1] * k, two[0] * k, two[1] * k, x, y];
  }
  /** (It leans after the pointer, a very little.) */
  private tilt = { x: 0, y: 0, tx: 0, ty: 0 };
  /** How much is seen of a petal that is turned so far away: none of one that is nearly edge on. */
  private faint(line: Line) { return mix(1, smooth(0.12, 0.36, line.faces), this.domed); }
  /** Where a place in a passage is on the loom. */
  private from(line: Line, x: number, y: number): [number, number] { return [line.x + x * line.cos - y * line.sin, line.y + x * line.sin + y * line.cos]; }
  /** And one so far along its thread. */
  private out(line: Line, long: number) { return this.run === "across" ? this.from(line, long, 0) : this.from(line, 0, long); }
  /** Draw in a passage's own place, turned as it is. */
  private within(line: Line, draw: () => void) {
    const { ctx } = this;
    ctx.save();
    if (line.heart && this.bent) { ctx.transform(...line.plane); ctx.translate(-line.heart[0], -line.heart[1]); } else { ctx.translate(line.x, line.y); if (line.turn) ctx.rotate(line.turn); }
    draw();
    ctx.restore();
  }
  private follows(way: Piece, piece: Piece) { return way.up!.knot === piece.up!.knot || way.up!.key === piece.up!.key; }

  /** Take up what is written on the sheets, or lay it down again. A lantern is let down for it from the bough, and drawn up to that when
   * it has been taken off. */
  rise(up: boolean, sheets: Sheets) {
    this.sheets = sheets.letters;
    this.rising = up ? 1 : 0;
    this.over = null;
    this.land();
    if (this.curled) {
      if (up && this.up === 0) {
        this.curling = this.bent = this.domed = 1;
        this.hoist = this.calm ? 1 : 0;
        this.hung_ = 0;
        for (const line of this.lines.values()) { line.open = 0; line.flat = true; if (!line.heart) line.whole = 0; }
      }
      this.hoists = up ? 1 : 0;
      // (Its petals open one after another as it comes, that of the verse on the page first; and shut as it goes.)
      let n = 0;
      for (const piece of this.pieces) if (piece.up) this.lines.get(piece.key)!.wait = !up ? 0.1 + 0.03 * piece.order : this.late + (piece.on ? 0 : 0.2 + 0.1 * (n += 1));
    }
    if (!this.calm) this.carry(sheets, !up);
    const { at: [x, y, k] } = this.eye;
    if (!this.curled) for (const piece of this.pieces) for (const bead of piece.beads) {
      const on = sheets.letters.get(bead.key), now = this.beads.get(bead.key)!, { at } = now.line.soft, there = on && [(on.x - x) / k - at[0], (on.y - y) / k - at[1], on.size / k, on.size / k] as const;
      if (up) {
        now.shown = there ? 1 : 0;
        now.wait = there ? 0.05 + bead.at * 0.3 : 0.55 + bead.at * 0.3;
        if (there) { now.soft.at.set(there); now.soft.still = false; }
      } else {
        now.wait = there ? 0.02 + bead.at * 0.2 : 0;
        if (there) now.soft.head(...there);
      }
    }
    if (this.calm) this.up = this.rising;
  }
  /** How long it is yet until a lantern has come down far enough to open, s. */
  get late() { return this.hoists ? Math.max(0, 0.4 - this.hoist) * LOWERS : 0; }

  // --- between the sheets and here ----------------------------------------------------------------------------------
  /** Send off what stands both there and here, one word after another. (Its characters are on their threads by themselves: only to a
   * petal are they carried.) */
  private carry({ letters, words }: Sheets, back: boolean) {
    const { ctx, curled } = this, takes = back ? 0.84 : 1.14;
    this.flown = 0;
    ctx.font = this.roman;
    const { fontBoundingBoxAscent: over, fontBoundingBoxDescent: under } = ctx.measureText("x"), sits = (over - under) / 2;
    for (const piece of this.pieces) {
      const line = this.lines.get(piece.key)!, { key } = piece, red = piece.who === "you", own = words.get(key) ?? [], said = piece.lines.join(" ").split(" "), beads = curled ? piece.beads.filter((bead) => letters.has(bead.key)) : [];
      const wait = (at: number, many: number) => (back ? 0.02 + 0.2 * at : (red ? 0.03 : 0.24) + Math.min(0.55, many * 0.05) * at);
      if (own.length) line.words = new globalThis.Set([...own.keys()].filter((n) => own[n]));
      if (beads.length) line.letters = new globalThis.Set(beads.map(({ i }) => i));
      own.forEach((one, n) => { if (!one) return; const { x, y, size, wide, upright } = one, s = size / WORDS; this.aloft.push({ key, n, bead: null, text: said[n], from: [s, 0, 0, s, x, y + sits * s], wide, upright, wait: wait(n / own.length, own.length), takes, red, tone: null, left: null }); });
      for (const bead of beads) { const { x, y, size, tone } = letters.get(bead.key)!; this.aloft.push({ key, n: bead.i, bead, text: "", from: [size, 0, 0, size, x, y], wide: 0, upright: true, wait: wait(bead.at, beads.length / 2), takes, red, tone, left: null }); }
    }
  }
  /** All of it is where it belongs. */
  private land() { this.aloft = []; for (const line of this.lines.values()) line.words = line.letters = null; }
  /** Every word of what a passage says, by the left end of its line, in the passage's own place: on its petal, or over its thread. */
  private words_in(line: Line, set = line.set): readonly { text: string; x: number; y: number }[] {
    const many = line.lines.length, lines = this.curled && set ? set.lines.map(({ text, x, y }) => ({ text, x: x - this.measure(text) / 2, y: y + 5.5 })) : line.lines.map((text, n) => ({ text, x: 1, y: -RISE - (many - 1 - n) * LINE + this.sag(line, 60) * 0.5 }));
    return lines.flatMap(({ text, x, y }) => { let before = ""; return text.split(" ").map((word) => { before += word; const at = { text: word, x: x + this.measure(before) - this.measure(word), y }; before += " "; return at; }); });
  }
  /** Draw what is on its way, over all the rest. It leaves as it was, and comes in as it will be: on a sheet the English is large and
   * upright, and here it is small and in italics; and where the characters aren't written out here, they go into the word they became. */
  private flying(dt: number, inks: Inks) {
    if (!this.aloft.length) return;
    const { ctx, dpr, curled } = this, { x: ox, y: oy, k } = this.view, back = !this.rising, places = new Map<Line, ReturnType<Loom["words_in"]>>(), lit = curled && this.lit;
    let left = false;
    this.flown += dt;
    ctx.textAlign = "left";
    for (const one of this.aloft) {
      const { key, n, bead, text, from, wide, upright, wait, takes, red, tone: own_ } = one;
      const line = this.lines.get(key), run = Math.max(0, Math.min(1, (this.flown - wait) / takes));
      if (!line) continue;
      if (run < 1) left = true; else if (!back) { (bead ? line.letters : line.words)?.delete(n); continue; }
      const eased = run < 0.5 ? 4 * run ** 3 : 1 - (2 - 2 * run) ** 3 / 2, t = back ? 1 - eased : eased, { set, heart, plane } = line, words = places.get(line) ?? this.words_in(line);
      places.set(line, words);
      // Where it is to be here, and how large: a word as it is set, and a character in its column, or in the middle of the word it became.
      const own = bead && set?.at.get(bead.key), into = bead && !own ? words[Math.min(words.length - 1, Math.floor(bead.at * words.length))] : words[n], [px, py] = own ?? (into ? [into.x + (bead ? this.measure(into.text) / 2 : 0), into.y - (bead ? 5 : 0)] : [0, 0]), size = !bead ? 1 : !own ? 13 : heart && this.run === "across" ? 18 : 21;
      const [a, b, c, d, x, y] = curled ? plane : [line.cos, line.sin, -line.sin, line.cos, line.x, line.y], large = curled && heart ? PANEL : 1, s = size * large * k, to: Plane = one.left ?? [a * s, b * s, c * s, d * s, (x + (a * px + c * py) * large) * k + ox, (y + (b * px + d * py) * large) * k + oy];
      if (back) one.left = to;
      // (For most of the way it is as small as it is here, so that they pass each other without a crush.)
      const near = smooth(0, 0.62, t), [m0, m1, m2, m3, mx, my] = to.map((end, i) => mix(from[i], end, i < 4 ? near : t)), dx = to[4] - from[4], arc = 4 * t * (1 - t), seen = bead && !own ? 1 - smooth(0.06, 0.42, t) : mix(1, line.whole, back ? 1 - smooth(0, 0.5, run) : smooth(0.7, 1, t));
      if (seen < 0.01) continue;
      // (It is taken up in a low arc, and leans into that.)
      const tone = between(own_ ?? (red ? inks.red : inks.ink), !red ? inks.ink : lit ? LIT : inks.red, Math.round(t * 8) / 8);
      ctx.save();
      ctx.setTransform(m0 * dpr, m1 * dpr, m2 * dpr, m3 * dpr, mx * dpr, (my - Math.min(70, Math.hypot(dx, to[5] - from[5]) * 0.14) * arc) * dpr);
      ctx.rotate(0.1 * arc * Math.sign(dx || 1) * (t < 0.5 ? -1 : 1) * Math.abs(1 - 2 * t));
      if (bead) { ctx.globalAlpha = seen; ctx.drawImage(this.letter(bead.id, tone, m0 > 30), -0.75, -0.75, 1.5, 1.5); }
      else {
        const slim = this.measure(text), across = mix(wide / from[0], slim, near), over = upright ? smooth(0.2, 0.8, t) : 1, write = (font: string, much: number) => { if (much < 0.01) return; ctx.save(); ctx.font = font; ctx.scale(across / ctx.measureText(text).width, 1); ctx.globalAlpha = seen * much; ctx.fillText(text, 0, 0); ctx.restore(); };
        ctx.fillStyle = tone;
        write(this.roman, 1 - over);
        write(this.words, over);
      }
      ctx.restore();
    }
    if (!left && !back) this.land();
  }

  // --- the view -----------------------------------------------------------------------------------------------------
  /** Where the loom's own middle is, and how large everything is: now, and where that is going. */
  get view() { const { at: [x, y, k] } = this.eye; return { x, y: y - this.lifted, k }; }
  get bound() { const { to: [x, y, k] } = this.eye; return { x, y, k }; }
  look(x: number, y: number, k: number, now = false) { this.eye.head(x, y, k); if (now || this.calm) this.eye.stay(); }
  move(dx: number, dy: number) { const { at: [x, y, k] } = this.eye; this.look(x + dx, y + dy, k, true); }
  /** Come nearer to a point of the screen, or go farther from it. */
  zoom(by: number, x: number, y: number, now = true) {
    const { at, to } = this.eye, [fx, fy, fk] = now ? at : to, k = Math.max(this.curled ? WHOLE : FARTHEST, Math.min(NEAREST, fk * by));
    this.look(x - ((x - fx) / fk) * k, y - ((y - fy) / fk) * k, k, now);
  }
  /** What some passages cover. */
  cover(pieces: readonly Piece[]): Box | null {
    if (!pieces.length) return null;
    return { l: Math.min(...pieces.map(({ box }) => box[0])), t: Math.min(...pieces.map(({ box }) => box[1])), r: Math.max(...pieces.map(({ box }) => box[2])), b: Math.max(...pieces.map(({ box }) => box[3])) };
  }
  /** Look at a part of it: all of that if it can be read at that size, or else its beginning. */
  see(box: Box, least: number, most: number, now = false) {
    const { room, run } = this, wide = room.r - room.l, high = room.b - room.t, k = Math.max(least, Math.min(most, wide / (box.r - box.l), high / (box.b - box.t))), fits = (long: number, there: number) => long * k <= there + 1;
    const x = fits(box.r - box.l, wide) || run === "down" ? room.l + wide / 2 - ((box.l + box.r) / 2) * k : room.l - box.l * k;
    const y = fits(box.b - box.t, high) || run === "across" ? room.t + high / 2 - ((box.t + box.b) / 2) * k : room.t - box.t * k;
    this.look(x, y, k, now);
  }
  /** The passage that is being looked at: the one in hand, or the nearest to the middle. */
  looked(): Piece | null {
    const { x, y, k } = this.view, { l, t, r, b } = this.room, off = ({ box }: Piece) => Math.hypot(((box[0] + box[2]) / 2) * k + x - (l + r) / 2, ((box[1] + box[3]) / 2) * k + y - (t + b) / 2);
    return this.pieces.find(({ key }) => key === this.picked) ?? this.pieces.filter(({ ghost }) => ghost < 0).sort((one, two) => off(one) - off(two))[0] ?? null;
  }
  /** Move no farther than it takes to have something in sight. */
  show(box: Box, now = false) {
    const { x, y, k } = this.bound, { room } = this, over = (from: number, to: number, l: number, r: number) => (to - from > r - l || from < l ? l - from : to > r ? r - to : 0);
    const dx = over(box.l * k + x, box.r * k + x, room.l, room.r), dy = over(box.t * k + y, box.b * k + y, room.t, room.b);
    if (dx || dy) this.look(x + dx, y + dy, k, now);
  }
  /** Keep the threads from being lost sight of. */
  keep() {
    if (!this.eye.still || !this.pieces.length || this.lifted) return;
    const { x, y, k } = this.view, { room } = this, all = this.whole, mx = (room.r - room.l) * 0.35, my = (room.b - room.t) * 0.35;
    const tx = Math.max(room.l + mx - all.r * k, Math.min(room.r - mx - all.l * k, x)), ty = Math.max(room.t + my - all.b * k, Math.min(room.b - my - all.t * k, y));
    if (Math.abs(tx - x) + Math.abs(ty - y) > 0.5) this.look(tx, ty, k);
  }

  // --- the hand -----------------------------------------------------------------------------------------------------
  /** What is under a point of the screen: a passage, and the character of it if there is one that near. */
  at(sx: number, sy: number, slack: number): { piece: Piece; bead: Bead | null } | null {
    if (this.up < 0.8) return null;
    if (this.curled) {
      const wx = (sx - this.view.x) / this.view.k, wy = (sy - this.view.y) / this.view.k, petal = this.shapes.findLast(({ edge, box }) => within(edge, box, wx, wy));
      if (petal) return { piece: petal.piece, bead: null };
      for (const piece of this.pieces) if (!piece.up) { const line = this.lines.get(piece.key)!, { at } = this.rings.get(piece.key)!, [, , , , px, py] = line.plane; if (line.faces > 0.4 && Math.hypot((wx - px) / line.faces, wy - py) < at[3]) return { piece, bead: null }; }
      return null;
    }
    const { x, y, k } = this.view, wx = (sx - x) / k, wy = (sy - y) / k, pad = 5 / k;
    let near = slack / k, found: { piece: Piece; bead: Bead | null } | null = null;
    for (const piece of this.pieces) {
      // (In the passage's own place, as it is turned.)
      const { x: ox, y: oy, cos, sin } = this.lines.get(piece.key)!, px = (wx - ox) * cos + (wy - oy) * sin, py = (wy - oy) * cos - (wx - ox) * sin, l = piece.box[0] - piece.x, t = piece.box[1] - piece.y, r = piece.box[2] - piece.x, b = piece.box[3] - piece.y;
      if (px < l - pad - near || px > r + pad + near || py < t - pad || py > b + pad + near) continue;
      if (px >= l - pad && px <= r + pad && py <= b + pad && !found) found = { piece, bead: null };
      for (const bead of piece.beads) {
        if (!bead.size) continue;
        const { at } = this.beads.get(bead.key)!.soft, away = Math.hypot(at[0] - px, at[1] - py);
        if (away < near) { near = away; found = { piece, bead }; }
      }
    }
    return found;
  }
  stir(x: number, y: number, vx: number, vy: number) {
    const { view: { k }, run, hand } = this;
    // A hand that is drawn across the threads plucks them.
    if (run === "across" && !this.bent && !this.calm && k > 0.4 && Math.abs(vy) > 160) for (const piece of this.pieces) {
      const line = this.lines.get(piece.key)!, { at } = line.soft, ty = at[1] * k + this.view.y, tx = at[0] * k + this.view.x;
      if ((hand.y - ty) * (y - ty) < 0 && x > tx && x < tx + at[6] * k) line.hum += Math.max(-70, Math.min(70, vy * 0.05));
    }
    this.hand = { x, y, vx: Math.max(-1400, Math.min(1400, vx)), vy };
    if (this.curled) { const { at } = this.rings.get(this.main)!, size = at[6] * k; this.tilt.tx = Math.max(-1, Math.min(1, (x - this.view.x - at[4] * k) / size)) * 0.07; this.tilt.ty = Math.max(-1, Math.min(1, (y - this.view.y - at[5] * k) / size)) * 0.05; }
  }
  /** Whether its words can be read as large as it is, and as it is turned. */
  legible(piece: Piece) { const line = this.lines.get(piece.key)!; return this.curled ? this.words_(this.view.k * (1 + LIFTS * line.lift)) * line.whole > 0.6 : this.view.k > 0.46; }
  /** Where a passage is on the screen: about its middle, or all the words of it that can be read on its petal. */
  spotOf(piece: Piece): Box {
    const line = this.lines.get(piece.key)!, { x, y, k } = this.view, long = this.curled ? line.soft.at[8] : piece.long, [mx, my] = this.curled ? [line.plane[4], line.plane[5]] : this.out(line, long / 2), r = Math.min(this.curled ? 60 : 18, (long / 2) * k);
    const spot: Box = { l: mx * k + x - r, t: my * k + y - r, r: mx * k + x + r, b: my * k + y + r };
    if (!this.curled || !line.set || !this.legible(piece)) return spot;
    const [a, b, c, d, px, py] = line.plane, large = (line.heart ? PANEL : 1) * k;
    for (const [wx, wy] of line.set.marks) {
      const at = px * k + x + (a * wx + c * wy) * large, down = py * k + y + (b * wx + d * wy) * large;
      spot.l = Math.min(spot.l, at - 6); spot.r = Math.max(spot.r, at + 6); spot.t = Math.min(spot.t, down - 6); spot.b = Math.max(spot.b, down + 6);
    }
    return spot;
  }
  /** Where a character is on the screen. */
  placeOf(bead: Bead): [number, number] {
    const now = this.beads.get(bead.key), { x, y, k } = this.view;
    if (!now) return [(bead.piece.x + bead.x) * k + x, (bead.piece.y + bead.y) * k + y];
    if (this.curled && !now.line.heart) return [now.line.plane[4] * k + x, now.line.plane[5] * k + y];
    const [bx, by] = this.from(now.line, now.soft.at[0] + now.swing * (1 - this.turn), now.soft.at[1]);
    return [bx * k + x, by * k + y];
  }

  // --- drawing ------------------------------------------------------------------------------------------------------
  private letter(id: number, tone: string, large: boolean) {
    const key = `${id}${tone}${large}`, had = this.letters.get(key);
    if (had) return had;
    // (About as large as it is mostly drawn: one much larger would come out jagged.)
    const canvas = document.createElement("canvas"), unit = Math.round((large ? 44 : 25) * this.dpr), side = Math.ceil(unit * 1.5), ctx = canvas.getContext("2d")!;
    canvas.width = canvas.height = side;
    ctx.fillStyle = tone;
    ctx.font = `400 ${unit}px ${this.chinese}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(LETTERS[id], side / 2, side / 2 + 0.05 * unit);
    this.letters.set(key, canvas);
    return canvas;
  }
  private petal(kind: number, turn: number) {
    const key = `${kind} ${turn} ${this.night}`, had = this.petals.get(key);
    if (had) return had;
    const canvas = document.createElement("canvas"), side = 96, ctx = canvas.getContext("2d")!, [foot, middle, rim] = KINDS[kind].pigment;
    canvas.width = canvas.height = side;
    ctx.translate(48, 48);
    ctx.rotate((turn / TURNS) * Math.PI * 2);
    ctx.scale(0.86, 0.86);
    ctx.translate(-49, -46);
    const wash = ctx.createRadialGradient(30, 72, 4, 46, 50, 52);
    wash.addColorStop(0, this.night ? foot : middle);
    wash.addColorStop(0.55, this.night ? middle : rim);
    wash.addColorStop(1, this.night ? foot : middle);
    ctx.fillStyle = wash;
    ctx.beginPath();
    ctx.moveTo(12, 78);
    ctx.bezierCurveTo(4, 44, 22, 10, 58, 9);
    ctx.bezierCurveTo(64, 13, 70, 12, 80, 14);
    ctx.bezierCurveTo(82, 24, 86, 28, 87, 34);
    ctx.bezierCurveTo(90, 68, 56, 96, 12, 78);
    ctx.fill();
    this.petals.set(key, canvas);
    return canvas;
  }

  /** Draw it as it is after `dt` seconds more. `pen` is how far a verse that is being written has got (under 0 for none). Says
   * whether anything but the wind is moving. */
  draw(dt: number, pen: number) {
    const { ctx, dpr } = this, inks = INKS[this.night ? "night" : "day"], step = this.calm ? 9 : dt;
    this.time += this.calm ? 0 : dt;
    this.up = this.calm ? this.rising : Math.max(0, Math.min(1, this.up + (this.rising ? dt / 1.15 : -dt / HOISTS)));
    if (this.hoist !== this.hoists && this.rings.size) {
      this.hoist = this.calm ? this.hoists : Math.max(0, Math.min(1, this.hoist + (this.hoists ? dt / LOWERS : -dt / HOISTS)));
      this.lifted = (1 - this.hoist) ** 2.4 * Math.max(0, this.bed.b * this.eye.at[2] + this.eye.at[1] + 30);
    }
    const across = this.run === "across" ? 1 : 0;
    this.turn = this.calm ? across : Math.max(0, Math.min(1, this.turn + (across ? dt : -dt) / 0.95));
    this.dim = ease(this.dim, this.held ? 1 : 0, step, 0.16);
    const round_ = this.curled ? 1 : 0, curling = this.curling !== round_;
    if (!this.calm) { this.curling = Math.max(0, Math.min(1, this.curling + (round_ ? dt / 1.9 : -dt / 1.35))); this.bent = this.curling ** 3 * (this.curling * (this.curling * 6 - 15) + 10); this.domed = smooth(0.52, 1, this.curling); }
    // (As it closes it swings round on its thread and back, so that it is seen to be round.)
    this.hung_ = this.curled && this.domed > 0 ? this.hung_ + dt : 0;
    const airs = this.calm ? 0 : this.domed * (0.35 + 0.65 * this.wind), swung = this.calm ? 0 : 0.46 * Math.sin(this.hung_ * 2.3) * Math.exp(-this.hung_ / 1.15);
    this.tilt.x += (this.tilt.tx - this.tilt.x) * (1 - Math.exp(-dt / 0.35));
    this.tilt.y += (this.tilt.ty - this.tilt.y) * (1 - Math.exp(-dt / 0.35));
    for (const [ring, spin] of this.spins) {
      if (!round_ && this.domed < 0.12) spin.rest(true);
      const still = !spin.step(round_ ? dt : dt * 2.4, this.calm);
      if (still && spin.still > 1.8 && round_ && this.domed === 1 && !this.held_) this.settle(ring, spin);
      this.turns.set(ring, spin.axes(swung + airs * (0.05 * Math.sin(this.time * 0.42) + this.tilt.x), airs * (0.028 * Math.sin(this.time * 0.31 + 1) + this.tilt.y)));
    }
    let moving = this.eye.go(step, curling ? 0.55 : this.alone ? 1.6 : 0.34) || this.up !== this.rising || this.turn !== across || curling;
    if (this.step(step, pen)) moving = true;
    for (const ring of this.rings.values()) if (ring.go(step, 0.4)) moving = true;
    this.swing(dt);
    for (const line of this.lines.values()) this.seat(line);
    for (const { line } of this.gone) this.seat(line);
    const { x, y, k } = this.view, [width, height] = this.size, sight: Box = { l: -x / k - 40, t: -y / k - 40, r: (width - x) / k + 40, b: (height - y) / k + 40 };
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
    ctx.setTransform(k * dpr, 0, 0, k * dpr, x * dpr, y * dpr);
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.textAlign = "left";
    ctx.imageSmoothingQuality = "high";
    this.lanterns(dt, k, inks);
    const seen = this.pieces.filter((piece) => { const { at } = this.lines.get(piece.key)!.soft, dx = at[0] - piece.x, dy = at[1] - piece.y, [l, t, r, b] = piece.box; return !this.settled || this.bent > 0 || (r + dx > sight.l && l + dx < sight.r && b + dy > sight.t && t + dy < sight.b); });
    for (const piece of seen) this.wash(piece, inks);
    // (The red thread lies over the others.)
    for (const red of [false, true]) for (const piece of this.pieces) if (piece.on === red) this.thread(piece, inks, sight);
    for (const one of this.gone) { one.left = Math.max(0, one.left - dt / (one.falls ? 0.75 : 0.22)); this.leave(one, dt, inks); }
    this.gone = this.gone.filter(({ left }) => left > 0);
    for (const piece of seen) this.hung(piece, inks, k);
    for (const piece of seen) this.said(piece, inks, k);
    this.flying(dt, inks);
    if (this.past) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.globalAlpha = smooth(0, 1, this.past.left);
      ctx.drawImage(this.past.canvas, 0, 0);
      this.past.left -= dt / 0.5;
      if (this.past.left <= 0) this.past = null;
    }
    ctx.globalAlpha = 1;
    return moving || this.gone.length > 0;
  }
  private get settled() { return this.turn === 0 || this.turn === 1; }

  /** Carry everything on toward where it belongs. */
  private step(dt: number, pen: number) {
    let moving = false;
    const down = this.rising === 0, across = this.run === "across";
    for (const piece of this.pieces) {
      const line = this.lines.get(piece.key)!, far = this.reach(piece, line);
      if (line.soft.go(dt, this.settled ? 0.3 : 0.44)) moving = true;
      if (line.wait > 0) { line.wait -= dt; moving = true; } else if (line.grow < 1) { line.grow = Math.min(1, line.grow + dt / line.takes); moving = true; }
      if (line.led >= 0) {
        // (Its thread is drawn out by the characters as they land.)
        const { beads } = piece, landed = pen < 0 ? 1 : beads.filter(({ key }) => this.beads.get(key)!.lands <= pen).length / Math.max(1, beads.length);
        line.led = ease(line.led, landed, dt, 0.12);
        if (pen < 0 && line.led === 1) line.led = -1;
        moving = true;
      }
      line.red = ease(line.red, piece.on ? 1 : 0, dt, 0.16);
      line.lit = ease(line.lit, this.picked === piece.key ? 1 : this.over === piece ? 0.55 : 0, dt, 0.09);
      line.read = ease(line.read, line.said ? 1 : 0, dt, 0.2);
      line.plain = ease(line.plain, piece.on ? 1 : mix(0.12, 1, smooth(230, 60, Math.hypot(line.soft.to[0] - line.soft.at[0], line.soft.to[1] - line.soft.at[1]))), dt, 0.09);
      if (line.set) {
        const reads = across && line.says ? 1 : 0;
        if (line.open < 0.5 && !line.heart) line.spoken = reads;
        else if (line.spoken !== reads && line.led < 0) { if (line.pause > 0) line.pause -= dt; else line.spoken = Math.max(0, Math.min(1, line.spoken + (reads ? dt : -dt) / CHANGES)); moving = true; }
      }
      line.lift = ease(line.lift, this.curled && this.domed === 1 && this.picked === piece.key && !line.heart ? 1 : 0, dt, 0.16);
      // (They open one after another round the lantern as it closes, and shut again as that is opened out.)
      const opens = this.hoists ? line.grow === 1 && line.wait <= 0 && this.curling > 0.14 + 0.34 * this.aside(line) : line.wait > 0;
      if (line.open !== (opens ? 1 : 0)) { line.open = ease(line.open, opens ? 1 : 0, dt, opens ? 0.26 : 0.17); moving = true; }
      line.hum += (-line.pluck * 900 - line.hum * 5.5) * dt;
      line.pluck += line.hum * dt;
      if (Math.abs(line.pluck) + Math.abs(line.hum) * 0.02 < 0.01) line.pluck = line.hum = 0;
      for (const bead of piece.beads) {
        const now = this.beads.get(bead.key)!;
        if (now.wait > 0) { now.wait -= dt; moving = true; if (now.shown === 1) continue; }
        if (now.soft.go(dt, down ? 0.26 : this.up < 1 ? 0.42 : this.settled ? 0.28 : 0.46)) moving = true;
        // It is there once the thread has come as far, or, in a verse that is being written, when its petal lands.
        const there = down ? this.sheets.has(bead.key) : now.wait > 0 ? false : now.lands >= 0 && pen >= 0 ? pen >= now.lands : far.link > 0.98 && far.along >= bead.at * piece.long * 0.94;
        if (now.shown !== (there ? 1 : 0)) { now.shown = ease(now.shown, there ? 1 : 0, dt, there ? 0.11 : 0.15); moving = true; }
      }
    }
    return moving;
  }
  /** How far round its flower something stands, from 0 to 1. */
  private aside({ soft: { at: [x, y] }, ring }: Line) { const of = this.rings.get(ring)?.at; return of ? Math.max(0, Math.min(1, 0.5 + ((this.run === "across" ? y : -x) - of[0]) / of[1])) : 0; }
  /** How far a thread has grown: along what it goes on from, along its own way from there, and along the passage. */
  private reach(piece: Piece, line: Line) {
    const { at } = line.soft, up = piece.up && this.lines.get(piece.up.key), before = up ? Math.hypot(up.soft.at[4] - up.soft.at[2], up.soft.at[5] - up.soft.at[3]) : 0, link = up ? Math.hypot(at[0] - up.soft.at[0] - up.soft.at[4], at[1] - up.soft.at[1] - up.soft.at[5]) * 1.08 : 0;
    const led = line.led >= 0, come = (1 - (1 - line.grow) ** 2) * (before + link + (led ? 0 : at[6]));
    return { before: before ? Math.min(1, come / before) : 1, link: link ? Math.max(0, Math.min(1, (come - before) / link)) : 1, along: led ? (line.grow === 1 ? line.led * at[6] : 0) : line.grow === 1 ? at[6] : Math.max(0, come - before - link) };
  }

  /** What the wind does. Where the characters hang one from another, each is held by those above and below it, so that what is
   * done to one runs along to the others; below a thread each swings by itself. */
  private swing(dt: number) {
    const { hand, wind, time, run } = this, { x, y, k } = this.view;
    if (this.calm || !dt) return;
    if (k < 0.42 || this.bent) { hand.vx = 0; return; }
    const reach = 74 / k, hx = (hand.x - x) / k, hy = (hand.y - y) / k, push = hand.vx * 0.055, down = run === "down", steps = Math.max(1, Math.ceil(dt * 75)), h = dt / steps, [, height] = this.size;
    for (const piece of this.pieces) {
      const line = this.lines.get(piece.key)!, { at } = line.soft, top = at[1] * k + y;
      if ((!down && !piece.on) || top > height + 60 || top + at[6] * k < -60) continue;
      const nows = piece.beads.map(({ key }) => this.beads.get(key)!), place = at[0] * 0.011 + at[1] * 0.004;
      const breeze = nows.map(({ soft }) => (down ? 1.2 + 6 * Math.min(1, soft.at[1] / 260) : 2.6) * (0.35 + wind * 0.65) * (Math.sin(time * 0.95 + place + soft.at[0] * 0.02 - soft.at[1] * 0.005) + 0.45 * Math.sin(time * 2.1 + place * 1.7 + soft.at[0] * 0.05 - soft.at[1] * 0.009)));
      const pushed = nows.map(({ soft, swing }) => (push ? push * 62 * Math.exp(-(((at[0] + soft.at[0] + swing - hx) / reach) ** 2) - ((at[1] + soft.at[1] - hy) / (reach * 1.5)) ** 2) : 0));
      for (let n = 0; n < steps; n += 1) nows.forEach((now, i) => {
        const { over } = piece.beads[i], above = down && over ? nows[i - 1].swing : 0, below = down && piece.beads[i + 1]?.over === piece.beads[i] ? nows[i + 1].swing : now.swing;
        now.run += ((breeze[i] - now.swing) * (down ? 9 : 26) + (down ? (above + below - 2 * now.swing) * 260 : 0) + pushed[i] - now.run * (down ? 3.2 : 2.6)) * h;
        now.swing = Math.max(-70, Math.min(70, now.swing + now.run * h));
      });
    }
    hand.vx *= Math.exp(-dt * 9);
    if (Math.abs(hand.vx) < 4) hand.vx = 0;
  }

  /** How much of a passage is seen: less while another is held. */
  private much(piece: Piece) { return this.held && piece.ghost < 0 && !this.about(piece) ? 1 - 0.62 * this.dim : 1; }
  /** How much is seen of what is at some height: nothing behind the blossoms of the bough. (The threads go on up to that.) */
  private clear(y: number) { const { room: { t } } = this, at = y * this.view.k + this.view.y; return this.up < 1 ? 1 : Math.max(this.bent, smooth(t - 34, t - 8, at)); }
  /** Whether a passage is part of what is held: what leads to it, or what it was. */
  private about(piece: Piece) { return piece.beads.some(({ key }) => key === this.held) || piece.kids.some((kid) => kid.ghost >= 0); }
  /** How far under its thread a place along it lies, for its own weight and for being plucked. */
  private sag(line: Line, along: number) { const long = line.soft.at[6] || 1, t = Math.max(0, Math.min(1, along / long)); return 4 * t * (1 - t) * (Math.min(4, long * 0.008) + line.pluck); }

  private paints = new Map<string, HTMLCanvasElement>();
  /** Whether what is written on a lantern has a light behind it. */
  private get shows() { return this.curled && this.domed === 1 ? 1 : this.up; }
  private get lit() { return this.night && this.domed > 0.5 && this.silk !== null; }
  /** How well the words on a petal can be read, from as far off as they are. */
  private words_(k: number) { return smooth(0.54, 0.62, k); }
  private shown_ = false;
  /** The lanterns: the petals round their backs first, then the paper and what is written on it, and then those to the front, each
   * under those that are nearer to the heart, with its own thread and words. */
  private lanterns(dt: number, k: number, inks: Inks) {
    const { ctx, silk, night, view, domed, shows: up } = this;
    this.shapes = [];
    if (!this.bent) { if (this.shown_) { silk?.draw(this.rows, 0, view, 0, 0, night, dt); this.shown_ = false; } return; }
    this.shown_ = true;
    const list: { line: Line; piece: Piece; there: number }[] = [], add = (piece: Piece, line: Line, there: number) => { if (line.heart || line.open <= 0.01 || !this.rings.has(line.ring)) return; const seen = there * this.faint(line); if (seen > 0.01) list.push({ line, piece, there: seen }); };
    for (const piece of this.pieces) add(piece, this.lines.get(piece.key)!, 1);
    for (const { piece, line, words, left } of this.gone) if (!words) add(piece, line, left);
    if (this.rows.length < (list.length * 2 + this.rings.size) * EACH) this.rows = new Float32Array((list.length * 2 + this.rings.size + 64) * EACH);
    const { rows } = this, behind = ({ line }: (typeof list)[number]) => line.front < 0 && domed > 0.5;
    let n = 0;
    const put = (line: Line, a: V3, b: V3, c: V3, long: number, wide: number, lies: number, what: number, there: number, own = 0, shape = 0) => { const { at } = this.rings.get(line.ring)!; rows.set([...a, long, ...b, wide, ...c, lies, at[4], at[5], at[6], line.open, line.tones[0], line.tones[1], shape, what, Math.max(line.lit, line.lift), line.red, own, there * up], n * EACH); n += 1; };
    const lay = ({ line, piece, there }: (typeof list)[number], shade: boolean) => {
      const own = (piece.knot * 0.618 + piece.first * 0.37) % 1, shape = shapeOf(piece), larger = 1 + LIFTS * line.lift, { at: [, , , , , , , , long, wide] } = line.soft, all = [line.foot, line.up, line.way, long * larger, wide * larger, line.lies] as const;
      if (!silk) { this.paint(line, shape, there); return; }
      if (shade) put(line, ...all, 0, there * line.open * domed ** 3, own, shape);
      put(line, ...all, 1, there * Math.min(1, line.open * 1.6), own, shape);
    };
    // (The one that is lifted off lies over them all; then the one that is being read, and the rest of its poem.)
    const over = (piece: Piece) => (piece.key === reads ? 2 : piece.on && piece.ghost < 0 ? 1 : 0), reads = this.lines.has(this.faced) ? this.faced : this.pieces.findLast(({ on, ghost, up: from }) => on && ghost < 0 && from)?.key;
    const back = list.filter(behind).sort((a, b) => a.line.soft.at[7] - b.line.soft.at[7]), front = list.filter((one) => !behind(one)).sort((a, b) => a.line.lift - b.line.lift || over(a.piece) - over(b.piece) || b.line.soft.at[7] - a.line.soft.at[7]);
    if (silk) for (const one of back) lay(one, false);
    for (const key of this.rings.keys()) { const line = this.lines.get(key), turn = this.turns.get(key); if (silk && line && turn && domed > 0.02) { const { at } = this.rings.get(key)!; put(line, ...turn, 0, 0, 0, 2, domed, (at[3] + 14) / at[6]); } }
    for (const [key, { at }] of this.rings) this.hangs(key, at, k, inks);
    const hearts = this.pieces.filter(({ up: from }) => !from);
    for (const one of front) { const edge = this.edge(one.line, shapeOf(one.piece)); if (edge) this.shapes.push({ piece: one.piece, line: one.line, ...edge }); }
    this.covered(dt, hearts, k);
    for (const heart of hearts) this.written(heart, this.lines.get(heart.key)!, k, inks);
    // (What ties them lies on the paper, under all of them: it would go across their words.)
    for (const { piece, line } of this.shapes) this.tie(piece, line, k, inks);
    for (const { piece, line, edge } of this.shapes) {
      // Whatever it lies over is hidden by it.
      ctx.globalCompositeOperation = "destination-out";
      ctx.globalAlpha = line.open * smooth(0, 0.5, domed);
      ctx.beginPath();
      for (let i = 0; i < edge.length; i += 2) if (i) ctx.lineTo(edge[i], edge[i + 1]); else ctx.moveTo(edge[0], edge[1]);
      ctx.fill();
      ctx.globalCompositeOperation = "source-over";
      if (!silk) lay({ line, piece, there: 1 }, false);
      this.written(piece, line, k, inks);
    }
    // (And of those that have not opened yet, on their threads.)
    for (const piece of this.pieces) { const line = this.lines.get(piece.key)!; if (piece.up && line.open < 0.3 && !line.flat) this.written(piece, line, k, inks); }
    if (silk) { for (const one of front) lay(one, true); silk.draw(rows, n, view, this.calm ? 0 : this.time, this.calm ? 0 : this.wind, night, dt); }
    this.stamens(k, inks);
  }
  /** A petal's edge, as the screen has it; and, for one that can be read, how far in that comes while the petal stirs. */
  private edge(line: Line, shape: number): { edge: Float64Array; box: Box; least: Float64Array | null } | null {
    if (line.open < 0.3 || line.front < -0.55) return null;
    const { at } = this.rings.get(line.ring)!, edge = new Float64Array(EDGE.length * 4), box: Box = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity }, { plane: [, , , , mx, my] } = line, stirs = this.calm ? 0 : STIRS * this.wind;
    const least = line.set && stirs && this.domed > 0.7 && line.faces > 0.4 ? edge.slice() : null;
    EDGE.forEach((along, n) => { for (const side of [-1, 1]) {
      const [x, y] = this.seen(this.of(line, along, side * half(along, shape, side)).p, at), i = side < 0 ? n * 2 : edge.length - 2 - n * 2;
      edge[i] = x; edge[i + 1] = y;
      if (least) {
        let near = Math.hypot(x - mx, y - my);
        least[i] = x; least[i + 1] = y;
        for (const stir of [-stirs, stirs]) { const [sx, sy] = this.seen(this.of(line, along, side * half(along, shape, side), stir).p, at), far = Math.hypot(sx - mx, sy - my); if (far < near) { near = far; least[i] = sx; least[i + 1] = sy; } }
      }
      box.l = Math.min(box.l, x); box.r = Math.max(box.r, x); box.t = Math.min(box.t, y); box.b = Math.max(box.b, y);
    } });
    return { edge, box, least };
  }
  /** Which words lie under another petal, are turned too far away to be read, or go off the screen: those are not shown at all. (While
   * it is being turned, or they go aside, they stay until a good part of them is gone.) Of those that only run in under the bough, or
   * out at the foot, where all of it fades, a trace is left, so that the petal isn't taken for an empty one. */
  private covered(dt: number, hearts: readonly Piece[], k: number) {
    this.frames += 1;
    const { shapes, room, size: [width], eye: { at: [vx, vy] } } = this, sight: Box = { l: (5 - vx) / k, t: (room.t - 6 - vy) / k, r: (width - 5 - vx) / k, b: (room.b + 16 - vy) / k }, look = (line: Line, { marks }: Set, large: number, from: number, least = 0.5) => {
      const spin = this.spins.get(line.ring)!, turned = spin.still < 0.4 && !spin.turns, at = (of = marks) => { const [a, b, c, d, x, y] = line.plane.map((one, n) => (n < 4 ? one * large : one)); return of.map(([mx, my]) => [x + a * mx + c * my, y + b * mx + d * my] as const); }, own = from ? shapes[from - 1] : null;
      let there = at();
      if (own && this.domed > 0.7 && line.faces > 0.4) {
        const { plane, clears } = line, much = smooth(0.7, 1, this.domed), seen = shown(own.least ? { edge: own.least, box: own.box } : own, there, sight, OVER / k), { own: first, says: second, spoken } = line, fits = (of: Set) => kept(seen, plane[4], plane[5], at(of.marks));
        // (While they go from the one language to the other they are where the one and then the other fits.)
        const [dx, dy, small] = first && second && line.set !== (spoken === 0 ? first : spoken === 1 ? second : null) ? fits(first).map((one, n) => mix(one, fits(second)[n], smooth(0, 1, spoken))) : kept(seen, plane[4], plane[5], there);
        if (dx || dy || small < 1) { for (let n = 0; n < 4; n += 1) plane[n] *= mix(1, small, much); plane[4] += dx * much; plane[5] += dy * much; there = at(); }
        // From what lies over them they go aside if there is room for that, and come back once they would be clear of it there.
        if (!turned && (this.frames + from) % (line.free ? 5 : 20) === 0) {
          const lies = shapes.slice(from).filter(({ box, line: one }) => one !== line && box.l < own.box.r && box.r > own.box.l && box.t < own.box.b && box.b > own.box.t), [x, y, less] = clears.to, now = less < 1 ? there.map(([px, py]) => [plane[4] + (px - plane[4]) * less, plane[5] + (py - plane[5]) * less] as const) : there;
          // (Those that have gone aside stay where they are for as long as that will do.)
          if (!line.free || hidden(lies, now, x, y)) {
            const to = !line.free && isClear(lies, there) ? ([0, 0, 1] as const) : stepAside(seen, lies, plane[4], plane[5], there, line.soft.at[8] * 0.3);
            if (to) clears.head(...to);
            line.free = !!to;
          } else if ((x || y || less < 1) && isClear(lies, there)) clears.head(0, 0, 1);
        }
        if (this.calm || line.whole < 0.05) clears.stay(); else clears.go(dt, 0.5);
        const [x, y, less] = clears.at;
        if (x || y || less < 1) { for (let n = 0; n < 4; n += 1) plane[n] *= mix(1, less, much); plane[4] += x * much; plane[5] += y * much; there = at(); }
      }
      const all: Box = { l: Infinity, t: Infinity, r: -Infinity, b: -Infinity }, read = line.whole > 0.5, may = Math.floor(there.length * (!read ? 0.012 : turned || !line.clears.still ? 0.22 : 0.02));
      for (const [px, py] of there) { all.l = Math.min(all.l, px); all.r = Math.max(all.r, px); all.t = Math.min(all.t, py); all.b = Math.max(all.b, py); }
      // (While it closes or opens out they are all on their way.)
      const there_ = this.domed === 1;
      const runs = there_ && (all.t < sight.t || all.b > sight.b);
      let under = there_ && (!line.free && !turned || line.faces < (read ? least : least + 0.05) || all.l < sight.l || all.r > sight.r);
      if (there_ && !under) {
        // (Turned away, a petal bends out from under the words that are on it.)
        const over = shapes.slice(from).filter(({ box, line: one }) => one !== line && box.l < all.r && box.r > all.l && box.t < all.b && box.b > all.t);
        let gone = 0, off = 0;
        for (const [px, py] of there) { if (over.some(({ edge, box }) => within(edge, box, px, py))) gone += 1; if (own && !within(own.edge, own.box, px, py)) off += 1; }
        under = gone > may || off > may * 0.6;
      }
      // (What goes from the one language to the other is seen through that, while its words find their place.)
      if (read && line.own && line.says && line.spoken >= 0 && line.spoken !== Number(line.set === line.says)) return;
      line.whole = ease(line.whole, under ? 0 : runs ? TRACE : 1, this.calm ? 9 : dt, under || runs ? 0.09 : 0.16);
    };
    shapes.forEach(({ line }, n) => { if (line.set && this.words_(k * (1 + LIFTS * line.lift)) > 0) look(line, line.set, 1, n + 1); });
    for (const heart of hearts) { const line = this.lines.get(heart.key)!; if (line.set) look(line, line.set, PANEL, 0, 0.62); }
  }
  /** (Without WebGL: a petal that lies in one plane.) */
  private paint(line: Line, shape: number, there: number) {
    const { ctx, night, shows: up } = this, { soft: { at: [, , , , , , , , long, wide] }, open, tones: [first, second], ring } = line, key = `${first} ${second} ${shape} ${night}`, { at } = this.rings.get(ring)!, larger = 1 + LIFTS * line.lift;
    let paint = this.paints.get(key);
    if (!paint) this.paints.set(key, (paint = petal(first, second, shape, night)));
    const [a, b, c] = [0.05, 0.95, MIDDLE].map((along) => this.of(line, along)), [ax, ay] = this.seen(a.p, at), [bx, by] = this.seen(b.p, at), [cx, cy, less] = this.seen(c.p, at), side = cross(line.up, line.way), much = wide * open * larger * less;
    ctx.save();
    ctx.globalAlpha = open * there * up;
    ctx.transform((bx - ax) / 0.9, (by - ay) / 0.9, side[0] * much, side[1] * much, cx, cy);
    ctx.drawImage(paint, -MIDDLE, -0.5, 1, 1);
    ctx.restore();
  }
  /** The words of a passage that stand beside each other on its thread and on its petal too, with where they begin on either. */
  private phrases(line: Line, set: Set): readonly { text: string; x: number; y: number; to: readonly [number, number] }[] {
    if (line.runs?.set === set && line.runs.said === line.lines) return line.runs.list;
    const count = line.lines.length, words = (text: string) => { let to = 0; return text.split(" ").filter(Boolean).map((word) => { const from = text.indexOf(word, to); to = from + word.length; return { from, to, x: this.measure(text.slice(0, to)) - this.measure(word) }; }); };
    const there = set.lines.flatMap(({ text, x, y }, row) => words(text).map((one) => ({ row, x: x - this.measure(text) / 2 + one.x, y: y + 5.5 }))), list: { text: string; x: number; y: number; to: readonly [number, number] }[] = [];
    let n = 0;
    line.lines.forEach((text, row) => {
      let begin: { from: number; x: number } | null = null, end = 0, at = there[n];
      const done = () => { if (begin && at) list.push({ text: text.slice(begin.from, end), x: begin.x + 1, y: -RISE - (count - 1 - row) * LINE, to: [at.x, at.y] }); };
      for (const word of words(text)) {
        if (!begin || there[n]?.row !== at?.row) { done(); begin = word; at = there[n]; }
        end = word.to;
        n += 1;
      }
      done();
    });
    line.runs = { set, said: line.lines, list };
    return list;
  }
  /** What a passage says, upright on its petal, or on the lantern itself for the line it all began with; or on its way there from its
   * thread: phrase by phrase, or character by character, from their places on the one to those on the other. */
  /** Its own seal, in the middle of a poem that it began by itself. */
  private seal(plane: readonly [number, number, number, number, number, number], there: number) {
    if (there < 0.02) return;
    const { ctx } = this;
    ctx.save();
    ctx.transform(...plane);
    ctx.rotate(-0.035);
    ctx.scale(mix(1.5, 1, there), mix(1.5, 1, there));
    ctx.globalAlpha = there;
    ctx.fillStyle = "#a43b2c";
    ctx.beginPath(); ctx.roundRect(-16, -28, 32, 56, [5, 3, 5, 4]); ctx.fill();
    ctx.strokeStyle = ctx.fillStyle = "#fff9f0";
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.roundRect(-13.5, -25.5, 27, 51, [4, 2, 4, 3]); ctx.stroke();
    ctx.font = `400 21px ${this.chinese}`;
    ctx.textAlign = "center";
    const { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down } = ctx.measureText("花兒"), middle = (up - down) / 2;
    ctx.fillText("花", 0, middle - 11.5);
    ctx.fillText("兒", 0, middle + 11.5);
    ctx.restore();
  }
  /** On its way from the one language to the other: each of its characters goes to the word it became, and into that, or comes out of it
   * again. (Those that stand under the English too, as on the lantern itself, only go to their places there.) */
  private changing(piece: Piece, line: Line, how: number, tone: string, sharp: boolean) {
    const { ctx } = this, { own, says, spoken } = line, words = this.words_in(line, says), large = line.heart ? PANEL : 1;
    ctx.save();
    ctx.transform(...line.plane);
    ctx.scale(large, large);
    ctx.textAlign = "left";
    words.forEach(({ text, x, y }, n) => { const at = n / words.length, t = smooth(0.32 + 0.3 * at, 0.66 + 0.34 * at, spoken); if (t) { ctx.globalAlpha = how * t; ctx.fillText(text, x, y + 5 * (1 - t)); } });
    for (const { key, id, at } of piece.beads) {
      const from = own!.at.get(key), stays = says!.at.get(key), word = words[Math.min(words.length - 1, Math.floor(at * words.length))];
      if (!from) continue;
      const [x, y] = stays ?? (word ? [word.x + this.measure(word.text) / 2, word.y - 5] : from), t = smooth(0, 1, spoken * 1.3 - 0.3 * at), off = isMark(id) && LETTERS[id] !== "？" && LETTERS[id] !== "！" ? 1 - t : 0, wide = mix(31.6, stays ? 27 : 20, t), seen = stays ? 1 : 1 - smooth(0.12, 0.74, t), goes = stays ? t : t * 0.5;
      if (!seen) continue;
      ctx.globalAlpha = how * seen;
      ctx.drawImage(this.letter(id, tone, sharp), mix(from[0], x, goes) - wide / 2 + 7 * off, mix(from[1], y, goes) - wide / 2 - 6.5 * off, wide, wide);
    }
    ctx.restore();
  }
  private written(piece: Piece, line: Line, k: number, inks: Inks) {
    const { ctx, bent, shows: up } = this, { set, heart, plane } = line, across = set !== null && set === line.says, large = heart ? PANEL : 1, come = heart ? smooth(0.1, 0.86, bent) : line.open;
    if (!set) return;
    if (heart && !piece.beads.length) { this.seal(plane, smooth(0.7, 0.95, come) * up * line.whole); return; }
    const there = this.words_(k * (heart ? PANEL : 1 + LIFTS * line.lift)) * mix(1, line.whole, smooth(0.6, 1, come)), here = come < 1 ? smooth(0.3, 0.46, k) * this.clear(line.y) * mix(0.86, 1, line.red) : 0, how = (line.flat ? there : mix(here, there, smooth(0, 0.8, come))) * up;
    if (how < 0.02) return;
    const tone = between(piece.who === "you" ? inks.red : between(inks.soft, inks.ink, line.red), heart ? between(inks.red, LIT, this.lit ? Math.round(smooth(0.56, 0.7, this.domed) * 6) / 6 : 0) : inks.ink, Math.round(come * 6) / 6), side = heart && across ? 27 : 31.6;
    ctx.font = this.words;
    ctx.fillStyle = tone;
    const mark = (id: number) => isMark(id) && LETTERS[id] !== "？" && LETTERS[id] !== "！" && !across, sharp = k * plane[0] * this.dpr > 1.3;
    if (come === 1 && line.spoken >= 0 && line.spoken !== Number(across) && line.own && line.says && line.led < 0) { this.changing(piece, line, how, tone, sharp); return; }
    if (come === 1 || line.flat || line.led >= 0) {
      // In its place: all of it, or word by word, as its characters come, as its petal opens, or as each comes in from the page.
      const many = set.lines.reduce((all, { text }) => all + text.split(" ").length, 0), led = line.led >= 0 && !heart, part = led ? line.led : line.flat && !heart ? smooth(0.5, 1, come) : 1, seen = how * Math.max(0, line.read) * (led ? smooth(0.4, 0.85, come) : 1);
      ctx.save();
      ctx.transform(...plane);
      ctx.scale(large, large);
      if (part === 1 && !line.words) {
        ctx.textAlign = "center";
        ctx.globalAlpha = seen;
        for (const { text, x, y } of set.lines) ctx.fillText(text, x, y + 5.5);
      } else {
        ctx.textAlign = "left";
        this.words_in(line).forEach(({ text, x, y }, n) => { const come = line.words?.has(n) ? 0 : smooth(n, n + 1.8, part * (many + 1.8)); if (come) { ctx.globalAlpha = seen * come; ctx.fillText(text, x, y + 6 * (1 - come)); } });
      }
      for (const { key, id, i, at: along } of set.at.size ? piece.beads : []) {
        const at = set.at.get(key), off = mark(id), come = line.letters?.has(i) ? 0 : led ? this.beads.get(key)?.shown ?? 1 : smooth(along, along + 0.25, part * 1.25);
        if (at && come) { ctx.globalAlpha = how * come; ctx.drawImage(this.letter(id, tone, sharp), at[0] - side / 2 + (off ? 7 : 0), at[1] - side / 2 - (off ? 6.5 : 0), side, side); }
      }
      ctx.restore();
      return;
    }
    /** Draw one that goes from (x0, y0) in the passage's own place to (x1, y1) on the petal, the first of them ahead of the last. */
    const go = (x0: number, y0: number, x1: number, y1: number, n: number, many: number, draw: (t: number) => void) => {
      const t = smooth(0, 1, come * 1.3 - (0.3 * n) / many), [ax, ay] = this.from(line, x0, y0), [a, b, c, d, px, py] = plane, bx = px + (a * x1 + c * y1) * large, by = py + (b * x1 + d * y1) * large, grows = mix(1, large, t);
      ctx.save();
      ctx.transform(mix(1, a, t) * grows, mix(0, b, t) * grows, mix(0, c, t) * grows, mix(1, d, t) * grows, mix(ax, bx, t), mix(ay, by, t));
      draw(t);
      ctx.restore();
    };
    ctx.textAlign = "left";
    // (On their way they pass over one another, and are only faint there.)
    const faint = 1 - (0.78 - 0.3 * line.red) * smooth(0.03, 0.36, come) * (1 - smooth(0.6, 0.97, come));
    if (across && line.read > 0) {
      const list = this.phrases(line, set), sag = this.sag(line, 60) * 0.5;
      ctx.globalAlpha = how * line.read * faint;
      list.forEach(({ text, x, y, to }, n) => go(x, y + sag, to[0], to[1], n, list.length, (t) => { ctx.rotate(line.turn * (1 - t)); ctx.fillText(text, 0, 0); }));
    }
    if (!set.at.size) return;
    ctx.globalAlpha = how * faint;
    piece.beads.forEach((bead, n) => {
      // (Those of a verse that has been let go of went with it.)
      const at = set.at.get(bead.key), now = this.beads.get(bead.key) ?? this.gone.find((one) => one.line === line)?.beads.find(([{ key }]) => key === bead.key)?.[1], off = mark(bead.id);
      if (!at || !now) return;
      const size = now.soft.at[2];
      go(...this.here(bead, now), at[0], at[1], n, piece.beads.length, (t) => { const wide = mix(size * 1.5, side, t); ctx.drawImage(this.letter(bead.id, tone, sharp), -wide / 2 + (off ? mix(size * 0.34, 7, t) : 0), -wide / 2 - (off ? mix(size * 0.31, 6.5, t) : 0), wide, wide); });
    });
  }
  /** The thread that ties a petal to the end of the one it follows, over the paper. */
  private tie(piece: Piece, line: Line, k: number, inks: Inks) {
    const { ctx, night, shows: up, domed } = this, from = piece.up && this.lines.get(piece.up.key);
    if (!from || from.heart || from.open < 0.5 || domed < 0.05) return;
    const { at } = this.rings.get(line.ring)!, a = this.of(from, TIP).p, b = line.foot, one = unit(a), two = unit(b), far = Math.acos(Math.max(-1, Math.min(1, dot(one, two)))), front = smooth(0.12, 0.4, Math.min(one[2], two[2]));
    if (!front || far * at[6] < 10) return;
    ctx.strokeStyle = between(night ? "#8d7f86" : "#a08c70", inks.red, line.red);
    ctx.lineWidth = Math.max(1.1 + 0.9 * line.red, 0.7 / k);
    ctx.globalAlpha = front * domed * up * line.open * mix(0.7, 1, line.red);
    ctx.beginPath();
    for (let n = 0; n <= 9; n += 1) { const t = n / 9, s = Math.sin(far), way = sum(one, Math.sin((1 - t) * far) / s, two, Math.sin(t * far) / s), [x, y] = this.seen(sum(way, mix(Math.hypot(...a), Math.hypot(...b), t) + 4 * Math.sin(Math.PI * t), way, 0), at); if (n) ctx.lineTo(x, y); else ctx.moveTo(x, y); }
    ctx.stroke();
  }
  /** Stamens, about the line it all began with. */
  private stamens(k: number, inks: Inks) {
    const { ctx, night, shows: up, domed } = this, [foot, middle] = KINDS[2].pigment, open = smooth(0.35, 1, domed);
    if (!open) return;
    for (const [key, { at }] of this.rings) {
      const [X, Y, Z] = this.turns.get(key)!, wide = at[3], size = at[6], count = Math.round((2 * Math.PI * wide) / 15);
      if (Z[2] < 0 || !this.lines.has(key) || !this.pieces.some(({ up: from }) => from?.key === key)) continue;
      for (let n = 0; n < count; n += 1) {
        const turn = ((n + 0.5) / count) * 2 * Math.PI, out = sum(X, Math.cos(turn), Y, Math.sin(turn)), a = wide / size, base = sum(Z, Math.cos(a), out, Math.sin(a)), long = (10 + ((n * 0.618) % 1) * 14) * open, tip = sum(base, size + long * 0.85, out, long * 0.5), front = smooth(0.24, 0.5, base[2]);
        if (!front) continue;
        const [x0, y0] = this.seen(sum(base, size, base, 0), at), [x1, y1, less] = this.seen(tip, at);
        ctx.strokeStyle = night ? "#f0c679" : foot;
        ctx.lineWidth = Math.max(0.9 * less, 0.5 / k);
        ctx.globalAlpha = 0.75 * open * up * front;
        ctx.beginPath(); ctx.moveTo(x0, y0); ctx.lineTo(x1, y1); ctx.stroke();
        ctx.fillStyle = n % 3 ? (night ? "#f6d38c" : middle) : night ? "#b8402f" : inks.red;
        ctx.globalAlpha = open * up * front;
        ctx.beginPath(); ctx.arc(x1, y1, 2.2 * less, 0, Math.PI * 2); ctx.fill();
      }
    }
  }
  /** What a lantern hangs by, and its tassel, which swings out as it is turned. Each goes on from a collar of lacquered wood at one of
   * its poles, and is hidden by the lantern when that is round the back. */
  private hangs(key: string, at: Float64Array, k: number, inks: Inks) {
    const { ctx, night, shows: up, domed } = this, [, , , , cx, cy, size] = at, open = smooth(0.45, 1, domed), u = size / 300, looks = size * LOOKS, [, Y] = this.turns.get(key)!, spin = this.spins.get(key)!, swing = (this.calm ? 0 : Math.sin(this.time * 0.9 + cx) * 3 * this.wind) - Math.max(-30, Math.min(30, spin.quick * 7)), flung = Math.min(1, Math.abs(spin.quick) / 6), red = night ? "#c9503d" : inks.red, dark = night ? "#7b2a21" : "#7c281d";
    if (domed < 0.05) return;
    const bead = (x: number, y: number, r: number) => { const shine = ctx.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r); shine.addColorStop(0, night ? "#f0a08c" : "#db7a67"); shine.addColorStop(0.5, red); shine.addColorStop(1, dark); ctx.fillStyle = shine; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); };
    for (const end of [-1, 1]) {
      const pole = sum(Y, end, Y, 0), hidden = pole[2] < 1 / AWAY, wide = 0.135 * size;
      const [x0, y0, l0] = this.seen(sum(pole, size * 0.985, pole, 0), at), [x1, y1, l1] = this.seen(sum(pole, size * 1.04, pole, 0), at), flat = Math.abs(pole[2]);
      ctx.save();
      if (hidden) { ctx.beginPath(); ctx.rect(cx - size * 2, cy - size * 3, size * 4, size * 6); ctx.arc(cx, cy, looks - 0.5, 0, Math.PI * 2, true); ctx.clip("evenodd"); }
      // The collar.
      const lacquer = ctx.createLinearGradient(cx - wide, 0, cx + wide, 0);
      lacquer.addColorStop(0, dark); lacquer.addColorStop(0.3, red); lacquer.addColorStop(0.42, night ? "#e2806c" : "#c8604e"); lacquer.addColorStop(0.62, red); lacquer.addColorStop(1, dark);
      ctx.globalAlpha = open * up;
      ctx.fillStyle = lacquer;
      ctx.beginPath(); ctx.ellipse(x0, y0, wide * l0, Math.max(0.5, wide * l0 * flat), 0, 0, Math.PI * 2); ctx.rect(x0 - wide * l0, Math.min(y0, y1), wide * l0 * 2, Math.abs(y1 - y0)); ctx.fill("nonzero");
      ctx.beginPath(); ctx.ellipse(x1, y1, wide * l1, Math.max(0.5, wide * l1 * flat), 0, 0, Math.PI * 2); ctx.fillStyle = pole[2] > 0 ? red : dark; ctx.fill();
      ctx.strokeStyle = night ? "#d9a45c" : "#c79a55"; ctx.lineWidth = Math.max(1.1 * u, 0.6 / k); ctx.stroke();
      ctx.strokeStyle = red;
      if (end < 0) {
        ctx.lineWidth = Math.max(1.7, 0.9 / k);
        ctx.globalAlpha = up * smooth(0.1, 0.8, domed);
        ctx.beginPath(); ctx.moveTo(cx, Math.min(-this.view.y / k - 20, y1 - 60)); ctx.lineTo(cx, y1); ctx.stroke();
        bead(x1, y1 - 8 * u, 6 * u);
      } else {
        const long = Math.max(0.3, Y[1]) * u, top = y1 + 4 * u;
        ctx.globalAlpha = up * open;
        ctx.lineWidth = Math.max(1.5, 0.8 / k);
        ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x1, top + 20 * long); ctx.stroke();
        ctx.lineWidth = Math.max(1.5 * u, 0.7 / k);
        for (let n = -6; n <= 6; n += 1) { const out = 1 + flung * 1.6; ctx.beginPath(); ctx.moveTo(x1 + n * 0.5 * u, top + 24 * long); ctx.bezierCurveTo(x1 + n * 1.5 * u, top + 38 * long, x1 + (n * 1.7 * out + swing * 0.35) * u, top + 54 * long, x1 + (n * 1.9 * out + swing) * u, top + (80 - Math.abs(n) * 0.7 - flung * 9 + (n % 2) * 1.6) * long); ctx.stroke(); }
        ctx.fillStyle = red;
        ctx.beginPath(); ctx.roundRect(x1 - 4.8 * u, top + 17 * long, 9.6 * u, 9 * long, 2.4 * u); ctx.fill();
        ctx.fillStyle = night ? "#d9a45c" : "#c79a55"; ctx.fillRect(x1 - 4.8 * u, top + 23.2 * long, 9.6 * u, 1.5 * u);
        bead(x1, top + 10 * long, 6.4 * u);
      }
      ctx.restore();
    }
  }

  private wash(piece: Piece, { wash }: Inks) {
    const line = this.lines.get(piece.key)!, { ctx } = this;
    if (line.lit < 0.01 || line.open > 0.99) return;
    const [l, t, r, b] = piece.box;
    ctx.globalAlpha = line.lit * this.up * 0.7 * (1 - line.open) * this.clear(line.y + t - piece.y);
    ctx.fillStyle = wash;
    this.within(line, () => { ctx.beginPath(); ctx.roundRect(l - piece.x - 9, t - piece.y - 1, r - l + 14, b - t + 5, [12, 16, 11, 17]); ctx.fill(); });
  }

  /** A thread: on from the passage before it, over to its own place, and along. */
  private thread(piece: Piece, inks: Inks, sight: Box) {
    const { ctx, turn, up, time, wind, bent } = this, line = this.lines.get(piece.key)!, { at } = line.soft, [x, y] = at, k = this.view.k, silk = up * up * this.much(piece) * (1 - smooth(0.3, 0.86, bent)), parent = piece.up && this.lines.get(piece.up.key), open = (1 - bent) ** 3;
    if (silk <= 0.01) return;
    const { before, link, along } = this.reach(piece, line), ghost = piece.ghost >= 0;
    const stroke = (wide: number, alpha: number) => { ctx.lineWidth = Math.max(wide, 0.62 / k); ctx.globalAlpha = alpha * silk; };
    ctx.strokeStyle = between(inks.silk, inks.red, Math.max(line.red, this.over === piece ? 0.55 : 0));
    const heavy = ghost ? 0.8 + 4.2 * Math.sqrt(Math.max(0, piece.share)) : 0.95 + 0.75 * line.red, full = 0.85 + 0.15 * line.red;
    if (parent) {
      const [px, py, pex, pey, pfx, pfy, , far, wide] = parent.soft.at, across = this.run === "across", behind = piece.lead * (1 - bent), lead = [behind * turn, behind * (1 - turn)], [tx, ty] = this.from(line, -lead[0], -lead[1]), dx = x - lead[0] - px - pfx, dy = y - lead[1] - py - pfy;
      // (In a flower they divide at the tip of the petal.)
      const tip = parent.heart ? 0 : wide * 0.955, bound = (one: number, two: number) => this.from(parent, mix(one, across ? tip : 0, parent.heart ? 0 : bent), mix(two, across ? 0 : tip, parent.heart ? 0 : bent)), [ex, ey] = bound(pex, pey), [fx, fy] = bound(pfx, pfy);
      if (bent || Math.max(fx, x) > sight.l && Math.min(fx, x) < sight.r && Math.max(fy, y) > sight.t && Math.min(fy, y) < sight.b) {
        // What is common to them all is drawn with the first, and with the one that is red.
        stroke(heavy, full * (parent.heart ? open : 1));
        if (before > 0 && (piece.order === 0 || piece.on)) { ctx.beginPath(); ctx.moveTo(ex, ey); ctx.lineTo(mix(ex, fx, before), mix(ey, fy, before)); ctx.stroke(); }
        if ((piece.on || !piece.up!.kids.some(({ on }) => on)) && piece.up!.kids.length > 1) { ctx.fillStyle = ctx.strokeStyle; ctx.beginPath(); ctx.arc(fx, fy, (2 + line.red) * Math.min(1, before * 2), 0, Math.PI * 2); ctx.fill(); }
        stroke(heavy, full);
        if (link > 0) {
          // (One that stands behind others runs on between them, to where its own words are.)
          const over = behind / (behind + Math.hypot(dx, dy) || 1), come = Math.min(1, link / (1 - over)), on = over ? Math.max(0, (link - 1 + over) / over) : 0;
          ctx.beginPath();
          if (bent) {
            // On a sheet that is curled a curve is followed step by step. Where a heart's ways divide has opened into a ring.
            const [, , from] = this.rings.get(line.ring)!.at, d0 = (across ? px + pfx : py + pfy) - from, d1 = (across ? x : y) - behind - from, o0 = parent.heart ? 0 : far + tip, o1 = at[7] - behind, s1 = across ? y : -x, s0 = parent.heart ? mix(across ? py + pfy : -px - pfx, s1, bent) : across ? py + pfy : -px - pfx;
            const [ax, ay] = this.bend(line.ring, d0, o0, s0, parent.heart ? at[10] : parent.soft.at[10]), [lx, ly] = parent.heart ? [(fx - ax) * open, (fy - ay) * open] : [fx - ax, fy - ay], steps = 14;
            // (From petal to petal it is gone once the later one is open: it would be a scratch across them.)
            if (!parent.heart) ctx.globalAlpha *= 1 - bent * smooth(0.25, 0.85, line.open);
            ctx.moveTo(ax + lx, ay + ly);
            for (let n = 1; n <= steps; n += 1) { const t = (n / steps) * come, go = 1.56 * t * (1 - t) ** 2 + 1.44 * t * t * (1 - t) + t ** 3, [bx, by] = this.bend(line.ring, mix(d0, d1, go), mix(o0, o1, go), mix(s0, s1, t * t * (3 - 2 * t)), mix(parent.heart ? at[10] : parent.soft.at[10], at[10], t * t * (3 - 2 * t))); ctx.lineTo(bx + lx * (1 - t), by + ly * (1 - t)); }
            if (on) ctx.lineTo(mix(tx, line.x, on), mix(ty, line.y, on));
            ctx.stroke();
          } else {
            // It leaves along the way the threads run, and comes in along it too.
            const c = 0.52 * (Math.abs(dx) * turn + Math.abs(dy) * (1 - turn)), sway = this.calm ? 0 : Math.sin(time * 0.75 + piece.order * 1.1 + y * 0.004) * 3.4 * wind, curve = [fx, fy, fx + turn * c, fy + (1 - turn) * c + sway * turn, tx - turn * c, ty - (1 - turn) * c + sway * turn, tx, ty];
            const [x1, y1, x2, y2, x3, y3] = come < 1 ? part(curve, come) : [curve[2], curve[3], curve[4], curve[5], tx, ty];
            ctx.moveTo(fx, fy); ctx.bezierCurveTo(x1, y1, x2, y2, x3, y3); if (on) ctx.lineTo(mix(tx, x, on), mix(ty, y, on)); ctx.stroke();
          }
        }
      }
    } else {
      // The first of all is tied to the bough. Blown across, it comes from there in a long bow; and a flower hangs by its own.
      const top = -this.view.y / k - 30, { x: ox, y: oy } = line;
      stroke(heavy, full);
      if (turn < 1) { ctx.beginPath(); ctx.moveTo(ox, Math.min(top, oy - 260)); ctx.lineTo(ox, oy); ctx.globalAlpha = full * silk * (1 - turn) * open; ctx.stroke(); }
      if (turn > 0) { ctx.beginPath(); ctx.moveTo(ox - 152, Math.min(top, oy - 330)); ctx.lineTo(ox - 152, oy - 330); ctx.bezierCurveTo(ox - 152, oy - 120, ox - 120, oy, ox, oy); ctx.globalAlpha = full * silk * turn * open; ctx.stroke(); }
      if (bent > 0.3) { const [, , , wide, cx, cy] = this.rings.get(line.ring)!.at; ctx.beginPath(); ctx.moveTo(cx, Math.min(top, cy - wide)); ctx.lineTo(cx, cy - wide); ctx.globalAlpha = full * silk * smooth(0.3, 1, bent); ctx.stroke(); }
    }
    if (along <= 0) return;
    this.within(line, () => this.length(piece, line, along, inks, stroke, heavy, full, silk));
  }
  /** The length of a thread that a passage hangs on, in the passage's own place. */
  private length(piece: Piece, line: Line, along: number, inks: Inks, stroke: (wide: number, alpha: number) => void, heavy: number, full: number, silk: number) {
    const { ctx, turn, bent } = this, { at } = line.soft, [, , ex, ey] = at, a = smooth(0.5, 1, turn) * (line.heart ? (1 - bent) ** 3 : 1 - line.open), d = smooth(0.5, 0, turn) * (1 - smooth(0.1, 0.45, bent));
    if (a > 0) {
      stroke(heavy, full * a);
      // (It is drawn in as its petal opens.)
      const all = at[6] * (1 - smooth(0, 0.85, line.open)), long = Math.min(along, all);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      if (long > 2) ctx.quadraticCurveTo(long / 2, this.sag(line, long / 2) * (long / at[6]) * 2, long, long < along ? 0 : this.sag(line, long));
      ctx.stroke();
      // (Curled round, the tassels are blown outward.)
      if (!piece.kids.length && line.grow === 1 && line.led < 0 && line.open < 0.85) this.tassel(all, 0, line.red, 0, 0.72, a * full * silk, (-Math.PI / 2) * bent);
    }
    if (d > 0) {
      const beads = piece.beads, tops = beads.filter(({ over }) => !over), half = Math.max(1, ...tops.map((bead) => Math.abs(bead.x)));
      if (tops.length > 1) {
        // The columns hang from a twig.
        ctx.strokeStyle = between(inks.wood, inks.red, line.red * 0.45);
        stroke(2.1, d * smooth(0, 20, along));
        ctx.beginPath(); ctx.moveTo(-half - 5, 11); ctx.quadraticCurveTo(0, -6, half + 5, 11); ctx.stroke();
        ctx.strokeStyle = between(inks.silk, inks.red, line.red);
      }
      let last: [number, number] | null = null;
      for (const bead of beads) {
        const now = this.beads.get(bead.key)!, [bx, by] = this.here(bead, now), half_ = now.soft.at[2] * (isMark(bead.id) ? 0.34 : 0.62);
        const above = bead.over && this.here(bead.over, this.beads.get(bead.over.key)!), from: [number, number] = above ? [above[0], above[1] + now.soft.at[2] * (isMark(bead.over!.id) ? 0.34 : 0.62)] : [bead.x, tops.length > 1 ? 2.5 + 8.5 * (bead.x / half) ** 2 : 0];
        if (by - half_ > from[1]) { stroke(heavy, full * d * now.shown); ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.lineTo(bx, by - half_); ctx.stroke(); }
        last = [bx, by + half_];
      }
      if (last && line.grow === 1 && line.led < 0 && !piece.kids.length) this.tassel(last[0], last[1], line.red, (this.beads.get(beads.at(-1)!.key)?.run ?? 0) * 0.05, 1, d * full * silk);
      else if (last && piece.kids.length) { stroke(heavy, full * d); ctx.beginPath(); ctx.moveTo(last[0], last[1]); ctx.lineTo(ex, ey); ctx.stroke(); }
    }
    const flying = 4 * turn * (1 - turn);
    if (flying > 0.02 && piece.beads.length > 1) {
      // As it turns, what holds the characters together is the string they are on.
      stroke(heavy, full * flying * 0.8);
      ctx.beginPath();
      piece.beads.forEach((bead, n) => { const [bx, by] = this.here(bead, this.beads.get(bead.key)!); if (n) ctx.lineTo(bx, by); else ctx.moveTo(bx, by); });
      ctx.stroke();
    }
  }
  /** Where a character is in its passage now. */
  private here(bead: Bead, now: Now): [number, number] {
    const [bx, by] = now.soft.at, t = this.turn;
    return [bx + now.swing * (1 - t) * this.up, by + (t ? this.sag(now.line, bx) * t : 0)];
  }
  private tassel(x: number, y: number, red: number, blown: number, large: number, alpha: number, turned = 0) {
    const { ctx } = this, long = 21 * large;
    if (turned) { ctx.save(); ctx.translate(x, y); ctx.rotate(turned); this.tassel(0, 0, red, blown, large, alpha); ctx.restore(); return; }
    ctx.globalAlpha = alpha;
    ctx.fillStyle = ctx.strokeStyle;
    ctx.beginPath(); ctx.arc(x, y + 5 * large, 2.1 * large, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath();
    for (let i = -2; i <= 2; i += 1) { ctx.moveTo(x, y + 6 * large); ctx.quadraticCurveTo(x + i * 1.5 * large, y + 13 * large, x + (i * 2.1 - blown) * large, y + 6 * large + long * (0.8 + (i % 2 ? 0 : 0.2))); }
    ctx.lineWidth = Math.max((0.8 + 0.3 * red) * large, 0.5 / this.view.k);
    ctx.stroke();
  }

  /** The characters of a passage, each on its petal; or, where they are shut, the petals alone, along the thread. */
  private hung(piece: Piece, inks: Inks, k: number) {
    const { ctx, bent } = this, line = this.lines.get(piece.key)!, much = this.much(piece), way = piece.ghost >= 0, leaves = line.heart ? 1 - smooth(0.1, 0.5, bent) : 1 - smooth(0, 0.6, line.open), flown = bent > 0 && (line.heart !== null || this.run === "down");
    if (leaves > 0.01 && !(line.flat && bent)) this.within(line, () => {
      for (const bead of piece.beads) {
        const now = this.beads.get(bead.key)!;
        if (now.shown <= 0) continue;
        const [x, y] = this.here(bead, now), tilt = this.turn ? now.swing * 0.022 * this.turn : now.run * 0.004, seen = this.clear(line.y + y);
        if (seen) this.bead(bead, now, x, y, tilt, now.shown * much * seen * leaves, line.red, way, inks, k, line.turn, !flown);
      }
    });
  }
  private bead(bead: Bead, now: Now, x: number, y: number, tilt: number, shown: number, red: number, way: boolean, inks: Inks, k: number, turned = 0, letters = true) {
    const { ctx, up, turn } = this, [, , size, bloom] = now.soft.at, held = this.held === bead.key, over = held ? 1.18 : 1, mark = isMark(bead.id), it = bead.piece.who === "it";
    if (it && !mark) {
      // (From afar the petals are all that is seen of it, and each verse is a spray of them.)
      const far = 1 - smooth(0.34, 0.6, k), wide = Math.max(bloom, mix(3.4, 5.4 + 1.6 * red, far) / k) * over * (0.5 + 0.5 * shown), side = wide * 1.04, paint = this.petal(bead.tone, (bead.i * 7 + bead.piece.knot) % TURNS);
      ctx.globalAlpha = shown * mix(inks.petal, 0.9, far) * (way ? 0.72 : mix(mix(0.44, 0.8, far), 1, Math.max(red, turn * 0.72))) * up;
      if (tilt && size > 6) { ctx.save(); ctx.translate(x, y); ctx.rotate(tilt); ctx.drawImage(paint, -side / 2, -side / 2, side, side); ctx.restore(); }
      else ctx.drawImage(paint, x - side / 2, y - side / 2, side, side);
    } else if (!it && size < 4 && up === 1) {
      ctx.globalAlpha = shown * 0.7;
      ctx.fillStyle = inks.red;
      ctx.beginPath(); ctx.arc(x, y, 1.1, 0, Math.PI * 2); ctx.fill();
    }
    const read = smooth(5, 8, size * k);
    if (size < 3 || !read || !letters) return;
    const side = size * 1.5 * over, tone = held || !it ? inks.red : inks.ink, letter = this.letter(bead.id, tone, size * k * this.dpr > 30 * this.dpr);
    // (A mark hangs at the head of its square, toward the right, when it is written downward, and at its foot, toward the left, when not.)
    const off = mark && LETTERS[bead.id] !== "？" && LETTERS[bead.id] !== "！" ? size * 0.34 * (1 - turn) : 0, rise = off ? -size * 0.31 * (1 - turn) : 0;
    ctx.globalAlpha = shown * read * smooth(3, 9, size) * (way ? 0.85 : mix(0.68, 1, red));
    // (However its passage is turned, a character stands upright.)
    if (tilt && turn || turned) { ctx.save(); ctx.translate(x, y); ctx.rotate((turn ? tilt : 0) - turned); ctx.drawImage(letter, -side / 2 + off, -side / 2 + rise, side, side); ctx.restore(); } else ctx.drawImage(letter, x - side / 2 + off, y - side / 2 + rise, side, side);
  }

  /** What a passage says, along its thread, as far as that has grown; and how likely a way is that might be taken. */
  private said(piece: Piece, inks: Inks, k: number) {
    const { ctx, turn, bent } = this, line = this.lines.get(piece.key)!, { x, y } = line, up = smooth(0.55, 1, this.up), much = this.much(piece), clear = bent ? 0 : smooth(0.3, 0.46, k);
    if (piece.share >= 0 && this.dim > 0.3) {
      ctx.globalAlpha = this.dim * up * Math.min(1, line.grow * 1.6);
      ctx.font = `400 13px ${this.words.slice(this.words.indexOf("px ") + 3)}`;
      ctx.fillStyle = piece.ghost < 0 ? inks.red : inks.faint;
      const share = piece.share < 0.01 ? "<1%" : `${Math.round(piece.share * 100)}%`;
      // (Clear of the threads that pass there.)
      ctx.strokeStyle = inks.paper;
      ctx.lineWidth = 5;
      ctx.textAlign = turn > 0.5 ? "right" : "left";
      const [sx, sy] = turn > 0.5 ? [x - 14, y - 9] : [x + 7, y - 7];
      ctx.strokeText(share, sx, sy);
      ctx.fillText(share, sx, sy);
    }
    if (!line.lines.length || line.read <= 0 || turn < 0.6 || !up) return;
    ctx.font = this.words;
    if (!clear) return;
    const { along } = this.reach(piece, line), you = piece.who === "you", seen = this.clear(y - line.lines.length * LINE);
    if (along <= 0 || !seen) return;
    ctx.globalAlpha = line.read * line.plain * up * much * seen * clear * smooth(0.6, 1, turn) * (piece.ghost >= 0 ? 0.9 : mix(0.86, 1, line.red));
    const tone = you ? inks.red : between(inks.soft, inks.ink, line.red), count = line.lines.length;
    ctx.fillStyle = tone;
    ctx.textAlign = "left";
    // (As it grows its last letters are still soaking in.)
    const wet = line.grow < 1 || line.led >= 0 ? Math.min(44, line.soft.at[6] - along) : 0;
    if (wet > 1) { const tip = ctx.createLinearGradient(along - wet, 0, along, 0); tip.addColorStop(0, tone); tip.addColorStop(1, `rgba(${rgb(tone).join()},0)`); ctx.fillStyle = tip; }
    this.within(line, () => {
      if (line.words) this.words_in(line).forEach(({ text, x, y }, n) => { if (!line.words!.has(n)) ctx.fillText(text, x, y); });
      else line.lines.forEach((text, n) => ctx.fillText(text, 1, -RISE - (count - 1 - n) * LINE + this.sag(line, 60) * 0.5));
    });
  }

  /** What has been cut falls, and its thread is drawn in; what was only shown is put away. */
  private leave({ piece, line, beads, falls, words, left }: Loom["gone"][number], dt: number, inks: Inks) {
    const { ctx, turn } = this, k = this.view.k, { at } = line.soft;
    ctx.strokeStyle = between(inks.silk, inks.red, line.red);
    ctx.lineWidth = Math.max(0.95, 0.62 / k);
    ctx.globalAlpha = left * this.up;
    this.within(line, () => {
      if (turn > 0.5 && !this.bent && !words) { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(at[6] * (falls ? left * left : 1), 0); ctx.stroke(); }
      if (line.lines.length && turn > 0.6 && !this.bent) { ctx.globalAlpha = left ** 2 * this.up * Math.max(0, line.read) * line.plain * this.clear(line.y - line.lines.length * LINE) * (piece.ghost >= 0 ? 0.9 : mix(0.86, 1, line.red)); ctx.fillStyle = piece.who === "you" ? inks.red : between(inks.soft, inks.ink, line.red); ctx.font = this.words; ctx.textAlign = "left"; line.lines.forEach((text, n) => ctx.fillText(text, 1, -RISE - (line.lines.length - 1 - n) * LINE)); }
    });
    if (this.bent > 0.5) { line.open = Math.min(line.open, left); return; }
    for (const [bead, now] of beads) {
      if (falls) { now.run += 900 * dt; now.soft.at[1] += now.run * dt * (0.5 + ((bead.i * 0.618) % 1) * 0.5); now.soft.at[0] += Math.sin(bead.i * 2.4 + left * 5) * 34 * dt; }
      const [bx, by] = this.from(line, now.soft.at[0], now.soft.at[1]);
      this.bead(bead, now, bx, by, falls ? (1 - left) * (bead.i % 2 ? 2 : -2) : 0, now.shown * left, line.red, piece.ghost >= 0, inks, k);
    }
  }
}
