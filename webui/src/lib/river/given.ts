// The river goes on from a picture that something else has drawn: it is given that picture's lights, and each of them
// becomes one of its own: from left to right they keep their order, and from top to bottom, so that the picture draws together
// into the stream as one surface, and hardly a light crosses another's way.
import { lengthOf, type Course, type River } from "./engine";
import { REACH, SLOW, VARY } from "./shaders";

export interface Given {
  /** x and y in px of the window, size, light, its place in the ramp of colors, how gray it is, and two more that are 0: eight for each. One with no size isn't there. */
  lights: Float32Array;
  /** How long they are on their way. */
  seconds: number;
  /** From where in the window they are called, how far that is heard, and how far they bow. */
  call: { x: number; y: number; far: number; bow: number };
  /** What they were in comes toward whoever looks, out of a point in the window, and goes on doing so until they leave: how fast, for each px they are under that point. */
  flow?: { x: number; y: number; much: number };
}

const TAU = Math.PI * 2, BANKS = 240, FINE = 256;
const pcg = (v: number): number => { const t = (Math.imul(v, 747796405) + 2891336453) >>> 0, w = Math.imul((t >>> ((t >>> 28) + 4)) ^ t, 277803737) >>> 0; return ((w >>> 22) ^ w) >>> 0; };

/** Counted into `many` drawers by `at` (0 to 1) and taken out again in order. */
function sorted(which: Uint32Array, many: number, at: (one: number) => number): Uint32Array {
  const drawer = new Uint32Array(which.length), ends = new Uint32Array(many + 1), out = new Uint32Array(which.length);
  for (let i = 0; i < which.length; i += 1) { const d = Math.max(0, Math.min(many - 1, Math.floor(at(which[i]) * many))); drawer[i] = d; ends[d + 1] += 1; }
  for (let d = 0; d < many; d += 1) ends[d + 1] += ends[d];
  for (let i = 0; i < which.length; i += 1) out[ends[drawer[i]]++] = which[i];
  return out;
}
/** In order from first to last along the way, and among neighbors from one side to the other. */
function laid(which: Uint32Array, along: Float32Array, across: Float32Array): Uint32Array {
  const first = sorted(which, 8192, (one) => along[one]), bank = new Uint8Array(along.length);
  first.forEach((one, i) => { bank[one] = Math.floor((i * BANKS) / first.length); });
  return sorted(first, BANKS * FINE, (one) => (bank[one] + Math.max(0, Math.min(0.9999, across[one]))) / BANKS);
}

/** Where the river's own lights are to set out from, for `River.put`, in px of its canvas, whose corner is at (left, top). `when`: its clock as they arrive. */
export function places(river: River, layers: number, course: Course, { lights }: Given, left: number, top: number, when: number): Float32Array {
  const { count } = river, own = { along: new Float32Array(count), across: new Float32Array(count) }, long = Math.max(1, lengthOf(course.at));
  // (Which light lies where is worked out on the graphics card, by chance that is the same every time: shaders.ts, PLACES.)
  for (let i = 0; i < count; i += 1) {
    let seed = i + 1; const next = () => { seed = pcg(seed); return (seed >>> 8) / 16777216; }, bell = (p: number, q: number) => Math.sqrt(-2 * Math.log(1 - p * 0.99999)) * Math.cos(TAU * q);
    const r0 = next(), r1 = next(), r2 = next(), r3 = next(), r4 = next(), r5 = next();
    let at = (river.layerOf(i) + 0.5 + 0.75 * bell(r0, r1)) / layers; at = at < 0 ? -at / 2 : at > 1 ? 1 - (at - 1) / 2 : at;
    own.along[i] = at + (REACH * (course.speed ?? 1) * ((when / (SLOW + VARY * r2) + r3) % 1 - 0.5)) / long; own.across[i] = 0.5 + bell(r4, r5) / 6;
  }
  const many = lights.length / 8, theirs = { along: new Float32Array(many), across: new Float32Array(many) }, there = new Uint32Array(many);
  let n = 0, x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
  for (let i = 0; i < many; i += 1) if (lights[8 * i + 2] > 0) { const x = lights[8 * i], y = lights[8 * i + 1]; there[n++] = i; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  const out = new Float32Array(8 * count); if (!n) return out;
  for (let i = 0; i < n; i += 1) { const one = there[i]; theirs.along[one] = (lights[8 * one] - x0) / Math.max(1, x1 - x0); theirs.across[one] = (lights[8 * one + 1] - y0) / Math.max(1, y1 - y0); }
  const mine = laid(Uint32Array.from({ length: count }, (_, i) => i), own.along, own.across), from = laid(there.subarray(0, n), theirs.along, theirs.across), share = Math.max(0.5, Math.min(1.6, n / count));
  for (let j = 0; j < count; j += 1) { const to = 8 * mine[j], one = 8 * from[Math.floor((j * n) / count)]; out[to] = lights[one] - left; out[to + 1] = lights[one + 1] - top; out[to + 2] = lights[one + 2]; out[to + 3] = lights[one + 3] * share; out[to + 4] = lights[one + 4]; out[to + 5] = lights[one + 5]; }
  return out;
}
