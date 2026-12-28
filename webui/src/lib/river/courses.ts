// The shapes the water takes: the model's river in each place it can lie, a stream that divides into what might come
// next, a line that a word is reached along. Each is told at SAMPLES places, in the page's own px.
import { SAMPLES, type Course } from "./engine";

export type Point = readonly [x: number, y: number];
const TAU = Math.PI * 2;
export const clamp = (v: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
export const lerp = (a: number, b: number, u: number) => a + (b - a) * u;
export const smooth = (v: number) => { const x = clamp(v); return x * x * (3 - 2 * x); };

/** A course from what it is at each point of its way: x, y, half its width, how bright. */
export function told(at: (s: number) => readonly [number, number, number, number]): Float32Array {
  const out = new Float32Array(SAMPLES * 4);
  for (let i = 0; i < SAMPLES; i += 1) out.set(at(i / (SAMPLES - 1)), 4 * i);
  return out;
}

/** A course along points, at an even pace, with its width and light by how far along it is. */
export function along(points: readonly Point[], half: (s: number) => number, light: (s: number) => number = () => 1): Float32Array {
  const far = [0];
  for (let i = 1; i < points.length; i += 1) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const all = far[far.length - 1] || 1;
  let i = 1;
  return told((s) => {
    const want = s * all;
    while (i < points.length - 1 && far[i] < want) i += 1;
    const u = clamp((want - far[i - 1]) / Math.max(1e-6, far[i] - far[i - 1]));
    return [lerp(points[i - 1][0], points[i][0], u), lerp(points[i - 1][1], points[i][1], u), half(s), light(s)];
  });
}

export function bezier(a: Point, b: Point, c: Point, d: Point, n = 40): Point[] {
  return Array.from({ length: n + 1 }, (_, i) => {
    const t = i / n, m = 1 - t, [p, q, r, s] = [m * m * m, 3 * m * m * t, 3 * m * t * t, t * t * t];
    return [p * a[0] + q * b[0] + r * c[0] + s * d[0], p * a[1] + q * b[1] + r * c[1] + s * d[1]] as const;
  });
}

const LOG99 = Math.log(99);
/** The Standard Logits mark: logit(p) for p from 1% to 99%, as the height of a way across, from -1 to 1. */
export const mark = (s: number) => { const p = lerp(0.01, 0.99, clamp(s)); return Math.log(p / (1 - p)) / LOG99; };

export interface RiverBox { left: number; top: number; right: number; bottom: number }

/** The river across a page, rising from its first layer at the lower left to its last at the upper right. The mark is steep
 *  at both ends: where they are in sight, `trim` leaves that much of each of them out. */
export function across({ left, top, right, bottom }: RiverBox, half: number, trim = 0): Float32Array {
  const mid = (top + bottom) / 2, rise = (bottom - top) / 2 / mark(1 - trim);
  return told((s) => [lerp(left, right, s), mid - rise * mark(lerp(trim, 1 - trim, s)), half, 1]);
}

export interface Branch { key: string; /** Its share of the light, of 1. */ share: number; /** Where it comes out, or in. */ to: Point; pale?: number; light?: number; second?: boolean; /** How deep in the model it runs, where that isn't the same for all of them. */ depth?: number }

/** Points at an even pace along a line, `n` of them. */
export function evenly(points: readonly Point[], n: number): Point[] {
  const far = [0];
  for (let i = 1; i < points.length; i += 1) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
  const all = far[far.length - 1] || 1;
  let i = 1;
  return Array.from({ length: n }, (_, m) => {
    const want = (m / (n - 1)) * all;
    while (i < points.length - 1 && far[i] < want) i += 1;
    const u = clamp((want - far[i - 1]) / Math.max(1e-6, far[i] - far[i - 1]));
    return [lerp(points[i - 1][0], points[i][0], u), lerp(points[i - 1][1], points[i][1], u)] as const;
  });
}
export const longOf = (points: readonly Point[]) => points.reduce((sum, [x, y], i) => (i ? sum + Math.hypot(x - points[i - 1][0], y - points[i - 1][1]) : 0), 0);

/** A line that goes along `corners` and rounds each of them. */
export function route(corners: readonly Point[], radius = 34): Point[] {
  const out: Point[] = [corners[0]];
  for (let i = 1; i < corners.length - 1; i += 1) {
    const [a, b, c] = [corners[i - 1], corners[i], corners[i + 1]], la = Math.hypot(b[0] - a[0], b[1] - a[1]), lc = Math.hypot(c[0] - b[0], c[1] - b[1]);
    const r = Math.min(radius, la / 2, lc / 2);
    if (r < 0.5) { out.push(b); continue; }
    const from: Point = [b[0] + ((a[0] - b[0]) * r) / la, b[1] + ((a[1] - b[1]) * r) / la], to: Point = [b[0] + ((c[0] - b[0]) * r) / lc, b[1] + ((c[1] - b[1]) * r) / lc];
    for (let k = 0; k <= 10; k += 1) { const t = k / 10, m = 1 - t; out.push([m * m * from[0] + 2 * m * t * b[0] + t * t * to[0], m * m * from[1] + 2 * m * t * b[1] + t * t * to[1]]); }
  }
  out.push(corners[corners.length - 1]);
  return out;
}

/** The least a stream is wide, in px, so that it can be seen at all. */
const LEAST = 1.3;
/** Streams that lie side by side where they are one: how wide each is, and how far its middle is from the middle of them all. A stream is as wide as its share, there and everywhere else. */
function lanes(branches: readonly Branch[], wide: number): { width: number; off: number }[] {
  const widths = branches.map(({ share }) => Math.max(LEAST, share * wide)), all = widths.reduce((sum, own) => sum + own, 0);
  let before = -all / 2;
  return widths.map((width) => { const off = before + width / 2; before += width; return { width, off }; });
}

export interface Fan { key: string; /** Where the stream comes in. */ from: Point; /** Where it parts, on its way as one until then; it parts at once if this isn't said. */ knot?: Point; /** How wide it is with all of the light in it. */ wide: number; branches: readonly Branch[]; /** How many lights there are in all of it. */ lights: number; depth?: readonly [number, number]; speed?: number }
/** A stream that parts, each branch as wide all the way as its share. */
export function fan({ key, from, knot = from, wide, branches, lights, depth = [0, 1], speed = 54 }: Fan): Course[] {
  const own = lanes(branches, wide);
  return branches.map(({ key: name, share, to, pale = 0, light = 1, second }, i) => {
    const { width, off } = own[i], y = knot[1] + off, run = to[0] - knot[0], parts = bezier([knot[0], y], [knot[0] + run * 0.52, y], [to[0] - run * 0.5, to[1]], [to[0], to[1]], 44);
    return {
      key: `${key}:${name}`, from: depth[0], to: depth[1], pale, light, second, loose: 0, bed: 0.13 * light, speed, grain: 0.62, gather: 1, fade: 0.1, lights: Math.max(24, lights * share),
      at: along(knot === from ? parts : evenly([...bezier([from[0], from[1] + off], [lerp(from[0], knot[0], 0.4), from[1] + off], [lerp(from[0], knot[0], 0.55), y], [knot[0], y]), ...parts.slice(1)], 72), () => width / 2),
    };
  });
}

export interface Confluence { key: string; /** Where all of it has come together. */ to: Point; wide: number; branches: readonly Branch[]; lights: number; depth: number; speed?: number }
/** Streams from where each `branches` stands that come together in one: each as wide, all the way, as its share. */
export function confluence({ key, to, wide, branches, lights, depth, speed = 58 }: Confluence): Course[] {
  const own = lanes(branches, wide);
  return branches.map(({ key: name, share, to: from, light = 1, pale = 0, depth: deep = depth }, i) => {
    const { width, off } = own[i], y = to[1] + off, run = to[0] - from[0];
    return {
      key: `${key}:${name}`, from: deep, to: deep, pale, light, loose: 0, bed: 0.13 * light, speed, grain: 0.62, gather: 1, fade: 0.1, lights: Math.max(24, lights * share),
      at: along(bezier([from[0], from[1]], [from[0] + run * 0.5, from[1]], [to[0] - run * 0.52, y], [to[0], y], 44), () => width / 2),
    };
  });
}
