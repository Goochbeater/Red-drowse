// Text that is changing. A page's words are plain text; while one of them turns into another, sets, or goes, it is drawn
// here instead, on a sheet over the page, and the page's own word is hidden until it is done. Its letters are drawn as the
// page draws them (field.ts), and what has come loose of them as grains, each from a place in one word's ink to a place in
// the next one's.
import { FIELDS, GRAIN, GRAINS, INK, PLACE, RUNS, SPECK, STOPS } from "./shaders";
import { drawn, sown, type Face, type Run } from "./field";
import { hardware } from "../river/context";

export type Kind = "turn" | "set" | "go" | "move";
const KINDS: Record<Kind, number> = { turn: 0, set: 1, go: 2, move: 3 };
export interface Box { x: number; y: number; w: number; h: number }
/** A run of text as it is set somewhere. */
export interface Set_ { text: string; face: Face; box: Box; color: Color }
export interface Word {
  kind: Kind;
  /** What it says before and after, and what that is set in. */
  from?: Set_;
  to?: Set_;
  /** When it begins, in seconds of the sheet's own clock, and how long it takes. */
  start: number;
  takes: number;
  /** Its place on the ramp while it is liquid, from and to, and how much of that it takes on. */
  heat?: readonly [number, number, number];
  /** It is the name of something made for the model: its light is gold. */
  gold?: boolean;
  /** What it moves with: read anew every frame. */
  with?: Carrier;
  done?: () => void;
}
export type Color = readonly [number, number, number, number];
/** Something on the page that carries words along: how far it has moved, and between which heights they may be seen. */
export interface Carrier { x: number; y: number; top: number; bottom: number; over: number; under: number }

interface Slot { x: number; y: number; run: Run; row: number }
const SIDE = 2048, STRIDE = 4 * FIELDS;

const compile = (gl: WebGL2RenderingContext, sources: readonly [string, string]): WebGLProgram => {
  const program = gl.createProgram();
  for (const [n, type] of [gl.VERTEX_SHADER, gl.FRAGMENT_SHADER].entries()) {
    const shader = gl.createShader(type)!;
    gl.shaderSource(shader, sources[n]);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(shader) ?? "shader");
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  if (!gl.getProgramParameter(program, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(program) ?? "program");
  return program;
};

export class Ink {
  readonly able: boolean;
  /** The sheet's clock, in seconds. */
  time = 0;
  words: Word[] = [];
  private gl: WebGL2RenderingContext | null;
  private program: WebGLProgram | null = null;
  private grain: WebGLProgram | null = null;
  private seeds: WebGLTexture | null = null;
  private row = 0;
  dark = true;
  private at = new Map<WebGLProgram, Map<string, WebGLUniformLocation | null>>();
  private vao: WebGLVertexArrayObject | null = null;
  private buffer: WebGLBuffer | null = null;
  private atlas: WebGLTexture | null = null;
  private slots = new Map<string, Slot>();
  private shelf = { x: 0, y: 0, h: 0 };
  private table = new Float32Array(STRIDE * 64);
  private size = { w: 1, h: 1, dpr: 1 };
  private ramp = new Float32Array(6 * STOPS);
  private clean = true;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.gl = hardware(canvas, "low-power");
    this.able = this.gl !== null && this.start();
    canvas.addEventListener("webglcontextlost", (event) => { event.preventDefault(); this.program = null; this.finish(); });
    canvas.addEventListener("webglcontextrestored", () => { this.start(); });
  }

  private start(): boolean {
    const gl = this.gl!;
    try { this.program = compile(gl, [PLACE, INK]); this.grain = compile(gl, [GRAIN, SPECK]); } catch (error) { console.warn("[ink] could not start", error); return false; }
    this.at.clear();
    this.slots.clear();
    this.shelf = { x: 0, y: 0, h: 0 };
    this.row = 0;
    this.buffer = gl.createBuffer();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    for (let i = 0; i < FIELDS; i += 1) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, 4, gl.FLOAT, false, 4 * STRIDE, 16 * i); gl.vertexAttribDivisor(i, 1); }
    gl.bindVertexArray(null);
    this.atlas = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.R8, SIDE, SIDE);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    this.seeds = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.seeds);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RG16F, GRAINS, RUNS);
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return true;
  }

  resize(w: number, h: number, dpr: number): void {
    this.size = { w: Math.max(1, w), h: Math.max(1, h), dpr };
    if (!this.resting) this.unfold();
  }
  /** While nothing is written the canvas is a single px: as large as the window it takes 20 MB and more, which a model on a tablet needs. */
  private resting = true;
  rest(): void {
    if (this.busy) return;
    this.resting = true;
    this.canvas.width = this.canvas.height = 1;
  }
  private unfold(): void {
    const { w, h, dpr } = this.size, x = Math.round(w * dpr), y = Math.round(h * dpr);
    this.resting = false;
    if (this.canvas.width !== x || this.canvas.height !== y) { this.canvas.width = x; this.canvas.height = y; this.clean = false; }
  }
  /** The colors of both ramps, STOPS of each, 0 to 1. */
  colors(ramp: readonly (readonly [number, number, number])[]): void { ramp.forEach((color, i) => this.ramp.set(color, 3 * i)); }

  /** A run of text on the atlas, put there if it isn't yet. */
  private slot({ text, face, box, color }: Set_): Slot | null {
    const { dpr } = this.size, shift = Math.round((box.x * dpr - Math.floor(box.x * dpr)) * 4) / 4, light = Math.round((0.3 * color[0] + 0.59 * color[1] + 0.11 * color[2]) * 4) / 4, key = `${face.font}|${face.spacing}|${shift}|${light}|${text}`;
    const old = this.slots.get(key);
    if (old) return old;
    const run = drawn(text, face, dpr, shift, light), gl = this.gl!, gap = 2;
    if (run.w + gap > SIDE || run.h + gap > SIDE) return null;
    if (this.shelf.x + run.w + gap > SIDE) this.shelf = { x: 0, y: this.shelf.y + this.shelf.h + gap, h: 0 };
    if (this.shelf.y + run.h > SIDE || this.row >= RUNS) { // Full: begin again. What is still on its way is drawn anew as it is asked for.
      this.slots.clear();
      this.shelf = { x: 0, y: 0, h: 0 };
      this.row = 0;
    }
    const slot = { x: this.shelf.x, y: this.shelf.y, run, row: this.row++ };
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, slot.x, slot.y, run.w, run.h, gl.RED, gl.UNSIGNED_BYTE, run.cover);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.bindTexture(gl.TEXTURE_2D, this.seeds);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, slot.row, GRAINS, 1, gl.RG, gl.FLOAT, sown(run));
    gl.bindTexture(gl.TEXTURE_2D, this.atlas);
    this.shelf.x += run.w + gap;
    this.shelf.h = Math.max(this.shelf.h, run.h);
    this.slots.set(key, slot);
    return slot;
  }

  add(word: Word): void { this.words.push(word); }
  /** Everything is where it is going, now. */
  finish(): void { const all = this.words; this.words = []; for (const { done } of all) done?.(); }

  get busy(): boolean { return this.words.length > 0; }

  private spot(program: WebGLProgram, name: string): WebGLUniformLocation | null {
    let own = this.at.get(program);
    if (!own) this.at.set(program, (own = new Map()));
    if (!own.has(name)) own.set(name, this.gl!.getUniformLocation(program, name));
    return own.get(name) ?? null;
  }

  draw(): void {
    const { gl, program } = this, { w, h, dpr } = this.size, over: Word[] = [];
    if (this.words.length) this.words = this.words.filter((word) => { if (this.time < word.start + word.takes) return true; over.push(word); return false; });
    if (this.words.length && this.resting) this.unfold();
    if (gl && program && !gl.isContextLost() && (this.words.length || !this.clean)) {
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      this.clean = this.words.length === 0;
      if (this.words.length) {
        if (this.table.length < STRIDE * this.words.length) this.table = new Float32Array(STRIDE * this.words.length * 2);
        let n = 0;
        // (Words are drawn as they come up, a few ms of them a frame, so a whole page can go at once.)
        const until = performance.now() + 5;
        for (const word of this.words) {
          const { from, to, kind, heat = [0, 1, 0.9], with: carrier } = word, late = performance.now() > until;
          if (late && this.time < word.start) { this.still(n, word); n += 1; continue; }
          const a = from ? this.slot(from) : null, b = to ? this.slot(to) : null;
          this.tell(n, word, a, b, heat, carrier, kind);
          n += 1;
        }
        gl.bindVertexArray(this.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
        gl.bufferData(gl.ARRAY_BUFFER, this.table.subarray(0, STRIDE * n), gl.DYNAMIC_DRAW);
        const both = (own: WebGLProgram) => {
          gl.useProgram(own);
          gl.uniform2f(this.spot(own, "res"), w, h);
          gl.uniform1f(this.spot(own, "now"), this.time);
          gl.uniform1f(this.spot(own, "dpr"), dpr);
          gl.uniform3fv(this.spot(own, "ramp"), this.ramp);
        };
        both(program);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, this.atlas);
        gl.uniform1i(this.spot(program, "atlas"), 0);
        gl.uniform2f(this.spot(program, "wide"), SIDE, SIDE);
        gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, n);
        both(this.grain!);
        gl.bindTexture(gl.TEXTURE_2D, this.seeds);
        gl.uniform1i(this.spot(this.grain!, "seeds"), 0);
        gl.uniform1f(this.spot(this.grain!, "dark"), this.dark ? 1 : 0);
        gl.uniform1f(this.spot(this.grain!, "most"), GRAINS);
        let many = 0;
        for (let i = 0; i < n; i += 1) many = Math.max(many, this.table[STRIDE * i + 38]);
        if (many) gl.drawArraysInstanced(gl.POINTS, 0, many, n);
        gl.bindVertexArray(null);
      }
    }
    for (const { done } of over) done?.();
  }

  private still(n: number, word: Word): void { this.table.fill(0, STRIDE * n, STRIDE * (n + 1)); this.table[STRIDE * n + 16] = word.start + 2e3; }

  private tell(n: number, word: Word, a: Slot | null, b: Slot | null, heat: readonly [number, number, number], carrier: Carrier | undefined, kind: Kind): void {
    const { table } = this, o = STRIDE * n, { from, to } = word, dx = carrier?.x ?? 0, dy = carrier?.y ?? 0, first = from ?? to!, second = to ?? from!;
    // A box is the letters' own: from the baseline up and down as far as the face goes.
    const { dpr } = this.size, put = (at: number, { box }: { box: Box }) => { table[at] = Math.floor(box.x * dpr) / dpr + dx; table[at + 1] = box.y + dy; table[at + 2] = box.w; table[at + 3] = box.h; };
    const slot = (at: number, own: Slot | null) => { if (!own) { table.fill(0, at, at + 4); return; } table[at] = own.x + own.run.room * own.run.scale; table[at + 1] = own.y + own.run.room * own.run.scale; table[at + 2] = own.run.scale; table[at + 3] = own.run.room; };
    put(o, first); put(o + 4, second);
    slot(o + 8, a); slot(o + 12, b);
    table[o + 16] = word.start; table[o + 17] = word.takes; table[o + 18] = KINDS[kind]; table[o + 19] = ((first.box.x * 0.37 + first.box.y * 0.71) % 61) + 3;
    table.set(first.color, o + 20); table.set(second.color, o + 24);
    const second_ = word.gold ? 2 : 0;
    table[o + 28] = heat[0] + second_; table[o + 29] = heat[1] + second_; table[o + 30] = heat[2]; table[o + 31] = second.face.size;
    table[o + 32] = carrier?.top ?? -1e5; table[o + 33] = carrier?.bottom ?? 1e5; table[o + 34] = Math.max(0.01, carrier?.over ?? 0.01); table[o + 35] = Math.max(0.01, carrier?.under ?? 0.01);
    // As many grains as there is ink in it, about one to a px.
    const em = second.face.size, wide = Math.max(from?.box.w ?? 0, to?.box.w ?? 0);
    table[o + 36] = a?.row ?? 0; table[o + 37] = b?.row ?? 0; table[o + 38] = kind === "move" ? 0 : Math.round(Math.min(GRAINS, Math.max(24, (wide * em * 0.2) / Math.max(1, em / 21) ** 1.5))); table[o + 39] = 0;
  }

  dispose(): void {
    this.finish();
    const { gl } = this;
    if (!gl || gl.isContextLost()) return;
    gl.deleteBuffer(this.buffer); gl.deleteVertexArray(this.vao); gl.deleteTexture(this.atlas);
    gl.deleteTexture(this.seeds);
    for (const program of [this.program, this.grain]) if (program) gl.deleteProgram(program);
    this.program = null;
    gl.getExtension("WEBGL_lose_context")?.loseContext();
  }
}
