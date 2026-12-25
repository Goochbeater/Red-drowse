// A brush: strokes of ink and colour on a canvas of their own, each a ribbon with a thick and a thin to it, laid from its
// foot to its tip. The bristles run with it, a dry one lets the paper through, and a wet one dries darker at its edges. When
// the picture changes, a stroke that is in both moves over to its new place, and the others are lifted off or laid.

export interface Stroke {
  /** What it stands for, by which it is known again in the next picture. */
  key: string;
  /** Its middle line, and half its width at each point, px. */
  line: readonly (readonly [x: number, y: number, half: number])[];
  tone: string;
  /** 1 for a full wash, 0 for a brush nearly out of ink. */
  wet: number;
  /** When it is laid, and how long that takes, s. */
  at?: number;
  takes?: number;
  /** How far its tip moves in the air, px. */
  sways?: number;
  much?: number;
}

const POINTS = 26, NUMBERS = 18;
/** How long a stroke takes to move over, and to be lifted off, s. */
const MOVES = 0.62, SWIFT = 0.26, LIFTS = 0.3;

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPoint;    // x, y, and the way across
layout(location = 1) in vec4 aBody;     // half its width there, how far along (0 to 1), which side, how long it is
layout(location = 2) in vec4 aTone;     // its colour, and how much of it
layout(location = 3) in vec4 aBrush;    // how wet, a number of its own, when it is laid, how long that takes
layout(location = 4) in vec2 aAir;      // how far its tip moves, when it is lifted off (or under 0)
uniform vec2 uSize;
uniform float uTime;
uniform float uSharp;
uniform float uCalm;
out float vAcross;
out float vHalf;
out vec2 vRun;
out vec4 vTone;
out vec2 vBrush;
out float vLaid;
void main() {
  float laid = clamp((uTime - aBrush.z) / aBrush.w, 0.0, 1.0);
  laid = 1.0 - (1.0 - laid) * (1.0 - laid);
  float gone = aAir.y < 0.0 ? 0.0 : clamp((uTime - aAir.y) / ${LIFTS.toFixed(2)}, 0.0, 1.0);
  // (Lifted off, a stroke shrinks back along itself as it pales.)
  vLaid = laid * (1.0 - 0.35 * gone);
  float half_ = aBody.x + 0.75 / uSharp, bend = aBody.y * aBody.y * aAir.x * uCalm;
  vec2 p = aPoint.xy + vec2(sin(uTime * 0.83 + aBrush.y * 6.0) + 0.5 * sin(uTime * 1.37 + aBrush.y * 11.0), 0.6 * sin(uTime * 0.71 + aBrush.y * 9.0 + 1.0)) * bend;
  vAcross = aBody.z * half_;
  vHalf = aBody.x;
  vRun = vec2(aBody.y, aBody.y * aBody.w);
  vTone = vec4(aTone.rgb, aTone.a * (1.0 - gone));
  vBrush = aBrush.xy;
  p += aPoint.zw * vAcross;
  gl_Position = vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0);
}`;
const FRAGMENT = `#version 300 es
precision highp float;
in float vAcross;
in float vHalf;
in vec2 vRun;
in vec4 vTone;
in vec2 vBrush;
in float vLaid;
uniform float uSharp;
out vec4 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
void main() {
  float seed = vBrush.y * 57.0, across = vAcross / max(vHalf, 0.6), rough = noise(vec2(vRun.y * 0.16, seed)) - 0.5;
  float ink = clamp((vHalf * (1.0 + rough * 0.12) - abs(vAcross)) * uSharp + 0.5, 0.0, 1.0) * smoothstep(0.0, 0.5, vHalf);
  // Its tip, as the brush comes along: each bristle a little ahead or behind.
  float bristle = noise(vec2(vAcross * 1.15 + seed, vRun.y * 0.018 + seed)), tip = vLaid * 1.12 - 0.06 + (bristle - 0.5) * 0.07;
  ink *= smoothstep(0.0, 0.03, tip - vRun.x);
  // Where it runs dry the paper shows in streaks: less at the foot, where it was pressed, and more toward the tip.
  float streak = bristle * 0.68 + noise(vec2(vAcross * 2.3 + seed * 2.0, vRun.y * 0.05)) * 0.32, dry = (1.0 - vBrush.x) * (0.30 + 0.50 * vRun.x) * smoothstep(1.0, 4.0, vHalf);
  float body = mix(1.0, smoothstep(dry - 0.10, dry + 0.16, streak), step(0.01, dry));
  float pool = smoothstep(0.55, 1.0, abs(across)) * vBrush.x * smoothstep(1.5, 5.0, vHalf), cloud = noise(vec2(vRun.y * 0.035 + seed, across * 0.9 + seed));
  float much = body * (0.80 + 0.20 * pool + 0.16 * (cloud - 0.5));
  vec3 tone = vTone.rgb * (1.0 - 0.16 * pool);
  float a = clamp(ink * much, 0.0, 1.0) * vTone.a;
  color = vec4(tone * a, a);
}`;

type Tone = [red: number, green: number, blue: number];
/** (`from`, `dye`: where it was and what colour, when the picture last changed.) */
interface Laid { stroke: Stroke; seed: number; line: Float32Array; from: Float32Array | null; dye: Tone | null; since: number; moves: number; at: number; takes: number; lifted: number }

/** A line through some points, at even steps along it: x, y and half its width for each. */
function sampled(points: Stroke["line"]) {
  const fine: number[][] = [], at = (i: number) => points[Math.max(0, Math.min(points.length - 1, i))];
  for (let i = 0; i < points.length - 1; i += 1) for (let k = 0; k < 14; k += 1) {
    const f = k / 14, [a, b, c, d] = [at(i - 1), at(i), at(i + 1), at(i + 2)];
    fine.push([0, 1, 2].map((n) => 0.5 * (2 * b[n] + (c[n] - a[n]) * f + (2 * a[n] - 5 * b[n] + 4 * c[n] - d[n]) * f * f + (3 * b[n] - a[n] - 3 * c[n] + d[n]) * f ** 3)));
  }
  fine.push([...points.at(-1)!]);
  const run = [0];
  for (let i = 1; i < fine.length; i += 1) run.push(run[i - 1] + Math.hypot(fine[i][0] - fine[i - 1][0], fine[i][1] - fine[i - 1][1]));
  const out = new Float32Array(POINTS * 3), total = run.at(-1)!;
  for (let k = 0, i = 0; k < POINTS; k += 1) {
    const want = (total * k) / (POINTS - 1);
    while (i < fine.length - 2 && run[i + 1] < want) i += 1;
    const f = Math.min(1, (want - run[i]) / Math.max(1e-6, run[i + 1] - run[i]));
    for (let n = 0; n < 3; n += 1) out[k * 3 + n] = Math.max(n === 2 ? 0 : -1e9, fine[i][n] + (fine[i + 1][n] - fine[i][n]) * f);
  }
  return out;
}

export class Brush {
  private gl: WebGL2RenderingContext;
  private made: WebGLProgram;
  private at: Record<string, WebGLUniformLocation | null>;
  private shape: WebGLVertexArrayObject;
  private points: WebGLBuffer;
  private count = 0;
  private strokes: Laid[] = [];
  private numbers = new Float32Array(0);
  private time = 0;
  private last = 0;
  private running = 0;
  private stirred = true;
  private size: [number, number] = [0, 0];
  private sharp = 1;
  private set = 0;

  constructor(private canvas: HTMLCanvasElement, private calm: boolean) {
    const gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    const made = (this.made = gl.createProgram());
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const shader = gl.createShader(kind)!; gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(made, shader); }
    gl.linkProgram(made);
    if (!gl.getProgramParameter(made, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getAttachedShaders(made)!.map((shader) => gl.getShaderInfoLog(shader)).join("\n"));
    this.at = Object.fromEntries(["uSize", "uTime", "uSharp", "uCalm"].map((name) => [name, gl.getUniformLocation(made, name)]));
    this.shape = gl.createVertexArray();
    this.points = gl.createBuffer();
    gl.bindVertexArray(this.shape);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    for (const [at, size, offset] of [[0, 4, 0], [1, 4, 4], [2, 4, 8], [3, 4, 12], [4, 2, 16]]) { gl.enableVertexAttribArray(at); gl.vertexAttribPointer(at, size, gl.FLOAT, false, NUMBERS * 4, offset * 4); }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  resize(width: number, height: number) {
    this.sharp = Math.min(devicePixelRatio || 1, 2.5);
    this.size = [width, height];
    this.canvas.width = Math.round(width * this.sharp);
    this.canvas.height = Math.round(height * this.sharp);
    this.run();
  }

  /** Paint a picture, over whatever is there. `swift`: it is one of many, going by under a hand. `fits`: it is the same one, and only the
   * paper has another size: each stroke is at once where it belongs on that, painted as far as it was. */
  paint(strokes: readonly Stroke[], now = false, swift = false, fits = false) {
    const had = new Map(this.strokes.filter(({ lifted }) => lifted < 0).map((one) => [one.stroke.key, one])), soon = this.strokes.length && !now ? 0.12 : 0;
    this.set += 1;
    const next = strokes.map((stroke, i): Laid => {
      const line = sampled(stroke.line), old = had.get(stroke.key);
      if (old && !now) { had.delete(stroke.key); if (fits) return { ...old, stroke, line }; return { ...old, stroke, line, from: this.where(old), dye: this.dyed(old), since: this.time, moves: swift ? SWIFT : MOVES }; }
      return { stroke, seed: ((i * 0.618034 + this.set * 0.37) % 1) + 0.01, line, from: null, dye: null, since: 0, moves: MOVES, at: now ? -99 : this.time + (swift ? 0 : soon + (stroke.at ?? 0)), takes: swift ? 0.16 : stroke.takes ?? 0.5, lifted: -1 };
    });
    const leaving = now ? [] : this.strokes.filter((one) => one.lifted >= 0 || had.get(one.stroke.key) === one).map((one) => (one.lifted < 0 ? { ...one, lifted: this.time } : one));
    this.strokes = [...leaving, ...next];
    this.stirred = true;
    this.run();
  }
  private where({ line, from, since, moves }: Laid) {
    if (!from) return line;
    const t = Math.min(1, (this.time - since) / moves), e = moves === SWIFT ? 1 - (1 - t) ** 3 : t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2;
    return line.map((v, i) => from[i] + (v - from[i]) * e);
  }

  private dyed({ stroke, dye, since, moves }: Laid): Tone {
    const to = [1, 3, 5].map((from) => parseInt(stroke.tone.slice(from, from + 2), 16) / 255) as Tone, t = Math.min(1, (this.time - since) / moves);
    return dye ? (to.map((v, i) => dye[i] + (v - dye[i]) * t) as Tone) : to;
  }

  private build() {
    const { gl } = this;
    this.strokes = this.strokes.filter(({ lifted }) => lifted < 0 || this.time - lifted < LIFTS);
    this.count = this.strokes.length * (POINTS * 2 + 2);
    if (this.numbers.length < this.count * NUMBERS) this.numbers = new Float32Array(this.count * NUMBERS * 2);
    const { numbers } = this;
    let o = 0, moving = false;
    for (const one of this.strokes) {
      const { stroke, seed, at, takes, lifted } = one, line = this.where(one), [r, g, b] = this.dyed(one);
      if (one.from) { if (this.time - one.since >= MOVES) one.from = one.dye = null; else moving = true; }
      if (lifted >= 0) moving = true;
      let long = 0;
      for (let k = 1; k < POINTS; k += 1) long += Math.hypot(line[k * 3] - line[k * 3 - 3], line[k * 3 + 1] - line[k * 3 - 2]);
      const put = (k: number, side: number) => {
        const a = Math.max(0, k - 1) * 3, c = Math.min(POINTS - 1, k + 1) * 3, dx = line[c] - line[a], dy = line[c + 1] - line[a + 1], d = Math.hypot(dx, dy) || 1;
        numbers.set([line[k * 3], line[k * 3 + 1], -dy / d, dx / d, line[k * 3 + 2], k / (POINTS - 1), side, long, r, g, b, stroke.much ?? 1, stroke.wet, seed, at, takes, stroke.sways ?? 0, lifted], o);
        o += NUMBERS;
      };
      // (One strip for them all, each joined to the next by points that are the same twice.)
      put(0, -1);
      for (let k = 0; k < POINTS; k += 1) { put(k, -1); put(k, 1); }
      put(POINTS - 1, 1);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, this.points);
    gl.bufferData(gl.ARRAY_BUFFER, numbers.subarray(0, o), gl.DYNAMIC_DRAW);
    this.stirred = moving;
  }

  private run() { if (!this.running) { this.last = performance.now(); this.running = requestAnimationFrame((now) => this.frame(now)); } }
  private frame(now: number) {
    this.running = 0;
    const { gl, size: [width, height] } = this;
    if (!width || gl.isContextLost()) return;
    this.time += Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    if (this.stirred) this.build();
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.useProgram(this.made);
    gl.uniform2f(this.at.uSize, width, height);
    gl.uniform1f(this.at.uTime, this.time);
    gl.uniform1f(this.at.uSharp, this.sharp);
    gl.uniform1f(this.at.uCalm, this.calm ? 0 : 1);
    gl.bindVertexArray(this.shape);
    if (this.count) gl.drawArrays(gl.TRIANGLE_STRIP, 0, this.count);
    // (Still once everything is laid, if nothing sways.)
    if (this.strokes.length && (!this.calm || this.stirred || this.strokes.some(({ at, takes }) => this.time < at + takes))) this.running = requestAnimationFrame((next) => this.frame(next));
  }
  destroy() { cancelAnimationFrame(this.running); this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}
