import { STOPS } from "./colour";

/** How many places along a course its shape is told at, and how many facts about it come before them in its row. */
export const SAMPLES = 44;
export const HEAD = 6;
/** A light's color is one number: its place in the ramp, and over that, in steps of 2, how much of it is the second ramp's. This much is all of it. */
export const GOLD = 64;
/** What a light that runs in no course is told: it goes out where it is. */
export const NOWHERE = 65535;
/** Added to the number of its course for a light that was in it already, and at its place there, when the picture last changed. */
export const THERE = 16384;
export const BEATS = 8;
/** How many rings of touched light go out at once. */
export const RINGS = 8;
/** How many bodies at most the lights of a stream go around. */
export const STONES = 4;
/** How many words a braid tells apart, and how many layers it can go through. */
export const LANES = 8;
export const DEPTHS = 128;
/** The stretch in px that a unit is carried along the river, about its own layer's place, and the seconds that takes. */
export const REACH = 210;
export const SLOW = 19;
export const VARY = 11;

const NOISE = `
uint pcg(uint v) { uint t = v*747796405u + 2891336453u, w = ((t >> ((t >> 28u) + 4u)) ^ t)*277803737u; return (w >> 22u) ^ w; }
vec3 lean3(vec3 q) { ivec3 p = ivec3(q); uint h = pcg(uint(p.x)*1597334677u ^ uint(p.y)*3812015801u ^ uint(p.z)*2798796415u); return vec3(h & 1023u, (h >> 10u) & 1023u, (h >> 20u) & 1023u)/511.5 - 1.; }
// Which way smooth noise (simplex, so that it keeps no direction of its own) rises across a place.
vec2 slope(vec3 v) {
  vec3 i = floor(v + dot(v, vec3(1./3.))), x0 = v - i + dot(i, vec3(1./6.)), g = step(x0.yzx, x0.xyz), l = 1. - g, i1 = min(g.xyz, l.zxy), i2 = max(g.xyz, l.zxy);
  vec3 x1 = x0 - i1 + 1./6., x2 = x0 - i2 + 1./3., x3 = x0 - .5;
  vec4 w = max(.6 - vec4(dot(x0, x0), dot(x1, x1), dot(x2, x2), dot(x3, x3)), 0.), w3 = w*w*w, w4 = w3*w;
  vec3 g0 = lean3(i), g1 = lean3(i + i1), g2 = lean3(i + i2), g3 = lean3(i + 1.);
  vec4 d = w3*vec4(dot(g0, x0), dot(g1, x1), dot(g2, x2), dot(g3, x3));
  return 32.*(w4.x*g0.xy + w4.y*g1.xy + w4.z*g2.xy + w4.w*g3.xy - 8.*(d.x*x0.xy + d.y*x1.xy + d.z*x2.xy + d.w*x3.xy));
}`;

// A color as one number: how deep, and how much of it is gold.
const DYED = `
float dyed(float deep, float gold) { return clamp(deep, 0., 1.) + 2.*floor(clamp(gold, 0., 1.)*${(GOLD / 2).toFixed(1)} + .5); }
vec2 undyed(float hue) { return vec2(mod(hue, 2.), floor(hue*.5)/${(GOLD / 2).toFixed(1)}); }`;

// Where every light is this moment. It runs in a course: a unit of the model stays by its own layer's place in it, and any
// other light goes from one end to the other. While the picture changes, it is on its way from where it was seen last
// (a, tone0) to there. Nothing is drawn here: the places are written down, and drawn from as often as is needed.
export const PLACES = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 a;
layout(location=1) in vec4 tone0;
layout(location=2) in vec4 k;
layout(location=3) in uint course;
// Where it was a picture before it set out.
layout(location=4) in vec2 b;
// Where its cell is, in a field; how strongly its unit fired, in thousandths (over 1000: nobody knows; under 0: it has no unit), and 4096 times what was known of it before; its color.
layout(location=5) in vec4 pin;
uniform highp sampler2D ways, lanes;
uniform float u, time, layers, lively, swerve, depths, pour, paper;
uniform vec4 rings[${RINGS}];
// What stands in the river: where, how far around, and how much of it is there.
uniform vec4 stones[${STONES}];
uniform vec2 shift, hop;
// Where they are called from, how far that is heard, and how far they bow on their way, all to the same side. (Without a call each sets out in its own time.)
uniform vec4 call;
// What they were in goes on moving: out of this point, so much by the end of the run.
uniform vec3 flow;
// One over how long lies between those two places (0: not known), and the time since they set out: in seconds, and as the streams count it.
uniform vec3 ago;
// What is looked at was made for the model: about this place, so far around it, the lights are gold.
uniform vec4 leaf;
uniform mat3 view;
uniform float zoom;
out vec4 place;
out vec4 tone1;
const float PI = 3.14159265, TAU = 6.2831853;
${NOISE}
${DYED}
vec4 T(int x, int y) { return texelFetch(ways, ivec2(x, y), 0); }
// Where a course is at a place along it, and which way it goes there: a curve through its samples.
void way(int y, float at, out vec4 w, out vec2 t) {
  float f = clamp(at, 0., 1.)*float(${SAMPLES - 1});
  int i = min(int(f), ${SAMPLES - 2}), p = ${HEAD} + i;
  float m = f - float(i), m2 = m*m, m3 = m2*m;
  vec4 a = T(max(p - 1, ${HEAD}), y), b = T(p, y), c = T(p + 1, y), d = T(min(p + 2, ${HEAD + SAMPLES - 1}), y);
  w = vec4(.5*(2.*b.xy + (c.xy - a.xy)*m + (2.*a.xy - 5.*b.xy + 4.*c.xy - d.xy)*m2 + (3.*b.xy - a.xy - 3.*c.xy + d.xy)*m3), mix(b.zw, c.zw, m));
  t = (c.xy - a.xy) + 2.*(2.*a.xy - 5.*b.xy + 4.*c.xy - d.xy)*m + 3.*(3.*b.xy - a.xy - 3.*c.xy + d.xy)*m2;
  t = t/max(length(t), 1e-4);
}
// Where a light of rank 'rank' runs at a layer: with the word that has it there, or loose at either side with all the
// words that aren't told apart. Then the middle of its word's strand, and how far to either side that reaches.
vec3 lane(int depth, float rank, float wide, float stray) {
  vec4 all = texelFetch(lanes, ivec2(${LANES}, depth), 0);
  float before = all.x*.5;
  if (rank >= before) for (int i = 0; i < ${LANES}; i += 1) {
    vec4 one = texelFetch(lanes, ivec2(i, depth), 0);
    if (one.z > 0. && rank < before + one.z) return vec3(one.x + ((rank - before)/one.z*2. - 1.)*one.y, one.x, one.y);
    before += one.z;
  }
  return vec3(stray*wide, stray*wide, 400.);
}
// How far the slopes of a stream carry a light across it: they are long and run along it.
float bank(float run, float e, float deep) {
  return .135*slope(vec3((run - time*24.)/360., e/.62 + 9., time/19. + deep*.03)).y + .05*slope(vec3((run - time*32.)/170. + 31., e/.25, time/11. + deep*.05)).y;
}
uint seed;
float rnd() { seed = pcg(seed); return float(seed >> 8u)/16777216.; }
float bell(float p, float q) { return sqrt(-2.*log(1. - p*.99999))*cos(TAU*q); }
float glide(float v) { float w = 2. - 2.*v; return v < .5 ? 4.*v*v*v : 1. - w*w*w/2.; }
void main() {
  seed = uint(gl_VertexID) + 1u;
  float r0 = rnd(), r1 = rnd(), r2 = rnd(), r3 = rnd(), r4 = rnd(), r5 = rnd(), r6 = rnd(), r7 = rnd(), r8 = rnd(), r9 = rnd(), ra = rnd();
  float depth = k.x/max(layers - 1., 1.);
  vec2 pos0 = a.xy + shift, from = pos0 - flow.xy;
  pos0 += from*max(0., from.y)*flow.z*u;
  // What a light was doing it goes on with for a while, and the faster it was the sooner it has given that up: nothing that runs stops dead because the picture changes.
  vec2 had = (a.xy - b - hop)*ago.x;
  float fast = length(had);
  if (u < 1. && flow.z == 0. && fast > 1. && fast < 3000.) pos0 += had/fast*140.*(1. - exp(-fast*ago.y/140.));
  vec2 pos = pos0;
  bool over = false; float ebb = 1.;
  float size = .55, place_ = 0., light = 0., hue = tone0.x, pale = tone0.y, deep = tone0.z, long_ = 0., along = 0.;
  bool carried = false;
  int row = course != ${NOWHERE}u ? int(course & ${THERE - 1}u) : -1;
  if (row >= 0 && T(0, row).z > 2.5) {
    // In a field each keeps to its cell, hardly out of line, and breathes there. The harder its unit fired the larger and brighter it is.
    vec4 h0 = T(0, row), h1 = T(1, row), h2 = T(2, row);
    float cell = h0.y, q = k.y/255., seen = step(0., pin.z), fine = smoothstep(3., 8., cell);
    pos = pin.xy + (vec2(r4, r5) - .5)*cell*mix(.5, .16, fine) + vec2(0., h2.y*sin(TAU*(pin.x/780. - time/13.)));
    vec2 much = vec2(floor(pin.z/4096.), mod(pin.z, 4096.)), known = step(much, vec2(1000.)), has = known*clamp(much/1000., 0., 1.);
    float act = mix(has.x, has.y, h1.x), quiet = mix(.07 + .3*q*q*q, .035 + .05*q*q, mix(known.x, known.y, h1.x)), wide = mix(.55, clamp(cell*.19, .55, 2.2), fine);
    light = (quiet*mix(1., 3.4, fine) + mix(2.4, 3.1, fine)*pow(act, 2.4))*(1. + (.1 + .16*act)*sin(time*(.7 + 1.5*r1) + TAU*r0))*h1.z*seen;
    size = (wide + (mix(1.7, clamp(cell*.3, 1.6, 3.4), fine) - wide)*smoothstep(.05, .8, act))*h1.w;
    // (By day a light is drawn at two fifths of its size, and here it is all there is.)
    if (paper > .5) { size = .55 + (size - .6)/.42; light *= 1.35; }
    hue = pin.w; pale = h2.x; deep = 0.;
    place_ = r2;
  } else if (row >= 0) {
    int y = row;
    carried = course >= ${THERE}u && T(5, y).y > .5;
    vec4 h0 = T(0, y), h1 = T(1, y), h2 = T(2, y), h3 = T(3, y);
    float len = max(h0.x, 1.), at, seen, far = step(r7, .06)*step(.01, h0.w);
    bool own = h0.z > .5, braided = h0.z > 1.5;
    // Nothing that runs ends in a line across it: every thread of it goes out somewhere else.
    vec2 thread = .5 + .27*sin(r4*vec2(19., 23.) + float(y)*vec2(1.7, 2.9)) + .23*sin(r4*vec2(47., 41.) + float(y)*vec2(4.1, .8)), ends = h2.w*vec2(1., 1. + h3.w), from = ends*(1.25*thread*thread + .3*vec2(r5, r6));
    if (own) {
      at = (k.x + .5 + .75*bell(r0, r1))/layers;
      at = at < 0. ? -at*.5 : at > 1. ? 1. - (at - 1.)*.5 : at;
      float slow = ${SLOW}. + ${VARY}.*r2, phase = fract(time/slow + r3), was = phase - ago.z/slow;
      over = was < 0.; ebb = smoothstep(0., .16, 1. - phase)/max(smoothstep(0., .16, 1. - max(was, 0.)), .02);
      at += ${REACH}.*h0.y*(phase - .5)/len;
      seen = smoothstep(0., .16, phase)*smoothstep(0., .16, 1. - phase);
      if (braided) seen *= smoothstep(from.x, from.x + ends.x*1.1, at)*smoothstep(from.y, from.y + ends.y*1.1, 1. - at);
    } else { // (The middle of a stream runs faster than its sides.)
      float side = r4*2. - 1., swift = 1. + .35*(1. - side*side), was;
      at = fract(r3 + h0.y*swift); was = at - T(5, y).x*swift;
      over = was < 0.; ebb = smoothstep(0., .05, 1. - at)/max(smoothstep(0., .05, 1. - max(was, 0.)), .02);
      seen = smoothstep(from.x, from.x + ends.x*1.1, at)*smoothstep(from.y, from.y + ends.y*1.1, 1. - at);
    }
    vec4 w; vec2 t;
    way(y, at, w, t);
    vec2 n = own ? vec2(0., t.x < 0. ? -1. : 1.) : vec2(-t.y, t.x); // (A unit stands straight over or under the middle of the river, however it bends there: spread at a right angle to it, so wide a stream would fold over itself.)
    float loose = 0., across = mix(r4*2. - 1., bell(r4, r5)*(1. + 1.3*far), h0.w), off = across*w.z, mid = 0., side = h0.w > .5 ? 1e4 : max(w.z, .5);
    float rise = 0.;
    if (braided) { // a braid: the lights are shared out among the words of each layer, and go over from one to the next between layers (those that are often loose take their time)
      float f = clamp(clamp(at, 0., 1.)*max(depths - 1., 1.) + (r8 - .5)*mix(4., .9, smoothstep(.06, .42, min(r4, 1. - r4))), 0., max(depths - 1., 1.)), i = min(floor(f), max(depths - 2., 0.)), m = smoothstep(0., 1., f - i), stray = clamp(bell(r5, r1)*.5, -1.1, 1.1);
      vec3 l0 = lane(int(i), r4, w.z, stray), l1 = lane(int(i) + 1, r4, w.z, stray), l = mix(l0, l1, m);
      rise = (l1.x - l0.x)*6.*(f - i)*(1. - f + i)*(depths - 1.)/len;
      off = l.x; mid = l.y; side = max(l.z, .6);
      // (What no word has is a mist behind them, and no brighter than that.)
      loose = smoothstep(40., 380., side);
    }
    deep = bell(r8, r9);
    // The light gathers as it does on the floor of a pool: every light slides a little down a slope that itself drifts, and where slopes meet the lights lie in bright lines. A stream has banks, and its lines are long and fine and run along them, so however the light gathers in it, it is as wide as it was told all the way.
    float swirl = h3.z*(own ? min(1., w.z/26.) : 1.)*(1. - .88*loose);
    if (swirl > 0.) {
      bool banks = side < 390.;
      float run = at*len, e = (off - mid)/side;
      vec2 push;
      if (banks) push = vec2(0., -side*max(0., 1. - e*e)*bank(run, e, deep));
      else push = -(slope(vec3((run - time*7.)/210., off/92. + 9., time/21. + deep*.045))*vec2(14., 10.8) + slope(vec3((run - time*10.)/92. + 31., off/41., time/12. + deep*.07))*vec2(4.6, 3.8));
      // (Which way it goes on from here, for what is drawn along it.)
      if (banks && paper > .5) rise += swirl*(-side*max(0., 1. - e*e)*bank(run + 10., e, deep) - push.y)/10.;
      at += swirl*push.x/len; off += swirl*push.y;
      way(y, at, w, t);
      if (!own) n = vec2(-t.y, t.x);
    }
    if (side < 390.) off += bell(r6, r7)*min(.8, .03*side + .2);
    off += h2.y*(sin(TAU*(at*len/1060. - time/17.)) + .46*sin(TAU*(at*len/590. - time/11.5)));
    pos = w.xy + n*off + t*(at - clamp(at, 0., 1.))*len;
    // What stands in a stream is flowed around, as water goes around a stone: no light is under it, and past it they close up again.
    float near = 0.;
    for (int i = 0; i < ${STONES}; i += 1) {
      vec4 r = stones[i];
      if (r.w <= 0.) continue;
      // (About a neuron that is looked at each keeps its own distance, so that no edge is seen.)
      if (own) { vec2 d = pos - r.xy; float far_ = max(length(d), .01), R = r.z*mix(.8, 2.1, r5*r5); pos = r.xy + d/far_*sqrt(far_*far_ + R*R*r.w*exp(-far_*far_/(7.*R*R))); continue; }
      vec2 d = pos - r.xy; float x = dot(d, t), b = dot(d, n), much = r.w*exp(-x*x/(2.2*r.z*r.z)), far_ = sqrt(b*b + r.z*r.z*much);
      pos += n*(b < 0. ? abs(b) - far_ : far_ - b);
      rise -= sign(b)*x*much/(2.2*max(far_, 1.));
      near = max(near, much*exp(-b*b/(9.*r.z*r.z)));
    }
    place_ = clamp(at, 0., 1.);
    float q = k.y/255., star = step(.78, q)*step(r6, .15*(1. - step(.5, loose))), lit = star > .5 ? .9 + 2.6*pow(r6/.15, 6.) : (.05 + .3*q*q)*(1. + .1*far);
    size = star > .5 ? 1. + 1.35*pow(r6/.15, 3.) : .55;
    if (own && lively > 0.) { // how strongly each unit fired at the word in hand
      float act = k.z/255.;
      lit = mix(lit, .045 + 3.4*act*act*act, lively);
      size = mix(size, .5 + 2.3*act*act, lively);
    }
    // Of the lights that run here, as many are lit as the course says: a share is a number of lights, not how bright they are.
    float share = clamp((w.w*1.06 - r2)/.06, 0., 1.);
    // So many lights in so little room run together: where there are more than there is room for, each is dimmer.
    float crowd = len*2.*max(w.z, .8)/max(h3.y, 1.), room = own ? clamp((paper > .5 ? 2. : 3.1)*crowd, .14, 1.) : min(1., .9*crowd);
    light = lit*mix(room, 1., star*(own ? .12 : .7))*h1.z*share*seen*(1. - .66*loose)*(1. + .2*sin(time*(1. + 2.*r1) + TAU*r0));
    size = .5 + (size - .5)*h1.w;
    // (A light that goes over to another word goes steeply. Its thread leans that way and no more: laid along its own path it would lie across all the others.)
    // (It is as long as its way is straight.)
    if (paper > .5 && (!own || (braided && side < 390.)) && (star < .5 || r6 < .09)) {
      vec2 d = t + n*rise/(1. + abs(rise)/.55), t2; vec4 w2;
      way(y, at + 9./len, w2, t2);
      along = atan(d.y, d.x);
      long_ = clamp(sqrt(1.9/max(length(t2 - t)/9., 1e-4)), 5., max(6., 30. + 8.*deep));
      light *= (braided ? .32 : 1.)*(star > .5 ? .3 : 1.)/(1. + 1.8*rise*rise)*30./long_;
      size = .5 + .05*h1.w;
      long_ *= 1. - .7*near;
    }
    hue = own ? dyed(depth, h1.x > 1.5 ? 1. : 0.) : mix(h1.x, h1.y, clamp(at, 0., 1.));
    vec4 h4 = T(4, y);
    if (!own && h4.x + h4.y > 0.) { // so many of its lights are gold here: each turns at a place of its own, and what was brought along it is gold as far as that has come
      float s = clamp(at, 0., 1.), much = clamp(mix(h4.x, h4.y, smoothstep(.12, .96, s)), 0., 1.)*(1. - smoothstep(h4.z - .1, h4.z + .02, s + .05*(r5 - .5))), g = smoothstep(ra - .09, ra + .09, much*1.18 - .09);
      hue = dyed(mix(hue, mix(max(0., h4.w - .42), min(1., h4.w + .42), s), g), g);
    }
    pale = h2.x;
    if (h2.z > .5) {
      vec3 g = view*vec3(pos, 1.), g2 = view*vec3(pos + vec2(cos(along), sin(along)), 1.);
      if (g.z < .02) light = 0.;
      pos = g.xy/max(g.z, .02);
      if (long_ > 0.) { vec2 d = g2.xy/max(g2.z, .02) - pos; along = atan(d.y, d.x); long_ *= zoom/max(g.z, .02); }
      size *= zoom/max(g.z, .02);
      light *= clamp((g.z - .02)*4., 0., 1.);
    }
  }
  if (u < 1. && (pour > .5 || a.w < .0005)) { // it runs in from its beginning, brightest where it comes to; and so does a light that was out, instead of coming across the picture from where it last was
    // (A few run ahead, and the rest gather behind them: it has no edge.)
    float e = u*1.86 - place_ - .52*r2*r2;
    light *= smoothstep(0., .34, e)*(1. + 1.1*exp(-pow((e - .2)*5., 2.))*(1. - u));
  } else if (u < 1.) {
    float later = call.z > 0. ? .92*min(1., length(pos0 - call.xy)/call.z) + .08*r2 : r2*.6 + depth*.4, v = glide(clamp(u*1.55 - later*.55, 0., 1.));
    // (One that has come to its stream's end on the way begins again where the stream does, out of nothing: it is not carried back across the picture.)
    if (over) { v = 1.; light *= smoothstep(0., .7, u); }
    // (One that is carried along with its stream is where the stream is.)
    vec2 d = pos - pos0;
    if (!carried) pos = pos0 + d*v + vec2(-d.y, d.x)*(call.z > 0. ? call.w : .5*swerve*(r5 - .5))*sin(PI*v);
    size = mix(a.z, size, v);
    light = mix(a.w*min(ebb, 1.), light, v);
    vec2 dye = mix(undyed(tone0.x), undyed(hue), v);
    hue = dyed(dye.x, dye.y);
    pale = mix(tone0.y, pale, v);
    deep = mix(tone0.z, deep, v);
    // (On its way it is a light, and draws out again when it is there.)
    float was = floor(tone0.w/8.)*.5;
    if (carried) {} else if (v < .5) { along = mod(tone0.w, 8.) - PI; long_ = was*(1. - smoothstep(0., .2, v)); } else long_ *= smoothstep(.8, 1., v);
  }
  // Something was done near it: a ring goes out from there, and what it passes swells and gives way a little.
  for (int i = 0; i < ${RINGS}; i += 1) {
    vec4 r = rings[i];
    if (r.w <= 0.) continue;
    vec2 d = pos - r.xy; float far_ = length(d), e = (far_ - r.z)/(16. + .085*r.z), w = r.w*exp(-e*e);
    light *= 1. + 3.4*w; size += .4*w; pos += d/max(far_, 1.)*9.*w;
  }
  if (leaf.w > .003) { // (each light is one or the other, and the fewer of them are the farther off)
    vec2 dye = undyed(hue); float off = length(pos - leaf.xy)/leaf.z, near = exp(-off*off), g = smoothstep(ra - .09, ra + .09, leaf.w*near*1.18 - .09);
    hue = dyed(mix(dye.x, mix(.2, .95, near), g), max(dye.y, g));
  }
  place = vec4(pos, size, light);
  // (How long its thread is, in half px, and which way it lies.)
  tone1 = vec4(hue, pale, deep, floor(min(long_, 100.)*2.)*8. + along + PI);
  gl_Position = vec4(0.);
}`;
export const NONE = `#version 300 es
precision mediump float;
out vec4 o;
void main() { o = vec4(0.); }`;

const TONE = `
uniform vec3 pal[${STOPS * 2}];
uniform vec3 grey;
vec3 tone(float hue, float pale) {
  float gold = min(1., floor(hue*.5)/${(GOLD / 2).toFixed(1)}), at = clamp(mod(hue, 2.), 0., 1.)*float(${STOPS - 1}), lo = floor(at);
  int a = int(lo), b = int(min(lo + 1., ${STOPS - 1}.));
  vec3 own = mix(pal[a], pal[b], at - lo);
  if (gold > 0.) own = mix(own, mix(pal[${STOPS} + a], pal[${STOPS} + b], at - lo), gold);
  return mix(own, grey, pale);
}`;

// The glass: what is under it spreads from its middle and grows, and the colors part a little toward its rim, as they do in one.
const LENS = `
uniform vec4 lens;
float through(vec2 pos, float bend, out vec2 seen, out float grow) {
  seen = pos; grow = 1.;
  if (lens.w <= 0.) return 0.;
  vec2 o = pos - lens.xy;
  float q = length(o)/lens.z;
  if (q >= 1.) return 0.;
  float k = lens.w*bend, d = k*q + 1.;
  seen = lens.xy + o*(q > 1e-4 ? (k + 1.)/d : 1.);
  grow = (k + 1.)/(d*d);
  return smoothstep(0., .3, 1. - q);
}`;

export const LIGHTS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 place;
layout(location=1) in vec4 tone1;
layout(location=2) in vec4 k;
uniform vec2 res, lean;
uniform float dpr, alpha, beatBy, blur, dim, paper;
uniform vec2 front;
uniform float beats[${BEATS}];
uniform int part, beating;
flat out vec4 c;
flat out float s, kind, reach, ring;
${TONE}
${LENS}
void main() {
  gl_Position = vec4(2., 2., 0., 1.); gl_PointSize = 1.;
  vec2 pos = place.xy + lean*tone1.z, seen;
  // (Part 4 is all of them in one, where the colors don't part. Those that aren't this part's, or are out, need no more.)
  bool under = lens.w > 0. && length(pos - lens.xy) < lens.z;
  if (place.w*alpha < .0005 || (part == 0 ? under : part < 4 && !under)) return;
  // (On paper the colors don't part: there they would leave brown edges.)
  float apart = paper > .5 ? 0. : .07, size = place.z*(1. + .16*clamp(tone1.z, -2., 2.)), light = place.w, grow, bend = part == 1 ? 1. - apart : part == 3 ? 1. + apart : 1.;
  float near = through(pos, bend, seen, grow);
  if (under) { pos = seen; size = mix(size, clamp(size*grow*.92, size, 10.5), near); light *= mix(1., .5 + .5*min(grow, 2.), near); }
  float beat = 0., h = mod(tone1.x, 2.);
  for (int i = 0; i < beating; i += 1) { float e = (h - beats[i])*6.; beat += exp(-e*e); }
  // (How far a model has come glows: ahead of it that is soon over, behind it the lights that have just woken cool down slowly.)
  float past = h - front.x, glow = front.y > 0. ? front.y*exp(-past*past*(past > 0. ? 520. : 46.)) : 0.;
  light *= (1. + beatBy*min(beat, 1.6) + glow)*alpha;
  if (dim > 0.) light *= 1. - dim*(under ? 0. : 1.);
  // (By day the lights of a stream are threads in it, and only its stars are lights.)
  if (paper > .5 && !under) { light *= 1. - smoothstep(2., 9., floor(tone1.w/8.)*.5); size = .6 + (size - .55)*.42; }
  kind = k.w;
  // Near or far from what the eye is on, a bright light opens into a disc.
  float out_ = under || paper > .5 ? 0. : blur*smoothstep(.95, 2.6, abs(tone1.z))*smoothstep(.9, 1.6, place.z);
  float px = size*dpr, open = px + out_*dpr;
  s = max(open, .5);
  light *= min(1., (px*px)/(s*s)*(1. + 1.6*step(.01, out_)));
  if (light < .003) return;
  ring = clamp(out_*dpr/6., 0., 1.);
  // (Nothing of a light reaches farther out than half a px past its side, but for a diamond's corners.)
  reach = kind > 1.5 && s >= 1.6 ? s + 1. : s;
  vec3 hue = tone(tone1.x, tone1.y);
  vec3 only = part == 0 || part == 4 ? vec3(1.) : part == 1 ? vec3(1., 0., 0.) : part == 2 ? vec3(0., 1., 0.) : vec3(0., 0., 1.);
  c = vec4(hue*only, light);
  gl_PointSize = min(2.*reach + 1., 64.);
  gl_Position = vec4(pos.x/res.x*2. - 1., 1. - pos.y/res.y*2., 0., 1.);
}`;

export const LIGHT = `#version 300 es
precision highp float;
precision highp int;
flat in vec4 c;
flat in float s, kind, reach, ring;
uniform int part;
uniform float paper;
out vec4 o;
void main() {
  vec2 p = (gl_PointCoord - .5)*(2.*reach + 1.);
  float cov, share = part == 0 || part == 4 ? 1. : 1./3.;
  if (s < 1.6) cov = clamp(s + .5 - abs(p.x), 0., 1.)*clamp(s + .5 - abs(p.y), 0., 1.);
  else if (kind < .5 || ring > 0.) cov = clamp(s + .5 - length(p), 0., 1.);
  else { // an attention neuron is a rounded square, a query neuron a diamond
    float side = kind > 1.5 ? s*.9 : s*.94, rad = side*.5;
    vec2 z = kind > 1.5 ? vec2(p.x + p.y, p.y - p.x)*.70710678 : p, e = abs(z) - side + rad;
    cov = clamp(.5 - (length(max(e, 0.)) + min(max(e.x, e.y), 0.) - rad), 0., 1.);
  }
  if (ring > 0.) cov *= mix(1., .62 + .75*smoothstep(.55, .95, length(p)/s), ring);
  // On paper a large light, under the glass, is a bead of colored glass: deeper toward its rim, with the sky in it on one side and the light it has gathered on the other.
  if (paper > .5 && s > 4.) {
    vec2 q = p/s; float r2 = dot(q, q), as = smoothstep(4., 6.4, s)*(1. - ring);
    float sky = exp(-dot(q - vec2(-.34, -.4), q - vec2(-.34, -.4))*13.), hot = exp(-dot(q - vec2(.3, .36), q - vec2(.3, .36))*5.);
    cov *= mix(1., clamp(.92 + .75*r2*r2 - .95*sky - .5*hot, 0., 2.), as);
  }
  o = vec4(c.rgb, share)*c.a*cov;
}`;

// By day a stream is made of threads: every fine light in it is drawn out along its way, and is nothing at either end.
export const THREADS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 place;
layout(location=1) in vec4 tone1;
uniform vec2 res, lean;
uniform float dpr, alpha, beatBy, dim;
uniform float beats[${BEATS}];
uniform int beating;
flat out vec4 c;
out vec2 p;
${TONE}
${LENS}
void main() {
  gl_Position = vec4(2., 2., 0., 1.);
  float half_ = floor(tone1.w/8.)*.5, way = mod(tone1.w, 8.) - 3.14159265, light = place.w*smoothstep(2., 9., half_);
  if (light < .002) return;
  vec2 pos = place.xy + lean*tone1.z, t = vec2(cos(way), sin(way)), at = vec2(gl_VertexID & 1, gl_VertexID >> 1)*2. - 1.;
  if (lens.w > 0. && length(pos - lens.xy) < lens.z) return;
  float beat = 0., h = mod(tone1.x, 2.);
  for (int i = 0; i < beating; i += 1) { float e = (h - beats[i])*6.; beat += exp(-e*e); }
  float wide = .5;
  p = at*vec2(1., 2.4);
  c = vec4(tone(tone1.x, tone1.y), light*(1. + beatBy*min(beat, 1.6))*alpha*(1. - dim)*.14);
  pos += t*at.x*half_ + vec2(-t.y, t.x)*at.y*wide*2.4;
  gl_Position = vec4(pos.x/res.x*2. - 1., 1. - pos.y/res.y*2., 0., 1.);
}`;
export const THREAD = `#version 300 es
precision highp float;
precision highp int;
flat in vec4 c;
in vec2 p;
out vec4 o;
void main() { float e = 1. - p.x*p.x; o = vec4(c.rgb, 1.)*c.a*e*e*exp(-p.y*p.y); }`;

// The bed of a course: a fine line down its middle, so that one with hardly a light in it can still be followed.
export const BEDS = `#version 300 es
precision highp float;
precision highp int;
uniform highp sampler2D ways;
uniform mat3 view;
uniform vec2 res;
uniform float alpha, dpr, paper;
uniform vec4 stones[${STONES}];
out vec4 c;
out float v;
out float half_;
${TONE}
${LENS}
vec4 T(int x, int y) { return texelFetch(ways, ivec2(x, y), 0); }
void main() {
  int y = gl_InstanceID, i = gl_VertexID >> 1;
  float side = float((gl_VertexID & 1)*2 - 1), f = float(i)/3., at = f/float(${SAMPLES - 1});
  int p = ${HEAD} + min(int(f), ${SAMPLES - 2});
  float m = f - floor(min(f, float(${SAMPLES - 2}) + .999)), m2 = m*m, m3 = m2*m;
  if (int(f) >= ${SAMPLES - 1}) m = 1., m2 = 1., m3 = 1.;
  vec4 a = T(max(p - 1, ${HEAD}), y), b = T(p, y), cc = T(p + 1, y), d = T(min(p + 2, ${HEAD + SAMPLES - 1}), y);
  vec2 pos = .5*(2.*b.xy + (cc.xy - a.xy)*m + (2.*a.xy - 5.*b.xy + 4.*cc.xy - d.xy)*m2 + (3.*b.xy - a.xy - 3.*cc.xy + d.xy)*m3), t = (cc.xy - a.xy) + 2.*(2.*a.xy - 5.*b.xy + 4.*cc.xy - d.xy)*m + 3.*(3.*b.xy - a.xy - 3.*cc.xy + d.xy)*m2;
  t = t/max(length(t), 1e-4);
  vec2 w = mix(b.zw, cc.zw, m);
  vec4 h1 = T(1, y), h2 = T(2, y), h3 = T(3, y);
  half_ = max(.4, min(w.x, .7)) + 1./dpr;
  v = side*half_;
  float ends = smoothstep(0., h2.w, at)*smoothstep(0., h2.w, 1. - at), g = 1.;
  // (It is as wide on the screen however far off the map is.)
  if (h2.z > .5) { vec3 q = view*vec3(pos, 1.), n = view*vec3(pos + t, 1.); g = max(q.z, .02); pos = q.xy/g; t = n.xy/max(n.z, .02) - pos; t /= max(length(t), 1e-6); }
  pos += vec2(-t.y, t.x)*v;
  vec4 h4 = T(4, y);
  vec3 own = tone(mix(h1.x, h1.y, at), h2.x);
  if (h4.x + h4.y > 0.) {
    float gold = clamp(mix(h4.x, h4.y, smoothstep(.12, .96, at)), 0., 1.)*(1. - smoothstep(h4.z - .1, h4.z + .02, at));
    own = mix(own, tone(mix(max(0., h4.w - .42), min(1., h4.w + .42), at) + ${GOLD}., h2.x), gold);
    own = mix(own, vec3(dot(own, vec3(.3, .59, .11))), paper*1.8*gold*(1. - gold)); // (blue and gold are green on paper)
  }
  for (int n = 0; n < ${STONES}; n += 1) { vec4 r = stones[n]; vec2 off = pos - r.xy; ends *= 1. - r.w*smoothstep(2.9, 1.2, length(off)/max(r.z, 1.)); }
  c = vec4(own, h3.x*(paper > .5 ? 2.6 : 1.)*ends*alpha*clamp((g - .02)*4., 0., 1.)*smoothstep(0., .02, w.y));
  gl_Position = h3.x < .002 ? vec4(2., 2., 0., 1.) : vec4(pos.x/res.x*2. - 1., 1. - pos.y/res.y*2., 0., 1.);
}`;
export const BED = `#version 300 es
precision highp float;
precision highp int;
in vec4 c;
in float v;
in float half_;
uniform float dpr;
out vec4 o;
void main() { o = vec4(c.rgb, 1.)*c.a*clamp((half_ - abs(v))*dpr, 0., 1.); }`;

// The units that are looked at, one by one: a shape for each kind, the light about it, and the way it has come from the stream.
export const MARKS = `#version 300 es
precision highp float;
precision highp int;
layout(location=0) in vec4 a;
layout(location=1) in vec4 b;
layout(location=2) in vec4 stem;
uniform vec2 res;
uniform highp float dpr, solid;
uniform float alpha;
uniform int part;
flat out vec4 c, B;
flat out vec2 stands;
flat out float s, seed;
out vec2 p;
${TONE}
${LENS}
void main() {
  vec2 at = vec2(gl_VertexID & 1, gl_VertexID >> 1), own; float grow;
  c = vec4(tone(b.y, b.w), b.z*alpha);
  seed = stem.w;
  float near = through(a.xy, 1., own, grow);
  B = b; s = a.z*mix(1., clamp(grow*.6, 1., 1.9), near*step(1.5, length(a.xy - lens.xy)));
  vec2 pos;
  if (part == 0) {
    vec2 from = stem.xy, d = a.xy - from;
    float n = length(d), wide = max(2.5, a.z*1.1);
    vec2 t = n > .5 ? d/n : vec2(0., -1.), side = vec2(-t.y, t.x);
    p = vec2((at.x*2. - 1.)*wide, at.y);
    pos = from + t*n*at.y + side*p.x;
    if (n < 2. || stem.z <= 0.) pos = vec2(-1e5);
    c.a *= stem.z;
  } else { p = (at*2. - 1.)*((b.x < .5 ? vec2(s) : b.x > 2.5 && b.x < 3.5 ? vec2(s*1.5, s*.56) : vec2(s*1.35)) + (solid < 0. ? 46. : 3.)); pos = own + p; }
  stands = own;
  gl_Position = vec4(pos.x/res.x*2. - 1., 1. - pos.y/res.y*2., 0., 1.);
}`;
// A neuron is a small body in the river. The model's own are glass: what is behind them is seen through them, bent, and
// the river's own lights drift inside. One that was made for the model is beaten gold. Both mirror what is around them, so
// that whatever passes by goes over them too; and they rock a little, as anything afloat does.
export const MARK = `#version 300 es
precision highp float;
precision highp int;
flat in vec4 c, B;
flat in vec2 stands;
flat in float s, seed;
in vec2 p;
uniform float dpr, solid, time, haze;
uniform vec2 res;
uniform int part;
uniform sampler2D near, wide;
out vec4 o;
float some(vec2 q) { vec3 v = fract(vec3(q.xyx)*.1031); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y)*v.z); }
float both(float a, float b, float r) { float h = max(r - abs(a - b), 0.)/r; return max(a, b) + h*h*r*.25; }
// How far outside of its edge a place is: a dot, a tile, a diamond, a slab, and the diamond's lower and its upper half.
float outside(vec2 q) {
  float kind = B.x;
  if (kind < .5) return length(q) - s;
  if (kind > 3.5) { // half of the diamond, all three of its corners round
    float h = s*1.0135; q = vec2(abs(q.x), s*.4735 - (kind > 4.5 ? -q.y : q.y));
    vec2 a = q - h*clamp((q.x + q.y)/(2.*h), 0., 1.), b = q - vec2(clamp(q.x, 0., h), h), m = min(vec2(dot(a, a), h*(q.y - q.x)), vec2(dot(b, b), h - q.y));
    return -sqrt(m.x)*sign(m.y) - s*.26;
  }
  vec2 half_ = kind > 2.5 ? vec2(s*1.5, s*.56) : vec2(s*.92), z = kind > 1.5 && kind < 2.5 ? vec2(q.x + q.y, q.y - q.x)*.70710678 : q;
  float r = kind > 2.5 ? s*.5 : s*(kind > 1.5 ? .26 : .42); vec2 e = abs(z) - half_ + r;
  return length(max(e, 0.)) + min(both(e.x, e.y, s*.3), 0.) - r;
}
// The lights in a vessel: few of them large, and all of them on their way.
float motes(vec2 q) {
  const float cell = 3.3;
  vec2 i = floor(q/cell); float all = 0.;
  for (int a = -1; a <= 1; a += 1) for (int b = -1; b <= 1; b += 1) {
    vec2 at = i + vec2(a, b); float r = some(at), t = some(at + 71.7), z = some(at + 23.1);
    if (some(at + 9.4) < .3) continue;
    float e = length(q - (at + .5 + .42*(vec2(r, t)*2. - 1.))*cell)/mix(.34, .95, z*z*z);
    all = 1. - (1. - all)*(1. - (.7 + .3*sin(time*(.6 + r) + 6.28*t))*(exp(-e*e) + .22*exp(-e*e*.19)));
  }
  return all;
}
vec4 there(sampler2D from, vec2 q) { return texture(from, vec2(q.x/res.x, 1. - q.y/res.y)); }
// On paper: the color of what is there, as far as there is any.
vec3 inked(vec4 g, float by) { return mix(vec3(1.), g.rgb/max(g.a, 1e-4), 1. - exp(-g.a*by)); }
void main() {
  if (part == 0) { // what a spark leaves behind it: fine, and brightest where it is now
    float e = abs(p.x), w = mix(.35, 1., p.y*p.y);
    o = vec4(c.rgb, 1.)*c.a*.34*p.y*p.y*(exp(-e*e/(w*w*.8)) + .16*exp(-e*e/(w*w*7.)));
    return;
  }
  float d = outside(p), cov = smoothstep(.8, -.8, d*dpr);
  // The light it gives off.
  if (solid >= 0. && solid <= 1.) { o = vec4(c.rgb, 1.)*c.a*solid*cov*(1. + .55*smoothstep(0., -s, d)); return; }
  bool gold = B.y > 1.5, day = solid > 1., half_ = B.x > 3.5;
  float off = max(d, 0.);
  // (Without the glow of what is about it, which would lie over it like a fog. Its own goes out from it, by its shape.)
  vec3 own = c.rgb, shines = own*c.a*(.22*exp(-off/3.6) + .05*exp(-off/10.) + .008*exp(-off/24.))*smoothstep(46., 14., off);
  // (Most of what is drawn for it lies outside of it, and nothing of the rest is seen there.)
  if (cov <= 0.) { o = day ? vec4(0.) : vec4(shines, 0.); return; }
  // Drawn as the river draws its own larger lights, whatever its shape: seen through, faint in the middle and brighter toward a soft edge.
  vec2 from = p - (half_ ? vec2(0., B.x > 4.5 ? .12 : -.12)*s : vec2(0.)), e = vec2(.6, 0.), edge = vec2(outside(p + e.xy) - outside(p - e.xy), outside(p + e.yx) - outside(p - e.yx));
  // (A small one is fuller: there is little of it to see through.)
  float small = smoothstep(26., 9., s), core = B.x < .5 ? s : half_ ? s*.68 : s*.92, q = clamp(1. + d/core, 0., 1.), rim = smoothstep(.4, 1., q), inner = smoothstep(0., -core*.4, d);
  // It is round to the light around it: which way a place faces turns all the way around, along a straight edge too.
  vec2 faces = edge/max(length(edge), .35)*.5 + from/max(length(from), s*.25)*.5; faces /= max(length(faces), .3);
  // The side the river's light comes from is lit, and the other falls away. Alone in the dark it is lit a little from above.
  vec4 comes = vec4(0.); vec2 all = vec2(0.);
  for (int i = 0; i < 10; i += 1) {
    float turn = 6.2831853*(float(i) + .5)/10., k = max(dot(faces, vec2(cos(turn), sin(turn))), 0.); k *= k;
    vec3 from_ = there(wide, stands + vec2(cos(turn), sin(turn))*(s*1.25 + 12.)).rgb; float much = max(from_.r, max(from_.g, from_.b));
    comes += vec4(from_, much)*k; all += vec2(much*.1, k);
  }
  comes /= max(all.y, .01);
  float lit = mix(.5 - .34*dot(faces, vec2(.42, .9)), smoothstep(.2, 1.75, comes.w/(all.x + .004)), smoothstep(.004, .05, all.x));
  // Fine lights go through it the way the river's do, closer together where it is gold.
  vec2 grain = p + 137.*vec2(fract(seed*7.13), fract(seed*3.77)) + time*vec2(-2.4, .5);
  float held = inner > 0. ? inner*motes(gold ? grain*1.2 : grain*.92) : 0.;
  if (day) {
    o = vec4(own, 1.)*cov*c.a*(.95 + rim*mix(.8, 6., lit))*(1. - .5*held);
    return;
  }
  vec3 seen = own*(mix(gold ? .56 : .50, .74, small) + rim*mix(.20, .95, lit)) + mix(own, vec3(1.), gold ? .3 : .5)*held*.7 + mix(own*comes.w, comes.rgb, .5)*rim*lit*.55;
  float here = clamp(c.a*.86, 0., 1.), hides = gold ? .93 : .74;
  o = vec4((seen*mix(.55, 1., here)*(1. + .5*max(0., c.a - 1.6)) - there(near, stands + p).rgb*haze*hides)*cov*here + shines*(1. - cov), cov*here*hides);
}`;

export const WHOLE = `#version 300 es
out vec2 uv;
void main() { vec2 p = vec2(gl_VertexID == 1 ? 3. : -1., gl_VertexID == 2 ? 3. : -1.); uv = p*.5 + .5; gl_Position = vec4(p, 0., 1.); }`;
// Light spreads in an eye and in a camera: the picture is taken down in size a few times over and laid back up.
export const DOWN = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D from;
uniform vec2 px;
out vec4 o;
void main() { o = (texture(from, uv)*4. + texture(from, uv + px*vec2(-1., -1.)) + texture(from, uv + px*vec2(1., -1.)) + texture(from, uv + px*vec2(-1., 1.)) + texture(from, uv + px*vec2(1., 1.)))/8.; }`;
export const UP = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D from;
uniform vec2 px;
uniform float by;
out vec4 o;
void main() {
  vec4 m = texture(from, uv + px*vec2(-2., 0.)) + texture(from, uv + px*vec2(2., 0.)) + texture(from, uv + px*vec2(0., -2.)) + texture(from, uv + px*vec2(0., 2.));
  m += 2.*(texture(from, uv + px*vec2(-1., 1.)) + texture(from, uv + px*vec2(1., 1.)) + texture(from, uv + px*vec2(-1., -1.)) + texture(from, uv + px*vec2(1., -1.)));
  o = m/12.*by;
}`;

// All of it together, as it is seen. On a dark page light is added to light. By day the same light is color on the paper:
// a thin veil where much of it is, a glow about it, and the lights themselves in it. However much of it there is, it gets
// no deeper than its own color, so that it stays as light on white as it is on black.
export const SEEN = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D sharp, glow, far;
uniform vec2 res;
uniform float dark, haze, dpr, noise, clear, airy;
uniform vec4 lens, edge, room;
uniform vec3 ink;
out vec4 o;
// (The river of a model is dust, and it is the glow about it that makes one thing of it. A stream's threads do that themselves.)
vec3 day(vec4 point, vec4 near, vec4 veil) {
  vec3 seen = mix(vec3(1.), veil.rgb/max(veil.a, 1e-4), (1. - exp(-veil.a*mix(.06, .18, airy)))*mix(.35, .5, airy));
  seen = mix(seen, near.rgb/max(near.a, 1e-4), (1. - exp(-near.a*mix(.1, .45, airy)))*mix(.35, .5, airy));
  return mix(seen, point.rgb/max(point.a, 1e-4), mix((1. - exp(-point.a*1.1))*.6, 1., smoothstep(5., 9., point.a)));
}
vec3 encode(vec3 v) { return mix(12.92*v, 1.055*pow(max(v, vec3(1e-6)), vec3(1./2.4)) - .055, step(.0031308, v)); }
float hash(vec2 q) { vec3 v = fract(vec3(q.xyx)*.1031); v += dot(v, v.yzx + 33.33); return fract((v.x + v.y)*v.z); }
// A bright stretch of a ball's edge: between two angles about 'at', soft at both ends, 'wide' across.
float glint(vec2 q, float r, vec2 at, float reach, float where_, float wide) {
  float side = dot(q/max(r, .001), at), e = (r - where_)/wide;
  return smoothstep(reach, 1., side)*exp(-e*e);
}
void main() {
  vec4 point = texture(sharp, uv), near = texture(glow, uv);
  vec2 p = vec2(uv.x, 1. - uv.y)*res;
  vec4 out_ = clamp(vec4(room.xy - p, p - room.zw)/max(edge, vec4(.5)), 0., 1.);
  out_ = 1. - out_*out_*(3. - 2.*out_);
  float there = out_.x*out_.y*out_.z*out_.w;
  // (Most of a picture is empty. So little light as this comes to nothing below.)
  if (lens.w <= 0. && (dark > .5 ? max(point.r + near.r*haze, max(point.g + near.g*haze, point.b + near.b*haze)) : max(point.a, max(near.a, texture(far, uv).a)))*there < 1e-4) { o = vec4(0.); return; }
  vec3 seen = dark > .5 ? 1. - exp(-(point.rgb + near.rgb*haze)*there) : pow(day(point*there, near*there, texture(far, uv)*there), vec3(2.2));
  if (lens.w > 0.) {
    vec2 q = (p - lens.xy)/lens.z;
    float r = length(q), px = 1./(lens.z*dpr);
    if (r < 1.) {
      float h = sqrt(max(0., 1. - r*r*.9)), fres = .035 + .965*pow(1. - h, 4.2);
      vec2 sun = normalize(vec2(-.62, -.78));
      float sky = glint(q, r, sun, .62, .885, .028) + .22*glint(q, r, sun, .2, .80, .11), low = glint(q, r, -sun, .8, .91, .02);
      float rim = smoothstep(.86, .995, r), edge = smoothstep(1. - 2.6*px - .012, 1. - .8*px, r), side = dot(q/max(r, .001), normalize(vec2(-.6, -.8)));
      // Light that comes in on one side of a ball gathers inside the other.
      float arc = exp(-pow((r - .925)/.035, 2.))*pow(max(0., -side), 5.);
      if (dark > .5) {
        seen *= 1. - .45*rim*rim;
        // (A large clear one has a thinner skin: its streams are what is seen, not its shine.)
        // (What it mirrors is a night sky: blue, and near white only along the very edge.)
        vec3 air = ink*mix(vec3(.5, .68, 1.12), vec3(.86, .93, 1.05), edge);
        seen += air*(sky*mix(.30, .085, clear) + low*mix(.10, .05, clear) + mix(.15, .055, clear)*fres*(.6 - .4*q.y) + edge*(.34 + .26*side)*mix(1., .8, clear)) + mix(air, seen, .5)*arc*mix(.2, .07, clear);
      } else {
        seen *= 1. - vec3(.30, .26, .20)*(.5*rim*rim + .9*edge*(.65 + .35*side) + .1*r*r);
        seen = mix(seen, vec3(1.), clamp(sky*.9 + low*.35 + arc*.6, 0., 1.));
      }
    } else if (dark < .5) { // on paper a ball of glass throws a shadow, with the light it has gathered in it
      vec2 a = (p - lens.xy - lens.z*vec2(.04, .15))/lens.z;
      float thrown = 1. - smoothstep(.7, 1.3, length(a)), hot = exp(-pow(length(a - vec2(.1, .34))/.42, 2.));
      seen *= 1. - vec3(.17, .145, .10)*thrown*(1. - .8*hot);
    }
  }
  vec3 c = clamp(encode(clamp(seen, 0., 1.)) + (hash(gl_FragCoord.xy + noise) - .5)/255., 0., 1.);
  if (dark > .5) { float a = max(c.r, max(c.g, c.b)); a = a < .004 ? 0. : a; o = vec4(c*step(.0001, a), a); }
  else { float least = min(c.r, min(c.g, c.b)); if (least > .996) { o = vec4(0.); return; } o = vec4(c - least, 1. - least); }
}`;

// A small copy of the light for whoever stands about it (shed): how much of it there is on average, a few px to a cell, the
// upper row first. It is to be read in bytes, so what has no upper end is laid between nothing and all.
export const FEW = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D from;
uniform vec2 px, res, of;
uniform vec4 edge, room;
uniform float dark, by;
out vec4 o;
void main() {
  // (Its cells are whole ones: the last of them reach past the picture's sides.)
  vec2 p = uv*res, at = vec2(uv.x*of.x, 1. - uv.y*of.y);
  vec4 out_ = clamp(vec4(room.xy - p, p - room.zw)/max(edge, vec4(.5)), 0., 1.);
  out_ = 1. - out_*out_*(3. - 2.*out_);
  vec4 g = (texture(from, at - px) + texture(from, at + px) + texture(from, at + px*vec2(1., -1.)) + texture(from, at + px*vec2(-1., 1.)))*.25*by*(out_.x*out_.y*out_.z*out_.w);
  o = dark > .5 ? vec4(1. - exp(-g.rgb), 1.) : vec4(g.rgb/max(g.a, 1e-5), 1. - exp(-g.a));
}`;

// A pane of glass over the picture. Its rounded edge is a mirror of what is beside it: the nearer to the rim, the farther
// away what it shows, so that a river under a pane lies along its lower edge, soft, and gone before the words. What is
// behind it shines through, blurred. It is read off the same light, so it moves when that does.
export const SLABS = `#version 300 es
precision highp float;
uniform vec2 res;
uniform vec4 box;
out vec2 p;
void main() { p = box.xy - 2. + vec2(gl_VertexID & 1, gl_VertexID >> 1)*(box.zw + 4.); gl_Position = vec4(p/res*vec2(2., -2.) + vec2(-1., 1.), 0., 1.); }`;
export const SLAB = `#version 300 es
precision highp float;
in vec2 p;
uniform vec2 res;
uniform vec4 box, edge, room;
uniform vec3 ground;
uniform float bend, dpr, dark, much, near, lit, reach;
uniform vec2 gain;   // how strong the light of this picture is, for one of the river's, and how it is to be bent to be light and not what a screen shows of it
uniform sampler2D glow, far, wide;
out vec4 o;
float outside(vec2 q, vec2 h) { vec2 d = abs(q) - h + bend; return length(max(d, 0.)) + min(max(d.x, d.y), 0.) - bend; }
vec3 encode(vec3 v) { return mix(12.92*v, 1.055*pow(max(v, vec3(1e-6)), vec3(1./2.4)) - .055, step(.0031308, v)); }
// The light at a place, as far as the picture shows any there.
vec4 of(sampler2D from, vec2 at) {
  vec4 out_ = clamp(vec4(room.xy - at, at - room.zw)/max(edge, vec4(.5)), 0., 1.);
  out_ = 1. - out_*out_*(3. - 2.*out_);
  vec4 it = texture(from, vec2(at.x/res.x, 1. - at.y/res.y));
  return gain.x*vec4(gain.y == 1. ? max(it.rgb, vec3(0.)) : pow(max(it.rgb, vec3(0.)), vec3(gain.y)), it.a)*(out_.x*out_.y*out_.z*out_.w);
}
// Its color, and how much of it there is.
vec4 seen(vec4 g, float by) {
  if (dark < .5) return vec4(g.rgb/max(g.a, 1e-4), 1. - exp(-g.a*by));
  vec3 c = encode(1. - exp(-g.rgb*by));
  float a = max(c.r, max(c.g, c.b));
  return vec4(c/max(a, 1e-4), a);
}
vec3 with(vec3 on, vec4 light, float by) { float a = clamp(light.a*by, 0., 1.); return dark > .5 ? 1. - (1. - on)*(1. - light.rgb*a) : mix(on, light.rgb, a); }
void main() {
  vec2 h = box.zw*.5, q = p - box.xy - h;
  float s = outside(q, h), here = clamp(.5 - s*dpr, 0., 1.);
  if (here <= 0.) { o = vec4(0.); return; }
  float deep = min(h.y*1.05, 50.), k = clamp(1. + s/deep, 0., 1.);
  // (Its corners look up and down more than to the sides, where a wide picture has little to show.)
  vec2 e = vec2(outside(q + vec2(1.5, 0.), h) - outside(q - vec2(1.5, 0.), h), outside(q + vec2(0., 1.5), h) - outside(q - vec2(0., 1.5), h))/3., side = vec2(-e.y, e.x);
  e.x *= .4;
  vec2 from = vec2(room.x + edge.x + 6., -1e4), to = vec2(room.z - edge.z - 6., 1e5);
  vec3 c = ground;
  // What is behind it, soft in its body and drawn together toward the rim.
  c = with(c, seen(of(far, p - e*18.*k*k*k), dark > .5 ? .055 : .1), mix(.62, .3, dark < .5 ? 1. : 0.)*(1. - .35*k));
  // (In its middle it mirrors nothing.)
  if (k <= 0. || lit <= 0.) { o = vec4(c, 1.)*here*much; return; }
  // What it mirrors: near the words what is close by, along the rim what is farther away.
  vec4 g = vec4(0.); float all = 0.;
  for (int i = -3; i <= 3; i += 1) { float w = exp(-.2*float(i*i)); g += w*of(wide, clamp(p + e*(10. + reach*k*(.45 + .55*k) + 15.*k*float((i*5 + 21) % 7 - 3)) + side*float(i)*(8. + 26.*k), from, to)); all += w; }
  float fall = pow(k, 1.7), bright = lit*(1. + .35*near);
  c = with(c, seen(g/all, dark > .5 ? .42 : .6), fall*mix(.42, .6, dark)*bright);
  // Along the very rim it is a little more of a mirror.
  vec4 rim = seen(of(wide, clamp(p + e*reach*.6, from, to)), dark > .5 ? .5 : .7);
  c = with(c, rim, smoothstep(1.8, .3, abs(s + .8))*mix(.36, .6, dark)*bright);
  o = vec4(c, 1.)*here*much;
}`;
