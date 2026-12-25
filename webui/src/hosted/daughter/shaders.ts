// The shaders Daughter's tree, its passage and its petals are drawn with. Everything on screen is a function of three
// clocks: `film`, how far the passage from Drowse to its page has gone (it runs forward to arrive and backward to leave, so
// the way back is the way there); `pen`, how far a verse has been written; and `time`, which only the breeze follows.

export const SPINE = 10;
export const RINGS = 8;
/** A petal's pigments: one for each kind of neuron (kinds.ts), and last the poetry sampler's own red, for petals of no flower. */
export const PIGMENTS = 7;
/** Characters across the sheet they are read from, and down it. */
export const GLYPHS = 20;
/** Its 256 neurons, a flower for each, and one more: the sitter for a portrait. */
export const PLACES = 257;

const BREEZE = `
uniform vec2 uSize;
uniform float uTime;
uniform float uAcross;   // how much wider the page is than the one the tree was grown for, while the window is dragged
uniform vec3 uCamera;    // how large the tree is seen, and how far it has been moved, px
uniform vec2 uWind;      // how hard it blows, and when a line was last sent into the tree
uniform float uFoot;     // how far down the screen the tree is seen, px
/** Where a point of the tree is on the screen. */
vec2 seen(vec2 p) { return p * uCamera.x + uCamera.yz; }
/** How much is seen of what stands at a point of the screen: over what is opened under the tree, it goes into a mist. */
float above(vec2 p) { return 1.0 - smoothstep(uFoot - 36.0, uFoot, p.y); }
/** A gust: it comes in from the right every eleven seconds and is gone in five. One comes at once with a line. */
float gust(vec2 p) {
  float off = 1.0 - p.x / uSize.x + p.y / uSize.y * 0.3, d = mod(uTime, 11.0) * 0.42 - 0.3 - off, s = (uTime - uWind.y) * 1.15 - off * 0.8;
  return smoothstep(0.0, 0.2, d) * (1.0 - smoothstep(0.2, 0.85, d)) * min(uWind.x, 1.6) + smoothstep(0.0, 0.25, s) * (1.0 - smoothstep(0.35, 1.7, s)) * 1.7;
}
/** How far the air has moved a point of the wood, in px: very little, for wood is stiff. */
vec2 breeze(vec2 p, float flex, float gap) {
  float s = p.x * 0.0021 + p.y * 0.0013;
  vec2 v = vec2(sin(uTime * 0.61 + s * 3.0) * 0.6 + sin(uTime * 0.37 + s * 5.1 + 1.7) * 0.4, sin(uTime * 0.49 + s * 4.0 + 0.9)) * vec2(0.045, 0.03);
  return (v * uWind.x + vec2(-0.08, 0.022) * gust(p)) * gap * abs(flex);
}
vec4 place(vec2 p) { return vec4(p.x / uSize.x * 2.0 - 1.0, 1.0 - p.y / uSize.y * 2.0, 0.0, 1.0); }
`;

/** Day (0) or night (1). */
const LIGHT = `
uniform float uNight;
`;

const NOISE = `
float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * 0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
float clouds(vec2 p) {
  float sum = 0.0, by = 0.5;
  mat2 turn = mat2(0.80, 0.60, -0.60, 0.80);
  for (int i = 0; i < 4; i++) { sum += noise(p) * by; p = turn * p * 2.03 + 17.0; by *= 0.5; }
  return sum / 0.9375;
}
`;

/** The tree goes into a mist toward its tips, as a bough does in an ink painting: from how far along its wood, and how much of it is
 * lost there. */
export const MIST = [0.42, 0.5] as const;

// ---------- the wood: ribbons that grow from where the bough comes in to their tips

export const WOOD_VERTEX = `#version 300 es
precision highp float;
layout(location = 0) in vec4 aPoint;   // x, y, and the way across (unit)
layout(location = 1) in vec4 aWood;    // half its width, reach, flex, which side (-1, 1)
layout(location = 2) in float aRun;    // px along the ribbon
uniform float uGrow;
uniform float uGap;
uniform float uSharp;
${BREEZE}
${LIGHT}
out float vAcross;
out float vHalf;
out float vRun;
out float vUp;
out float vNight;
out float vMist;
out float vAbove;
void main() {
  // The growing tip is a point, and wood goes on thickening for a while behind it.
  float past = uGrow - aWood.y;
  float girth = smoothstep(0.0, 0.05, past) * (0.45 + 0.55 * smoothstep(0.02, 0.34, past));
  vHalf = aWood.x * girth * uCamera.x;
  float half_ = past <= 0.0 ? 0.0 : vHalf + 0.75 / uSharp;
  vAcross = aWood.w * half_;
  vRun = aRun * uCamera.x;
  vUp = -aPoint.w * aWood.w;
  vNight = uNight;
  vMist = smoothstep(${MIST[0].toFixed(2)}, 1.0, aWood.y);
  vec2 at = seen(aPoint.xy * vec2(uAcross, 1.0) + breeze(aPoint.xy, aWood.z, uGap)) + aPoint.zw * vAcross;
  vAbove = above(at);
  gl_Position = place(at);
}`;

export const WOOD_FRAGMENT = `#version 300 es
precision highp float;
in float vAcross;
in float vHalf;
in float vRun;
in float vUp;
in float vNight;
in float vMist;
in float vAbove;
uniform float uSharp;
out vec4 color;
float hash(vec2 p) { return fract(sin(dot(p, vec2(41.3, 289.1))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y);
}
void main() {
  float ink = clamp((vHalf - abs(vAcross)) * uSharp + 0.5, 0.0, 1.0) * smoothstep(0.0, 0.35, vHalf);
  float across = vAcross / max(vHalf, 0.01);
  // Bark: streaks that run with the wood, and light along its upper side.
  float streak = noise(vec2(vRun * 0.035, vAcross * 0.75)) * 0.6 + noise(vec2(vRun * 0.12, vAcross * 1.7 + 9.0)) * 0.4;
  float thick = smoothstep(1.2, 5.0, vHalf), edge = smoothstep(0.35, 1.0, abs(across)) * 0.55 * thick, lit = smoothstep(0.0, 0.8, vUp * abs(across)) * thick;
  float scar = smoothstep(0.50, 0.85, streak) * thick * (0.55 + 0.45 * vUp);
  vec3 day = mix(vec3(0.329, 0.275, 0.219), vec3(0.247, 0.200, 0.161), edge) + vec3(0.150, 0.122, 0.096) * scar + vec3(0.075, 0.062, 0.050) * lit;
  // By night it is lighter than the paper, and the moon catches its upper side.
  vec3 dark = mix(vec3(0.408, 0.373, 0.369), vec3(0.286, 0.267, 0.282), edge) + vec3(0.130, 0.118, 0.112) * scar + vec3(0.210, 0.200, 0.190) * lit;
  // (The farther out, the more of it is lost in the mist.)
  color = vec4(mix(mix(day, dark, vNight), mix(vec3(0.973, 0.965, 0.941), vec3(0.106, 0.122, 0.173), vNight), vMist * ${(MIST[1] * 1.1).toFixed(2)}) * ink, ink) * vAbove;
}`;

// ---------- petals, stamens and leaves: one small sheet, bent and turned, for each

export const PETAL_VERTEX = `#version 300 es
precision highp float;
precision highp sampler2D;
layout(location = 0) in vec2 aSheet;   // across (-0.5 to 0.5), along (0 to 1)
layout(location = 1) in vec4 aWhat;    // its flower (or under 0 for none), its part (0-4 a petal, 5 stamens, 6 a leaf, 7 a loose petal, 8 one adrift, 9 one shaken loose, 10 one that a word has turned into, 11 the character at its heart, 13 a petal on its way to the page, 14 the character it carries), its sprite, a number of its own
layout(location = 2) in vec4 aFrom;    // where on the old page it comes from, and when it leaves and lands; for 13 and 14, where on the sheet it is going, and when
layout(location = 3) in vec4 aRide;    // where it joins the stream and leaves it, how far from its middle it flies, and how it turns round it; for 13 and 14, how wide it swings, how often it turns over, whether it is let fall (1), and its size on the page
layout(location = 4) in vec4 aTone;    // the colour of what it comes from, and that thing's size
layout(location = 5) in vec4 aGoal;    // without a flower: where it goes, its size, its angle or its flex
uniform sampler2D uFlowers;            // each flower's place, pose, mood and air
uniform float uFilm;
uniform float uRise;
uniform float uGrow;                   // how far the wood has grown
uniform float uGap;                    // the usual distance between two flowers
uniform float uMany;                   // how many flowers petals drift from, and how much they do
uniform float uCalm;
uniform vec2 uKeep;                    // left of this and under it stands what is written: no petal drifts there
uniform float uPen;                    // how far the verse has been written, s
uniform vec2 uSheetAt;                 // where its sheet is on the screen, px
uniform vec2 uSpine[${SPINE}];
${BREEZE}
${LIGHT}
out vec2 vSprites;                     // on the sheet
out vec2 vOn;                          // where on the petal
flat out int vPigments;                // its kind's, or -1 for what isn't a petal, or -2 for a character
out vec3 vPool;                        // how much it keeps clear for a character: at a flower's heart, on a big petal, on one in flight
out float vWake;                       // how far awake its flower is
out vec4 vTone;
out vec3 vLight;
out float vInk;
out float vDepth;
out float vNight;

const float TAU = 6.2831853;
const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
mat3 about(vec3 a, float t) {
  float c = cos(t), s = sin(t), k = 1.0 - c;
  return mat3(a.x * a.x * k + c, a.x * a.y * k + a.z * s, a.x * a.z * k - a.y * s, a.x * a.y * k - a.z * s, a.y * a.y * k + c, a.y * a.z * k + a.x * s, a.x * a.z * k + a.y * s, a.y * a.z * k - a.x * s, a.z * a.z * k + c);
}
/** How far a flower's face is turned from the reader (radians). */
float slantOf(mat3 turn) { return acos(clamp(turn[2].z, -1.0, 1.0)); }
vec2 spine(float t) {
  float at = clamp(t, 0.0, 1.0) * float(${SPINE - 1});
  int i = min(int(at), ${SPINE - 2});
  float f = at - float(i);
  vec2 a = uSpine[max(i - 1, 0)], b = uSpine[i], c = uSpine[i + 1], d = uSpine[min(i + 2, ${SPINE - 1})];
  return 0.5 * (2.0 * b + (c - a) * f + (2.0 * a - 5.0 * b + 4.0 * c - d) * f * f + (3.0 * b - a - 3.0 * c + d) * f * f * f);
}

// A petal's skin: how steeply it rises from its foot, how it curls on the way to its tip, how its sides cup.
struct Shape { float rise; float curl; float cup; float wide; };
const Shape LOOSE = Shape(-0.35, 0.9, 0.55, 1.0);
Shape blend(Shape a, Shape b, float t) { return Shape(mix(a.rise, b.rise, t), mix(a.curl, b.curl, t), mix(a.cup, b.cup, t), mix(a.wide, b.wide, t)); }
vec3 skin(Shape s, vec2 at, float own) {
  float k = abs(s.curl) < 0.02 ? 0.02 : s.curl, t = s.rise + k * at.y, edge = at.x * 2.0;
  float off = s.cup * edge * edge * 0.24 * (0.2 + 0.8 * at.y) + sin(at.x * 7.0 + own * 40.0 + at.y * 3.0) * at.y * at.y * 0.045;
  return vec3(at.x * s.wide * (1.0 - 0.16 * s.cup * at.y), (sin(t) - sin(s.rise)) / k - sin(t) * off, (cos(s.rise) - cos(t)) / k + cos(t) * off);
}

/** How a part of a flower stands: where on the screen, how large, how it leans and how far round it is turned, and its shape. */
struct Stand { vec2 p; float size; vec2 lean; float spin; Shape shape; float open; vec4 mood; vec3 pool; float swing; float wake; };
Stand stand(int f, int part, float own) {
  vec4 seat = texelFetch(uFlowers, ivec2(f, 0), 0), pose = texelFetch(uFlowers, ivec2(f, 1), 0), air = texelFetch(uFlowers, ivec2(f, 3), 0);
  Stand s;
  s.mood = texelFetch(uFlowers, ivec2(f, 2), 0);
  s.wake = air.w;
  seat.x *= uAcross;
  // Asleep, a flower is half shut.
  float out_ = seat.w * mix(0.62, 1.0, s.wake);
  s.open = clamp(out_ + s.mood.y * (1.0 - out_) * 0.85, 0.0, 1.0);
  s.size = seat.z * (1.0 + s.mood.y * 0.16) * mix(0.90, 1.0, s.wake) * uCamera.x;
  s.shape = Shape(mix(1.42, 0.20, s.open), mix(0.62, -0.18, s.open), mix(0.95, 0.42, s.open), mix(1.0, 1.12, s.open));
  // The wind tips a flower's head on its stalk and sets its petals trembling, each in its own time.
  float blow = gust(seat.xy), stir = air.z + blow * 0.32, quiver = stir * sin(uTime * (13.0 + own * 9.0) + own * 40.0 + float(part) * 1.3);
  s.lean = pose.yz * (1.0 - 0.75 * s.mood.y) + air.xy * 3.4 + vec2(-0.30, 0.08) * blow * (0.6 + 0.4 * sin(uTime * 2.3 + seat.x * 0.03));
  s.spin = pose.x + air.x * 0.5 + (own - 0.5) * 0.22;
  s.swing = air.x * 0.9;
  s.pool = s.mood.z > 0.0 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0);
  s.p = seen(seat.xy + breeze(seat.xy, pose.w, uGap) + air.xy * uGap);
  if (part < 5) s.spin += float(part) * TAU / 5.0;
  s.shape.rise += quiver * 0.17;
  s.shape.curl += quiver * 0.30;
  return s;
}
mat3 turnOf(vec2 lean, float spin) {
  float slant = length(lean);
  mat3 round_ = about(vec3(0.0, 0.0, 1.0), spin);
  return slant > 0.001 ? about(vec3(-lean.y, lean.x, 0.0) / slant, min(slant, 1.25)) * round_ : round_;
}
/** A bud is the deepest colour, and no two flowers take the pigment alike. */
float depthOf(int id, float open) { return mix(0.6, hash(float(id) + 3.0) * 0.7 - 0.45, smoothstep(0.1, 0.55, open)); }

/** The way of a petal from its flower to the page, w of it gone (0 to 1): it is lifted off by the wind, carried over in a long bow,
 * and comes down where its character is to stand, slower as it nears. One that is let fall goes by and sinks out of sight. */
vec2 flown(vec2 from, vec2 to, float w, float own, float bow, float fall) {
  float far = length(to - from);
  vec2 up = from + vec2(-0.10 - 0.14 * own, -0.16 - 0.10 * hash(own * 7.0)) * min(far, 520.0), over = to + vec2(0.16 + 0.10 * hash(own * 11.0), -0.34 - bow * 0.22) * min(far, 420.0);
  float e = mix(w * w * (3.0 - 2.0 * w), 1.0 - pow(1.0 - w, 2.2), 0.45), k = 1.0 - e;
  vec2 p = k * k * k * from + 3.0 * k * k * e * up + 3.0 * k * e * e * over + e * e * e * to;
  float air = smoothstep(0.0, 0.25, w) * (1.0 - smoothstep(0.55, 1.0, w));
  p += vec2(sin(w * 9.0 + own * 40.0), cos(w * 7.0 + own * 23.0)) * vec2(16.0, 11.0) * air * (0.6 + uWind.x * 0.4);
  return p + vec2(-60.0 - 80.0 * own, 200.0) * fall * smoothstep(0.62, 1.0, w) * smoothstep(0.62, 1.0, w);
}

void main() {
  int id = int(aWhat.x + 0.5), part = int(aWhat.y + 0.5);
  bool mine = aWhat.x >= 0.0;
  float own = aWhat.w, cell = aWhat.z;
  vec2 base = part == 11 || part == 14 ? vec2(mod(cell, ${GLYPHS}.0), floor(cell / ${GLYPHS}.0)) : vec2(mod(cell, 4.0), floor(cell / 4.0));
  vTone = vec4(0.0);
  vInk = 1.0;
  vDepth = own * 0.5 - 0.25;
  vOn = aSheet;
  vPigments = ${PIGMENTS - 1};
  vPool = vec3(0.0);
  vNight = uNight;
  vWake = 1.0;
  vec3 light = normalize(vec3(-0.42, -0.62, 0.72));

  if (part == 6) {
    // A leaf, on its twig.
    float up = smoothstep(0.0, 0.16, uGrow - aFrom.z), turn = aGoal.w + (breeze(aGoal.xy + 30.0, 1.0, uGap).x / uGap) * 1.2;
    vec2 sheet = vec2(aSheet.x * 0.62, aSheet.y);
    float fold = abs(aSheet.x) * 0.5;
    vec2 d = vec2(cos(turn), sin(turn)), n = vec2(-d.y, d.x);
    vec2 p = seen(aGoal.xy * vec2(uAcross, 1.0) + breeze(aGoal.xy, aFrom.w, uGap) + (d * sheet.y + n * sheet.x) * aGoal.z * up);
    vSprites = (base + vec2(0.5 + sheet.x * 0.875, 0.9375 - sheet.y * 0.875)) / vec2(4.0, 3.0);
    vLight = vec3(0.98 + 0.10 * sign(aSheet.x) * n.y * fold * 2.0, 0.0, 1.0);
    vInk = min(up * 3.0, 1.0) * above(p);
    vDepth = 0.0;
    vPigments = -1;
    vWake = 1.0 - smoothstep(${MIST[0].toFixed(2)}, 1.0, aFrom.z) * ${MIST[1].toFixed(2)};
    gl_Position = up > 0.0 ? place(p) : GONE;
    return;
  }

  // ---------- where it is

  vec2 p = aGoal.xy;
  float size = aGoal.z, away = 0.0, shown = 1.0, gap = uGap * uCamera.x;
  Shape shape = LOOSE;
  mat3 turn = mat3(1.0);
  Stand s;
  if (mine) {
    s = stand(id, part, own);
    p = s.p; size = s.size; shape = s.shape; shown = s.mood.x;
    turn = turnOf(s.lean, s.spin);
    vPigments = int(s.mood.w + 0.5);
    vDepth = depthOf(id, s.open);
    vPool = s.pool;
    vWake = s.wake;
  }

  if (part < 5 || part == 7) {
    // The passage: off the old page as the wash's edge crosses it, into the stream, round it, and out to its flower.
    float w = clamp((uFilm - aFrom.z) / (aFrom.w - aFrom.z), 0.0, 1.0);
    if (uFilm <= aFrom.z || (part == 7 && w >= 1.0)) { gl_Position = GONE; return; }
    if (w < 1.0) {
      float t = mix(aRide.x, aRide.y, w), round_ = aRide.w * TAU + t * TAU * 1.35;
      vec2 way = normalize(spine(t + 0.012) - spine(t - 0.012) + vec2(0.0001, 0.0));
      // The stream swells and narrows as a flock does.
      vec2 stream = spine(t) + vec2(-way.y, way.x) * cos(round_) * aRide.z * (0.72 + 0.42 * sin(t * 13.0 - uFilm * 1.7));
      float flight = smoothstep(0.0, 0.3, w) * (1.0 - smoothstep(0.62, 1.0, w));
      p = mix(mix(aFrom.xy, stream, smoothstep(0.0, 0.46, w)), p, smoothstep(0.48, 1.0, w));
      p += vec2(sin(uFilm * 3.1 + own * 60.0), cos(uFilm * 2.6 + own * 91.0)) * gap * 0.32 * flight;
      float grown = (part == 7 ? aGoal.z : uRise * (0.62 + 0.5 * own)) * (1.0 + 0.38 * sin(round_) * flight);
      size = mix(mix(aTone.w, grown, smoothstep(0.0, 0.2, w)), part == 7 ? grown : size, smoothstep(0.6, 1.0, w));
      float loose = 1.0 - smoothstep(0.62, 0.98, w);
      shape = blend(shape, LOOSE, loose);
      away = mix(away, 1.0, loose);
      vPool *= 1.0 - loose;
      vec3 axle = normalize(vec3(hash(own * 91.0) - 0.5, hash(own * 37.0) - 0.5, (hash(own * 71.0) - 0.5) * 0.7));
      turn = about(axle, (1.0 - smoothstep(0.0, 1.0, w)) * (6.0 + own * 9.0)) * turn;
      vTone = vec4(aTone.rgb, 1.0 - smoothstep(0.02, 0.24, w));
      vInk = smoothstep(0.0, 0.03, w);
    }
    if (part == 7) { shape = LOOSE; away = 1.0; }
  } else if (part == 13 || part == 14) {
    // To the page: off its flower, and down where its character is to stand, into which it soaks.
    float w = (uPen - aFrom.z) / (aFrom.w - aFrom.z), fall = aRide.z, gone = part == 13 ? 0.34 : 0.10;
    if (w <= 0.0 || uPen > aFrom.w + gone || fall > 0.5 && w >= 1.0) { gl_Position = GONE; return; }
    float after = max(0.0, (uPen - aFrom.w) / gone), flight = sin(min(w, 1.0) * 3.14159);
    w = min(w, 1.0);
    p = flown(s.p, uSheetAt + aFrom.xy, w, own, aRide.x, fall);
    size = mix(s.size * 0.9, aRide.w, smoothstep(0.0, 0.5, w)) * smoothstep(0.0, 0.10, w) * (1.0 + 0.30 * flight) * (1.0 + 0.55 * after);
    vWake = 1.0;
    vInk = (1.0 - after) * mix(1.0, 1.0 - smoothstep(0.70, 1.0, w), fall);
    if (part == 14) {
      // Its character faces the reader all the way, and only swings.
      float swing = 0.34 * sin(w * 8.0 + own * 30.0) * (1.0 - smoothstep(0.55, 0.95, w));
      vec2 flat_ = vec2(aSheet.x, aSheet.y - 0.5);
      vSprites = (base + vec2(0.5) + flat_) / ${GLYPHS}.0;
      vPigments = -2;
      vInk *= smoothstep(0.08, 0.26, w);
      vLight = vec3(1.0, 0.0, 1.0);
      gl_Position = place(p + mat2(cos(swing), sin(swing), -sin(swing), cos(swing)) * flat_ * size * 0.94);
      return;
    }
    shape = blend(LOOSE, Shape(-0.08, 0.16, 0.30, 1.12), smoothstep(0.5, 1.0, w));
    away = 1.0;
    vPool = vec3(0.0, 0.0, smoothstep(0.02, 0.22, w));
    // (It tips and turns as it flies, but never so far that what is written on it can't be read.)
    float tip = 1.0 - smoothstep(0.60, 1.0, w);
    turn = about(normalize(vec3(0.7, hash(own * 37.0) - 0.5, 0.0)), 0.62 * sin(w * 6.283 * aRide.y + own * 20.0) * tip) * about(vec3(0.0, 0.0, 1.0), 3.14159 + (own - 0.5) * 1.1 + 0.8 * sin(w * 5.0 + own * 50.0) * tip);
  } else if (part == 8) {
    // One adrift: every so often a flower lets a petal go, and it sinks away to the left.
    float period = 15.0 + own * 9.0, at = uTime / period + own * 7.0, k = floor(at), f = fract(at);
    int whose = int(hash(k * 3.1 + own * 17.0) * (uMany - 0.01));
    vec4 home = texelFetch(uFlowers, ivec2(whose, 0), 0);
    float fall = f * period, h = hash(k * 1.7 + own * 5.0);
    vPigments = int(texelFetch(uFlowers, ivec2(whose, 2), 0).w + 0.5);
    vWake = max(0.45, texelFetch(uFlowers, ivec2(whose, 3), 0).w);
    p = seen(home.xy * vec2(uAcross, 1.0)) + vec2(-(16.0 + 20.0 * h) * fall + sin(fall * 1.15 + h * 9.0) * 26.0, 26.0 * fall * (0.7 + 0.5 * h) + cos(fall * 1.15 + h * 9.0) * 9.0) * max(gap, 22.0) / 38.0;
    size = max(gap, 22.0) * 0.34 * (0.8 + 0.4 * h);
    turn = about(normalize(vec3(h - 0.5, 0.6, 0.35)), fall * (0.8 + h * 0.5)) * about(vec3(0.0, 0.0, 1.0), h * TAU + sin(fall * 1.15) * 0.7);
    away = 1.0;
    vInk = smoothstep(0.0, 0.7, fall) * (1.0 - smoothstep(0.68, 0.86, p.y / uSize.y)) * max(smoothstep(uKeep.x, uKeep.x + 90.0, p.x), 1.0 - smoothstep(uKeep.y - 46.0, uKeep.y, p.y)) * uCalm * step(0.4, home.w) * smoothstep(2.8, 3.8, uFilm);
    if (vInk <= 0.0) { gl_Position = GONE; return; }
  } else if (part == 10) {
    // One that a word has turned into, as the wind takes the sheet it stood on: it gathers where the word was, and is borne off.
    float age = uTime - aFrom.z, w = age / aFrom.w, h = hash(own * 13.0), run = age * age / (age + 0.5);
    vPigments = int(aRide.x + 0.5);
    if (age < 0.0 || w > 1.0) { gl_Position = GONE; return; }
    p = aFrom.xy + vec2(-(470.0 + 380.0 * h) * run, -(30.0 + 130.0 * own) * run * (1.0 - 0.5 * w) + sin(age * (2.7 + h * 1.7) + own * 30.0) * 22.0 * min(age * 1.5, 1.0) - sin(own * 30.0) * 22.0 * min(age * 1.5, 1.0));
    size = aGoal.z * smoothstep(0.0, 0.28, age) * (1.0 + 0.16 * sin(age * 3.0 + own * 9.0));
    turn = about(normalize(vec3(own - 0.5, 0.7, 0.35)), age * (2.4 + h * 2.6) + own * 9.0) * about(vec3(0.0, 0.0, 1.0), own * TAU + age * 0.9);
    away = 1.0;
    vInk = smoothstep(0.0, 0.18, age) * (1.0 - smoothstep(0.70, 1.0, w));
  } else if (part == 9) {
    // One shaken loose, from the mark by a click or from a flower by the wind: thrown out, then falling.
    float age = uTime - aFrom.z;
    vPigments = int(aRide.x + 0.5);
    if (age < 0.0 || age > aFrom.w) { gl_Position = GONE; return; }
    float slow = (1.0 - exp(-age * 2.4)) / 2.4;
    p = aFrom.xy + aGoal.xy * slow + vec2(sin(age * 2.7 + own * 20.0) * 10.0 * min(age, 1.0), 46.0 * (age - slow * 0.9) + cos(age * 2.7 + own * 20.0) * 4.0);
    size = aGoal.z * smoothstep(0.0, 0.18, age);
    turn = about(normalize(vec3(own - 0.5, 0.6, 0.3)), age * (2.2 + own * 2.0) + own * 9.0) * about(vec3(0.0, 0.0, 1.0), own * TAU);
    away = 1.0;
    vInk = smoothstep(0.0, 0.08, age) * (1.0 - smoothstep(aFrom.w * 0.55, aFrom.w, age));
  }

  // ---------- its skin

  if (mine && part < 6) vInk *= above(s.p);
  // The few that pass close to the reader are out of focus, and seen through.
  if (part == 7 && cell == 4.0) { vInk *= 0.62; vPigments = -1; }
  vec3 at, normal;
  if (part == 11 || part == 5) {
    vec2 flat_ = vec2(aSheet.x, aSheet.y - 0.5);
    if (part == 11) {
      // Its character, written on the flower's pale heart once it has opened. It faces the reader.
      float up = smoothstep(aFrom.w - 0.05, aFrom.w + 0.45, uFilm) * (1.0 - smoothstep(0.72, 1.15, slantOf(turn))) * smoothstep(3.5, 6.5, size) * mix(0.45, 1.0, s.wake) * smoothstep(0.26, 0.32, s.open);
      if (up <= 0.0) { gl_Position = GONE; return; }
      vSprites = (base + vec2(0.5) + flat_) / ${GLYPHS}.0;
      vPigments = -2;
      vInk = up * above(s.p);
      vLight = vec3(1.0, 0.0, shown);
      gl_Position = place(p + mat2(cos(s.swing), sin(s.swing), -sin(s.swing), cos(s.swing)) * flat_ * size * aGoal.x * (0.86 + 0.14 * up));
      return;
    }
    vPigments = -1;
    // The stamens stand a little above the petals, and open with them, last.
    float up = smoothstep(aFrom.w - 0.12, aFrom.w + 0.38, uFilm) * smoothstep(0.22, 0.62, s.open);
    if (up <= 0.0) { gl_Position = GONE; return; }
    at = vec3(flat_ * 1.42 * up * (1.0 - s.mood.z), 0.16 + 0.10 * dot(flat_, flat_) * 4.0);
    normal = vec3(0.0, 0.0, 1.0);
    vSprites = (base + 0.5 + flat_ * 0.96) / vec2(4.0, 3.0);
  } else {
    // In the air it hangs from its middle; on its flower, from its foot.
    vec3 hang = away * skin(shape, vec2(0.0, 0.5), own);
    at = skin(shape, aSheet, own) - hang;
    normal = normalize(cross(skin(shape, aSheet + vec2(0.06, 0.0), own) - skin(shape, aSheet - vec2(0.06, 0.0), own), skin(shape, aSheet + vec2(0.0, 0.05), own) - skin(shape, aSheet - vec2(0.0, 0.05), own)));
    vSprites = (base + vec2(0.5 + aSheet.x * 0.875, 0.9375 - aSheet.y * 0.875)) / vec2(4.0, 3.0);
  }
  at = turn * at;
  normal = turn * normal;
  float facing = normal.z >= 0.0 ? 1.0 : 0.0;
  if (facing < 0.5) normal = -normal;
  float lit = dot(normal, light);
  vLight = vec3(0.84 + 0.23 * lit, 1.0 - facing, shown);
  gl_Position = place(p + at.xy * size);
}`;

export const PETAL_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vSprites;
in vec2 vOn;
in vec3 vPool;
in float vWake;
in vec4 vTone;
in vec3 vLight;
in float vInk;
in float vDepth;
in float vNight;
flat in int vPigments;
uniform sampler2D uSheet;
uniform sampler2D uGlyphs;
uniform vec3 uPaper[2];
uniform vec3 uPigments[${PIGMENTS * 3}];   // foot, middle and rim of each
out vec4 color;
/** A petal's colour in the pigment of its kind. The sheet's petals are painted once, in red: how much pigment lies at each
 * point is read from it and laid in the kind's own. More of it in a deeper flower and in shade, less on a petal's back,
 * which light comes through. */
vec3 laid(int kind, vec3 tone, float depth, float shade, float pool) {
  float thin = clamp((tone.g - 0.20) / 0.60, 0.0, 1.0);
  thin += (depth > 0.0 ? -0.34 : -0.30) * depth + vLight.y * 0.16 - max(shade, 0.0) * 1.05;
  thin = clamp(mix(thin, 1.0, pool * 0.90), 0.0, 1.06);
  vec3 foot = uPigments[kind * 3], middle = uPigments[kind * 3 + 1], rim = uPigments[kind * 3 + 2];
  return thin < 0.43 ? mix(foot, middle, thin / 0.43) : mix(middle, rim, (thin - 0.43) / 0.57);
}
void main() {
  vec3 paper = mix(uPaper[0] * 0.965, uPaper[1] * 1.22, vNight);
  if (vPigments == -2) {
    float a = texture(uGlyphs, vSprites).a * vInk * mix(0.0, 1.0, smoothstep(0.3, 1.0, vLight.z));
    if (a < 0.004) discard;
    color = vec4(vec3(0.205, 0.075, 0.070) * a, a);
    return;
  }
  vec4 ink = texture(uSheet, vSprites);
  if (ink.a < 0.004) discard;
  vec3 tone = ink.rgb / ink.a;
  float shade = 1.0 - vLight.x;
  if (vPigments >= 0) {
    // Where a character stands the brush was dipped in water: a pale pool, with the colour pushed to its edge.
    float pool = 0.0;
    if (vPool.x > 0.0) pool += vPool.x * (1.0 - smoothstep(0.34, 0.74, length(vec2(vOn.x * 0.7, vOn.y))));
    if (vPool.y > 0.0) pool += vPool.y * (1.0 - smoothstep(0.17, 0.40, length(vec2(vOn.x * 1.08, vOn.y - 0.67))));
    if (vPool.z > 0.0) pool += vPool.z * (1.0 - smoothstep(0.16, 0.47, length(vec2(vOn.x * 1.12, vOn.y - 0.54))));
    tone = mix(laid(vPigments, tone, vDepth, shade, pool), vec3(0.995, 0.975, 0.945), pool * 0.62);
    tone *= 1.0 - max(shade, 0.0) * 0.45;
  } else tone = shade > 0.0 ? tone * (vec3(1.0) - shade * vec3(0.62, 1.30, 1.36)) : tone;
  tone = min(tone * max(vLight.x, 1.0), vec3(1.0));
  // By moonlight the colours keep their hue and lose their glare: shadows go to plum, and only the pale parts stay bright.
  float bright = dot(tone, vec3(0.30, 0.59, 0.11));
  vec3 moon = mix(tone * vec3(0.80, 0.72, 0.82), tone * vec3(0.95, 0.925, 0.955), smoothstep(0.35, 0.85, bright));
  tone = mix(tone, moon, vNight);
  tone = mix(tone, vTone.rgb, vTone.a);
  // Asleep, its colour has all but gone back into the paper, and only the drawing of it is left.
  float grey = dot(tone, vec3(0.30, 0.59, 0.11));
  vec3 asleep = mix(mix(paper, vec3(grey) * mix(vec3(1.0, 0.975, 0.94), vec3(0.72, 0.75, 0.86), vNight), 0.42), tone, 0.26);
  tone = mix(asleep, tone, vWake);
  // What a search leaves out fades into the paper.
  tone = mix(paper, tone, mix(0.16, 1.0, vLight.z));
  float a = ink.a * vInk;
  color = vec4(tone * a, a);
}`;

// ---------- what lies on the paper under the tree: the moon, and the stain behind the chosen blossom

export const SPOT_VERTEX = `#version 300 es
in vec2 aCorner;
uniform vec4 uSpot;           // x, y, its radius, how far round it to draw (radii)
uniform vec2 uSize;
out vec2 vAt;
out vec2 vOff;
void main() {
  vOff = aCorner * uSpot.w;
  vAt = uSpot.xy + vOff * uSpot.z;
  gl_Position = vec4(vAt.x / uSize.x * 2.0 - 1.0, 1.0 - vAt.y / uSize.y * 2.0, 0.0, 1.0);
}`;

export const MOON_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
in vec2 vOff;
uniform vec4 uSpot;
uniform vec3 uPaper[2];
uniform vec2 uOrigin;
uniform float uFront;         // the wash's edge, px from the mark, which leaves it behind (under 0: it is out)
uniform vec4 uPhase;          // tonight's: how far the edge of its light stands off the middle (-1 full, 1 new), which side is lit (1 the right), how much of it is, and how far it is a reflection in water
uniform float uTime;
${LIGHT}
${NOISE}
out vec4 color;
void main() {
  // The moon isn't painted: it is the paper itself, which the ink was kept off, so its edge is where the ink stopped. The
  // part of it the sun doesn't reach tonight was washed over thinly. In water it breaks into strips that slide.
  float wet = uPhase.w, deep = 0.5 + 0.5 * vOff.y, row = vOff.y * 7.5 + 0.22 * sin(vOff.x * 2.6 + uTime * 0.5), strip = floor(row);
  vec2 on = vOff + vec2((sin(row * 4.4 + uTime * 0.62) * 0.030 + sin(row * 7.3 - uTime * 0.41) * 0.018) * (0.25 + 1.3 * deep) * wet, 0.0);
  float d = length(on), disc = 0.0, seas = 0.0, lit = 0.0;
  if (d < 1.1) {
    float rough = (clouds(on * 2.6 + 5.0) - 0.5) * 0.05 + (noise(vAt * 0.3) - 0.5) * 0.010;
    disc = 1.0 - smoothstep(-0.024, 0.024, d + rough - 1.0);
    seas = smoothstep(0.42, 0.72, clouds(on * 1.35 + 21.0)) * 0.10 + (clouds(vAt * 0.055) - 0.5) * 0.05;
    // (Its lit side leans down toward where the sun is, as it does in northern skies at dusk and at dawn.)
    float tilt = 0.32 * uPhase.y;
    vec2 face = mat2(cos(tilt), -sin(tilt), sin(tilt), cos(tilt)) * on;
    float edge = uPhase.x * sqrt(max(0.0, 1.0 - face.y * face.y)), wander = (clouds(face * 3.1 + 9.0) - 0.5) * 0.10;
    lit = uPhase.x < -0.995 ? 1.0 : smoothstep(-0.05, 0.07, face.x * uPhase.y - edge + wander * (1.0 - abs(uPhase.x)));
    float seam = min(fract(row), 1.0 - fract(row)), broken = smoothstep(0.86 - 0.62 * deep, 1.06 - 0.50 * deep, noise(vec2(vOff.x * 3.4 + strip * 9.0 + uTime * 0.12, floor(row + 0.5) * 3.7)));
    disc *= 1.0 - wet * 0.72 * broken * (1.0 - smoothstep(0.04, 0.13 + 0.08 * deep, seam));
  }
  vec3 paper = uPaper[0] * vec3(0.965, 0.945, 0.905) * (1.0 - seas);
  // Round it the ink is thinner, and the paper glows through: more the more of it is lit.
  float halo = exp(-max(length(vOff) - 1.0, 0.0) * 1.5) * mix(0.035, 0.15, uPhase.z) * (1.0 - disc) * (1.0 - 0.45 * wet);
  float out_ = uFront < 0.0 ? 1.0 : smoothstep(70.0, 230.0, uFront - length(vAt - uOrigin));
  float a = (disc * mix(0.115, 1.0, lit) * mix(1.0, 0.84, wet) + halo) * uNight * out_;
  color = vec4(paper * a, a);
}`;

export const STAIN_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
in vec2 vOff;
uniform vec4 uSpot;
uniform vec2 uStain;          // how far it has spread (0 to 1), and how much of it is left
uniform vec4 uText;           // where the page's words are (left, top, right, bottom), which the paint keeps clear of
uniform float uSeed;
uniform vec3 uPigment[2];     // its flower's: the middle of a petal, and its rim
${LIGHT}
${NOISE}
out vec4 color;
void main() {
  // One drop of the flower's colour on wet paper: it runs further through some of the paper than the rest, and dries darker
  // at its edge.
  vec2 at = vOff * 1.25 + uSeed * 7.3;
  float slow = clouds(at), fine = clouds(at * 3.7 + 9.0), d = length(vOff * vec2(0.96, 1.06));
  float edge = uStain.x * (0.80 + 0.52 * (slow - 0.5)) + (fine - 0.5) * 0.09;
  vec2 past = max(uText.xy - vAt, vAt - uText.zw);
  float off = length(max(past, 0.0)) + min(max(past.x, past.y), 0.0);
  float inside = min(edge - d, (off - 7.0) / uSpot.z - 0.24 * slow - 0.08 * fine);
  float wet = smoothstep(0.0, 0.05 + 0.10 * (1.0 - uStain.x), inside);
  float rim = wet * exp(-max(inside, 0.0) * 17.0) * smoothstep(0.35, 0.65, fine), pool = smoothstep(0.35, 0.75, slow * 0.55 + fine * 0.45);
  float n = uNight, a = wet * (0.20 + 0.26 * pool + 0.34 * rim) * uStain.y * mix(1.0, 1.15, n);
  vec3 tone = mix(mix(uPigment[0], uPigment[1], 0.42), uPigment[0], rim) * mix(1.0, 0.86, n);
  color = vec4(tone * a, a);
}`;

// ---------- the wash: her paper, spreading over the old page from the mark like water through ink

export const WASH_VERTEX = `#version 300 es
in vec2 aCorner;
uniform vec2 uSize;
out vec2 vAt;
void main() {
  vAt = (aCorner * 0.5 + 0.5) * uSize;
  gl_Position = vec4(aCorner.x, -aCorner.y, 0.0, 1.0);
}`;

/** The paper, once for the page's size: how far water runs at each point (slow, then fine), its lobes, and its tooth. */
export const GRAIN_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
${NOISE}
out vec4 color;
void main() {
  float slow = clouds(vAt / 230.0 + 3.0);
  color = vec4(slow, clouds(vAt / 46.0 + 40.0), 1.0 - abs(2.0 * noise(vAt / 74.0 + slow * 2.2 + 11.0) - 1.0), noise(vAt * 0.55));
}`;

export const WASH_FRAGMENT = `#version 300 es
precision highp float;
in vec2 vAt;
uniform vec2 uOrigin;
uniform vec3 uPaper[2];
uniform float uFront;         // the wash's edge, px from the mark (under 0: none)
uniform float uDry;           // how fast its colour dries behind the edge, px
uniform vec4 uRings[${RINGS}];   // a pulse: how far its ring is out, its strength, its width, a number of its own
uniform vec2 uSize;
uniform sampler2D uGrain;
${LIGHT}
out vec4 color;
const vec3 RED = vec3(0.643, 0.231, 0.173);
const vec3 ROSE = vec3(0.863, 0.557, 0.478);
const vec3 BLUSH = vec3(0.945, 0.780, 0.722);
vec4 over(vec4 a, vec4 b) { return a + b * (1.0 - a.a); }
void main() {
  // Water runs further through some of the paper than the rest: an edge wanders, and wanders less near where it began.
  vec4 paper_ = texture(uGrain, vec2(vAt.x, uSize.y - vAt.y) / uSize);
  float slow = paper_.r, fine = paper_.g, lobes = paper_.b, grain = paper_.a;
  float d = length(vAt - uOrigin), n = uNight;
  vec4 sum = vec4(0.0);
  for (int i = 0; i < ${RINGS}; i++) {
    vec4 ring = uRings[i];
    if (ring.y <= 0.0) continue;
    float room = min(ring.x * 0.35, 64.0);
    float inside = ring.x + (slow - 0.5) * room * 2.2 + (lobes - 0.5) * room * 0.45 + (fine - 0.5) * room * 0.1 - d;
    // A thin line of pigment at the edge, a paler band behind it, and nothing left where it has dried.
    float line = smoothstep(-1.2, 1.2, inside) * exp(-max(inside, 0.0) / 4.5) * (0.35 + 0.65 * smoothstep(0.32, 0.62, fine));
    float band = smoothstep(-2.0, 2.0, inside) * exp(-max(inside, 0.0) / ring.z);
    float a = clamp((line * 0.5 + band * (0.34 + 0.5 * (fine - 0.35)) * (0.86 + 0.28 * grain)) * ring.y, 0.0, 1.0);
    vec3 tone = mix(ROSE, RED, clamp(line * 0.9 + 0.12, 0.0, 1.0));
    sum = over(vec4(tone * a, a), sum);
  }
  if (uFront > 0.0) {
    float room = min(uFront * 0.3, 74.0);
    float inside = uFront + (slow - 0.5) * room * 1.5 + (lobes - 0.5) * room * 0.42 + (fine - 0.5) * room * 0.12 - d;
    float cover = smoothstep(-0.8, 0.8, inside), far = max(inside, 0.0);
    // Paper covers the old page's edge (the page behind is cut to a circle just inside this), then clears for hers.
    float past = uFront - room * 1.15 - d;
    float paper = cover * (1.0 - smoothstep(20.0, 170.0, past));
    // Pigment is carried to the edge and left there, more in some places than others; behind it the colour thins to
    // water, and here and there a pool dries later than the rest.
    float line = exp(-far / 3.4) * smoothstep(0.30, 0.70, fine) * smoothstep(0.30, 0.62, slow);
    float band = exp(-far / 40.0) * (0.58 + 0.62 * fine), stain = exp(-far / uDry) * smoothstep(0.40, 0.72, slow * 0.62 + fine * 0.38);
    float tooth = 0.88 + 0.24 * grain;
    vec3 day = mix(uPaper[0], BLUSH, clamp(band * 0.95 + stain * 0.6, 0.0, 1.0));
    day = mix(day, ROSE, clamp(band * 0.66 * tooth, 0.0, 1.0));
    day = mix(day, mix(ROSE, RED, 0.62), clamp(line * 0.75, 0.0, 1.0));
    vec3 dark = mix(uPaper[1], vec3(0.330, 0.140, 0.165), clamp(band * 0.95 + stain * 0.55, 0.0, 1.0));
    dark = mix(dark, vec3(0.520, 0.205, 0.190), clamp(band * 0.60 * tooth, 0.0, 1.0));
    dark = mix(dark, vec3(0.700, 0.330, 0.280), clamp(line * 0.70, 0.0, 1.0));
    float a = cover * max(paper, max(clamp(stain * 0.5, 0.0, 1.0), clamp(band * 0.8, 0.0, 1.0)));
    sum = over(vec4(mix(day, dark, n) * a, a), sum);
  }
  color = sum;
}`;
