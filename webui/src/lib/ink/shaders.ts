export const STOPS = 5;
export const FIELDS = 10;
/** How many grains a run of letters can come apart into, and how many runs' grains there is room for. */
export const GRAINS = 1024;
export const RUNS = 512;

const NOISE = `
uint pcg(uint v) { uint t = v*747796405u + 2891336453u, w = ((t >> ((t >> 28u) + 4u)) ^ t)*277803737u; return (w >> 22u) ^ w; }
float hash(vec2 q) { vec3 v = fract(vec3(q.xyx)*.1031); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y)*v.z); }
float noise(vec2 q) { vec2 i = floor(q), f = fract(q); f = f*f*(3. - 2.*f); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`;
// (From 2 on it is the second ramp, brass to pale gold.)
const TONE = `
uniform vec3 ramp[${2 * STOPS}];
vec3 tone(float at) { int own = at > 1.5 ? ${STOPS} : 0; float x = clamp(own > 0 ? at - 2. : at, 0., 1.)*float(${STOPS - 1}), i = floor(x); return mix(ramp[own + int(i)], ramp[own + int(min(i + 1., ${STOPS - 1}.))], x - i); }`;
// What is told of a word: where it was and is to be, which fields it goes between, when, in what colors, and what clips it.
const WORD = `
layout(location=0) in vec4 a;
layout(location=1) in vec4 b;
layout(location=2) in vec4 ra;
layout(location=3) in vec4 rb;
layout(location=4) in vec4 when;
layout(location=5) in vec4 ca;
layout(location=6) in vec4 cb;
layout(location=7) in vec4 heat;
layout(location=8) in vec4 clip;
layout(location=9) in vec4 grains;`;

export const PLACE = `#version 300 es
precision highp float;
precision highp int;
${WORD}
uniform vec2 res;
uniform float now;
out vec2 p;
flat out vec4 A, B, RA, RB, CA, CB, H, K;
flat out vec3 T;
void main() {
  float room = max(ra.w, rb.w), t = clamp((now - when.x)/max(when.y, 1e-3), 0., 1.);
  vec2 lo = min(a.xy, b.xy) - room, hi = max(a.xy + a.zw, b.xy + b.zw) + room, at = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  p = mix(lo, hi, at);
  A = a; B = b; RA = ra; RB = rb; CA = ca; CB = cb; H = heat; K = clip;
  T = vec3(t, when.z, when.w);
  gl_Position = now < when.x - 1e3 ? vec4(2., 2., 0., 1.) : vec4(p.x/res.x*2. - 1., 1. - p.y/res.y*2., 0., 1.);
}`;

// The letters themselves. They come apart grain by grain, the edge of what is left glowing, and are laid down again the
// same way: what is on its way in between is drawn as light (GRAIN).
export const INK = `#version 300 es
precision highp float;
precision highp int;
in vec2 p;
flat in vec4 A, B, RA, RB, CA, CB, H, K;
flat in vec3 T;
uniform sampler2D atlas;
uniform vec2 wide;
uniform float now, dpr;
out vec4 o;
${NOISE}
${TONE}
// How much of a place in its own box a run covers.
float run(vec4 r, vec2 size, vec2 q) {
  if (r.z <= 0. || any(lessThan(q, vec2(-r.w))) || any(greaterThan(q, size + r.w))) return 0.;
  return texture(atlas, (r.xy + q*r.z)/wide).r;
}
float glide(float v) { float w = 1. - v; return 1. - w*w*w; }
void main() {
  float t = T.x, kind = T.y, seed = T.z, em = H.w;
  if (kind > 2.5) { // the same word, elsewhere
    vec4 box = mix(A, B, glide(t));
    float b = run(RB, B.zw, (p - box.xy)/max(box.zw, vec2(1.))*B.zw);
    float open = smoothstep(K.x - K.z, K.x + K.z, p.y)*(1. - smoothstep(K.y - K.w, K.y + K.w, p.y)), al = mix(CA.a, CB.a, t)*b*open;
    o = vec4(mix(CA.rgb, CB.rgb, t)*al, al);
    return;
  }
  vec4 box = kind > .5 && kind < 1.5 ? B : A;
  float u = clamp((p.x - box.x)/max(kind < .5 ? max(A.z, B.z) : box.z, 1.), 0., 1.), sweep = min(.7, box.z/(em*11.)), at = clamp(t*(1. + sweep) - u*sweep, 0., 1.);
  // A letter goes where the grain is fine: a few grains to a stroke.
  float fine = max(.62, em*.028), n = .62*noise(p/fine + seed) + .38*noise(p/(fine*3.1) - seed);
  float gone = kind < .5 ? at*2.3 : kind > 1.5 ? at*1.7 : 9., lay = kind < .5 ? (at - .44)*2.1 : kind < 1.5 ? (at - .3)*1.7 : -9.;
  float left = 1. - smoothstep(n - .1, n + .16, gone - .12), come = smoothstep(n - .1, n + .16, lay);
  float la = kind > .5 && kind < 1.5 ? 0. : run(RA, A.zw, p - A.xy)*left, lb = kind > 1.5 ? 0. : run(RB, B.zw, p - B.xy)*come;
  float hotA = smoothstep(0., .3, gone), hotB = 1. - smoothstep(.45, 1.15, lay);
  vec3 hue = tone(mix(H.x, H.y, u));
  vec4 ga = vec4(mix(CA.rgb, hue, hotA*H.z), 1.)*CA.a*la, gb = vec4(mix(CB.rgb, hue, hotB*H.z), 1.)*CB.a*lb;
  float open = smoothstep(K.x - K.z, K.x + K.z, p.y)*(1. - smoothstep(K.y - K.w, K.y + K.w, p.y));
  o = (gb + ga*(1. - gb.a))*open;
}`;

// A word's ink on its way: each grain leaves the letter it was part of, is carried a little by a slow swirl, and comes to
// rest in a letter of the next. They keep their order from left to right, so that a letter becomes the one in its place.
export const GRAIN = `#version 300 es
precision highp float;
precision highp int;
${WORD}
uniform highp sampler2D seeds;
uniform vec2 res;
uniform float now, dpr, dark, most;
flat out vec4 c;
flat out float s, reach;
${NOISE}
${TONE}
const float PI = 3.14159265, TAU = 6.2831853;
uint sown;
float rnd() { sown = pcg(sown); return float(sown >> 8u)/16777216.; }
void main() {
  float t = (now - when.x)/max(when.y, 1e-3), kind = when.z, em = heat.w, many = grains.z;
  gl_Position = vec4(2., 2., 0., 1.); gl_PointSize = 1.; c = vec4(0.); s = 0.; reach = 0.;
  if (float(gl_VertexID) >= many || kind > 2.5 || t <= 0. || t >= 1.) return;
  // (So many of a run's grains as it is given, from all along it.)
  int i = int(float(gl_VertexID)*most/many);
  sown = uint(gl_VertexID)*7919u + uint(when.w*977.);
  float r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), q = float(gl_VertexID)/many;
  vec2 pa = a.xy + texelFetch(seeds, ivec2(i, int(grains.x)), 0).rg*a.zw, pb = b.xy + texelFetch(seeds, ivec2(i, int(grains.y)), 0).rg*b.zw;
  float long_ = kind > .5 && kind < 1.5 ? b.z : a.z, sweep = min(.7, long_/(em*11.)), at = clamp(t*(1. + sweep) - q*sweep, 0., 1.), g, light;
  float turn = TAU*(noise(pa*1.1/em + when.w) + .3*r3);
  vec2 swirl = vec2(cos(turn), sin(turn))*em, pos;
  if (kind < .5) {
    g = clamp((at - .04 - .2*r1)/.66, 0., 1.);
    float e = g*g*(3. - 2.*g);
    pos = mix(pa, pb, e) + swirl*(.05 + .34*r2*r2)*sin(PI*g);
    light = smoothstep(0., .14, g)*(1. - smoothstep(.84, 1., g));
  } else if (kind < 1.5) { // out of the end of what was written before it, as out of a pen
    g = clamp((at - .22*r1)/.74, 0., 1.);
    float e = 1. - pow(1. - g, 2.4);
    vec2 nib = vec2(b.x - em*.1, b.y + b.w*.62) + (vec2(r2, r3) - .5)*em*vec2(.5, .8);
    pos = mix(nib, pb, e) + swirl*.22*r4*sin(PI*g);
    light = smoothstep(0., .12, g)*(1. - smoothstep(.8, 1., g));
  } else {
    g = clamp((at*1.12 - .3*r1)/.8, 0., 1.);
    pos = pa + (vec2(.75 + .9*r2, -.2 - .75*r3) + swirl/em*.35)*em*g*g;
    light = smoothstep(0., .1, g)*pow(1. - g, 1.6);
  }
  if (light < .004) return;
  // (On paper they are ink: fine, thin, none larger than the rest, and each takes on its letter's own color as it settles there.)
  float star = step(.965, r4)*step(.5, dark), size = max(.42, em*.0165)*(1. + star*(.7 + .7*r1))*(dark > .5 ? 1. : .8);
  vec3 hue = tone(mix(heat.x, heat.y, clamp((pos.x - min(a.x, b.x))/max(1., max(a.z, b.z)), 0., 1.)));
  hue = mix(mix(ca.rgb, cb.rgb, step(.5, t)), hue, heat.z);
  if (dark > .5) hue = mix(hue, vec3(1.), .28 + .4*star); else { if (kind < 1.5) hue = mix(hue, cb.rgb, smoothstep(.45, .95, g)); light *= .62; }
  float open = smoothstep(clip.x - clip.z, clip.x + clip.z, pos.y)*(1. - smoothstep(clip.y - clip.w, clip.y + clip.w, pos.y));
  s = max(size*dpr, .5);
  reach = min(28., s*(dark > .5 ? 3.6 + 2.*star : 1.) + 1.);
  c = vec4(hue, light*open*(.86 + .14*r2)*min(1., size*dpr/s));
  gl_PointSize = 2.*reach + 1.;
  gl_Position = vec4(pos.x/res.x*2. - 1., 1. - pos.y/res.y*2., 0., 1.);
}`;
export const SPECK = `#version 300 es
precision highp float;
precision highp int;
flat in vec4 c;
flat in float s, reach;
uniform float dark;
out vec4 o;
void main() {
  float r = length((gl_PointCoord - .5)*(2.*reach + 1.)), core = clamp(s + .5 - r, 0., 1.);
  float halo = dark > .5 ? .2*exp(-r*r/(s*s*2.6)) : 0.;
  // On a dark page a grain is light, and adds to what is under it; on a light one it is ink.
  o = vec4(c.rgb, dark > .5 ? .35 : 1.)*c.a*(core + halo*(1. - core));
}`;
