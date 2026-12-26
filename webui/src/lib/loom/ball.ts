// The loom made round: the whole conversation on one ball, to be turned in the hand. It begins at one pole and runs over
// to the other, and what is chosen comes to the front with its stream running from left to right, as on the map. What is
// at the front is near and can be read; the rest of it goes round behind and is still there.
import { SAMPLES } from "../river/engine";
import { bezier, clamp, smooth, type Point } from "../river/courses";
import { THIN, type Passage } from "./delta";

type V3 = readonly [x: number, y: number, z: number];
/** The ball's rows: where its own axes are on the screen, whose x goes right, y down and z toward the eye. */
type Turned = [V3, V3, V3];

const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a: V3): V3 => { const far = Math.hypot(...a) || 1; return [a[0] / far, a[1] / far, a[2] / far]; };
const times = (m: Turned, v: V3): V3 => [dot(m[0], v), dot(m[1], v), dot(m[2], v)];
const flip = (m: Turned): Turned => [[m[0][0], m[1][0], m[2][0]], [m[0][1], m[1][1], m[2][1]], [m[0][2], m[1][2], m[2][2]]];
const both = (a: Turned, b: Turned): Turned => { const c = flip(b); return [[dot(a[0], c[0]), dot(a[0], c[1]), dot(a[0], c[2])], [dot(a[1], c[0]), dot(a[1], c[1]), dot(a[1], c[2])], [dot(a[2], c[0]), dot(a[2], c[1]), dot(a[2], c[2])]]; };
/** A turn about an axis (of length 1), by so much. */
function about([x, y, z]: V3, by: number): Turned { const c = Math.cos(by), s = Math.sin(by), t = 1 - c; return [[t * x * x + c, t * x * y - s * z, t * x * z + s * y], [t * x * y + s * z, t * y * y + c, t * y * z - s * x], [t * x * z - s * y, t * y * z + s * x, t * z * z + c]]; }
/** A place on it: how far from the pole it begins at, and how far round. */
const on = (from: number, round: number): V3 => [Math.sin(from) * Math.cos(round), Math.sin(from) * Math.sin(round), Math.cos(from)];

interface Way { /** SAMPLES places along its stream. */ at: Float32Array; /** Where it is read, and which way its stream goes there. */ mid: V3; along: V3; half: number }
/** Where something on the ball is on the screen: `z` is 1 at the front, 0 at its edge and below that behind it. */
export interface Seen { x: number; y: number; z: number; near: number }

const EYE = 3.1;

export class Ball {
  r = 300;
  cx = 0;
  cy = 0;
  private ways = new Map<string, Way>();
  private turned: Turned = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  private going: { from: Turned; axis: V3; by: number; u: number; takes: number } | null = null;
  private push: [number, number] = [0, 0];
  private idle = 0;

  /** Lay the conversation on it. */
  arrange(first: readonly Passage[]): void {
    let ends = 0, deep = 0;
    const count = (one: Passage, level: number): void => { deep = Math.max(deep, level); if (one.kids.length) for (const kid of one.kids) count(kid, level + 1); else ends += 1; };
    for (const one of first) count(one, 0);
    const apart = Math.min((2 * Math.PI) / Math.max(1, ends), 0.62), pole = 0.34, step = Math.min(0.46, (Math.PI * 0.88 - pole) / (deep + 1));
    let n = 0;
    const round = new Map<Passage, number>();
    const place = (one: Passage): number => { const own = one.kids.length ? one.kids.map(place) : [(n++ - (ends - 1) / 2) * apart], at = (own[0] + own[own.length - 1]) / 2; round.set(one, at); return at; };
    for (const one of first) place(one);
    const middle = first.length ? (round.get(first[0])! + round.get(first[first.length - 1])!) / 2 : 0;
    this.ways = new Map();
    const lay = (key: string, line: readonly Point[], half: number, read: Point): void => {
      const at = new Float32Array(SAMPLES * 3), dots = line.map(([a, b]) => on(a, b)), far = [0];
      for (let i = 1; i < dots.length; i += 1) far.push(far[i - 1] + Math.hypot(dots[i][0] - dots[i - 1][0], dots[i][1] - dots[i - 1][1], dots[i][2] - dots[i - 1][2]));
      for (let k = 0, i = 1; k < SAMPLES; k += 1) {
        const want = (k / (SAMPLES - 1)) * far[far.length - 1];
        while (i < dots.length - 1 && far[i] < want) i += 1;
        const u = clamp((want - far[i - 1]) / Math.max(1e-6, far[i] - far[i - 1])), a = dots[i - 1], b = dots[i];
        at.set(unit([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u]), 3 * k);
      }
      const mid = on(read[0], read[1]), next = on(read[0] + 0.02, read[1]);
      this.ways.set(key, { at, mid, along: unit([next[0] - mid[0], next[1] - mid[1], next[2] - mid[2]]), half });
    };
    const go = (one: Passage, level: number, from: Point): void => {
      const to = pole + (level + (one.kids.length ? 0.56 : 0.8)) * step, at = round.get(one)!, far = to - from[0], line = bezier(from, [from[0] + far * 0.42, from[1]], [to - far * 0.5, at], [to, at], 30);
      lay(one.key, line, one.half, line[24]);
      for (const kid of one.kids) go(kid, level + 1, [to, at]);
    };
    const start = Math.max(0.1, pole - step * 0.44);
    lay("", Array.from({ length: 8 }, (_, i) => [0.02 + ((start - 0.02) * i) / 7, middle] as const), 7, [start / 2, middle]);
    for (const one of first) go(one, 0, [start, middle]);
  }

  /** Bring a passage to the front. */
  go(key: string, takes = 0.9): void {
    const way = this.ways.get(key);
    if (!way) return;
    const f = way.mid, e = unit([way.along[0] - f[0] * dot(way.along, f), way.along[1] - f[1] * dot(way.along, f), way.along[2] - f[2] * dot(way.along, f)]), want: Turned = [e, cross(f, e), f];
    const by = both(want, flip(this.turned)), angle = Math.acos(clamp((by[0][0] + by[1][1] + by[2][2] - 1) / 2, -1, 1));
    this.push = [0, 0];
    this.touch();
    if (angle < 1e-4) { this.going = null; return; }
    let axis: V3 = [by[2][1] - by[1][2], by[0][2] - by[2][0], by[1][0] - by[0][1]];
    // (Half way round there is no telling which way: any axis across will do.)
    if (Math.hypot(...axis) < 1e-3) axis = [0, 1, 0];
    if (takes <= 0) { this.turned = want; this.going = null; return; }
    this.going = { from: this.turned, axis: unit(axis), by: angle, u: 0, takes: takes * (0.7 + 0.3 * Math.min(1, angle)) };
  }
  touch(): void { this.idle = 0; }
  /** Turn it under a hand that goes so many px over its front. */
  pull(dx: number, dy: number): void {
    this.going = null;
    this.touch();
    const far = Math.hypot(dx, dy);
    if (far > 1e-3) this.turned = both(about([-dy / far, dx / far, 0], far / this.r), this.turned);
  }
  fling(vx: number, vy: number): void { const most = 2600 / Math.max(1, Math.hypot(vx, vy)); this.push = most < 1 ? [vx * most, vy * most] : [vx, vy]; }
  hold(): void { this.push = [0, 0]; this.going = null; this.touch(); }

  /** `rests`: nobody is doing anything with it, and after a while it turns a little by itself. */
  step(dt: number, rests: boolean): boolean {
    const [vx, vy] = this.push, speed = Math.hypot(vx, vy);
    this.idle += dt;
    if (this.going) {
      const own = this.going;
      own.u = Math.min(1, own.u + dt / own.takes);
      const e = own.u < 0.5 ? 4 * own.u ** 3 : 1 - (-2 * own.u + 2) ** 3 / 2;
      this.turned = both(about(own.axis, own.by * e), own.from);
      this.idle = 0;
      if (own.u >= 1) this.going = null;
      return true;
    }
    if (speed > 6) {
      this.pull(vx * dt, vy * dt);
      const less = Math.exp(-dt / 0.7);
      this.push = [vx * less, vy * less];
      return true;
    }
    this.push = [0, 0];
    if (rests && this.idle > 9) { const idle = this.idle; this.pull(this.r * 0.045 * smooth((idle - 9) / 4) * dt, 0); this.idle = idle; }
    return rests;
  }

  private spot(v: V3): Seen { const [x, y, z] = times(this.turned, v), near = EYE / (EYE - z); return { x: this.cx + x * this.r * near, y: this.cy + y * this.r * near, z, near }; }
  /** Where a passage is read. */
  seen(key: string): Seen | null { const way = this.ways.get(key); return way ? this.spot(way.mid) : null; }
  /** Its stream as it is on the screen now. `ground` says where a place on the screen is for whoever draws it. */
  course(key: string, ground: { x: number; y: number; zoom: number; fx: number; fy: number }): Float32Array | null {
    const way = this.ways.get(key);
    if (!way) return null;
    const out = new Float32Array(SAMPLES * 4), [a, b, c] = this.turned, { at } = way;
    for (let i = 0; i < SAMPLES; i += 1) {
      const x = at[3 * i], y = at[3 * i + 1], z = at[3 * i + 2], sx = a[0] * x + a[1] * y + a[2] * z, sy = b[0] * x + b[1] * y + b[2] * z, sz = c[0] * x + c[1] * y + c[2] * z, near = EYE / (EYE - sz);
      out[4 * i] = ground.x + (this.cx + sx * this.r * near - ground.fx) / ground.zoom;
      out[4 * i + 1] = ground.y + (this.cy + sy * this.r * near - ground.fy) / ground.zoom;
      out[4 * i + 2] = Math.max(THIN * 0.7, way.half * (0.5 + 0.5 * smooth((sz + 0.4) / 1.2))) / ground.zoom;
      out[4 * i + 3] = 0.16 + 0.84 * smooth((sz + 0.2) / 0.8);
    }
    return out;
  }
  /** The passage whose stream runs nearest to a place on the screen, on the side that is seen. */
  nearest(x: number, y: number, most = 26): string | null {
    let best: string | null = null, least = most;
    for (const [key, way] of this.ways) {
      if (!key) continue;
      for (let i = 8; i < SAMPLES; i += 3) { const own = this.spot([way.at[3 * i], way.at[3 * i + 1], way.at[3 * i + 2]]); if (own.z < 0.05) continue; const far = Math.hypot(own.x - x, own.y - y); if (far < least) { least = far; best = key; } }
    }
    return best;
  }
}
