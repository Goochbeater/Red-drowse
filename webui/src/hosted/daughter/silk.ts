// The lanterns that the loom's poems are seen whole as: paper over ribs of bamboo, a bough of plum painted on the back, by night a
// light inside; and round each its verses, a petal of silk apiece. A petal is one sheet, bent and lit as the tree's are. Its
// pigment runs from the colour of the neurons that wrote most of its verse, at the foot, into that of the next, at the tip,
// and where the words stand the brush was dipped in water.
import { KINDS } from "./kinds";
import { DYED, SHAPES, bough, relief, rim } from "./petals";

/** What is given of each petal: its foot, from the lantern's middle, and how long it is; which way is up there, and how wide it is;
 * which way it points, and how round it lies; the lantern's middle and its size, and how far the petal has opened; its two
 * colours, its shape, and what is drawn (0 its shadow, 1 itself, 2 the lantern, whose right, bottom and front then come first);
 * whether it is pointed at, whether it is on the way that was gone, a number of its own (a lantern's is how wide what is written on it
 * is), and how much of it there is. */
export const EACH = 24;
/** How far off a lantern is seen from (in its own sizes), and how large it looks from there. */
export const AWAY = 3.4, LOOKS = (AWAY - 1) / Math.sqrt(AWAY * AWAY - 1);
/** How a petal rises from its foot and curls to its tip, shut and open; and how much its sides cup. */
export const RISE = [1.45, 0.2] as const, CURL = [0.55, -0.2] as const, CUP = 0.1;
const ALONG = 14, ACROSS = 8, RIBS = 20;
const f = (n: number) => n.toFixed(4);

const VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aSheet;
layout(location = 1) in vec4 aFoot;
layout(location = 2) in vec4 aUp;
layout(location = 3) in vec4 aWay;
layout(location = 4) in vec4 aBall;
layout(location = 5) in vec4 aWhat;
layout(location = 6) in vec4 aMood;
uniform vec3 uView;
uniform vec2 uSize;
uniform float uTime;
uniform float uWind;
uniform float uDark;
out vec2 vOn;
out vec3 vLight;
out float vFront;
flat out vec4 vWhat;
flat out vec4 vMood;
flat out mat3 vTurn;
const vec3 LIGHT = normalize(vec3(-0.46, -0.62, 0.64));
float rise, curl;
/** Where a place on the sheet is, from the middle of the lantern. */
vec3 skin(vec2 on) {
  float open = aBall.w, t = rise + curl * on.y, edge = on.x * 2.0;
  float over = aFoot.w * (sin(t) - sin(rise)) / curl, high = aFoot.w * (cos(rise) - cos(t)) / curl + aUp.w * ${f(CUP)} * edge * edge * (0.1 + 0.9 * on.y) * mix(2.4, 1.0, open);
  float a = over / aWay.w, b = on.x * aUp.w * mix(0.25, 1.0, open) / aWay.w;
  vec3 side = cross(aUp.xyz, aWay.xyz), up = (aUp.xyz * cos(a) + aWay.xyz * sin(a)) * cos(b) + side * sin(b);
  return aFoot.xyz - aUp.xyz * aWay.w + up * (aWay.w + high);
}
void main() {
  vWhat = aWhat;
  vMood = aMood;
  vTurn = mat3(aFoot.xyz, aUp.xyz, aWay.xyz);
  vLight = vec3(1.0);
  vFront = 1.0;
  float far = ${f(AWAY)} * aBall.z;
  vec2 at;
  if (aWhat.w > 1.5) {
    // The lantern: as far round it as its light reaches.
    vOn = vec2(aSheet.x * 2.0, aSheet.y * 2.0 - 1.0) * mix(1.03, 2.5, uDark);
    at = aBall.xy + vOn * aBall.z * ${f(LOOKS)};
  } else {
    float open = aBall.w, stir = sin(uTime * (0.7 + aMood.z * 0.5) + aMood.z * 40.0) * 0.045 * uWind;
    rise = mix(${f(RISE[0])}, ${f(RISE[1])}, open) + stir * 0.6;
    curl = mix(${f(CURL[0])}, ${f(CURL[1])}, open) + stir;
    if (abs(curl) < 0.02) curl = 0.02;
    vOn = vec2(aSheet.x * 1.12, aSheet.y * 1.12 - 0.06);
    vec3 p = skin(vOn), n = normalize(cross(skin(vOn + vec2(0.02, 0.0)) - p, skin(vOn + vec2(0.0, 0.02)) - p));
    if (dot(n, aUp.xyz) < 0.0) n = -n;
    // Its shadow lies on the lantern's own paper, away from the light.
    if (aWhat.w < 0.5) p = normalize(p + vec3(0.030, 0.052, 0.0) * aBall.z * open) * aBall.z * 1.002;
    vLight = vec3(dot(n, LIGHT), n.z, 0.0);
    vFront = p.z / aBall.z;
    at = aBall.xy + p.xy * (far - aBall.z) / (far - p.z);
  }
  vec2 seen = (at * uView.z + uView.xy) / uSize;
  gl_Position = vec4(seen.x * 2.0 - 1.0, 1.0 - seen.y * 2.0, 0.0, 1.0);
}`;

const FRAGMENT = `#version 300 es
precision highp float;
precision highp sampler2DArray;
in vec2 vOn;
in vec3 vLight;
in float vFront;
flat in vec4 vWhat;
flat in vec4 vMood;
flat in mat3 vTurn;
uniform sampler2DArray uRelief;
uniform sampler2D uBack;
uniform vec3 uDay[${KINDS.length * 3}];
uniform vec3 uNight[${KINDS.length * 3}];
uniform vec3 uPaper[2];
uniform vec3 uRed[2];
uniform float uDark;
uniform float uTime;
out vec4 color;
const vec3 LIGHT = normalize(vec3(-0.46, -0.62, 0.64));
const float TAU = 6.2831853;
vec3 day(float t) {
  int a = int(vWhat.x + 0.5) * 3, b = int(vWhat.y + 0.5) * 3;
  vec3 paper = uPaper[0], foot = mix(paper, uDay[a], 0.80), middle = mix(paper, uDay[a + 1], 0.72), rim = mix(paper, uDay[a + 2], 0.80), pale = mix(paper, uDay[b + 2], 0.86), other = mix(paper, uDay[b + 1], 0.74);
  return t < 0.13 ? mix(foot, middle, t / 0.13) : t < 0.42 ? mix(middle, rim, (t - 0.13) / 0.29) : t < 0.74 ? mix(rim, pale, (t - 0.42) / 0.32) : mix(pale, other, (t - 0.74) / 0.26);
}
vec3 night(float t) {
  int a = int(vWhat.x + 0.5) * 3, b = int(vWhat.y + 0.5) * 3;
  vec3 foot = uNight[a], middle = uNight[a + 1], rim = uNight[a + 2], other = uNight[b + 1], pale = uNight[b + 2];
  return t < 0.15 ? mix(foot, middle, t / 0.15) : t < 0.42 ? mix(middle, rim, (t - 0.15) / 0.27) : t < 0.72 ? mix(rim, pale, (t - 0.42) / 0.30) : mix(pale, other, (t - 0.72) / 0.28);
}
vec4 lantern() {
  float d = length(vOn), burns = 1.0 + 0.022 * sin(uTime * 1.3) + 0.014 * sin(uTime * 2.9 + 1.0);
  float edge = fwidth(d), there = 1.0 - smoothstep(1.0 - edge, 1.0 + edge, d);
  // By night the air round it is lit too.
  float glow = uDark * pow(max(0.0, 1.0 - (d - 1.0) / 1.5), 3.2) * 0.30 * burns * (1.0 - there);
  vec4 air = vec4(vec3(1.0, 0.56, 0.30) * glow, glow * 0.55);
  if (there <= 0.0) return air * vMood.w;
  vec3 eye = vec3(0.0, 0.0, ${f(AWAY)}), to = normalize(vec3(vOn * min(1.0, 0.9995 / max(d, 0.001)) * ${f(LOOKS)}, 1.0 - ${f(AWAY)}));
  float b = dot(eye, to);
  vec3 n = eye + to * (-b - sqrt(max(0.0, b * b - ${f(AWAY * AWAY - 1)}))), at = n * vTurn;
  // Its ribs run from pole to pole, and the paper swells a little between them.
  float round_ = atan(at.x, at.z) / TAU + 0.5 / ${f(RIBS)}, thin = sqrt(max(0.0001, 1.0 - at.y * at.y)), rib = round_ * ${f(RIBS)}, off = 0.5 - abs(fract(rib) - 0.5), soft = min(fwidth(round_), fwidth(fract(round_))) * ${f(RIBS)};
  float half_ = 0.016 / thin, bone = (1.0 - smoothstep(half_ - soft * 0.5, half_ + soft, off)) * smoothstep(0.16, 0.42, thin);
  // (Not where it is written on: a round panel is kept clear for that.)
  float panel = smoothstep(vMood.z * 0.86, vMood.z * 1.12, acos(clamp(at.z, -1.0, 1.0)));
  bone *= panel;
  vec3 east = vec3(at.z, 0.0, -at.x) / max(thin, 0.05), swell = vTurn * normalize(at - east * sin(TAU * rib) * 0.20 * smoothstep(0.1, 0.5, thin) * panel);
  float lit = dot(swell, LIGHT), faces = clamp(dot(swell, normalize(eye - n)), 0.0, 1.0);
  vec3 paper = mix(vec3(0.830, 0.765, 0.680), vec3(0.996, 0.986, 0.962), smoothstep(-0.62, 0.86, lit));
  paper *= 1.0 - 0.10 * pow(1.0 - faces, 2.0);
  paper = mix(paper, vec3(0.70, 0.60, 0.46), bone * 0.34);
  vec3 fire = mix(vec3(0.36, 0.125, 0.115), vec3(0.985, 0.735, 0.435), smoothstep(0.02, 1.0, faces * (1.0 - 0.16 * n.y * n.y))) * burns;
  fire = mix(fire, vec3(0.30, 0.10, 0.08), bone * 0.46);
  // What is painted on its back, and shows only from there.
  vec2 behind = vec2(-at.x, at.y) / (1.0 - at.z);
  vec4 drawn = at.z < 0.2 ? texture(uBack, behind * 0.62 + 0.5) : vec4(0.0);
  drawn *= 1.0 - smoothstep(0.70, 0.80, max(abs(behind.x), abs(behind.y)));
  paper = mix(mix(paper, vec3(0.225, 0.190, 0.165), drawn.r * 0.82), uRed[0], drawn.g * 0.86);
  fire = mix(mix(fire, vec3(0.200, 0.075, 0.060), drawn.r * 0.80), vec3(0.560, 0.085, 0.060), drawn.g * 0.78);
  // At its poles the paper is held by lacquered wood.
  float wood = smoothstep(0.978 - fwidth(at.y), 0.978 + fwidth(at.y), abs(at.y));
  paper = mix(paper, uRed[0] * (0.62 + 0.42 * lit), wood);
  fire = mix(fire, vec3(0.40, 0.11, 0.08), wood);
  float a = there * mix(0.92, 0.95, uDark);
  return (vec4(mix(paper, fire, uDark) * a, a) + air * (1.0 - a)) * vMood.w;
}
void main() {
  if (vWhat.w > 1.5) { color = lantern(); return; }
  vec2 on = vec2(vOn.y, vOn.x + 0.5);
  vec3 at = vec3((on - 0.5) * 0.90 + 0.5, vWhat.z);
  float away = smoothstep(-0.45, 0.35, vFront);
  if (vWhat.w < 0.5) {
    float a = textureLod(uRelief, at, 4.2).r * 0.22 * vMood.w * smoothstep(0.05, 0.4, vFront) * (1.0 - uDark);
    color = vec4(vec3(0.33, 0.21, 0.16) * a, a);
    return;
  }
  vec4 drawn = texture(uRelief, at);
  if (drawn.r < 0.01) discard;
  float t = clamp(on.x + (drawn.b - 0.5) * 0.22, 0.0, 1.0), dry = drawn.g;
  int first = int(vWhat.x + 0.5) * 3, second = int(vWhat.y + 0.5) * 3;
  vec3 light = day(t), dark = night(t);
  // Where the words are there is more water than pigment by day, and more dye by night.
  float pool = 1.0 - smoothstep(0.24, 0.58, length(vec2((on.x - 0.575) * 1.2, on.y - 0.5)));
  light = mix(light, vec3(0.997, 0.984, 0.958), pool * 0.60);
  dark = mix(dark, vec3(0.105, 0.105, 0.170), pool * 0.54);
  light = mix(light, uDay[second + 1], dry * 0.55);
  dark = mix(dark, uNight[second], dry * 0.42);
  // Light, from the upper left: in the shade it is as if painted over with its own colour once more. The foot lies under what is over
  // it. By night there is the moon's light, and the lantern's own, which comes through the silk where that is near it.
  float shade = 1.0 - smoothstep(-0.15, 0.95, vLight.x), under = 1.0 - smoothstep(0.0, 0.34, on.x);
  light *= mix(vec3(1.02), mix(vec3(0.905, 0.850, 0.850), light, 0.55), shade * 0.9) * mix(1.0, 0.87, under);
  float warm = (0.16 + 0.84 * pow(1.0 - on.x, 1.6)) * (1.0 - 0.62 * pool);
  dark *= mix(1.16, 0.70, shade);
  dark = dark * (vec3(1.0) + warm * vec3(0.46, 0.24, 0.10)) + warm * vec3(0.115, 0.060, 0.026);
  vec3 tone = mix(light, dark, uDark), red = mix(uRed[0], uRed[1], uDark);
  vec4 edged = texture(uRelief, at + vec3(0.0, 0.0, ${SHAPES}.0));
  tone = mix(tone, red, min(1.0, edged.r * max(vMood.y, vMood.x) + edged.g * 0.34 * max(vMood.y * 0.7, vMood.x)));
  // What is round the side goes into a mist.
  tone = mix(mix(uPaper[0], uPaper[1], uDark), tone, mix(0.42, 1.0, away));
  float a = drawn.r * vMood.w;
  color = vec4(tone * a, a);
}`;

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16) / 255);

export class Silk {
  readonly canvas = document.createElement("canvas");
  private gl: WebGL2RenderingContext;
  private at = new Map<string, WebGLUniformLocation | null>();
  private program: WebGLProgram;
  private rows!: WebGLBuffer;
  private size: [number, number] = [1, 1];
  private dark = -1;
  private clear = true;
  /** What of it is still to be made. */
  private left: (() => void)[];

  constructor(chinese: string) {
    const canvas = this.canvas, gl = canvas.getContext("webgl2", { alpha: true, premultipliedAlpha: true, antialias: true, depth: false, stencil: false });
    if (!gl) throw new Error("No WebGL 2");
    this.gl = gl;
    const program = (this.program = gl.createProgram());
    for (const [kind, source] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, FRAGMENT]] as const) { const shader = gl.createShader(kind)!; gl.shaderSource(shader, source); gl.compileShader(shader); gl.attachShader(program, shader); }
    gl.linkProgram(program);
    this.left = [() => this.shapes(), () => this.sheets(), () => this.back(chinese)];
  }
  /** Make the next part of what it needs, and say whether there is more to make. (Its shaders are ready by then, if they have been
   * left a moment: asked about at once, they are waited for.) */
  next() { this.left.shift()?.(); return this.left.length > 0; }
  /** Make all of it that isn't made yet. */
  finish() { while (this.next()); }
  private shapes() {
    const { gl, program } = this;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(`The lantern's shader didn't link: ${gl.getAttachedShaders(program)?.map((shader) => gl.getShaderInfoLog(shader)).join(" ")}`);
    gl.useProgram(program);
    const points: number[] = [], order: number[] = [];
    for (let j = 0; j <= ALONG; j += 1) for (let i = 0; i <= ACROSS; i += 1) points.push(i / ACROSS - 0.5, j / ALONG);
    for (let j = 0; j < ALONG; j += 1) for (let i = 0; i < ACROSS; i += 1) { const a = j * (ACROSS + 1) + i, b = a + ACROSS + 1; order.push(a, a + 1, b, b, a + 1, b + 1); }
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(points), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(order), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, (this.rows = gl.createBuffer()));
    for (let n = 0; n < EACH / 4; n += 1) { gl.enableVertexAttribArray(n + 1); gl.vertexAttribPointer(n + 1, 4, gl.FLOAT, false, EACH * 4, n * 16); gl.vertexAttribDivisor(n + 1, 1); }
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }
  /** How each shape is drawn, without its colours: where it is, where it dried darker, and where the pigment lies thick or thin; and
   * then the line round it. */
  private sheets() {
    const { gl } = this;
    const sheets = [...Array.from({ length: SHAPES }, (_, shape) => relief(shape)), ...Array.from({ length: SHAPES }, (_, shape) => rim(shape))], [{ width, height }] = sheets;
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, gl.createTexture());
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, Math.floor(Math.log2(Math.max(width, height))) + 1, gl.RGBA8, width, height, sheets.length);
    sheets.forEach((sheet, n) => gl.texSubImage3D(gl.TEXTURE_2D_ARRAY, 0, 0, 0, n, width, height, 1, gl.RGBA, gl.UNSIGNED_BYTE, sheet));
    this.smooth(gl.TEXTURE_2D_ARRAY);
  }
  private back(chinese: string) {
    const { gl } = this;
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, bough(chinese));
    this.smooth(gl.TEXTURE_2D);
    gl.uniform1i(this.uniform("uRelief"), 1);
    gl.uniform1i(this.uniform("uBack"), 0);
    gl.uniform3fv(this.uniform("uDay"), new Float32Array(KINDS.flatMap(({ pigment }) => pigment.flatMap(channels))));
    gl.uniform3fv(this.uniform("uNight"), new Float32Array(DYED.flatMap((dye) => dye.flatMap(channels))));
    gl.uniform3fv(this.uniform("uPaper"), new Float32Array([...channels("#f8f6f0"), ...channels("#1b1f2c")]));
    gl.uniform3fv(this.uniform("uRed"), new Float32Array([...channels("#a43b2c"), ...channels("#ee8c76")]));
  }
  private smooth(kind: GLenum) {
    const { gl } = this;
    gl.generateMipmap(kind);
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    for (const side of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(kind, side, gl.CLAMP_TO_EDGE);
  }
  private uniform(name: string) { if (!this.at.has(name)) this.at.set(name, this.gl.getUniformLocation(this.program, name)); return this.at.get(name)!; }
  resize(width: number, height: number, dpr: number) { this.size = [width, height]; this.canvas.width = Math.round(width * dpr); this.canvas.height = Math.round(height * dpr); }
  /** How far night has come on it, from 0 to 1. */
  get lit() { return Math.max(0, this.dark); }
  /** Draw so many of them, in the order they are given. */
  draw(rows: Float32Array, count: number, view: { x: number; y: number; k: number }, time: number, wind: number, night: boolean, dt: number) {
    const { gl } = this;
    this.dark = this.dark < 0 ? (night ? 1 : 0) : Math.max(0, Math.min(1, this.dark + (night ? dt : -dt) / 0.7));
    if (!count && this.clear) return;
    this.clear = !count;
    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    if (!count) return;
    gl.uniform3f(this.uniform("uView"), view.x, view.y, view.k);
    gl.uniform2f(this.uniform("uSize"), ...this.size);
    gl.uniform1f(this.uniform("uTime"), time);
    gl.uniform1f(this.uniform("uWind"), wind);
    gl.uniform1f(this.uniform("uDark"), this.dark * this.dark * (3 - 2 * this.dark));
    gl.bindBuffer(gl.ARRAY_BUFFER, this.rows);
    gl.bufferData(gl.ARRAY_BUFFER, rows.subarray(0, count * EACH), gl.DYNAMIC_DRAW);
    gl.drawElementsInstanced(gl.TRIANGLES, ALONG * ACROSS * 6, gl.UNSIGNED_SHORT, 0, count);
  }
  free() { this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}

// The page has one of them for as long as it is there: it takes a while to make, and is made a little at a time while nothing else
// goes on. Without WebGL there is none.
let kept: Silk | null = null, never = false;
/** The page's, begun if there is none yet. */
export function silk(chinese: string): Silk | null {
  if (kept || never) return kept;
  try { kept = new Silk(chinese); } catch { never = true; return null; }
  kept.canvas.setAttribute("aria-hidden", "true");
  kept.canvas.addEventListener("webglcontextlost", () => { kept = null; }, { once: true });
  return kept;
}
/** Make the next part of it, and say whether there is more to make. */
export function spin(chinese: string): boolean { try { return !!silk(chinese)?.next(); } catch { never = true; kept = null; return false; } }
export function forget() { kept?.free(); kept = null; }
