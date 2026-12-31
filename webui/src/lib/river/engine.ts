// The river: a picture made of light. A model is a river of its own units, a light for each, from its first layer to its
// last; the chances a model had for a word, and what it looked back at, are streams whose lights are shared out as those
// are. So nothing has to give way to something else when the picture changes: the lights go from the course they are in
// to the one they are wanted in, and a change that is cut short goes straight on into the next.
//
// A course is a line with a width, told at SAMPLES places. The lights' places are worked out on the graphics card from
// the courses, which are one row each of a small texture, and written down there once a frame (transform feedback). They
// are drawn as light, with no upper end, and only then made into what a screen can show (`SEEN`).
import { palette, STOPS } from "./colour";
import { skinNow } from "../skinColours";
import type { Glow } from "./shed";
import { hardware } from "./context";
import { BEATS, BED, BEDS, DEPTHS, DOWN, FEW, GOLD, HEAD, LANES, LIGHT, LIGHTS, MARK, MARKS, NONE, NOWHERE, PLACES, RINGS, SAMPLES, THERE, SEEN, SLAB, SLABS, STONES, THREAD, THREADS, UP, WHOLE } from "./shaders";

export { LANES, SAMPLES };

export interface Course {
  key: string;
  /** Where it runs: x, y, half its width, and the share of its lights that are lit there, SAMPLES times over. */
  at: Float32Array;
  /** How many lights run in it. The model's own river takes all that are left. */
  lights: number;
  /** Its lights are the model's units, each by its layer's place. Otherwise they are only so much light, going by. */
  units?: boolean;
  /** How much of the model is here, from 0 to 1. (Told to the plain lines: in light every sample above has its own share.) */
  come?: number;
  /** The depth its color stands for at its beginning and at its end. */
  from?: number;
  to?: number;
  /** Brass, for the second kind of unit. */
  second?: boolean;
  /** So many of its lights are gold where it begins and where it ends, and the others have its own color. (Beyond 0 and 1 it is all of one, and turns the sooner: from -1 to 2 in its middle third.) `come`: how far along it the gold has come by now. `deep`: which of the second ramp's colors it is about. */
  gold?: { from: number; to: number; come?: number; deep?: number };
  /** How fast it runs, in px a second; for the model's river and for a braid, how far each unit is carried (1 is as far as it goes). */
  speed?: number;
  /** 0: lights lie evenly from side to side. 1: thick in the middle, with a few far out. */
  loose?: number;
  light?: number;
  /** How large its lights are. */
  grain?: number;
  /** How gray it is, from 0 to 1: what is there but isn't being looked at. */
  pale?: number;
  /** How far a long swell carries it from side to side, in px. */
  sway?: number;
  /** It is on the loom's own ground, which is looked at through `view`, not on the screen. */
  world?: boolean;
  /** What it belongs to moves by itself: the lights that run in it already are carried along, and don't each find their own way to where it is next. */
  carried?: boolean;
  /** The share of its length over which it comes in at one end and goes out at the other. */
  fade?: number;
  /** How much longer it takes to go out at its far end. */
  tail?: number;
  /** How strong the fine line down its middle is. */
  bed?: number;
  /** How far its lights gather into bright lines, as light does under water. */
  gather?: number;
  /** Its lights are shared out among a few words at each layer it goes through. One course at a time. */
  braid?: Braid;
  /** Its lights lie in cells, each for a unit of its own, and stay there. (`units` too: they are the model's.) One course at a time. */
  field?: Field;
}

/** Cells for the units of one kind in one layer, in the order of their numbers: from (x, y) on, `cols` in a line. */
export interface Cells { layer: number; n: number; x: number; y: number; cols: number; cw: number; ch: number; /** It was made for the model. */ gold?: boolean; /** How strongly each fired, from 0 to 1. */ act?: Float32Array | null }
export interface Field { cells: readonly Cells[]; /** From cell to cell, in px. */ step: number }

/** At each layer: how far from the course's middle each word's strand runs, how wide it is, and its share. */
export interface Braid { /** The strand that matters most: the word it became. */ own?: number; layers: readonly { /** What is left for every other word. */ rest: number; strands: readonly { off: number; half: number; share: number }[] }[] }
export interface Run { seconds?: number; swerve?: number; pour?: boolean; shift?: readonly [number, number]; /** They leave in the order in which a call from here (px of the canvas) reaches them, which is heard `far` px off, and all bow to the same side on their way, by this share of it. */ call?: { x: number; y: number; far: number; bow: number }; /** Until they leave they are carried on: out of a point, by so much for each px under it, by the end of the run. */ flow?: { x: number; y: number; much: number } }
export interface Model { /** How many layers, and how many units of each kind there are in one: dots, squares, diamonds. */ layers: number; units: readonly [number, number, number]; seed?: number }
export interface Glass { x: number; y: number; r: number; strength: number; clear?: boolean }
/** A unit that is looked at by itself. Kinds: 0 a dot, 1 a square, 2 a diamond, 3 a bar, 4 and 5 the lower and the upper half of a diamond. */
export interface Mark { x: number; y: number; size: number; kind: 0 | 1 | 2 | 3 | 4 | 5; depth: number; second?: boolean; light?: number; pale?: number; /** Which one it is, from 0 to 1: no two have the same grain. */ seed?: number; /** It is on a line, and not over it. */ rides?: boolean; /** Where in the stream it came from, and how strong the trail from there is. */ stem?: readonly [x: number, y: number, light: number] }

/** A pane of glass over the picture, in px of the canvas: how round it is, how much of it is there, and how near somebody is to using it. */
export interface Slab { x: number; y: number; w: number; h: number; round: number; much: number; near: number; /** How much of the light beside it has come to its edge. */ lit: number; /** How far off its edge still sees. */ reach: number }
interface Kept { course: Course; row: number; /** How far from its new way it was when the picture changed: that much of it is still to go, wherever its way has moved since. */ off: Float32Array | null; now: Float32Array; run: number; bed: number; bed0: number; going: boolean; /** Its lights were carried along when the picture changed the last time. */ rode: boolean; len: number; count: number; /** How far its lights have run since the picture began to change. */ ran: number }
interface Pane { texture: WebGLTexture; frame: WebGLFramebuffer; w: number; h: number }

/** By how much light is weighed where it has to go into one byte. */
const FEWER = 0.55;
/** How much of the glow lies over the lights themselves. */
const HAZE = 0.125;
const WIDE = HEAD + SAMPLES, ROWS = 1024, STRIDE = 32, LEVELS = 5;

/** Asked for, and not waited for: the browser may build it beside the page until something about it is asked. */
const build = (gl: WebGL2RenderingContext, sources: readonly [string, string], captured?: string[]): WebGLProgram => {
  const program = gl.createProgram();
  for (const [n, type] of [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].entries()) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, sources[n]);
    gl.compileShader(shader);
    gl.attachShader(program, shader);
  }
  if (captured) gl.transformFeedbackVaryings(program, captured, gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  return program;
};
export type Built = Record<Name, WebGLProgram>;
const everything = (gl: WebGL2RenderingContext): Built => ({ places: build(gl, [PLACES, NONE], ["place", "tone1"]), lights: build(gl, [LIGHTS, LIGHT]), threads: build(gl, [THREADS, THREAD]), beds: build(gl, [BEDS, BED]), marks: build(gl, [MARKS, MARK]), down: build(gl, [WHOLE, DOWN]), up: build(gl, [WHOLE, UP]), seen: build(gl, [WHOLE, SEEN]), slabs: build(gl, [SLABS, SLAB]), few: build(gl, [WHOLE, FEW]) });
const checked = (gl: WebGL2RenderingContext, programs: Built): Built => {
  for (const program of Object.values(programs)) if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error([gl.getProgramInfoLog(program), ...(gl.getAttachedShaders(program) ?? []).map((shader) => gl.getShaderInfoLog(shader))].filter(Boolean).join("\n") || "program");
  return programs;
};

export function mulberry(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** (Two colors that are light in the dark are mud on paper: a stream of mostly gold has less of its own there.) */
const gilt = (much = 0, dark: boolean) => (dark || much < 0.5 || much > 1 ? much : 1 - (1 - much) * 0.28);
const smooth = (v: number) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
/** Where a course that lies on some ground is on the screen, seen through this view of it. */
export function through(v: ArrayLike<number>, course: Float32Array): Float32Array {
  const at = course.slice(), near = Math.hypot(v[0], v[1]);
  for (let i = 0; i < at.length; i += 4) { const x = at[i], y = at[i + 1], far = Math.max(0.02, v[2] * x + v[5] * y + v[8]); at[i] = (v[0] * x + v[3] * y + v[6]) / far; at[i + 1] = (v[1] * x + v[4] * y + v[7]) / far; at[i + 2] *= near / far; }
  return at;
}
export function lengthOf(at: Float32Array): number {
  let sum = 0;
  for (let i = 1; i < SAMPLES; i += 1) sum += Math.hypot(at[4 * i] - at[4 * i - 4], at[4 * i + 1] - at[4 * i - 3]);
  return sum;
}

type Name = "places" | "lights" | "threads" | "beds" | "marks" | "down" | "up" | "seen" | "slabs" | "few";

export class River {
  readonly canvas: HTMLCanvasElement;
  /** How many lights there are. */
  count = 0;
  /** Whether there is anything to draw with. */
  readonly able: boolean;
  /** What is seen: 0 is nothing. */
  alpha = 1;
  /** How fast time goes by: 0 at rest. */
  pace = 1;
  glass: Glass = { x: 0, y: 0, r: 80, strength: 0 };
  /** About this place, so far around it, the lights are gold: what is looked at there was made for the model. */
  leaf = { x: 0, y: 0, r: 1, much: 0 };
  marks: readonly Mark[] = [];
  /** What stands in a stream, so that its lights go around it: where, how far around, and how much of it is there. */
  stones: readonly (readonly [x: number, y: number, r: number, much: number])[] = [];
  /** Panes of glass over the picture, and what they are made of. */
  slabs: readonly Slab[] = [];
  ground: readonly [number, number, number] = [0, 0, 0];
  /** How far what is near slides over what is far, in px: where one is looking from. */
  lean: [number, number] = [0, 0];
  /** How much the stream steps back, but for what is under the glass. */
  dim = 0;
  /** How large the discs are that near and far lights open into, in px. */
  blur = 3;
  /** How the loom's ground is looked at: a homography by columns, and how large a light is at its unit distance. */
  view: Float32Array = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  zoom = 1;

  private gl: WebGL2RenderingContext | null;
  private programs: Record<Name, WebGLProgram> | null = null;
  private spots = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private vaos: WebGLVertexArrayObject[] = [];
  /** The same lights, one by one, for what is drawn with four corners each. */
  private threads: WebGLVertexArrayObject[] = [];
  private bare: WebGLVertexArrayObject | null = null;
  private singles: WebGLVertexArrayObject | null = null;
  private single: WebGLBuffer | null = null;
  private states: WebGLBuffer[] = [];
  private facts: WebGLBuffer | null = null;
  private where: WebGLBuffer | null = null;
  private ways: WebGLTexture | null = null;
  private lanes: WebGLTexture | null = null;
  private strands = new Float32Array((LANES + 1) * DEPTHS * 4);
  private depths = 1;
  private feedback: WebGLTransformFeedback | null = null;
  private sharp: Pane | null = null;
  private glows: Pane[] = [];
  private format: readonly [number, number, number] | null = null;
  /** The buffer the lights set out from, the one they are in now, the one they were in a picture before that, and the one they were in a picture before they set out: from the two they set out from comes how fast they were. */
  private from = 0;
  private now = 1;
  private last = 2;
  private past = 3;
  /** How many of `now` and `last` are of these courses; for how many pictures more what lies between two places is no movement; how long the last picture stood; one over how long lies between the two they set out from; and the time since, in seconds and as the streams count it. */
  private known = 1;
  private leaps = 2;
  private tick = 0;
  private rate = 0;
  private since: [number, number] = [0, 0];
  /** What the lights' places are worked out from. */
  private path: WebGLVertexArrayObject | null = null;
  /** For a field: where each light lies in it, how strongly its unit fired and did before (in thousandths; over them: nobody knows; under 0: it has none), and its color. */
  private pins: WebGLBuffer | null = null;
  private field: Field | null = null;
  private pinned = new Float32Array(0);
  /** How far what is known now has come through over what was known before, from 0 to 1. */
  private told = 1;
  private table = new Float32Array(WIDE * 4 * 16);
  private high = 0;
  private kept = new Map<string, Kept>();
  private free: number[] = [];
  private rows = 0;
  private course: Uint16Array = new Uint16Array(0);
  private order: Uint32Array = new Uint32Array(0);
  /** Those that don't shine: they are in no course, and have been for a while. */
  private unlit: Uint8Array = new Uint8Array(0);
  /** Those that were in the course they are in when the picture last changed, and had come to their place in it. */
  private there: Uint8Array = new Uint8Array(0);
  private fact: Uint8Array = new Uint8Array(0);
  private model: Model | null = null;
  private stands = 1;
  private u = 1;
  private lasts = 1.1;
  private swerve = 1;
  private time = 0;
  /** Whether what runs here now is all of a model's lights (1) or streams (0). */
  private airy = -1;
  private lively = 0;
  private livelier = 0;
  private beats: number[] = [];
  /** A model that is still being brought to life: up to which depth it is, from 0 to 1, and how strongly it glows there. */
  front = { at: 0, much: 0 };
  private rings: { x: number; y: number; much: number; age: number }[] = [];
  private dark = true;
  private skin = skinNow();
  private pal: { stops: Float32Array; gray: [number, number, number] } = { stops: new Float32Array(6 * STOPS), gray: [0, 0, 0] };
  private size = { w: 1, h: 1, dpr: 1 };
  private fresh = true;
  private pour = false;
  private shift: readonly [number, number] = [0, 0];
  /** How far the picture was moved between the two their speed is told from. */
  private hop: readonly [number, number] = [0, 0];
  private left = 0;
  private call: Run["call"];
  private flow: Run["flow"];
  /** Whoever wants to know where there is light, and how large a cell of the copy they get is to be, in px. */
  private asked: { cell: number; then: (glow: Glow) => void } | null = null;
  private copy: { pane: Pane; bytes: WebGLBuffer; cell: number; done: WebGLSync | null; then: (glow: Glow) => void } | null = null;
  /** Where the light is whole, in px of the canvas, and how far past each side of that it has gone out: left, top, right, bottom. */
  room: readonly [number, number, number, number] | null = null;
  edge: readonly [number, number, number, number] = [0, 0, 0, 0];

  /** What a river on this canvas is drawn with, built while the page goes on, where the browser can do that. Returns how to give it up. */
  static ahead(canvas: HTMLCanvasElement, then: (built?: Built) => void): () => void {
    const gl = hardware(canvas, "high-performance"), beside = gl?.getExtension("KHR_parallel_shader_compile");
    if (!gl || !beside) { const own = setTimeout(then); return () => clearTimeout(own); }
    const programs = everything(gl), all = Object.values(programs);
    const look = () => { if (all.every((program) => gl.getProgramParameter(program, beside.COMPLETION_STATUS_KHR))) then(programs); else timer = setTimeout(look, 30); };
    let timer = setTimeout(look, 30);
    return () => { clearTimeout(timer); gl.getExtension("WEBGL_lose_context")?.loseContext(); };
  }

  constructor(canvas: HTMLCanvasElement, built?: Built) {
    this.canvas = canvas;
    this.gl = hardware(canvas, "high-performance");
    this.paint();
    this.able = this.gl !== null && this.start(built);
  }

  private start(built?: Built): boolean {
    const gl = this.gl!;
    this.spots.clear();
    this.sharp = null; this.glows = []; this.asked = this.copy = null;
    try {
      this.programs = checked(gl, built ?? everything(gl));
    } catch (error) { console.warn("[river] could not start", error); this.programs = null; return false; }
    const float = gl.getExtension("EXT_color_buffer_float"), half = gl.getExtension("EXT_color_buffer_half_float");
    this.format = float || half ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    this.facts = gl.createBuffer();
    this.where = gl.createBuffer();
    this.pins = gl.createBuffer();
    this.field = null;
    this.states = [0, 1, 2, 3].map(() => gl.createBuffer());
    this.feedback = gl.createTransformFeedback();
    this.bare = gl.createVertexArray();
    [this.vaos, this.threads] = [0, 1].map((each) => this.states.map((state) => {
      const vao = gl.createVertexArray();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, state);
      for (const [i, offset] of [[0, 0], [1, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE, offset); }
      gl.bindBuffer(gl.ARRAY_BUFFER, this.facts);
      gl.enableVertexAttribArray(2);
      gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, 0, 0);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.where);
      gl.enableVertexAttribArray(3);
      gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_SHORT, 0, 0);
      if (each) for (let i = 0; i < 4; i += 1) gl.vertexAttribDivisor(i, 1);
      return vao;
    }));
    this.path = gl.createVertexArray();
    gl.bindVertexArray(this.path);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.facts);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.where);
    gl.enableVertexAttribArray(3);
    gl.vertexAttribIPointer(3, 1, gl.UNSIGNED_SHORT, 0, 0);
    this.depart();
    this.single = gl.createBuffer();
    this.singles = gl.createVertexArray();
    gl.bindVertexArray(this.singles);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.single);
    for (let i = 0; i < 3; i += 1) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 48, 16 * i); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.lanes = gl.createTexture();
    this.ways = gl.createTexture();
    for (const texture of [this.lanes, this.ways]) {
      gl.bindTexture(gl.TEXTURE_2D, texture);
      for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    }
    gl.bindTexture(gl.TEXTURE_2D, this.lanes);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, LANES + 1, DEPTHS, 0, gl.RGBA, gl.FLOAT, this.strands);
    this.high = 0;
    gl.disable(gl.DEPTH_TEST);
    return true;
  }

  /** The colors as light on a dark page, and as they are on paper. */
  private paint(): void {
    const { stops, grey } = palette(this.dark), as = (v: number) => (this.dark ? linear(v) * 2.1 : v);
    this.pal = { stops: stops.map(as) as Float32Array, gray: [...grey].map(as) as [number, number, number] };
  }

  private at(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let own = this.spots.get(program);
    if (!own) this.spots.set(program, (own = new Map()));
    if (!own.has(name)) own.set(name, this.gl!.getUniformLocation(program, name));
    return own.get(name) ?? null;
  }

  /** Take up a model: a light for each of its units, or for every so many of them where there are more than `most`. */
  take(model: Model, most: number): void {
    const same = this.model && this.model.layers === model.layers && this.model.units.every((n, i) => n === model.units[i]);
    if (same && this.count) return;
    this.model = model;
    const all = model.layers * model.units.reduce((sum, n) => sum + n, 0);
    this.stands = Math.max(1, all / Math.max(1, most));
    const before = this.course;
    const random = mulberry(model.seed ?? 20261225);
    const per = model.units.map((n) => Math.max(n ? 1 : 0, Math.round(n / this.stands)));
    this.count = model.layers * per.reduce((sum, n) => sum + n, 0);
    const fact = this.fact = new Uint8Array(4 * this.count);
    let i = 0;
    for (let layer = 0; layer < model.layers; layer += 1) {
      for (let kind = 0; kind < 3; kind += 1) for (let n = 0; n < per[kind]; n += 1, i += 1) {
        fact[4 * i] = layer;
        fact[4 * i + 1] = random() * 256;
        fact[4 * i + 3] = kind;
      }
    }
    const order = this.order = new Uint32Array(this.count);
    for (let n = 0; n < this.count; n += 1) order[n] = n;
    for (let n = this.count - 1; n > 0; n -= 1) { const m = Math.floor(random() * (n + 1)), one = order[n]; order[n] = order[m]; order[m] = one; }
    this.course = new Uint16Array(this.count).fill(NOWHERE);
    this.unlit = new Uint8Array(this.count).fill(1);
    this.there = new Uint8Array(this.count);
    if (before.length) this.course.set(before.subarray(0, this.count));
    this.lively = this.livelier = 0;
    if (this.gl && this.programs) { this.fill(); const field = this.field ?? null; this.unpin(); if (field) this.pin({ ...field }); }
    if (this.kept.size) this.share([...this.kept.values()].filter(({ going }) => !going).map(({ course }) => course));
  }

  /** How many units a light stands for. */
  get each(): number { return this.stands; }

  /** Every cell of a field gets a light, one of its own layer's as far as there are any. (Where there are fewer lights than cells, a light stands for several and lies where the strongest of them does.) */
  private pin(field: Field, anew = true): void {
    const { gl, model, count } = this;
    if (!gl || !this.programs || !model || !count || field === this.field) return;
    const before = !anew && this.field && this.pinned.length === 4 * count ? this.pinned : null, was = this.told < 0.5;
    this.field = field;
    const { fact } = this, all = new Float32Array(4 * count), per = count / model.layers, total = field.cells.reduce((sum, { n }) => sum + n, 0), each = Math.max(1, Math.ceil(total / count)), deep = Math.max(1, model.layers - 1);
    const next = Array.from({ length: model.layers }, (_, layer) => Math.round(layer * per)), ends = next.map((_, layer) => Math.round((layer + 1) * per)), dye = (layer: number, gold?: boolean) => layer / deep + (gold ? GOLD : 0);
    for (let i = 0; i < count; i += 1) all[4 * i + 2] = -1;
    const put = (i: number, cells: Cells, from: number, to: number): void => {
      let best = from;
      const { act } = cells;
      if (act) for (let k = from + 1; k < to; k += 1) if (act[k] > act[best]) best = k;
      all[4 * i] = cells.x + ((best % cells.cols) + 0.5) * cells.cw;
      all[4 * i + 1] = cells.y + (Math.floor(best / cells.cols) + 0.5) * cells.ch;
      const now = act ? Math.round(Math.max(0, Math.min(1, act[best])) * 1000) : 2000, old = before && before[4 * i + 2] >= 0 ? before[4 * i + 2] : now * 4097;
      all[4 * i + 2] = now + 4096 * (was ? Math.floor(old / 4096) : old % 4096);
      all[4 * i + 3] = dye(cells.layer, cells.gold);
    };
    const over: [Cells, number][] = [];
    for (const cells of field.cells) {
      let at = 0;
      for (; at < cells.n && next[cells.layer] < ends[cells.layer]; at += each) put(next[cells.layer]++, cells, at, Math.min(cells.n, at + each));
      if (at < cells.n) over.push([cells, at]);
    }
    // (A layer that needs more than it has borrows from the others, the nearest first.)
    for (const [cells, from] of over) {
      let at = from;
      for (let far = 1; at < cells.n && far < model.layers; far += 1) for (const layer of [cells.layer - far, cells.layer + far]) for (; layer >= 0 && layer < model.layers && at < cells.n && next[layer] < ends[layer]; at += each) put(next[layer]++, cells, at, Math.min(cells.n, at + each));
    }
    // One that is left over goes out into the cells of its layer, or of the nearest that is here.
    const first = field.cells[0];
    if (first) for (let layer = 0; layer < model.layers; layer += 1) {
      const own = field.cells.reduce((a, b) => (Math.abs(b.layer - layer) < Math.abs(a.layer - layer) ? b : a), first);
      for (let i = next[layer]; i < ends[layer]; i += 1) { const k = (fact[4 * i + 1] * 7919 + i * 104729) % own.n; all[4 * i] = own.x + ((k % own.cols) + 0.5) * own.cw; all[4 * i + 1] = own.y + (Math.floor(k / own.cols) + 0.5) * own.ch; all[4 * i + 3] = dye(own.layer, own.gold); }
    }
    gl.bindVertexArray(this.path);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.pins);
    gl.bufferData(gl.ARRAY_BUFFER, all, gl.DYNAMIC_DRAW);
    this.pinned = all;
    this.told = before ? 0 : 1;
    gl.enableVertexAttribArray(5);
    gl.vertexAttribPointer(5, 4, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindVertexArray(null);
  }
  /** Nothing lies in cells any longer. */
  private unpin(): void {
    const { gl } = this;
    this.field = null;
    if (!gl || !this.path) return;
    gl.bindVertexArray(this.path);
    gl.disableVertexAttribArray(5);
    gl.bindVertexArray(null);
  }

  /** Everything the graphics card holds for the lights, from the start: nothing is lit yet, and each light somewhere about. */
  private fill(): void {
    const gl = this.gl!;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.facts);
    gl.bufferData(gl.ARRAY_BUFFER, this.fact, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.where);
    gl.bufferData(gl.ARRAY_BUFFER, this.course, gl.DYNAMIC_DRAW);
    const random = mulberry(7), first = new Float32Array(this.count * 8), { w, h } = this.size;
    const deep = Math.max(1, this.model!.layers - 1), { fact } = this;
    for (let i = 0, at = 0; i < this.count; i += 1, at += 8) { first[at] = random() * w; first[at + 1] = random() * h; first[at + 2] = 0.55; first[at + 4] = fact[4 * i] / deep; }
    // (Sent over once: the other three are copies the graphics card makes itself.)
    const [one, ...rest] = this.states;
    gl.bindBuffer(gl.ARRAY_BUFFER, one);
    gl.bufferData(gl.ARRAY_BUFFER, first, gl.DYNAMIC_COPY);
    gl.bindBuffer(gl.COPY_READ_BUFFER, one);
    for (const state of rest) { gl.bindBuffer(gl.ARRAY_BUFFER, state); gl.bufferData(gl.ARRAY_BUFFER, first.byteLength, gl.DYNAMIC_COPY); gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.ARRAY_BUFFER, 0, 0, first.byteLength); }
    gl.bindBuffer(gl.COPY_READ_BUFFER, null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.known = 1; this.leaps = 2; this.rate = 0;
    this.fresh = true;
  }

  resize(w: number, h: number, dpr: number): void {
    this.size = { w: Math.max(1, w), h: Math.max(1, h), dpr };
    const [x, y] = [Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr))];
    if (this.canvas.width !== x || this.canvas.height !== y) { this.canvas.width = x; this.canvas.height = y; }
    this.fresh = true;
  }

  night(dark: boolean): void {
    const skin = skinNow();
    if (dark === this.dark && skin === this.skin) return;
    this.dark = dark;
    this.skin = skin;
    this.paint();
    this.fresh = true;
  }

  private pane(w: number, h: number, plain = false): Pane {
    const gl = this.gl!, texture = gl.createTexture(), frame = gl.createFramebuffer(), [inside, kind, type] = plain ? [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE] : this.format!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texImage2D(gl.TEXTURE_2D, 0, inside, w, h, 0, kind, type, null);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    return { texture, frame, w, h };
  }
  private panes(): void {
    const gl = this.gl!, { width: w, height: h } = this.canvas;
    if (this.sharp?.w === w && this.sharp.h === h) return;
    for (const old of [this.sharp, ...this.glows]) if (old) { gl.deleteTexture(old.texture); gl.deleteFramebuffer(old.frame); }
    this.sharp = this.pane(w, h);
    this.glows = [];
    for (let i = 0, x = w, y = h; i < LEVELS && x > 8 && y > 8; i += 1) { x = Math.max(1, x >> 1); y = Math.max(1, y >> 1); this.glows.push(this.pane(x, y)); }
  }

  /** Which light runs where. Those that are in a course already stay in it as far as they are wanted there. */
  private share(courses: readonly Course[]): void {
    const { count, course, order, unlit, there } = this;
    if (!count) return;
    // (Plain loops over plain arrays: there are up to a quarter of a million lights, and this is done whenever a picture is laid.)
    const had = course.slice(), came = this.u >= 1, over = this.u > 0.5;
    // (One that was given up only just now is still to be seen on its way out.)
    for (let i = 0; i < count; i += 1) if (course[i] !== NOWHERE) unlit[i] = 0; else if (over) unlit[i] = 1;
    const want = new Int32Array(ROWS), lit = new Uint32Array(count), out = new Uint32Array(count);
    let lits = 0, outs = 0;
    let river = NOWHERE, asked = 0;
    for (const one of courses) {
      const { row } = this.kept.get(one.key)!;
      if (one.units) { river = row; continue; }
      want[row] = Math.round(one.lights);
      asked += want[row];
    }
    const most = count * (river === NOWHERE ? 1 : 0.6);
    if (asked > most) for (let row = 0; row < ROWS; row += 1) want[row] = Math.floor((want[row] * most) / asked);
    for (let k = 0; k < count; k += 1) {
      const i = order[k], row = course[i];
      if (row !== NOWHERE && row !== river && want[row] > 0) want[row] -= 1;
      else if (unlit[i]) { out[outs] = i; outs += 1; } else { lit[lits] = i; lits += 1; }
    }
    // Those that shine already are shared out among all that want any: no stream takes them all and leaves the next to those that have to come from nowhere.
    const missing = want.reduce((sum, one) => sum + Math.max(0, one), 0), part = Math.min(1, lits / Math.max(1, missing));
    let n = 0, m = 0, owed = 0;
    for (const one of courses) {
      if (one.units) continue;
      const { row } = this.kept.get(one.key)!;
      for (; want[row] > 0 && (n < lits || m < outs); want[row] -= 1) {
        owed += part;
        if (n < lits && (owed >= 1 || m >= outs)) { course[lit[n]] = row; n += 1; owed -= 1; } else if (m < outs) { course[out[m]] = row; m += 1; }
      }
    }
    for (; n < lits; n += 1) course[lit[n]] = river;
    for (; m < outs; m += 1) course[out[m]] = river;
    // (One that was still on its way goes on to find its own.)
    const rode = new Uint8Array(ROWS);
    for (const one of this.kept.values()) if (one.rode && !one.going) rode[one.row] = 1;
    const each = new Int32Array(this.rows), sent = new Uint16Array(count);
    for (let i = 0; i < count; i += 1) {
      const row = course[i], on = row !== NOWHERE && row === had[i] && (came || (there[i] && rode[row])) ? 1 : 0;
      there[i] = on; sent[i] = on ? row | THERE : row;
      if (row !== NOWHERE) each[row] += 1;
    }
    for (const one of this.kept.values()) if (!one.going) one.count = each[one.row];
    const { gl } = this;
    if (gl && this.programs) { gl.bindBuffer(gl.ARRAY_BUFFER, this.where); gl.bufferSubData(gl.ARRAY_BUFFER, 0, sent); gl.bindBuffer(gl.ARRAY_BUFFER, null); }
  }

  /** Change the picture: the lights go from where they are to these courses, in `seconds`; or they run in along them from their beginnings (`pour`). `shift`: how far what they were in has moved. */
  run(courses: readonly Course[], { seconds = 1.1, swerve = 1, pour = false, shift = [0, 0], call, flow }: Run = {}): void {
    if (courses.length > ROWS) courses = courses.slice(0, ROWS);
    // Where the lights are now is where they set out from, and what they were doing is known from where they were a picture before. (Nothing was drawn since they last set out: then that is where they still are.)
    if (this.known) this.hop = this.known > 1 ? [0, 0] : this.shift;
    if (shift[0] || shift[1]) for (const { course, now } of this.kept.values()) if (!course.world) for (let i = 0; i < now.length; i += 4) { now[i] += shift[0]; now[i + 1] += shift[1]; }
    if (this.known > 1) [this.from, this.now, this.last, this.past] = [this.now, this.from, this.past, this.last];
    else if (this.known) [this.from, this.now, this.last, this.past] = [this.now, this.last, this.past, this.from];
    if (this.known) this.rate = this.tick > 0 && (this.known > 1 || !this.leaps) ? 1 / this.tick : 0;
    else shift = [shift[0] + this.shift[0], shift[1] + this.shift[1]];
    this.known = 0; this.since = [0, 0];
    this.depart();
    for (const [key, one] of this.kept) if (one.going) { this.free.push(one.row); this.kept.delete(key); }
    const wanted = new Set(courses.map(({ key }) => key));
    for (const [key, one] of this.kept) if (!wanted.has(key)) { one.going = true; one.bed0 = one.bed; one.off = null; }
    // (There is room for so many. Where one full picture comes after another, nothing of the one before is kept.)
    if (this.rows - this.free.length + courses.filter(({ key }) => !this.kept.has(key)).length > ROWS) for (const [key, one] of this.kept) if (one.going) { this.free.push(one.row); this.kept.delete(key); }
    for (const course of courses) {
      const old = this.kept.get(course.key);
      if (old) Object.assign(old, { course, off: old.now.map((v, i) => v - course.at[i]), going: false, rode: old.course.carried ?? false, bed0: old.bed, len: lengthOf(course.at), ran: 0 });
      else this.kept.set(course.key, { course, row: this.free.pop() ?? this.rows++, off: null, now: course.at.slice(), run: 0, bed: 0, bed0: 0, going: false, rode: false, len: lengthOf(course.at), count: 0, ran: 0 });
    }
    const braid = courses.find((course) => course.braid)?.braid, field = courses.find((course) => course.field)?.field;
    if (braid) this.weave(braid);
    if (field) this.pin(field); else if (this.field) this.unpin();
    this.share(courses);
    this.u = 0;
    this.lasts = Math.max(0.001, seconds);
    this.swerve = swerve;
    this.pour = pour;
    this.shift = shift;
    // (What a ring has done to the lights by now is in them where they set out from. Only one that has just begun goes on.)
    this.rings = this.rings.filter(({ age }) => age < 0.05).map((ring) => ({ ...ring, x: ring.x + shift[0], y: ring.y + shift[1] }));
    this.call = call;
    this.flow = flow;
  }

  /** The graphics card makes what it draws with as it first draws with it: done once where nobody sees it, no picture that is seen waits for that. */
  warm(): void {
    if (!this.gl || !this.programs || this.kept.size) return;
    const { w, h } = this.size, at = new Float32Array(4 * SAMPLES);
    for (let i = 0; i < SAMPLES; i += 1) at.set([(w * i) / (SAMPLES - 1), h / 2, 1, 1], 4 * i);
    this.run([{ key: "warm", units: true, lights: 0, light: 1e-4, at }], { seconds: 0.001 });
    this.draw(0.016);
    this.kept.clear(); this.free = []; this.rows = 0;
    this.course.fill(NOWHERE);
    this.fresh = true;
    this.gl.flush();
  }

  /** Somebody else's picture comes next: what is in this one goes out where it is on the screen, whatever ground it lay on. */
  part(): void {
    for (const [key, one] of [...this.kept]) {
      this.kept.delete(key);
      this.kept.set(`${key}~${(this.left += 1)}`, { ...one, ...(one.course.world ? { now: through(this.view, one.now), course: { ...one.course, world: false } } : {}) });
    }
  }

  /** The ground that courses lie on is numbered anew, and it is looked at accordingly: nothing of that is seen. */
  along(dx: number, dy: number): void { for (const { course, now } of this.kept.values()) if (course.world) for (let i = 0; i < now.length; i += 4) { now[i] += dx; now[i + 1] += dy; } }

  /** The same courses, somewhere a little different: what they belong to has moved. */
  move(courses: readonly Course[]): void {
    for (const course of courses) { const old = this.kept.get(course.key); if (old && !old.going) { old.course = course; old.len = lengthOf(course.at); if (course.field) this.pin(course.field, false); } }
  }

  /** The layer a light belongs to, and how long the river has run: with them can be told where a light is going to be (given.ts). */
  layerOf(light: number): number { return this.fact[4 * light]; }
  get clock(): number { return this.time; }
  /** Another picture was made of the same lights: they are where it had them, and set out from there. For each: x, y, size, light, color, how gray, how far off, 0. */
  put(places: Float32Array): void {
    const { gl } = this;
    if (gl && this.programs) { gl.bindBuffer(gl.ARRAY_BUFFER, this.states[this.now]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, places); gl.bindBuffer(gl.ARRAY_BUFFER, null); this.known = 1; this.leaps = 2; }
  }

  /** A pass through the model: a word is being written. */
  beat(): void { if (this.beats.length < BEATS) this.beats.push(-0.25); }

  /** A ring of light goes out from here through all that is near. */
  stir(x: number, y: number, much: number): void { this.rings = [...this.rings.slice(1 - RINGS), { x, y, much, age: 0 }]; }

  /** How strongly each unit fired, by its layer and kind, from 0 to 1; null puts the river back as it was. */
  fire(act: ((layer: number, kind: number, index: number) => number) | null): void {
    this.livelier = act ? 1 : 0;
    if (!act || !this.model) return;
    const { units, layers } = this.model, per = units.map((n) => Math.max(n ? 1 : 0, Math.round(n / this.stands)));
    let i = 0;
    for (let layer = 0; layer < layers; layer += 1) for (let kind = 0; kind < 3; kind += 1) for (let n = 0; n < per[kind]; n += 1, i += 1) {
      // (Where a light stands for several units, it is as bright as the strongest of them.)
      const from = Math.floor((n * units[kind]) / per[kind]), to = Math.max(from + 1, Math.floor(((n + 1) * units[kind]) / per[kind]));
      let most = 0;
      for (let index = from; index < to; index += 1) most = Math.max(most, act(layer, kind, index));
      this.fact[4 * i + 2] = Math.round(255 * Math.max(0, Math.min(1, most)));
    }
    const { gl } = this;
    if (gl && this.programs) { gl.bindBuffer(gl.ARRAY_BUFFER, this.facts); gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.fact); gl.bindBuffer(gl.ARRAY_BUFFER, null); }
  }

  /** Something is on its way somewhere. */
  get busy(): boolean { return this.u < 1 || this.beats.length > 0 || this.rings.length > 0 || Math.abs(this.lively - this.livelier) > 0.004 || this.fresh; }
  get empty(): boolean { return this.kept.size === 0; }

  /** Put the courses in the texture. */
  private tell(): void {
    const gl = this.gl!, need = Math.max(1, this.rows);
    let high = Math.max(16, this.high);
    while (high < need) high *= 2;
    if (this.table.length < high * WIDE * 4) this.table = new Float32Array(high * WIDE * 4);
    const { table } = this, mix = smooth(this.u);
    for (let row = 0; row < need; row += 1) table[4 * WIDE * row + 12] = 0;
    for (const one of this.kept.values()) {
      const { course: c } = one, o = 4 * WIDE * one.row, second = c.second ? GOLD : 0;
      if (!one.going) {
        if (one.off && this.u < 1) for (let i = 0; i < 4 * SAMPLES; i += 1) one.now[i] = c.at[i] + one.off[i] * (1 - mix);
        else one.now.set(c.at);
      }
      one.bed = one.bed0 + ((one.going ? 0 : c.bed ?? 0) - one.bed0) * (this.u < 1 ? smooth(one.going ? this.u * 2.2 : (this.u - 0.25) * 1.6) : 1);
      table.set([one.len, c.field ? c.field.step : c.units || c.braid ? c.speed ?? 1 : one.run, c.field ? 3 : c.units ? 1 : c.braid ? 2 : 0, c.loose ?? (c.units ? 1 : 0), c.field ? this.told * this.told * (3 - 2 * this.told) : (c.from ?? 0) + second, (c.to ?? 1) + second, c.light ?? 1, c.grain ?? 1, c.pale ?? 0, c.sway ?? 0, c.world ? 1 : 0, Math.max(0.0001, c.fade ?? 0.03), one.bed, one.count, c.gather ?? 0, c.tail ?? 0, gilt(c.gold?.from, this.dark), gilt(c.gold?.to, this.dark), (c.gold?.come ?? 1) * 1.14 - 0.02, c.gold?.deep ?? 0.5, one.ran, c.carried ? 1 : 0, 0, 0], o);
      table.set(one.now, o + 4 * HEAD);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.ways);
    if (high !== this.high) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, WIDE, high, 0, gl.RGBA, gl.FLOAT, table); this.high = high; }
    else gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, WIDE, need, gl.RGBA, gl.FLOAT, table);
  }

  /** Put a braid's strands where the lights can find them. */
  private weave(braid: Braid): void {
    const { strands } = this, { layers } = braid;
    strands.fill(0);
    this.depths = Math.min(DEPTHS, layers.length);
    layers.slice(0, DEPTHS).forEach(({ rest, strands: own }, row) => {
      own.slice(0, LANES).forEach(({ off, half, share }, i) => strands.set([off, half, share, 0], 4 * (row * (LANES + 1) + i)));
      strands.set([rest, 0, 0, 0], 4 * (row * (LANES + 1) + LANES));
    });
    const { gl } = this;
    if (!gl || !this.programs) return;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, this.lanes);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, LANES + 1, DEPTHS, gl.RGBA, gl.FLOAT, strands);
  }

  private use(name: Name): WebGLProgram { const program = this.programs![name]; this.gl!.useProgram(program); return program; }
  private lens(program: WebGLProgram): void { const { x, y, r, strength } = this.glass; this.gl!.uniform4f(this.at(program, "lens"), x, y, Math.max(1, r), r > 1 ? strength : 0); }
  private toned(program: WebGLProgram): void { const gl = this.gl!; gl.uniform3fv(this.at(program, "pal"), this.pal.stops); gl.uniform3f(this.at(program, "grey"), ...this.pal.gray); }

  /** From where, and from where before that. */
  private depart(): void {
    const { gl } = this;
    if (!gl || !this.path) return;
    gl.bindVertexArray(this.path);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.states[this.from]);
    for (const [i, offset] of [[0, 0], [1, 16]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE, offset); }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.states[this.past]);
    gl.enableVertexAttribArray(4);
    gl.vertexAttribPointer(4, 2, gl.FLOAT, false, STRIDE, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindVertexArray(null);
  }
  private stood(): Float32Array { const all = new Float32Array(4 * STONES); this.stones.slice(0, STONES).forEach((one, i) => all.set(one, 4 * i)); return all; }
  /** Work out where every light is now, and write it down. */
  private step(): void {
    const gl = this.gl!, program = this.use("places");
    if (this.known) [this.now, this.last] = [this.last, this.now];
    if (this.leaps) { this.leaps -= 1; this.known = this.leaps ? 1 : 2; } else this.known = Math.min(2, this.known + 1);
    gl.uniform3f(this.at(program, "ago"), this.rate, ...this.since);
    gl.uniform1i(this.at(program, "ways"), 0);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.lanes);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.at(program, "lanes"), 1);
    gl.uniform1f(this.at(program, "depths"), this.depths);
    gl.uniform1f(this.at(program, "u"), this.u);
    gl.uniform1f(this.at(program, "time"), this.time % 100000);
    gl.uniform1f(this.at(program, "layers"), this.model?.layers ?? 1);
    gl.uniform1f(this.at(program, "lively"), this.lively);
    gl.uniform1f(this.at(program, "swerve"), this.swerve);
    gl.uniform1f(this.at(program, "pour"), this.pour ? 1 : 0);
    gl.uniform1f(this.at(program, "paper"), this.dark ? 0 : 1);
    gl.uniform2f(this.at(program, "shift"), ...this.shift);
    gl.uniform2f(this.at(program, "hop"), ...this.hop);
    gl.uniform4f(this.at(program, "call"), this.call?.x ?? 0, this.call?.y ?? 0, this.call?.far ?? 0, this.call?.bow ?? 0);
    gl.uniform4f(this.at(program, "leaf"), this.leaf.x, this.leaf.y, Math.max(1, this.leaf.r), this.leaf.much);
    gl.uniform3f(this.at(program, "flow"), this.flow?.x ?? 0, this.flow?.y ?? 0, this.flow?.much ?? 0);
    const rings = new Float32Array(4 * RINGS);
    this.rings.forEach(({ x, y, much, age }, i) => rings.set([x, y, 20 + 620 * age, much * Math.min(1, age * 14) * Math.exp(-age * 1.9) * Math.min(1, (1.9 - age) * 2)], 4 * i));
    gl.uniform4fv(this.at(program, "rings"), rings);
    gl.uniform4fv(this.at(program, "stones"), this.stood());
    gl.uniformMatrix3fv(this.at(program, "view"), false, this.view);
    gl.uniform1f(this.at(program, "zoom"), this.zoom);
    gl.bindVertexArray(this.path);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.enable(gl.RASTERIZER_DISCARD);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, this.states[this.now]);
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.endTransformFeedback();
    gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, null);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.disable(gl.RASTERIZER_DISCARD);
  }

  draw(dt: number): void {
    const { gl } = this;
    this.time += dt * this.pace;
    this.told = Math.min(1, this.told + dt / 0.7);
    this.tick = dt;
    this.since = [this.since[0] + dt, this.since[1] + dt * this.pace];
    for (const one of this.kept.values()) if (!one.course.units) { const on = (dt * this.pace * (one.course.speed ?? 26)) / Math.max(1, one.len); one.run = (one.run + on) % 1000; one.ran += on; }
    if (this.u < 1) this.u = Math.min(1, this.u + dt / this.lasts);
    this.beats = this.beats.map((at) => at + dt * 1.9).filter((at) => at < 1.35);
    for (const ring of this.rings) ring.age += dt;
    this.rings = this.rings.filter(({ age }) => age < 1.9);
    const airy = [...this.kept.values()].some(({ course, going }) => (course.units || course.braid) && !going) ? 1 : 0;
    this.airy = this.airy < 0 ? airy : this.airy + (airy - this.airy) * (1 - Math.exp(-dt / 0.35));
    this.lively += (this.livelier - this.lively) * (1 - Math.exp(-dt / 0.22));
    if (Math.abs(this.lively - this.livelier) < 0.004) this.lively = this.livelier;
    if (!gl || !this.programs || gl.isContextLost()) return;
    this.fresh = false;
    this.panes();
    const { w, h, dpr } = this.size, { sharp, glows } = this;
    this.tell();
    gl.disable(gl.BLEND);
    if (this.count && this.rows) this.step();
    // Light on light, with no upper end.
    gl.bindFramebuffer(gl.FRAMEBUFFER, sharp!.frame);
    gl.viewport(0, 0, sharp!.w, sharp!.h);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    if (this.alpha > 0.003 && this.count && this.rows) {
      const beds = this.use("beds");
      gl.uniform1i(this.at(beds, "ways"), 0);
      gl.uniformMatrix3fv(this.at(beds, "view"), false, this.view);
      gl.uniform2f(this.at(beds, "res"), w, h);
      gl.uniform1f(this.at(beds, "alpha"), this.alpha);
      gl.uniform1f(this.at(beds, "dpr"), dpr);
      gl.uniform1f(this.at(beds, "paper"), this.dark ? 0 : 1);
      gl.uniform4fv(this.at(beds, "stones"), this.stood());
      this.toned(beds);
      gl.bindVertexArray(this.bare);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (3 * (SAMPLES - 1) + 1), this.rows);
      const beats = new Float32Array(BEATS).fill(-9);
      beats.set(this.beats);
      // (A model's own units are no threads.)
      if (!this.dark && (this.u < 1 || [...this.kept.values()].some(({ course }) => !course.units || course.braid))) {
        const threads = this.use("threads");
        gl.uniform2f(this.at(threads, "res"), w, h);
        gl.uniform2f(this.at(threads, "lean"), ...this.lean);
        for (const [name, value] of [["dpr", dpr], ["alpha", this.alpha], ["beatBy", 1.3], ["dim", this.dim]] as const) gl.uniform1f(this.at(threads, name), value);
        gl.uniform1fv(this.at(threads, "beats"), beats); gl.uniform1i(this.at(threads, "beating"), this.beats.length);
        this.toned(threads); this.lens(threads);
        gl.bindVertexArray(this.threads[this.now]);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.count);
      }
      const lights = this.use("lights");
      gl.uniform2f(this.at(lights, "res"), w, h);
      gl.uniform2f(this.at(lights, "lean"), ...this.lean);
      gl.uniform1f(this.at(lights, "dpr"), dpr);
      gl.uniform1f(this.at(lights, "alpha"), this.alpha);
      gl.uniform1f(this.at(lights, "beatBy"), this.dark ? 1.7 : 1.3);
      gl.uniform2f(this.at(lights, "front"), this.front.at, this.front.much * (this.dark ? 1 : 0.6));
      gl.uniform1f(this.at(lights, "blur"), this.blur);
      gl.uniform1f(this.at(lights, "dim"), this.dim);
      gl.uniform1f(this.at(lights, "paper"), this.dark ? 0 : 1);
      gl.uniform1fv(this.at(lights, "beats"), beats); gl.uniform1i(this.at(lights, "beating"), this.beats.length);
      this.toned(lights); this.lens(lights);
      gl.bindVertexArray(this.vaos[this.now]);
      // (Only in the dark do the colors part under the glass: there each is drawn by itself.)
      const under = this.glass.strength > 0 && this.glass.r > 1;
      for (const part of !under ? [0] : this.dark ? [0, 1, 2, 3] : [4]) { gl.uniform1i(this.at(lights, "part"), part); gl.drawArrays(gl.POINTS, 0, this.count); }
    }
    if (this.marks.length) {
      const all = new Float32Array(12 * this.marks.length), marks = this.use("marks");
      this.marks.forEach(({ x, y, size, kind, depth, second, light = 1, pale = 0, seed = 0, stem }, i) => all.set([x, y, size, 0, kind, Math.max(0, Math.min(1, depth)) + (second ? GOLD : 0), light, pale, stem?.[0] ?? x, stem?.[1] ?? y, stem?.[2] ?? 0, seed], 12 * i));
      gl.bindVertexArray(this.singles);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.single);
      gl.bufferData(gl.ARRAY_BUFFER, all, gl.DYNAMIC_DRAW);
      gl.uniform2f(this.at(marks, "res"), w, h);
      gl.uniform1f(this.at(marks, "dpr"), dpr);
      gl.uniform1f(this.at(marks, "alpha"), this.alpha);
      gl.uniform1f(this.at(marks, "time"), this.time);
      this.toned(marks); this.lens(marks);
      // (On paper its glow is that of a small light, and it stands over it.)
      gl.uniform1f(this.at(marks, "solid"), this.dark ? 1 : 0.55);
      // (In the dark what they give off is drawn with them, after the glow: what they mirror is not themselves.)
      for (const part of this.dark ? [0] : [0, 1]) { gl.uniform1i(this.at(marks, "part"), part); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.marks.length); }
    }
    gl.bindVertexArray(this.bare);
    gl.disable(gl.BLEND);
    // The glow: down in size step by step, and back up.
    const down = this.use("down");
    gl.uniform1i(this.at(down, "from"), 0);
    let last = sharp!;
    for (const pane of glows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, pane.frame);
      // (All of it is drawn anew: a phone need not fetch what was there.)
      gl.invalidateFramebuffer(gl.FRAMEBUFFER, [gl.COLOR_ATTACHMENT0]);
      gl.viewport(0, 0, pane.w, pane.h);
      gl.bindTexture(gl.TEXTURE_2D, last.texture);
      gl.uniform2f(this.at(down, "px"), 1 / last.w, 1 / last.h);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      last = pane;
    }
    const up = this.use("up");
    gl.uniform1i(this.at(up, "from"), 0);
    gl.enable(gl.BLEND);
    for (let i = glows.length - 1; i > 0; i -= 1) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, glows[i - 1].frame);
      gl.viewport(0, 0, glows[i - 1].w, glows[i - 1].h);
      gl.bindTexture(gl.TEXTURE_2D, glows[i].texture);
      gl.uniform2f(this.at(up, "px"), 0.5 / glows[i].w, 0.5 / glows[i].h);
      gl.uniform1f(this.at(up, "by"), 0.9);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (this.marks.length) {
      const marks = this.use("marks");
      gl.blendFunc(gl.ONE, this.dark ? gl.ONE_MINUS_SRC_ALPHA : gl.ONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sharp!.frame);
      gl.viewport(0, 0, sharp!.w, sharp!.h);
      gl.bindVertexArray(this.singles);
      gl.uniform1f(this.at(marks, "solid"), this.dark ? -1 : 12);
      gl.uniform1i(this.at(marks, "part"), 1);
      // (They mirror what is around them: read from the glow, which is of everything but themselves as they are now.)
      gl.uniform1i(this.at(marks, "near"), 0);
      gl.uniform1f(this.at(marks, "haze"), HAZE);
      gl.uniform1i(this.at(marks, "wide"), 1);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, (glows[2] ?? glows[0] ?? sharp!).texture);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, (glows[0] ?? sharp!).texture);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.marks.length);
      gl.bindVertexArray(this.bare);
    }
    gl.disable(gl.BLEND);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    const seen = this.use("seen");
    gl.bindTexture(gl.TEXTURE_2D, sharp!.texture);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, (glows[0] ?? sharp!).texture);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, (glows[2] ?? glows[0] ?? sharp!).texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(this.at(seen, "sharp"), 0);
    gl.uniform1i(this.at(seen, "glow"), 1);
    gl.uniform1i(this.at(seen, "far"), 2);
    gl.uniform2f(this.at(seen, "res"), w, h);
    gl.uniform1f(this.at(seen, "dark"), this.dark ? 1 : 0);
    gl.uniform1f(this.at(seen, "haze"), HAZE);
    gl.uniform1f(this.at(seen, "airy"), this.airy);
    gl.uniform1f(this.at(seen, "dpr"), dpr);
    gl.uniform1f(this.at(seen, "noise"), (this.time * 61) % 97);
    gl.uniform1f(this.at(seen, "clear"), this.glass.clear ? 1 : 0);
    gl.uniform3f(this.at(seen, "ink"), 0.86, 0.9, 1);
    gl.uniform4f(this.at(seen, "edge"), ...this.edge);
    gl.uniform4f(this.at(seen, "room"), ...(this.room ?? ([-1e4, -1e4, 1e5, 1e5] as const)));
    this.lens(seen);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.slabs.length && glows.length > 3) {
      const slab = this.use("slabs");
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.bindTexture(gl.TEXTURE_2D, glows[3].texture);
      gl.uniform1i(this.at(slab, "wide"), 0);
      gl.uniform2f(this.at(slab, "gain"), 1, 1);
      gl.uniform1i(this.at(slab, "glow"), 1);
      gl.uniform1i(this.at(slab, "far"), 2);
      gl.uniform2f(this.at(slab, "res"), w, h);
      gl.uniform1f(this.at(slab, "dpr"), dpr);
      gl.uniform1f(this.at(slab, "dark"), this.dark ? 1 : 0);
      gl.uniform3f(this.at(slab, "ground"), ...this.ground);
      gl.uniform4f(this.at(slab, "edge"), ...this.edge);
      gl.uniform4f(this.at(slab, "room"), ...(this.room ?? ([-1e4, -1e4, 1e5, 1e5] as const)));
      for (const one of this.slabs) {
        gl.uniform4f(this.at(slab, "box"), one.x, one.y, one.w, one.h);
        gl.uniform1f(this.at(slab, "bend"), Math.min(one.round, one.w / 2, one.h / 2));
        gl.uniform1f(this.at(slab, "much"), one.much);
        gl.uniform1f(this.at(slab, "near"), one.near);
        gl.uniform1f(this.at(slab, "lit"), one.lit);
        gl.uniform1f(this.at(slab, "reach"), one.reach);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.BLEND);
    }
    this.small();
    gl.bindVertexArray(null);
  }

  /** Tell how the light lies in the next picture. The graphics card is not waited for: it is told a few pictures later, by `answer`. */
  ask(cell: number, then: (glow: Glow) => void): void { if (this.gl && !this.asking) this.asked = { cell, then }; }
  get asking(): boolean { return this.asked !== null || (this.copy?.done ?? null) !== null; }
  private small(): void {
    const { gl, asked, glows, size: { w, h, dpr } } = this;
    if (!gl || !asked || !glows.length) return;
    this.asked = null;
    const { cell, then } = asked, cols = Math.max(1, Math.ceil(w / cell)), rows = Math.max(1, Math.ceil(h / cell));
    if (this.copy && (this.copy.pane.w !== cols || this.copy.pane.h !== rows)) { gl.deleteTexture(this.copy.pane.texture); gl.deleteFramebuffer(this.copy.pane.frame); this.copy = null; }
    // (Every answer has a buffer of its own: one that is written to again may have to be waited for.)
    const { pane } = this.copy ?? { pane: this.pane(cols, rows, true) }, bytes = gl.createBuffer()!, few = this.use("few");
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, bytes);
    gl.bufferData(gl.PIXEL_PACK_BUFFER, 4 * cols * rows, gl.STREAM_READ);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    // (Out of the level whose own cells are about half as large. Each holds what is in all the coarser ones, too.)
    const level = Math.max(0, Math.min(glows.length - 1, Math.floor(Math.log2(cell * dpr)) - 1));
    let whole = 1;
    for (let i = glows.length - 1; i > level; i -= 1) whole = 1 + 0.9 * whole;
    gl.bindFramebuffer(gl.FRAMEBUFFER, pane.frame);
    gl.viewport(0, 0, cols, rows);
    gl.bindTexture(gl.TEXTURE_2D, glows[level].texture);
    gl.uniform1i(this.at(few, "from"), 0);
    gl.uniform2f(this.at(few, "px"), 0.25 / cols, 0.25 / rows);
    gl.uniform2f(this.at(few, "res"), cols * cell, rows * cell);
    gl.uniform2f(this.at(few, "of"), (cols * cell) / w, (rows * cell) / h);
    gl.uniform1f(this.at(few, "dark"), this.dark ? 1 : 0);
    gl.uniform1f(this.at(few, "by"), FEWER / whole);
    gl.uniform4f(this.at(few, "edge"), ...this.edge);
    gl.uniform4f(this.at(few, "room"), ...(this.room ?? ([-1e4, -1e4, 1e5, 1e5] as const)));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, bytes);
    gl.readPixels(0, 0, cols, rows, gl.RGBA, gl.UNSIGNED_BYTE, 0);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    this.copy = { pane, bytes, cell, then, done: gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0) };
    gl.flush();
  }
  /** Whether the graphics card has what it was asked for by now: then it is told. (`wait`: it is waited for.) */
  answer(wait = false): void {
    const { gl, copy } = this;
    if (!gl || !copy?.done || gl.isContextLost()) return;
    // (Reading what it hasn't written yet waits until it has.)
    const how = wait ? gl.CONDITION_SATISFIED : gl.clientWaitSync(copy.done, 0, 0);
    if (how === gl.TIMEOUT_EXPIRED) return;
    gl.deleteSync(copy.done);
    copy.done = null;
    if (how === gl.WAIT_FAILED) { gl.deleteBuffer(copy.bytes); return; }
    const { pane: { w: cols, h: rows }, bytes, cell, then } = copy, raw = new Uint8Array(4 * cols * rows), light = new Float32Array(raw.length), much = (v: number) => -Math.log(1 - Math.min(254, v) / 255) / FEWER;
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, bytes);
    gl.getBufferSubData(gl.PIXEL_PACK_BUFFER, 0, raw);
    gl.bindBuffer(gl.PIXEL_PACK_BUFFER, null);
    gl.deleteBuffer(bytes);
    for (let i = 0; i < raw.length; i += 4) {
      if (this.dark) for (let k = 0; k < 3; k += 1) light[i + k] = much(raw[i + k]);
      else { const a = much(raw[i + 3]); light[i + 3] = a; for (let k = 0; k < 3; k += 1) light[i + k] = (a * raw[i + k]) / 255; }
    }
    then({ cell, cols, rows, light });
  }

  dispose(): void {
    const { gl } = this;
    if (!gl || gl.isContextLost()) return;
    for (const buffer of [...this.states, this.facts, this.where, this.pins, this.single]) gl.deleteBuffer(buffer);
    for (const vao of [...this.vaos, ...this.threads, this.bare, this.singles]) gl.deleteVertexArray(vao);
    for (const old of [this.sharp, ...this.glows]) if (old) { gl.deleteTexture(old.texture); gl.deleteFramebuffer(old.frame); }
    gl.deleteTexture(this.ways);
    gl.deleteTexture(this.lanes);
    gl.deleteTransformFeedback(this.feedback);
    if (this.programs) for (const program of Object.values(this.programs)) gl.deleteProgram(program);
    this.programs = null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
