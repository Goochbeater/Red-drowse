// The river: a picture made of light. A model is a river of its own units, a light for each, from its first layer to its
// last; the chances a model had for a word, and what it looked back at, are streams whose lights are shared out as those
// are. So nothing has to give way to something else when the picture changes: the lights go from the course they are in
// to the one they are wanted in, and a change that is cut short goes straight on into the next.
//
// A course is a line with a width, told at SAMPLES places. The lights' places are worked out on the graphics card from
// the courses, which are one row each of a small texture, and written down there once a frame (transform feedback). They
// are drawn as light, with no upper end, and only then made into what a screen can show (`SEEN`).
import { palette, STOPS } from "./colour";
import { hardware } from "./context";
import { BEATS, BED, BEDS, DEPTHS, DOWN, HEAD, LANES, LIGHT, LIGHTS, MARK, MARKS, NONE, NOWHERE, PLACES, RINGS, SAMPLES, SEEN, SLAB, SLABS, THREAD, THREADS, UP, WHOLE } from "./shaders";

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
  /** How fast it runs, in px a second; for the model's river, how far each unit is carried (1 is as far as it goes). */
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
}

/** At each layer: how far from the course's middle each word's strand runs, how wide it is, and its share. */
export interface Braid { /** The strand that matters most: the word it became. */ own?: number; layers: readonly { /** What is left for every other word. */ rest: number; strands: readonly { off: number; half: number; share: number }[] }[] }
export interface Run { seconds?: number; swerve?: number; pour?: boolean; shift?: readonly [number, number]; /** They leave in the order in which a call from here (px of the canvas) reaches them, which is heard `far` px off, and all bow to the same side on their way, by this share of it. */ call?: { x: number; y: number; far: number; bow: number }; /** Until they leave they are carried on: out of a point, by so much for each px under it, by the end of the run. */ flow?: { x: number; y: number; much: number } }
export interface Model { /** How many layers, and how many units of each kind there are in one: dots, squares, diamonds. */ layers: number; units: readonly [number, number, number]; seed?: number }
export interface Glass { x: number; y: number; r: number; strength: number; clear?: boolean }
/** A unit that is looked at by itself. Kinds: 0 a dot, 1 a square, 2 a diamond, 3 a bar, 4 and 5 the lower and the upper half of a diamond. */
export interface Mark { x: number; y: number; size: number; kind: 0 | 1 | 2 | 3 | 4 | 5; depth: number; second?: boolean; light?: number; pale?: number; /** Where in the stream it came from, and how strong the trail from there is. */ stem?: readonly [x: number, y: number, light: number] }

/** A pane of glass over the picture, in px of the canvas: how round it is, how much of it is there, and how near somebody is to using it. */
export interface Slab { x: number; y: number; w: number; h: number; round: number; much: number; near: number; /** How far off its edge still sees. */ reach: number }
interface Kept { course: Course; row: number; from: Float32Array | null; now: Float32Array; run: number; bed: number; bed0: number; going: boolean; len: number; count: number }
interface Pane { texture: WebGLTexture; frame: WebGLFramebuffer; w: number; h: number }

const WIDE = HEAD + SAMPLES, ROWS = 1024, STRIDE = 32, LEVELS = 5;

const compile = (gl: WebGL2RenderingContext, sources: readonly [string, string], captured?: string[]): WebGLProgram => {
  const program = gl.createProgram();
  for (const [n, type] of [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].entries()) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, sources[n]);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    gl.attachShader(program, shader);
  }
  if (captured) gl.transformFeedbackVaryings(program, captured, gl.INTERLEAVED_ATTRIBS);
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? "program");
  return program;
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

const smooth = (v: number) => { const x = Math.max(0, Math.min(1, v)); return x * x * (3 - 2 * x); };
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
export function lengthOf(at: Float32Array): number {
  let sum = 0;
  for (let i = 1; i < SAMPLES; i += 1) sum += Math.hypot(at[4 * i] - at[4 * i - 4], at[4 * i + 1] - at[4 * i - 3]);
  return sum;
}

type Name = "places" | "lights" | "threads" | "beds" | "marks" | "down" | "up" | "seen" | "slabs";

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
  marks: readonly Mark[] = [];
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
  /** The buffer the lights set out from, and the one they are in now. */
  private from = 0;
  private now = 1;
  private table = new Float32Array(WIDE * 4 * 16);
  private high = 0;
  private kept = new Map<string, Kept>();
  private free: number[] = [];
  private rows = 0;
  private course: Uint16Array = new Uint16Array(0);
  private order: Uint32Array = new Uint32Array(0);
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
  private rings: { x: number; y: number; much: number; age: number }[] = [];
  private dark = true;
  private pal: { stops: Float32Array; gray: [number, number, number] } = { stops: new Float32Array(6 * STOPS), gray: [0, 0, 0] };
  private size = { w: 1, h: 1, dpr: 1 };
  private fresh = true;
  private pour = false;
  private shift: readonly [number, number] = [0, 0];
  private call: Run["call"];
  private flow: Run["flow"];
  /** Where the light is whole, in px of the canvas, and how far past each side of that it has gone out: left, top, right, bottom. */
  room: readonly [number, number, number, number] | null = null;
  edge: readonly [number, number, number, number] = [0, 0, 0, 0];

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.gl = hardware(canvas, "high-performance");
    this.paint();
    this.able = this.gl !== null && this.start();
  }

  private start(): boolean {
    const gl = this.gl!;
    this.spots.clear();
    this.sharp = null; this.glows = [];
    try {
      this.programs = { places: compile(gl, [PLACES, NONE], ["place", "tone1"]), lights: compile(gl, [LIGHTS, LIGHT]), threads: compile(gl, [THREADS, THREAD]), beds: compile(gl, [BEDS, BED]), marks: compile(gl, [MARKS, MARK]), down: compile(gl, [WHOLE, DOWN]), up: compile(gl, [WHOLE, UP]), seen: compile(gl, [WHOLE, SEEN]), slabs: compile(gl, [SLABS, SLAB]) };
    } catch (error) { console.warn("[river] could not start", error); this.programs = null; return false; }
    const float = gl.getExtension("EXT_color_buffer_float"), half = gl.getExtension("EXT_color_buffer_half_float");
    this.format = float || half ? [gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT] : [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE];
    this.facts = gl.createBuffer();
    this.where = gl.createBuffer();
    this.states = [gl.createBuffer(), gl.createBuffer()];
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
    this.fact = new Uint8Array(4 * this.count);
    let i = 0;
    for (let layer = 0; layer < model.layers; layer += 1) {
      for (let kind = 0; kind < 3; kind += 1) for (let n = 0; n < per[kind]; n += 1, i += 1) {
        this.fact[4 * i] = layer;
        this.fact[4 * i + 1] = Math.floor(random() * 256);
        this.fact[4 * i + 3] = kind;
      }
    }
    this.order = Uint32Array.from({ length: this.count }, (_, n) => n);
    for (let n = this.count - 1; n > 0; n -= 1) { const m = Math.floor(random() * (n + 1)); [this.order[n], this.order[m]] = [this.order[m], this.order[n]]; }
    this.course = new Uint16Array(this.count).fill(NOWHERE);
    if (before.length) this.course.set(before.subarray(0, this.count));
    this.lively = this.livelier = 0;
    if (this.gl && this.programs) this.fill();
    if (this.kept.size) this.share([...this.kept.values()].filter(({ going }) => !going).map(({ course }) => course));
  }

  /** How many units a light stands for. */
  get each(): number { return this.stands; }

  /** Everything the graphics card holds for the lights, from the start: nothing is lit yet, and each light somewhere about. */
  private fill(): void {
    const gl = this.gl!;
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.facts);
    gl.bufferData(gl.ARRAY_BUFFER, this.fact, gl.DYNAMIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.where);
    gl.bufferData(gl.ARRAY_BUFFER, this.course, gl.DYNAMIC_DRAW);
    const random = mulberry(7), first = new Float32Array(this.count * 8), { w, h } = this.size;
    for (let i = 0; i < this.count; i += 1) first.set([random() * w, random() * h, 0.55, 0, this.fact[4 * i] / Math.max(1, this.model!.layers - 1), 0, 0, 0], 8 * i);
    for (const state of this.states) { gl.bindBuffer(gl.ARRAY_BUFFER, state); gl.bufferData(gl.ARRAY_BUFFER, first, gl.DYNAMIC_COPY); }
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    this.fresh = true;
  }

  resize(w: number, h: number, dpr: number): void {
    this.size = { w: Math.max(1, w), h: Math.max(1, h), dpr };
    const [x, y] = [Math.max(1, Math.round(w * dpr)), Math.max(1, Math.round(h * dpr))];
    if (this.canvas.width !== x || this.canvas.height !== y) { this.canvas.width = x; this.canvas.height = y; }
    this.fresh = true;
  }

  night(dark: boolean): void {
    if (dark === this.dark) return;
    this.dark = dark;
    this.paint();
    this.fresh = true;
  }

  private pane(w: number, h: number): Pane {
    const gl = this.gl!, texture = gl.createTexture(), frame = gl.createFramebuffer(), [inside, kind, type] = this.format!;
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
    const { count, course, order } = this;
    if (!count) return;
    const want = new Int32Array(ROWS), loose: number[] = [];
    let river = NOWHERE, asked = 0;
    for (const one of courses) {
      const { row } = this.kept.get(one.key)!;
      if (one.units) { river = row; continue; }
      want[row] = Math.round(one.lights);
      asked += want[row];
    }
    const most = count * (river === NOWHERE ? 1 : 0.6);
    if (asked > most) for (let row = 0; row < ROWS; row += 1) want[row] = Math.floor((want[row] * most) / asked);
    for (const i of order) {
      const row = course[i];
      if (row !== NOWHERE && row !== river && want[row] > 0) want[row] -= 1;
      else loose.push(i);
    }
    let n = 0;
    for (const one of courses) {
      if (one.units) continue;
      const { row } = this.kept.get(one.key)!;
      for (; want[row] > 0 && n < loose.length; n += 1, want[row] -= 1) course[loose[n]] = row;
    }
    for (; n < loose.length; n += 1) course[loose[n]] = river;
    const each = new Int32Array(this.rows);
    for (const row of course) if (row !== NOWHERE) each[row] += 1;
    for (const one of this.kept.values()) if (!one.going) one.count = each[one.row];
    const { gl } = this;
    if (gl && this.programs) { gl.bindBuffer(gl.ARRAY_BUFFER, this.where); gl.bufferSubData(gl.ARRAY_BUFFER, 0, course); gl.bindBuffer(gl.ARRAY_BUFFER, null); }
  }

  /** Change the picture: the lights go from where they are to these courses, in `seconds`; or they run in along them from their beginnings (`pour`). `shift`: how far what they were in has moved. */
  run(courses: readonly Course[], { seconds = 1.1, swerve = 1, pour = false, shift = [0, 0], call, flow }: Run = {}): void {
    if (courses.length > ROWS) courses = courses.slice(0, ROWS);
    // Where the lights are now is where they set out from.
    [this.from, this.now] = [this.now, this.from];
    for (const [key, one] of this.kept) if (one.going) { this.free.push(one.row); this.kept.delete(key); }
    const wanted = new Set(courses.map(({ key }) => key));
    for (const [key, one] of this.kept) if (!wanted.has(key)) { one.going = true; one.bed0 = one.bed; one.from = null; }
    for (const course of courses) {
      const old = this.kept.get(course.key);
      if (old) Object.assign(old, { course, from: old.now.slice(), going: false, bed0: old.bed, len: lengthOf(course.at) });
      else this.kept.set(course.key, { course, row: this.free.pop() ?? this.rows++, from: null, now: course.at.slice(), run: 0, bed: 0, bed0: 0, going: false, len: lengthOf(course.at), count: 0 });
    }
    const braid = courses.find((course) => course.braid)?.braid;
    if (braid) this.weave(braid);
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

  /** The same courses, somewhere a little different: what they belong to has moved. */
  move(courses: readonly Course[]): void {
    for (const course of courses) { const old = this.kept.get(course.key); if (old && !old.going) { old.course = course; old.len = lengthOf(course.at); } }
  }

  /** The layer a light belongs to, and how long the river has run: with them can be told where a light is going to be (given.ts). */
  layerOf(light: number): number { return this.fact[4 * light]; }
  get clock(): number { return this.time; }
  /** Another picture was made of the same lights: they are where it had them, and set out from there. For each: x, y, size, light, color, how gray, how far off, 0. */
  put(places: Float32Array): void {
    const { gl } = this;
    if (gl && this.programs) { gl.bindBuffer(gl.ARRAY_BUFFER, this.states[this.now]); gl.bufferSubData(gl.ARRAY_BUFFER, 0, places); gl.bindBuffer(gl.ARRAY_BUFFER, null); }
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
      const { course: c } = one, o = 4 * WIDE * one.row, second = c.second ? 2 : 0;
      if (!one.going) {
        if (one.from && this.u < 1) for (let i = 0; i < 4 * SAMPLES; i += 1) one.now[i] = one.from[i] + (c.at[i] - one.from[i]) * mix;
        else one.now.set(c.at);
      }
      one.bed = one.bed0 + ((one.going ? 0 : c.bed ?? 0) - one.bed0) * (this.u < 1 ? smooth(one.going ? this.u * 2.2 : (this.u - 0.25) * 1.6) : 1);
      table.set([one.len, c.units ? c.speed ?? 1 : one.run, c.units ? 1 : c.braid ? 2 : 0, c.loose ?? (c.units ? 1 : 0), (c.from ?? 0) + second, (c.to ?? 1) + second, c.light ?? 1, c.grain ?? 1, c.pale ?? 0, c.sway ?? 0, c.world ? 1 : 0, Math.max(0.0001, c.fade ?? 0.03), one.bed, one.count, c.gather ?? 0, c.tail ?? 0], o);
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

  /** Work out where every light is now, and write it down. */
  private step(): void {
    const gl = this.gl!, program = this.use("places");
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
    gl.uniform4f(this.at(program, "call"), this.call?.x ?? 0, this.call?.y ?? 0, this.call?.far ?? 0, this.call?.bow ?? 0);
    gl.uniform3f(this.at(program, "flow"), this.flow?.x ?? 0, this.flow?.y ?? 0, this.flow?.much ?? 0);
    const rings = new Float32Array(4 * RINGS);
    this.rings.forEach(({ x, y, much, age }, i) => rings.set([x, y, 20 + 620 * age, much * Math.min(1, age * 14) * Math.exp(-age * 1.9) * Math.min(1, (1.9 - age) * 2)], 4 * i));
    gl.uniform4fv(this.at(program, "rings"), rings);
    gl.uniformMatrix3fv(this.at(program, "view"), false, this.view);
    gl.uniform1f(this.at(program, "zoom"), this.zoom);
    gl.bindVertexArray(this.vaos[this.from]);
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
    for (const one of this.kept.values()) if (!one.course.units) one.run = (one.run + (dt * this.pace * (one.course.speed ?? 26)) / Math.max(1, one.len)) % 1000;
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
      this.toned(beds);
      gl.bindVertexArray(this.bare);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * (3 * (SAMPLES - 1) + 1), this.rows);
      const beats = new Float32Array(BEATS).fill(-9);
      beats.set(this.beats);
      if (!this.dark) {
        const threads = this.use("threads");
        gl.uniform2f(this.at(threads, "res"), w, h);
        gl.uniform2f(this.at(threads, "lean"), ...this.lean);
        for (const [name, value] of [["dpr", dpr], ["alpha", this.alpha], ["beatBy", 1.3], ["dim", this.dim]] as const) gl.uniform1f(this.at(threads, name), value);
        gl.uniform1fv(this.at(threads, "beats"), beats);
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
      gl.uniform1f(this.at(lights, "blur"), this.blur);
      gl.uniform1f(this.at(lights, "dim"), this.dim);
      gl.uniform1f(this.at(lights, "paper"), this.dark ? 0 : 1);
      gl.uniform1fv(this.at(lights, "beats"), beats);
      this.toned(lights); this.lens(lights);
      gl.bindVertexArray(this.vaos[this.now]);
      for (let part = 0; part < (this.glass.strength > 0 && this.glass.r > 1 ? 4 : 1); part += 1) { gl.uniform1i(this.at(lights, "part"), part); gl.drawArrays(gl.POINTS, 0, this.count); }
    }
    if (this.marks.length) {
      const all = new Float32Array(12 * this.marks.length), marks = this.use("marks");
      this.marks.forEach(({ x, y, size, kind, depth, second, light = 1, pale = 0, stem }, i) => all.set([x, y, size, 0, kind, Math.max(0, Math.min(1, depth)) + (second ? 2 : 0), light, pale, stem?.[0] ?? x, stem?.[1] ?? y, stem?.[2] ?? 0, 0], 12 * i));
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
      for (const part of [0, 1]) { gl.uniform1i(this.at(marks, "part"), part); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, this.marks.length); }
    }
    gl.bindVertexArray(this.bare);
    gl.disable(gl.BLEND);
    // The glow: down in size step by step, and back up.
    const down = this.use("down");
    gl.uniform1i(this.at(down, "from"), 0);
    let last = sharp!;
    for (const pane of glows) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, pane.frame);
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
    if (!this.dark && this.marks.length) {
      const marks = this.use("marks");
      gl.blendFunc(gl.ONE, gl.ONE);
      gl.bindFramebuffer(gl.FRAMEBUFFER, sharp!.frame);
      gl.viewport(0, 0, sharp!.w, sharp!.h);
      gl.bindVertexArray(this.singles);
      gl.uniform1f(this.at(marks, "solid"), 12);
      gl.uniform1i(this.at(marks, "part"), 1);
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
    gl.uniform1f(this.at(seen, "haze"), 0.125);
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
        gl.uniform1f(this.at(slab, "reach"), one.reach);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
      gl.disable(gl.BLEND);
    }
    gl.bindVertexArray(null);
  }

  dispose(): void {
    const { gl } = this;
    if (!gl || gl.isContextLost()) return;
    for (const buffer of [...this.states, this.facts, this.where, this.single]) gl.deleteBuffer(buffer);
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
