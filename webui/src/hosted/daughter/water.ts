// Daughter's page lies over the site's like what is mirrored in still water, and a press on the site's name is a stone let fall into it.
// Waves go out from the name (pond.ts) and all that is on the page bends under them. Where one is steep the mirror breaks, and
// the site's own page is seen through it; round the name the water clears, a little farther with each stone, and at the last until the
// site's page is all there is. (Daughter.svelte counts the presses, the director says when.)
//
// Nothing of hers is cut for that. The site's page is laid over it and the light of the two is added up: hers is darkened where the other is
// seen, and the other where it isn't, both by the same water, so that together they always come to one whole.
import { site } from "../ui/passage";
import { Pond, SHORE } from "./pond";
import { seeded } from "./tree";

const smooth = (from: number, to: number, v: number) => { const t = Math.max(0, Math.min(1, (v - from) / (to - from))); return t * t * (3 - 2 * t); };

/** What each press does: how wide the stone is and how hard it falls (in the pond's squares, which are smaller on a small screen), how many drops it
 * throws up, and how far out from the name the water clears (a share of the window's shorter side). */
const STONES = [
  { wide: 2.1, hard: 400, drops: 0, clears: 0.035 },
  { wide: 2.3, hard: 460, drops: 1, clears: 0.1 },
  { wide: 2.6, hard: 530, drops: 3, clears: 0.165 },
  { wide: 3, hard: 610, drops: 4, clears: 0.25 },
  { wide: 3.6, hard: 760, drops: 7, clears: 0.25 },
] as const;
/** How long the water takes to clear, s; how far what is seen is bent by a slope of one in one, px, and at most; and how far the water at the
 * edge of what is clear is neither the one nor the other. */
const CLEARS = 1.9, BENDS = 44, MOST = 15, SOFT = 34;
/** How long the last waves go over the site's page, s. */
const LINGERS = 1.35;

const VERTEX = `#version 300 es
in vec2 aCorner;
void main() { gl_Position = vec4(aCorner, 0.0, 1.0); }`;
const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D uWater;        // of each square: how high it stands, and how far inside what is clear it is (px)
uniform vec2 uSize, uMoon;
uniform float uSharp, uCell, uDark, uPart, uTime, uLight;
out vec4 color;
/** How small waves tilt it, that the large ones carry: they come from all sides. */
vec2 small(vec2 p) {
  vec2 tilt = vec2(0.0);
  float turn = 0.4, k = 0.10;
  for (int i = 0; i < 7; i += 1) {
    vec2 way = vec2(cos(turn), sin(turn));
    tilt += way * cos(dot(p, way) * k - uTime * (3.0 + 26.0 * k) + turn * 7.0 + 1.7 * sin(dot(p, vec2(-way.y, way.x)) * k * 0.37 + turn));
    turn += 2.39996;
    k *= 1.17;
  }
  return tilt / 7.0;
}
/** Between the squares it goes on evenly, and so do its slope and how that bends. */
void weigh(float f, out vec4 w, out vec4 d, out vec4 e) {
  float g = 1.0 - f;
  w = vec4(g * g * g, 3.0 * f * f * f - 6.0 * f * f + 4.0, 3.0 * g * g * g - 6.0 * g * g + 4.0, f * f * f) / 6.0;
  d = vec4(-g * g, 3.0 * f * f - 4.0 * f, 4.0 * g - 3.0 * g * g, f * f) * 0.5;
  e = vec4(g, 3.0 * f - 2.0, 3.0 * g - 2.0, f);
}
void main() {
  vec2 on = vec2(gl_FragCoord.x, uSize.y * uSharp - gl_FragCoord.y) / uSharp, at = on / uCell + ${SHORE}.0 - 0.5, f = fract(at);
  ivec2 i = ivec2(floor(at)) - 1;
  vec4 wx, dx, ex, wy, dy, ey;
  weigh(f.x, wx, dx, ex);
  weigh(f.y, wy, dy, ey);
  vec2 here = vec2(0.0), slope = vec2(0.0);
  vec3 bend = vec3(0.0);
  for (int b = 0; b < 4; b += 1) for (int a = 0; a < 4; a += 1) {
    vec2 one = texelFetch(uWater, i + ivec2(a, b), 0).rg;
    here += one * wx[a] * wy[b];
    slope += one.r * vec2(dx[a] * wy[b], wx[a] * dy[b]);
    bend += one.r * vec3(ex[a] * wy[b], dx[a] * dy[b], wx[a] * ey[b]);
  }
  slope /= uCell;
  bend /= uCell * uCell;
  float steep = length(slope), stirred = length(vec2(steep, here.r * 0.6 / uCell));

  // What is seen of the site's page: all of it where the water is clear, and some on the side of a wave that is turned away.
  float inside = smoothstep(0.0, ${SOFT}.0, here.g + here.r * 1.6), away = 0.5 + 0.5 * dot(slope / max(steep, 1e-4), vec2(0.55, 0.84));
  float broken = smoothstep(0.05, 0.36, steep * (0.3 + 0.9 * away)) * 0.92;
  float through = 1.0 - (1.0 - inside) * (1.0 - broken);

  // Light that falls through a crest is gathered under it and missing beside it, a little nearer the one colour than the other.
  float alive = smoothstep(0.012, 0.09, stirred) * uLight;
  vec3 deep = vec3(142.0, 145.0, 148.0), gather = 1.0 / max(abs((1.0 + deep * bend.x) * (1.0 + deep * bend.z) - deep * deep * bend.y * bend.y), vec3(0.18)) - 1.0;
  gather = mix(gather.ggg, gather, 0.55);
  vec3 n = normalize(vec3(-slope * 1.6 + small(on) * 0.42 * alive, 1.0));
  // The sun stands beyond the upper left; the moon is where it is on her page, and isn't mirrored where that isn't.
  const vec3 SUN = normalize(vec3(-0.42, -0.62, 0.66));
  float day = pow(max(0.0, dot(n, normalize(SUN + vec3(0.0, 0.0, 1.0)))), 120.0) * alive;
  float night = pow(max(0.0, dot(n, normalize(normalize(vec3((uMoon - on) / 620.0, 1.0)) + vec3(0.0, 0.0, 1.0)))), 190.0) * alive * (uPart < 1.5 ? 1.0 - through : 0.0);

  float shade = 0.36 * (1.0 - exp(-(0.10 + 1.25 * max(0.0, -gather.g) + 0.6 * steep) * alive)) * uLight, dusk = clamp(alive * 0.12 + 0.6 * max(0.0, -gather.g) * alive + 0.3 * steep * uLight, 0.0, 0.6);
  vec3 white = clamp(max(vec3(0.0), gather) * 0.5 * alive + day * 0.9, 0.0, 0.96), pale = vec3(0.60, 0.72, 1.0) * clamp(gather, 0.0, 3.0) * 0.10 * alive + vec3(1.0, 0.95, 0.85) * night * 0.8;
  vec3 lit = mix(vec3(0.22, 0.38, 0.56) * shade * (1.0 - white) + white, vec3(0.012, 0.02, 0.05) * dusk + pale, uDark);
  float cover = mix(1.0 - (1.0 - shade) * (1.0 - white.g), max(dusk, max(pale.r, max(pale.g, pale.b))), uDark);
  // Under the site's page: what hers loses, with the light. On it: what that loses.
  if (uPart < 0.5) color = vec4(0.0, 0.0, 0.0, 1.0 - through * (1.0 - cover));
  else if (uPart < 1.5) color = vec4(lit, 1.0 - (1.0 - through) * (1.0 - cover));
  else color = vec4(lit, cover);
}`;

/** What the water looks like: light and shade, and which of the two pages is seen. */
class Surface {
  /** Over Daughter's page, and on the site's. */
  readonly under = document.createElement("canvas");
  readonly over = document.createElement("canvas");
  private gl: WebGL2RenderingContext;
  private copy: CanvasRenderingContext2D;
  private made: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private shape = "";
  constructor() {
    const gl = this.under.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, powerPreference: "high-performance" }), copy = this.over.getContext("2d");
    if (!gl || !copy) throw new Error("no WebGL 2");
    this.gl = gl;
    this.copy = copy;
    this.made = gl.createProgram();
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const one = gl.createShader(kind)!; gl.shaderSource(one, source); gl.compileShader(one); gl.attachShader(this.made, one); }
    gl.bindAttribLocation(this.made, 0, "aCorner");
    gl.linkProgram(this.made);
    if (!gl.getProgramParameter(this.made, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(this.made) ?? "the water didn't link");
    gl.useProgram(this.made);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    for (const [name, value] of [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, name, value);
    this.under.className = "daughter-water";
    this.over.className = "daughter-water";
    for (const one of [this.under, this.over]) one.setAttribute("aria-hidden", "true");
  }
  private find(name: string) { if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.made, name)); return this.at.get(name)!; }
  /** `alone`: only the light, on whatever is there. */
  draw({ cols, rows, cell }: Pond, water: Float32Array, time: number, dark: number, moon: readonly [number, number], light: number, alone: boolean) {
    const { gl, under, over, copy } = this, sharp = Math.min(devicePixelRatio, 1.5), w = Math.round(innerWidth * sharp), h = Math.round(innerHeight * sharp);
    if (!under.isConnected) document.body.append(under);
    if (under.width !== w || under.height !== h) for (const one of [under, over]) { one.width = w; one.height = h; }
    gl.viewport(0, 0, w, h);
    if (this.shape === `${cols} ${rows}`) gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, cols, rows, gl.RG, gl.FLOAT, water);
    else { this.shape = `${cols} ${rows}`; gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG32F, cols, rows, 0, gl.RG, gl.FLOAT, water); }
    gl.uniform2f(this.find("uSize"), innerWidth, h / sharp);
    gl.uniform2f(this.find("uMoon"), ...moon);
    gl.uniform1f(this.find("uSharp"), sharp);
    gl.uniform1f(this.find("uCell"), cell);
    gl.uniform1f(this.find("uDark"), dark);
    gl.uniform1f(this.find("uTime"), time);
    gl.uniform1f(this.find("uLight"), light);
    const part = (n: number) => { gl.uniform1f(this.find("uPart"), n); gl.drawArrays(gl.TRIANGLES, 0, 3); };
    if (alone) { part(2); return; }
    part(0);
    copy.globalCompositeOperation = "copy";
    copy.drawImage(under, 0, 0);
    part(1);
  }
}

/** Safari bends a page point by point and not on the graphics processor: there only so many are bent (on the screen itself) as can be in time. */
const BY_HAND = typeof navigator !== "undefined" && Boolean(navigator.vendor?.startsWith("Apple")), MANY = () => (devicePixelRatio > 2 ? 0.5e6 : 0.85e6);

/** How much farther than the window, up and down, a page may be scrolled between two frames, px. */
const SPARE = 700;

/** A small picture written out by hand, three bytes a point and its rows from the top. (From a canvas it would come only once the graphics
 * processor is done with the water: in Safari that is a frame's time.) */
class Sketch {
  private all: Uint8ClampedArray;
  readonly row: number;
  readonly points: Uint8ClampedArray;
  constructor(readonly wide: number, readonly high: number) {
    this.row = (wide * 3 + 3) & ~3;
    const all = (this.all = new Uint8ClampedArray(54 + this.row * high)), head = new DataView(all.buffer);
    this.points = all.subarray(54);
    [0x42, 0x4d].forEach((letter, at) => { all[at] = letter; });
    for (const [at, value] of [[2, all.length], [10, 54], [14, 40], [18, wide], [22, -high], [26, 1 | (24 << 16)], [34, this.row * high]]) head.setInt32(at, value, true);
  }
  url() {
    let text = "";
    for (let at = 0; at < this.all.length; at += 8190) text += String.fromCharCode(...this.all.subarray(at, at + 8190));
    return `data:image/bmp;base64,${btoa(text)}`;
  }
}

/** What is under the water is seen through it: each point of it is taken from a little beside where it is, as the slope there says. */
class Bend {
  private holder = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  /** What is bent: each part with its own filter, where that is (px), and a picture of the slopes there. */
  private parts: { part: HTMLElement; filter: SVGElement; slopes: SVGElement; left: number; top: number; width: number; height: number; piece: Sketch | null }[] = [];
  /** The squares that the pictures were made for. */
  private made = "";
  /** Pictures of the slopes: how many have been asked for, which are in use, and those, for as long as they are. */
  private asked = 0;
  private had = 0;
  private held: HTMLImageElement[] = [];
  constructor() {
    this.holder.setAttribute("aria-hidden", "true");
    this.holder.setAttribute("class", "daughter-bend");
    document.body.append(this.holder);
  }
  /** What is to be bent, the most important first. */
  take(wanted: Iterable<HTMLElement>) {
    let left = MANY() / devicePixelRatio ** 2;
    const parts = BY_HAND ? [...wanted].filter((part) => { const { width, height } = part.getBoundingClientRect(), much = Math.min(width, innerWidth) * Math.min(height, innerHeight); if (!much || much > left) return false; left -= much; return true; }) : [document.documentElement];
    if (parts.length === this.parts.length && parts.every((part, n) => part === this.parts[n].part)) return;
    this.rest();
    const make = (name: string, on: Element, all: Record<string, string | number>) => { const one = document.createElementNS("http://www.w3.org/2000/svg", name) as SVGElement; for (const [key, value] of Object.entries(all)) one.setAttribute(key, String(value)); on.append(one); return one; };
    this.parts = parts.map((part, n) => {
      const box = part === document.documentElement ? new DOMRect(0, 0, innerWidth, innerHeight) : part.getBoundingClientRect(), edge = BY_HAND ? MOST : 0;
      const left = box.left - edge, top = box.top - edge, width = box.width + edge * 2, height = box.height + edge * 2;
      // (Safari counts px from the corner of whatever a part is painted on, so there it is said in shares of the part.)
      const filter = make("filter", this.holder, { id: `daughter-bend-${n}`, primitiveUnits: "userSpaceOnUse", "color-interpolation-filters": "sRGB", ...(BY_HAND ? { x: -edge / box.width, y: -edge / box.height, width: width / box.width, height: height / box.height } : { filterUnits: "userSpaceOnUse", x: 0, width, height: height + SPARE * 2 }) });
      // (Beyond the picture nothing is moved: the site's page may be scrolled while the last waves go over it.)
      if (!BY_HAND) make("feFlood", filter, { "flood-color": "rgb(128,128,128)", result: "flat" });
      const slopes = make("feImage", filter, { preserveAspectRatio: "none", result: "slopes", ...(BY_HAND ? {} : { x: 0, width, height }) });
      if (!BY_HAND) { const both = make("feMerge", filter, { result: "all" }); for (const one of ["flat", "slopes"]) make("feMergeNode", both, { in: one }); }
      make("feDisplacementMap", filter, { in: "SourceGraphic", in2: BY_HAND ? "slopes" : "all", scale: MOST * 2, xChannelSelector: "R", yChannelSelector: "G" });
      return { part, filter, slopes, left, top, width, height, piece: null };
    });
    this.made = "";
  }
  /** `share` of what it would be; `spare`: a part of the page that is read meanwhile. */
  show({ cols, rows, cell, height }: Pond, share: number, spare: DOMRect | null) {
    const { parts } = this, w = cols - SHORE * 2, h = rows - SHORE * 2, made = `${w} ${h} ${cell}`;
    if (this.made !== made) { this.made = made; for (const one of parts) one.piece = new Sketch(Math.ceil(one.width / cell), Math.ceil(one.height / cell)); }
    if (!BY_HAND) for (const { filter, slopes } of parts) { filter.setAttribute("y", String(scrollY - SPARE)); slopes.setAttribute("y", String(scrollY)); }
    const much = (BENDS / (2 * cell)) * (127.5 / MOST) * share, dry = spare ? [spare.left, spare.top, spare.right, spare.bottom].map((v) => v / cell) : [0, -99, 0, -99];
    const n = (this.asked += 1), next = parts.map(({ piece, left, top, width, height: tall }) => {
      const { wide, high, row, points } = piece!, one = new Image();
      for (let v = 0, o = 0; v < high; v += 1) {
        const y = (top + ((v + 0.5) * tall) / high) / cell - 0.5, q = Math.floor(y), down = y - q, near = y > dry[1] - 5 && y < dry[3] + 5;
        o = v * row;
        for (let u = 0; u < wide; u += 1, o += 3) {
          const x = (left + ((u + 0.5) * width) / wide) / cell - 0.5, p = Math.floor(x), on = x - p;
          // (Nothing is there beyond the window's edges to be taken from.)
          let own = much * Math.max(0, Math.min(1, x / 3, y / 3, (w - 1 - x) / 3, (h - 1 - y) / 3)), across = 0, along = 0;
          if (own) {
            if (near) own *= 0.08 + 0.92 * Math.min(1, Math.max(0, dry[0] - x, x - dry[2], dry[1] - y, y - dry[3]) / 5);
            for (let c = 0; c < 4; c += 1) { const i = (q + SHORE + (c >> 1)) * cols + SHORE + p + (c & 1), part = (c >> 1 ? down : 1 - down) * (c & 1 ? on : 1 - on); across += part * (height[i + 1] - height[i - 1]); along += part * (height[i + cols] - height[i - cols]); }
          }
          points[o + 2] = 128 + own * across;
          points[o + 1] = 128 + own * along;
        }
      }
      one.src = piece!.url();
      return one;
    });
    // (Without its picture a part would be seen moved aside, and Safari takes a while to read one: that has been done before it is asked to use it.)
    void Promise.all(next.map((one) => one.decode())).then(() => {
      if (n < this.had || parts !== this.parts) return;
      this.had = n;
      this.held = next;
      parts.forEach(({ part, slopes }, k) => { slopes.setAttribute("href", next[k].src); part.style.filter = `url(#daughter-bend-${k})`; });
    }).catch(() => {});
  }
  rest() {
    for (const { part, filter } of this.parts) { part.style.removeProperty("filter"); filter.remove(); }
    this.parts = [];
    this.held = [];
  }
}

export class Water {
  private surface: Surface | null | undefined;
  private bend: Bend | null = null;
  private pond: Pond | null = null;
  /** Of every square, how far it is from the name as waves go there (px). */
  private far = new Float32Array();
  private farthest = 1;
  /** What the surface is drawn from. */
  private water = new Float32Array();
  /** Where the stones fall. */
  from: [number, number] = [0, 0];
  private drops: { due: number; x: number; y: number; wide: number; hard: number }[] = [];
  private random = seeded(5);
  /** How far out from the name it is clear, how far it is to be, and how fast that goes. */
  pool = 0;
  private wide = 0;
  private speed = 0;
  /** On its way to being clear all over (1), or back (-1), and how far along. */
  private way: -1 | 0 | 1 = 0;
  private along = 0;
  private start = 0;
  private told: { goes: (along: number) => void; done: (clear: boolean) => void } | null = null;
  /** The site's page is there, and the last waves go over it: for how long yet, s. */
  private left = 0;
  /** How often a frame came late, and how much of the bending is left once that was too often. */
  private late = 0;
  private bends = 1;
  /** Stones may fall soon: all of it lies there already, with nothing to be seen (some browsers take a while to paint a page), and frames in which
   * that is drawn. */
  private ready = false;
  private warming = 0;
  private time = 0;
  private then = 0;
  private running = 0;
  /** By night (1) or day (0), and where the moon stands. */
  dark: () => number = () => 0;
  moon: () => readonly [number, number] = () => [innerWidth * 0.8, -200];
  /** A part of the page that is read while the water moves, and isn't bent; and what is, where that can't be everything. */
  spare: () => DOMRect | null = () => null;
  parts: () => Iterable<HTMLElement> = () => [];
  /** Told in every frame whether the site's page lies over hers. */
  lies: (over: boolean) => void = () => {};

  /** Make ready what it is drawn with. */
  prepare() {
    if (this.surface !== undefined) return;
    try { this.surface = CSS.supports("mix-blend-mode", "plus-lighter") ? new Surface() : null; } catch { this.surface = null; }
    if (this.surface) this.bend = new Bend();
  }
  /** Whether it can be drawn at all. */
  get able() { this.prepare(); return Boolean(this.surface); }

  /** Stones may fall there soon. */
  wake(from: [number, number]) {
    if (!this.able || this.ready) return;
    this.ready = true;
    if (this.running) return;
    this.lay(from);
    this.bend?.take(this.parts());
    this.warming = 3;
    this.run();
  }
  private lay(from: [number, number]) {
    const fits = this.pond?.wide === innerWidth && this.pond.high === innerHeight;
    // (The name moves a little under each press.)
    if (fits && Math.hypot(from[0] - this.from[0], from[1] - this.from[1]) < 4) return;
    const pond = (this.pond = fits ? this.pond! : new Pond(innerWidth, innerHeight, Math.max(5.5, Math.min(10, Math.sqrt((innerWidth * innerHeight) / 22000)))));
    this.from = from;
    this.far = pond.far(...from);
    this.farthest = this.far.reduce((most, one) => Math.max(most, one), 0);
    this.water = new Float32Array(this.far.length * 2);
  }
  /** A stone falls there: the `n`th in a row. */
  drop(n: number, from: [number, number]) {
    if (!this.able) return;
    this.lay(from);
    this.bend?.take(this.parts());
    this.left = this.warming = 0;
    const { wide, hard, drops, clears } = STONES[Math.min(n, STONES.length) - 1], { random } = this, { cell } = this.pond!, turn = random() * 6.28;
    from = this.from;
    // (No stone is quite round.)
    for (const side of [-1, 0, 1]) this.drops.push({ due: this.time, x: from[0] + Math.cos(turn) * side * wide * cell * 0.8, y: from[1] + Math.sin(turn) * side * wide * cell * 0.8, wide: wide * cell * (side ? 0.8 : 1), hard: hard * cell * (side ? 0.45 : 0.6) });
    // (What it throws up comes down round it a moment later.)
    for (let k = 0; k < drops; k += 1) { const off = (6 + random() * 9 * (1 + n * 0.6)) * cell, way = random() * 6.28; this.drops.push({ due: this.time + 0.14 + random() * 0.34, x: from[0] + Math.cos(way) * off, y: from[1] + Math.sin(way) * off, wide: cell * 1.7, hard: hard * cell * (0.12 + 0.16 * random()) }); }
    this.wide = Math.max(this.wide, Math.min(innerWidth, innerHeight) * clears);
    this.run();
  }
  /** No more came, and it closes. */
  calm() { this.wide = 0; this.ready = false; if (this.surface && this.pond) this.run(); }
  /** Her page is left another way: there is no more of it. */
  drain() {
    cancelAnimationFrame(this.running);
    this.running = this.left = this.warming = this.way = 0;
    this.ready = false;
    this.drops = [];
    this.lift();
    this.surface?.under.remove();
    this.bend?.rest();
    this.pond = null;
  }
  /** It clears from there until there is nothing else. `goes` hears how far that is, and `done` how it ended, since it can be turned round. */
  open(goes: (along: number) => void, done: (clear: boolean) => void) {
    this.told = { goes, done };
    this.ready = false;
    this.way = 1;
    this.along = 0;
    this.start = this.pool;
    this.run();
  }
  turn(clear: boolean) { if (this.way) { this.way = clear ? 1 : -1; this.run(); } }
  /** Take the site's page down from over hers. */
  lift() {
    this.pool = this.wide = this.speed = 0;
    const page = site.root();
    page.removeAttribute("data-through");
    for (const name of ["transform", "transform-origin", "clip-path"]) page.style.removeProperty(name);
    this.surface?.over.remove();
  }

  private run() { if (this.running) return; this.then = performance.now(); this.running = requestAnimationFrame((now) => this.frame(now)); }
  private frame(now: number) {
    this.running = 0;
    const took = (now - this.then) / 1000, dt = Math.min(0.05, Math.max(0, took)), { surface, pond, far, water } = this;
    this.then = now;
    this.time += dt;
    if (!surface || !pond) return;
    const was = this.pool, over = this.left > 0;
    if (this.way) {
      this.along = Math.max(0, Math.min(1, this.along + (dt / CLEARS) * this.way));
      this.pool = this.start + (this.farthest + SOFT * 2 - this.start) * (0.2 * this.along + 0.8 * this.along ** 2);
      this.speed = 0;
    } else {
      // (It comes to rest with a swing, as water does.)
      this.speed += ((this.wide - this.pool) * 60 - this.speed * 10) * dt;
      this.pool = Math.max(0, this.pool + this.speed * dt);
      if (!this.wide && this.pool < 0.5) this.pool = this.speed = 0;
    }
    for (const { x, y, wide, hard } of this.drops.filter(({ due }) => due <= this.time)) pond.fall(x, y, wide, hard);
    this.drops = this.drops.filter(({ due }) => due > this.time);
    // The edge of what is clear pushes the water before it.
    if (Math.abs(this.pool - was) > 0.2) pond.push(far, this.pool, pond.cell * 2.6, Math.min(7, (this.pool - was) * 0.42) * pond.cell * (this.along < 0.95 ? 1 : 0));
    pond.step(dt);
    // (Nobody waits for it any more.)
    if (!this.way && !this.wide && !over) pond.still(1 - Math.min(1, dt * 1.6));
    const { height } = pond;
    let loud = 0;
    for (let i = 0, o = 0; i < height.length; i += 1, o += 2) { const h = height[i]; loud = Math.max(loud, h, -h); water[o] = h; water[o + 1] = this.pool > 0 ? Math.max(-400, Math.min(400, this.pool - far[i])) : -400; }
    const light = over ? smooth(0, LINGERS, (this.left -= dt)) : 1;
    this.through(loud);
    this.lies(site.root().hasAttribute("data-through"));
    surface.draw(pond, water, this.time, this.dark(), this.moon(), light, over);
    // (Where that is more than can be drawn in time, the page isn't bent.)
    if (!this.warming && took > 0.034 && took < 0.4) this.late += 1;
    if (this.late > 9) this.bends = Math.max(0, this.bends - 0.2);
    if (this.bends) this.bend?.show(pond, this.bends * light, this.spare()); else this.bend?.rest();
    if (this.warming) this.warming -= 1;
    const { told } = this;
    told?.goes(this.along);
    if (this.way > 0 && this.along === 1 || this.way < 0 && this.along === 0) {
      const clear = this.way > 0;
      this.way = 0;
      this.along = 0;
      this.told = null;
      this.drops = [];
      if (clear) { this.left = LINGERS; this.lift(); surface.draw(pond, water, this.time, this.dark(), this.moon(), 1, true); } else this.wide = 0;
      told?.done(clear);
    }
    if (this.way || this.pool || this.wide || this.drops.length || this.warming || (over ? this.left > 0 : loud > 0.12 || this.left > 0)) { this.running = requestAnimationFrame((next) => this.frame(next)); return; }
    if (this.ready) return;
    this.lift();
    surface.under.remove();
    this.bend?.rest();
    if (!over && !loud) return;
    this.pond = null;
    this.left = 0;
  }
  /** Lay the site's page over hers. */
  private through(loud: number) {
    const page = site.root(), shows = !this.left && (this.pool > 0 || loud > 0.12 || this.drops.length > 0 || this.ready);
    if (!site.mark() || !shows) { if (page.hasAttribute("data-through")) this.lift(); return; }
    const { over } = this.surface!, large = 1 + 0.03 * (this.way ? (1 - this.along) ** 1.5 : 1), [x, y] = this.from;
    page.toggleAttribute("data-through", true);
    if (over.parentElement !== page) page.append(over);
    // What is seen through water looks nearer than it is. (No more of it than fits the window, or it would be seen behind Safari's bars.)
    for (const [one, by] of [[page, large], [over, 1 / large]] as const) { one.style.transformOrigin = `${x}px ${y}px`; one.style.transform = `scale(${by.toFixed(5)})`; }
    const off = (v: number) => `${(v * (1 - 1 / large)).toFixed(2)}px`;
    page.style.clipPath = `inset(${off(y)} ${off(innerWidth - x)} ${off(innerHeight - y)} ${off(x)})`;
  }
}
