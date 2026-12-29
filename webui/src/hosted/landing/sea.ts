// The homepage's first picture: a sea at night with a light on it for every neuron of a model, the first layer at the
// horizon and the last one nearest. The name stands over it and the water mirrors it: each light is as bright as what it
// would see in the waves from where it floats (a mirror's law and Fresnel's), so the broken letters are worked out and
// not painted. Whatever is touched sends rings over it.
//
// Lengths on the water are in metres of a sea 4 m under the eye. The eye goes slowly on over it, and a light stays where it
// is on the water until it is passed.

import { hardware } from "../../lib/river/context";
import { SLAB, SLABS } from "../../lib/river/shaders";
import type { Slab } from "../../lib/river/engine";

/** Its light for the glass over it (lib/river/shaders, `gain`), by night and by day. */
const GAIN = { night: [2.8, 1.7], day: [4, 1] } as const;
const HEAD = "#version 300 es\nprecision highp float;precision highp int;\n";
export const WAVES = 13, DROPS = 10;

/** The water: where a point of it is, and which way it leans. Shorter waves go out with the distance, below a light's size. */
export const WATER = `
uniform vec4 waves[${WAVES}];   // the way it goes (as 2 pi over its length), how high, how fast
uniform vec4 drops[${DROPS}];   // where it fell (x, z), how long ago, how hard
uniform float clock;
vec3 water(vec2 at, float far, out vec2 lean){
  vec3 up = vec3(0.); lean = vec2(0.);
  for(int i = 0; i < ${WAVES}; i++){
    vec4 w = waves[i]; float k = length(w.xy), keep = smoothstep(.9, .25, far*k*.012); if(keep <= 0.) continue;
    float turn = dot(w.xy, at) - w.w*clock, s = sin(turn), c = cos(turn), high = w.z*keep;
    up += vec3(-.72*high*s*w.x/k, high*c, -.72*high*s*w.y/k); lean -= high*s*w.xy;
  }
  for(int i = 0; i < ${DROPS}; i++){
    vec4 d = drops[i]; if(d.w <= 0.) continue;
    vec2 off = at - d.xy; float r = length(off) + 1e-3, front = r - 2.3*d.z - .1, own = exp(-front*front*(.9/(1. + d.z*.7))), k = 4.6/(1. + .16*d.z), high = d.w*own*exp(-d.z*.62)/(1. + r*.32);
    up.y += high*cos(k*front); lean -= off/r*high*k*sin(k*front);
  }
  return up;
}`;

/** What stands over the water, seen in it: \`mask\` holds the letters (red) and the button (blue) as they stand on the page. */
const MIRROR = `
uniform sampler2D mask; uniform vec4 stands;  // where the mask's picture lies on the page: its corner, its size
uniform vec4 eye;    // the page's width, the horizon's height on it, how long the lens is, how high the eye is
uniform float away;  // how far off the name stands
uniform vec2 there;  // how much of the name and of the button there is to be seen in it
vec3 mirrored(vec3 p, vec2 lean, float far, float soft){
  vec3 see = normalize(vec3(p.x, p.y - eye.w, p.z)), n = normalize(vec3(-lean.x, 1., -lean.y)), r = reflect(see, n);
  if(r.z <= .02) return vec3(0.);
  vec3 hit = p + r*((away - p.z)/r.z);
  vec2 page = vec2(eye.x*.5 + hit.x*eye.z/away, eye.y - (hit.y - eye.w)*eye.z/away), uv = (page - stands.xy)/stands.zw;
  if(uv.x < 0. || uv.x > 1. || uv.y < 0. || uv.y > 1.) return vec3(0.);
  return textureLod(mask, uv, soft).rgb*vec3(there.x, 1., there.y)*step(0., hit.y);
}`;

const LIGHTS_VS = `${HEAD}
uniform vec4 reach;   // the nearest and the furthest, how far the eye has come, how wide the view is for its length
uniform vec4 frame;   // the canvas's size on the page, its px to one of the page's, how much of the night it is (1) or of the day (0)
uniform vec4 grain;   // how large a light is, how bright by itself, how bright what it mirrors is, how much it flickers
uniform vec3 deep, late, star;
${WATER}${MIRROR}
out vec4 tone; out vec2 told; out float size;   // (told: its place in the ramp of colors, and whether it is there)
uvec3 stir(uvec3 v){ v = v*1664525u + 1013904223u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; v ^= v >> 16u; v.x += v.y*v.z; v.y += v.z*v.x; v.z += v.x*v.y; return v; }
vec3 rnd(uvec3 v){ return vec3(stir(v))/4294967295.; }
void main(){
  uint id = uint(gl_VertexID); vec3 a = rnd(uvec3(id, 7u, 1u));
  // Where it came into view. (So many at each distance that the page is evenly filled, and a little fuller far off.)
  float u = pow(a.x, .2), from = reach.x/(1. - u*(1. - reach.x/reach.y)), span = from - reach.x, gone = reach.z/span + a.y, life = fract(gone);
  vec3 b = rnd(uvec3(id, uint(floor(gone)), 2u)), c = rnd(uvec3(id, uint(floor(gone)), 3u));
  float z = from - span*life, x = (b.x - .5)*from*reach.w*1.12;
  vec2 lean, sea = vec2(x, z + reach.z); vec3 up = water(sea, z, lean), p = vec3(x + up.x, up.y, z + up.z);
  tone = vec4(0.); told = vec2(0.); size = 0.;
  if(p.z < .4){ gl_Position = vec4(2., 2., 2., 1.); return; }
  vec2 page = vec2(eye.x*.5 + p.x*eye.z/p.z, eye.y + (eye.w - p.y)*eye.z/p.z);
  gl_Position = vec4(page.x/frame.x*2. - 1., 1. - page.y/frame.y*2., 0., 1.);
  // The small wind on it, too fine to be a wave of its own.
  float t = clock*(1.1 + 2.4*c.x) + c.y*40.; vec2 fine = vec2(sin(t), cos(t*.83 + b.z*9.))*(.016 + .02*smoothstep(10., 240., z)) + (c.zy - .5)*.03; vec2 all = lean + fine;
  vec3 see = normalize(vec3(p.x, p.y - eye.w, p.z)), n = normalize(vec3(-lean.x, 1., -lean.y)); float face = dot(n, -see), cosine = max(0., dot(normalize(vec3(-all.x, 1., -all.y)), -see)), fresnel = .03 + .97*pow(1. - cosine, 5.);
  float seen = smoothstep(-.015, .05, face)*smoothstep(0., .03, life);
  vec3 has = mirrored(p, all, z, clamp(1.2 + 14./z, 0., 6.));
  float deepness = clamp(log(z/reach.x)/log(reach.y/reach.x)*2.1, 0., 1.);                       // the first layer far off, the last one near
  vec3 own = mix(late, deep, deepness); told = vec2(1. - deepness, 1.);
  float rare = pow(b.y, 14.), alight = .34 + .66*c.z*c.z + 3.2*rare*(.45 + .55*sin(t*.7));
  float crest = mix(.46, 2.4, smoothstep(-.32, .52, up.y)), haze = smoothstep(reach.y*.9, 160., z);
  bool light_ = frame.w < .5; float mine = grain.y*alight*crest*haze, given = grain.z*fresnel*(has.r*2.5 + has.b*1.1)*haze;
  float px = clamp(grain.x*eye.z/z, .5, 1.5)*(frame.w > .5 ? .8 + .8*rare + .3*min(1., given) : .62 + .5*rare); size = px*frame.z*2.; gl_PointSize = max(1.4, size*2.2);
  float weigh = clamp(grain.x*eye.z/z/.5, .16, 1.);
  vec3 light = mix(own, star, clamp(.3*rare, 0., 1.))*mine + mix(own, star, clamp(.03 + .16*min(given, 1.) + has.r*.12, 0., .4))*given;
  // (By day the lights are fine as dust, and what they mirror is only the water's own colour.)
  if(light_) light = mix(own, star, .15*rare)*mine + mix(own, deep, clamp(has.r*.8, 0., .7))*given*.62;
  tone = vec4(light, light_ ? mine : mine*.4 + given)*seen*weigh;
  if(tone.a*frame.w < .0006 && frame.w > .5) gl_Position = vec4(2., 2., 2., 1.);
}`;
const LIGHTS_FS = `${HEAD}in vec4 tone; in float size; out vec4 paint;
void main(){ vec2 at = (gl_PointCoord - .5)*max(1.4, size*2.2); float r = length(at)/max(.7, size*.5), on = exp(-r*r*1.1); if(on < .012) discard; paint = tone*on; }`;

const QUAD = `${HEAD}out vec2 uv; void main(){ vec2 p = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2.; uv = p; gl_Position = vec4(p*2. - 1., 0., 1.); }`;
const SOFTEN = `${HEAD}in vec2 uv; out vec4 paint; uniform sampler2D from; uniform vec2 step1;
void main(){ vec4 s = texture(from, uv)*4.; s += texture(from, uv + step1*vec2(1., 1.))*2.; s += texture(from, uv + step1*vec2(-1., 1.))*2.; s += texture(from, uv + step1*vec2(1., -1.))*2.; s += texture(from, uv + step1*vec2(-1., -1.))*2.; s += texture(from, uv + step1*vec2(2., 0.)); s += texture(from, uv - step1*vec2(2., 0.)); s += texture(from, uv + step1*vec2(0., 2.)); s += texture(from, uv - step1*vec2(0., 2.)); paint = s/16.; }`;

const SEEN = `${HEAD}in vec2 uv; out vec4 paint;
uniform sampler2D sharp, soft1, soft2, soft3, letters; uniform vec4 frame, ends; uniform vec3 paper, ink, star, deep, late; uniform float glow, shown, said, dawn;
${WATER}${MIRROR}
float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233)))*43758.5453); }
/** Light thrown up from the water: bright where the waves gather it. */
float thrown(vec2 p, float t){ float v = 0.; vec2 q = p; for(int i = 0; i < 3; i++){ q += vec2(sin(q.y*1.7 + t*(.7 + float(i)*.13) + float(i)*2.1), cos(q.x*1.5 - t*.61 + float(i)*1.3))*.62; v += abs(sin(q.x*1.1 + q.y*.4)); } v = 1. - v/3.; return pow(clamp(v*1.35, 0., 1.), 3.2); }
/** As full as the colours of everything else on the page: many faint lights together run into gray. */
vec3 full(vec3 hue, float by){ return pow(max(hue, vec3(1e-4)), vec3(by)); }
/** By day the same light is colour on the paper: a thin veil over the water, the lights in it, and white where the sun strikes. */
vec3 day(vec4 point, vec3 near, vec3 veil){
  float v = max(veil.r, max(veil.g, veil.b)) + 1e-4, p = max(point.r, max(point.g, point.b)) + 1e-4, n = max(near.r, max(near.g, near.b)) + 1e-4;
  vec3 seen = mix(paper, full(veil/v, 1.3), (1. - exp(-v))*.5); seen = mix(seen, full(near/n, 1.3), (1. - exp(-n*1.1))*.5); seen = mix(seen, full(point.rgb/p, 1.35), (1. - exp(-point.a*1.9))*.8);
  return seen;
}
void main(){
  vec2 page = vec2(uv.x, 1. - uv.y)*frame.xy; float up = eye.y - page.y;
  // (High over the water there is nothing but the night, and that is a good part of the picture.)
  if(up > 200. && said <= 0.){ paint = vec4(paper + (hash(gl_FragCoord.xy + fract(clock)*61.) - .5)/255., 1.); return; }
  vec4 l = texture(sharp, uv), b1 = texture(soft1, uv), b2 = texture(soft2, uv), b3 = texture(soft3, uv);
  // The light comes on at the horizon, and from there toward the shore: the strongest lights are seen first.
  float near = clamp((page.y - eye.y)/max(frame.y - eye.y, 1.), 0., 1.), on1 = smoothstep(0., 1., (dawn*1.7 - near*.7)); on1 *= on1; l *= on1; b1 *= on1; b2 *= on1; b3 *= on1;
  vec3 light = l.rgb*1.3 + (b1.rgb*.72 + b2.rgb*.6 + b3.rgb*.5)*glow;
  // Where the sea meets the night there is a breath of light.
  float over = eye.y - page.y, haze = exp(-abs(over)/(over > 0. ? 34. : 60.)); light += mix(deep, late, .35)*haze*.055*on1*smoothstep(0., .25, uv.x)*smoothstep(1., .75, uv.x);
  float most = max(light.r, max(light.g, light.b)) + 1e-4, held = 1. - exp(-most*1.25); vec3 hue = full(light/most, 1.7); hue = mix(hue, vec3(1.), .42*smoothstep(1.5, 4.6, most)); vec3 seen = paper + hue*held*(vec3(1.) - paper*.5); if(frame.w < .5) seen = day(l, b1.rgb, b2.rgb*.5 + b3.rgb*.5);
  // The letters, with the water's light on them.
  vec2 at = (page - stands.xy)/stands.zw; float on = at.x > 0. && at.x < 1. && at.y > 0. && at.y < 1. ? texture(letters, at).r*said : 0.;
  if(on > 0.){
    float low = smoothstep(stands.y, eye.y, page.y), net = thrown(page/(eye.x*.045), clock*.55);
    vec3 lit = mix(ink, mix(deep, late, low)*.5 + ink*.5, (frame.w > .5 ? low*low*(.1 + .22*net) : low*(.12 + .3*net))*smoothstep(.15, 1., dawn));
    seen = mix(seen, lit, on);
  }
  float out1 = smoothstep(frame.y - ends.y*.12, frame.y - ends.y*2.1, page.y); seen = mix(paper, seen, out1*shown);
  seen += (hash(gl_FragCoord.xy + fract(clock)*61.) - .5)/255.; paint = vec4(seen, 1.);
}`;

export interface Box { x: number; y: number; w: number; h: number }
export interface Stands { /** The name as it is set on the page: its letters, their type, where they begin and their baseline. */ text: string; font: string; spacing: string; x: number; base: number; /** The button. */ button?: Box & { r: number } }
export interface Eye { /** Where the horizon is, in px from the top. */ horizon: number; /** How long the lens is, in px. */ lens: number; /** How high the eye is over the water, in m. */ high: number; /** How far it has come, in m. */ along: number }
export interface Colours { night: boolean; paper: Rgb; ink: Rgb; deep: Rgb; late: Rgb; star: Rgb }
export type Rgb = readonly [number, number, number];

const random = (seed: number) => () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

/** A swell that comes toward the shore, and on it shorter and shorter waves that go more and more their own way. */
export function weather(): Float32Array {
  const out = new Float32Array(4 * WAVES), next = random(20), longest = 27, shortest = 0.9;
  for (let i = 0; i < WAVES; i += 1) {
    const u = i / (WAVES - 1), long = longest * (shortest / longest) ** u, k = (2 * Math.PI) / long, way = -Math.PI / 2 + [0.52, -0.34, 0.18, -0.72][i % 4] * (0.75 + 0.9 * u) + (next() - 0.5) * (0.3 + 1.2 * u), steep = 0.1 - 0.036 * u;
    out.set([Math.cos(way) * k, Math.sin(way) * k, (steep / k) * (0.8 + 0.4 * next()), Math.sqrt(9.81 * k) * 0.62], 4 * i);
  }
  return out;
}

interface Program { id: WebGLProgram; at: (name: string) => WebGLUniformLocation | null }
const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);

export class Sea {
  readonly able: boolean;
  private readonly gl!: WebGL2RenderingContext;
  private programs!: Record<"lights" | "soften" | "seen", Program>;
  private targets: { id: WebGLFramebuffer; tex: WebGLTexture; w: number; h: number }[] = [];
  private mask!: WebGLTexture; private letters!: WebGLTexture;
  private readonly weather = weather(); private readonly drops = new Float32Array(4 * DROPS).fill(0); private nextDrop = 0;
  private w = 1; private h = 1; private dpr = 1; private half = false;
  private stands = [0, 0, 1, 1];
  /** How many lights are on the water. */
  count = 179_712;
  colours: Colours = { night: true, paper: [0.043, 0.051, 0.071], ink: [0.93, 0.945, 0.97], deep: [0.47, 0.33, 0.95], late: [0.2, 0.78, 0.92], star: [0.9, 0.97, 1] };
  /** From 0, nothing, to 1, all of it; and how much of the name's letters it draws. */
  shown = 1; glow = 1; letter = 1;
  /** How far its light has come on, from the horizon to the shore. */
  dawn = 1;
  /** How much of the name, and of the button, the water has to mirror. */
  mirrors: [name: number, button: number] = [1, 1];

  constructor(readonly canvas: HTMLCanvasElement) {
    const gl = hardware(canvas, "high-performance", false);
    this.able = gl !== null; if (!gl) return; this.gl = gl;
    this.half = gl.getExtension("EXT_color_buffer_float") !== null || gl.getExtension("EXT_color_buffer_half_float") !== null; gl.getExtension("OES_texture_float_linear");
    this.programs = { lights: this.program(LIGHTS_VS, LIGHTS_FS), soften: this.program(QUAD, SOFTEN), seen: this.program(QUAD, SEEN) };
    this.mask = gl.createTexture()!; this.letters = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, this.letters); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  }

  private program(vs: string, fs: string, kept?: string[]): Program {
    const { gl } = this, id = gl.createProgram()!; if (kept) gl.transformFeedbackVaryings(id, kept, gl.INTERLEAVED_ATTRIBS);
    for (const [kind, text] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]] as const) { const one = gl.createShader(kind)!; gl.shaderSource(one, text); gl.compileShader(one); if (!gl.getShaderParameter(one, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(one) ?? "shader"); gl.attachShader(id, one); }
    gl.linkProgram(id); if (!gl.getProgramParameter(id, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(id) ?? "program");
    const known = new Map<string, WebGLUniformLocation | null>();
    return { id, at: (name: string) => { if (!known.has(name)) known.set(name, gl.getUniformLocation(id, name)); return known.get(name)!; } };
  }

  resize(w: number, h: number, dpr: number): void {
    if (w === this.w && h === this.h && dpr === this.dpr && this.targets.length) return;
    const { gl } = this; this.w = w; this.h = h; this.dpr = dpr; this.canvas.width = Math.round(w * dpr); this.canvas.height = Math.round(h * dpr);
    for (const { id, tex } of this.targets) { gl.deleteFramebuffer(id); gl.deleteTexture(tex); }
    this.targets = [1, 2, 2, 5, 5, 12, 12].map((by) => {
      const tex = gl.createTexture()!, id = gl.createFramebuffer()!, tw = Math.max(2, Math.round((w * dpr) / by)), th = Math.max(2, Math.round((h * dpr) / by));
      gl.bindTexture(gl.TEXTURE_2D, tex); gl.texStorage2D(gl.TEXTURE_2D, 1, this.half ? gl.RGBA16F : gl.RGBA8, tw, th);
      for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
      gl.bindFramebuffer(gl.FRAMEBUFFER, id); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0); return { id, tex, w: tw, h: th };
    });
  }

  /** What stands over the water: the name and the button. */
  stand(name: Stands): void {
    const pen = document.createElement("canvas").getContext("2d")!, set = () => { pen.font = name.font; if ("letterSpacing" in pen) pen.letterSpacing = name.spacing; pen.textBaseline = "alphabetic"; };
    set(); const all = pen.measureText(name.text), low = pen.measureText("o"), pad = (low.actualBoundingBoxAscent + low.actualBoundingBoxDescent) * 0.5, box = { x: name.x - pad, y: name.base - all.actualBoundingBoxAscent - pad, w: all.width + 2 * pad, h: 0 };
    box.h = Math.max(name.base + pad, name.button ? name.button.y + name.button.h + pad * 0.6 : 0) - box.y; this.stands = [box.x, box.y, box.w, box.h];
    const draw = (scale: number, colour: string) => { pen.canvas.width = Math.round(box.w * scale); pen.canvas.height = Math.round(box.h * scale); pen.setTransform(scale, 0, 0, scale, -box.x * scale, -box.y * scale); set(); pen.fillStyle = colour; pen.fillText(name.text, name.x, name.base); };
    // The letters at the page's own fineness, where they are drawn here; and the same smaller, for the water to mirror, with the button.
    if (this.letter) { draw(Math.min(this.dpr, 4096 / box.w), "#f00"); this.load(this.letters, pen.canvas, false); }
    draw(Math.min(1, 1024 / box.w), "#f00"); if (name.button) { pen.globalCompositeOperation = "lighter"; pen.fillStyle = "#00f"; pen.beginPath(); pen.roundRect(name.button.x, name.button.y, name.button.w, name.button.h, name.button.r); pen.fill(); }
    this.load(this.mask, pen.canvas, true);
  }
  private load(tex: WebGLTexture, from: HTMLCanvasElement, levels: boolean): void {
    const { gl } = this; gl.bindTexture(gl.TEXTURE_2D, tex); gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, from); if (levels) gl.generateMipmap(gl.TEXTURE_2D);
    for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, levels ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]] as const) gl.texParameteri(gl.TEXTURE_2D, k, v);
  }

  /** Something touches the water at this place of the page, so hard. */
  drop(x: number, y: number, hard: number, eye: Eye, now: number): void {
    const under = y - eye.horizon; if (under < 6) return; const z = (eye.high * eye.lens) / under; if (z > 260) return;
    this.drops.set([((x - this.w / 2) * z) / eye.lens, z + eye.along, now, hard], 4 * this.nextDrop); this.nextDrop = (this.nextDrop + 1) % DROPS;
  }
  /** Whether rings are still going out. */
  stirred(now: number): boolean { for (let i = 0; i < DROPS; i += 1) if (this.drops[4 * i + 3] > 0 && now - this.drops[4 * i + 2] < 7) return true; return false; }

  /** What every program is told. */
  private tell({ id, at }: Program, now: number, eye: Eye): void {
    const { gl, w, h, dpr, colours: c } = this, drops = this.drops.slice(); for (let i = 0; i < DROPS; i += 1) { const age = now - drops[4 * i + 2]; if (age > 7 || age < 0) drops[4 * i + 3] = 0; drops[4 * i + 2] = age; }
    gl.useProgram(id); gl.uniform4f(at("frame"), w, h, dpr, c.night ? 1 : 0); gl.uniform1f(at("clock"), now % 3600); gl.uniform4fv(at("waves"), this.weather); gl.uniform4fv(at("drops"), drops); gl.uniform4fv(at("stands"), this.stands); gl.uniform4f(at("eye"), w, eye.horizon, eye.lens, eye.high); gl.uniform1f(at("away"), 420);
    gl.uniform3fv(at("deep"), c.deep); gl.uniform3fv(at("late"), c.late); gl.uniform3fv(at("star"), c.star); gl.uniform2f(at("there"), ...this.mirrors);
  }
  /** Every light where it is. */
  private lay(lights: Program, now: number, eye: Eye, kept = false): void {
    const { gl, w, h } = this, sea = Math.max(40, h - eye.horizon), near = (eye.lens * eye.high) / (sea * 1.1), far = (eye.lens * eye.high) / 1.1;
    this.tell(lights, now, eye); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, this.mask); gl.uniform1i(lights.at("mask"), 0); gl.uniform4f(lights.at("reach"), near, far, eye.along, w / eye.lens); gl.uniform4f(lights.at("grain"), 0.034, 0.5, 2.6, 1);
    if (kept) gl.beginTransformFeedback(gl.POINTS); gl.drawArrays(gl.POINTS, 0, this.count); if (kept) gl.endTransformFeedback();
  }
  /** The panes of glass that stand over it, and what they are made of (lib/river/panes): their edges have the light of the water beside them. */
  slabs: readonly Slab[] = []; ground: Rgb = [0, 0, 0];
  private glass: Program | null = null;
  /** (The water lies all about them, so their edges look less far for light than beside a river.) */
  private panes(eye: Eye, ends: number): void {
    const { gl, w, h, dpr } = this, { id, at } = (this.glass ??= this.program(SLABS, SLAB));
    gl.useProgram(id); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    [this.targets[6].tex, this.targets[4].tex].forEach((tex, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); }); gl.uniform1i(at("wide"), 0); gl.uniform1i(at("far"), 1);
    gl.uniform2f(at("res"), w, h); gl.uniform1f(at("dpr"), dpr); gl.uniform1f(at("dark"), this.colours.night ? 1 : 0); const [much, bent] = GAIN[this.colours.night ? "night" : "day"]; gl.uniform2f(at("gain"), much * this.shown * this.dawn, bent); gl.uniform3fv(at("ground"), this.ground);
    gl.uniform4f(at("room"), -1e4, eye.horizon - 20, 1e5, h); gl.uniform4f(at("edge"), 0.5, 60, 0.5, ends * 1.5);
    for (const one of this.slabs) { gl.uniform4f(at("box"), one.x, one.y, one.w, one.h); gl.uniform1f(at("bend"), Math.min(one.round, one.w / 2, one.h / 2)); for (const name of ["much", "near", "lit"] as const) gl.uniform1f(at(name), one[name]); gl.uniform1f(at("reach"), 0.42 * one.reach); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); }
    gl.disable(gl.BLEND); gl.activeTexture(gl.TEXTURE0);
  }
  private telling: Program | null = null;
  /** The lights, written down by the graphics card: eleven numbers for each. (`read`: or only tried, so that it is quick when it matters.) */
  private told(now: number, eye: Eye, read = true): Float32Array | null {
    const { gl, count } = this; if (!this.able || gl.isContextLost()) return null;
    const program = (this.telling ??= this.program(LIGHTS_VS, LIGHTS_FS, ["gl_Position", "tone", "told", "size"])), back = gl.createBuffer(), feed = gl.createTransformFeedback(), got = new Float32Array(11 * count);
    gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, back); gl.bufferData(gl.TRANSFORM_FEEDBACK_BUFFER, got.byteLength, gl.STREAM_READ);
    gl.useProgram(program.id); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, feed); gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, 0, back); gl.enable(gl.RASTERIZER_DISCARD);
    this.lay(program, now, eye, true); gl.disable(gl.RASTERIZER_DISCARD); gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    if (read) { gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, back); gl.getBufferSubData(gl.TRANSFORM_FEEDBACK_BUFFER, 0, got); gl.bindBuffer(gl.TRANSFORM_FEEDBACK_BUFFER, null); }
    gl.deleteBuffer(back); gl.deleteTransformFeedback(feed);
    return got;
  }
  /** It is going to be asked for its lights soon. */
  ready(now: number, eye: Eye): void { if (!this.telling) { this.told(now, eye, false); this.gl.flush(); } }
  /** Where every light is, how large and how bright, for something else to go on from: x, y, size, light, its place in the ramp of colors, how gray, 0, 0. */
  lights(now: number, eye: Eye): Float32Array {
    const { count, w, h, dpr } = this, out = new Float32Array(8 * count), got = this.told(now, eye); if (!got) return out;
    for (let i = 0; i < count; i += 1) {
      const x = got[11 * i], y = got[11 * i + 1], most = Math.max(got[11 * i + 4], got[11 * i + 5], got[11 * i + 6]); if (got[11 * i + 9] < 0.5 || Math.abs(x) > 1.6) continue;
      out[8 * i] = ((x + 1) / 2) * w; out[8 * i + 1] = ((1 - y) / 2) * h; out[8 * i + 2] = (0.4 * got[11 * i + 10]) / dpr;
      // (Both pictures are light on light, and each makes of it in its own way what a screen can show: so much there that it looks the same.)
      out[8 * i + 3] = this.colours.night ? -Math.log(1 - linear(1 - Math.exp(-1.6 * most))) * (0.95 - 0.35 * got[11 * i + 8]) : got[11 * i + 7];
      // (The water is drawn fuller than the ramp is, which makes the cyan near by a bluer one: the light goes on from there, by night a little less gray than none.)
      out[8 * i + 5] = this.colours.night ? -0.35 : 0;
      out[8 * i + 4] = this.colours.night ? got[11 * i + 8] * (1 - 0.24 * got[11 * i + 8]) : got[11 * i + 8];
    }
    return out;
  }

  /** One picture, `now` in seconds. */
  draw(now: number, eye: Eye, ends = 90): void {
    const { gl, colours: c } = this; if (!this.able || gl.isContextLost() || !this.targets.length) return;
    gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE); const [whole, ...soft] = this.targets;
    gl.bindFramebuffer(gl.FRAMEBUFFER, whole.id); gl.viewport(0, 0, whole.w, whole.h); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
    const { lights, soften, seen } = this.programs;
    this.lay(lights, now, eye);
    // (Its light is softened no higher over the water than it is looked at.)
    const high = this.letter ? 1 : Math.min(1, (this.h - eye.horizon + 290) / this.h); gl.enable(gl.SCISSOR_TEST);
    gl.disable(gl.BLEND); gl.useProgram(soften.id); gl.uniform1i(soften.at("from"), 0); let from = whole;
    for (let i = 0; i < soft.length; i += 2) for (const to of [soft[i], soft[i + 1]]) { gl.bindFramebuffer(gl.FRAMEBUFFER, to.id); gl.viewport(0, 0, to.w, to.h); gl.scissor(0, 0, to.w, Math.ceil(to.h * high)); gl.bindTexture(gl.TEXTURE_2D, from.tex); gl.uniform2f(soften.at("step1"), 1.4 / from.w, 1.4 / from.h); gl.drawArrays(gl.TRIANGLES, 0, 3); from = to; }
    gl.disable(gl.SCISSOR_TEST);
    this.tell(seen, now, eye); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    [whole.tex, soft[1].tex, soft[3].tex, soft[5].tex, this.letters].forEach((tex, i) => { gl.activeTexture(gl.TEXTURE0 + i); gl.bindTexture(gl.TEXTURE_2D, tex); }); ["sharp", "soft1", "soft2", "soft3", "letters"].forEach((name, i) => gl.uniform1i(seen.at(name), i));
    gl.uniform3fv(seen.at("paper"), c.paper); gl.uniform3fv(seen.at("ink"), c.ink); gl.uniform1f(seen.at("glow"), this.glow); gl.uniform1f(seen.at("shown"), this.shown); gl.uniform1f(seen.at("dawn"), this.dawn); gl.uniform1f(seen.at("said"), this.letter); gl.uniform4f(seen.at("ends"), 0, ends, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3); gl.activeTexture(gl.TEXTURE0);
    if (this.slabs.length) this.panes(eye, ends);
  }

  dispose(): void { if (this.able) this.gl.getExtension("WEBGL_lose_context")?.loseContext(); }
}
