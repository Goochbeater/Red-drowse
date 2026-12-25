// The lantern that a poem's petals make when all of it is seen at once: where each has its place on that, and how it is turned by
// hand. A verse stands about the end of the one it follows, as near as the others leave it room.
export type V3 = readonly [number, number, number];
export const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** So much of one and so much of another. */
export const sum = (a: V3, s: number, b: V3, t: number): V3 => [a[0] * s + b[0] * t, a[1] * s + b[1] * t, a[2] * s + b[2] * t];
export const unit = (a: V3): V3 => { const long = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / long, a[1] / long, a[2] / long]; };
/** One that is brought round about an axis. */
export const round = (v: V3, axis: V3, by: number): V3 => { const c = Math.cos(by), s = Math.sin(by), x = cross(axis, v), d = dot(axis, v) * (1 - c); return [v[0] * c + x[0] * s + axis[0] * d, v[1] * c + x[1] * s + axis[1] * d, v[2] * c + x[2] * s + axis[2] * d]; };
const between = (a: V3, b: V3) => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

/** How far along a petal the middle of its words is, and how far its thread goes on from. */
export const MIDDLE = 0.57, TIP = 0.95;
/** A place on it: how far a petal's foot is from the heart, and which way (from the bottom of it round to the left); and how far the
 * petal leans from pointing straight away from that. */
export interface Place { far: number; way: number; lean: number }
/** A petal that wants one. `up`: which of them it follows, or -1 for the heart; `order`: which it is of those that do; `on`: it is of the
 * poem that is being read. */
export interface Wants { key: string; up: number; long: number; wide: number; order: number; on: boolean }

/** Where on it a place is, and which way a petal there points. */
export function stands({ far, way, lean }: Place, size: number): { at: V3; to: V3 } {
  const a = far / size, c = Math.cos(way + Math.PI / 2), s = Math.sin(way + Math.PI / 2), ca = Math.cos(a), sa = Math.sin(a), at: V3 = [sa * c, sa * s, ca], out: V3 = [ca * c, ca * s, -sa], side: V3 = [-s, c, 0];
  return { at, to: sum(out, Math.cos(lean), side, Math.sin(lean)) };
}
const HEART: V3 = [0, 0, 1];
/** The way from one place to another, as it goes on from there. */
const onward = (from: V3, at: V3): V3 => unit(sum(at, dot(at, from), from, -1));

/** Whether there is more room up and down than to either side, or about as much, from how many times as wide as high that is. */
export const upward = (shape: number) => shape < 1.15;
/** Which way each of the first points: round the heart in the order they have on the loom, and more to where there is room, which is to
 * either side, or up and down (`shape`: how many times as wide as high that is); and the one that is being read where there is most. */
function about(first: readonly Wants[], heart: number, shape: number) {
  const of = first.length, tall = upward(shape), stretch = of > 12 ? 1 : tall ? 1.55 : shape > 2.3 ? 1 / 2 : 1 / 1.35, own = Math.max(0, first.findIndex(({ on }) => on));
  // Where it is higher than it is wide, a few of them stand half above it and half below.
  if (tall && of <= 8) {
    const above = Math.ceil(of / 2), from = (first[own]?.order ?? 0) - ((above - 1) >> 1);
    return first.map(({ order }) => { const k = (((order - from) % of) + of) % of, up = k < above, many = up ? above : of - above, at = up ? k : k - above; return (up ? -0.5 : 0.5) * Math.PI + (at - (many - 1) / 2) * Math.min(0.72, 1.7 / Math.max(1, many - 1)); });
  }
  // (Any of them may be the first; the long ones come to lie where they have room.)
  let best: number[] = [], least = Infinity;
  for (let n = 0; n < 24 * of; n += 1) {
    const turns = first.map(({ order }) => { const a = ((order + n / 24) / of) * 2 * Math.PI - Math.PI / 2; return Math.atan2(Math.sin(a) * stretch, Math.cos(a)); }), much = Math.max(0, ...first.map(({ long, wide }, i) => (heart + long) * Math.abs(tall ? Math.cos(turns[i]) : Math.sin(turns[i])) + wide * 0.3 * Math.abs(tall ? Math.sin(turns[i]) : Math.cos(turns[i])))) + (first.length ? (heart + first[own].long) * 0.7 * Math.abs(tall ? Math.cos(turns[own]) : Math.sin(turns[own])) : 0);
    if (much < least - 0.5) { least = much; best = turns; }
  }
  return best;
}
/** Give each a place. Those that had one (`had`) give way a little to those that are new; or to one another, where some have `grown`. */
export function arrange(list: readonly Wants[], heart: number, size: number, shape: number, had: ReadonlyMap<string, Place>, grown = false): Map<string, Place> {
  const many = list.length, count = new Map<number, number>(), ranks: number[] = [], rank = (n: number): number => (ranks[n] ??= list[n].up < 0 ? 0 : rank(list[n].up) + 1);
  for (const { up } of list) count.set(up, (count.get(up) ?? 0) + 1);
  const order = list.map((_, n) => n).sort((a, b) => rank(a) - rank(b)), at: V3[] = [], to: V3[] = [], tip: V3[] = [];
  const reach = list.map(({ up, long }) => ((up < 0 ? heart + 7 : 12) + MIDDLE * long) / size), broad = list.map(({ wide }) => wide / size), over = list.map(({ long }) => ((TIP - MIDDLE) * long) / size);
  /** Which way each points: away from what it follows, and a little away from the heart too. */
  const point = (n: number) => { const { up } = list[n]; to[n] = up < 0 ? onward(HEART, at[n]) : unit(sum(onward(tip[up], at[n]), 1, onward(HEART, at[n]), 0.7)); tip[n] = sum(at[n], Math.cos(over[n]), to[n], Math.sin(over[n])); };
  const first = list.filter(({ up }) => up < 0), turns = new Map(about(first, heart, shape).map((turn, n) => [first[n].key, turn]));
  let fresh = 0;
  for (const n of order) {
    const { key, up, long, order: k } = list[n], place = had.get(key), of = count.get(up)!;
    if (place) { const { at: foot, to: way } = stands(place, size), a = (MIDDLE * long) / size; at[n] = sum(foot, Math.cos(a), way, Math.sin(a)); }
    else {
      fresh += 1;
      // (Those that follow the same one spread out like a hand.)
      const from = up < 0 ? HEART : tip[up], turn = up < 0 ? turns.get(key)! : (k - (of - 1) / 2) * Math.min(0.85, 2.6 / of), way: V3 = up < 0 ? [Math.cos(turn), Math.sin(turn), 0] : round(sum(to[up], Math.cos(over[up]), at[up], -Math.sin(over[up])), from, turn), a = reach[n] + (up < 0 ? ((k * 0.618) % 1) * 0.5 * Math.max(0, of / 9 - 1) : 0);
      at[n] = unit(sum(from, Math.cos(a), way, Math.sin(a)));
    }
    point(n);
  }
  // Then each is drawn to what it follows, and pushed off by whatever else would cover its words.
  const move: [number, number, number][] = list.map(() => [0, 0, 0]), push = (n: number, away: V3, by: number) => { const one = move[n], way = onward(away, at[n]); one[0] += way[0] * by; one[1] += way[1] * by; one[2] += way[2] * by; };
  for (let left = fresh || grown ? (many < 40 ? 110 : many < 150 ? 60 : 36) : 0; left > 0; left -= 1) {
    for (const n of order) {
      const from = list[n].up < 0 ? HEART : tip[list[n].up], off = between(from, at[n]) - reach[n], near = (heart + 6 + MIDDLE * list[n].long * (list[n].up < 0 ? 1 : 1.12)) / size - between(HEART, at[n]);
      push(n, from, off > 0 ? -Math.min(0.05, off * 0.16) : -off * 0.5);
      if (near > 0) push(n, HEART, near);
    }
    for (let a = 0; a < many; a += 1) for (let b = a + 1; b < many; b += 1) {
      const i = order[a], j = order[b], [x, y, z] = at[i], [u, v, w] = at[j], need = 0.49 * (broad[i] + broad[j]), near = x * u + y * v + z * w;
      if (near < 0.3) continue;
      const off = need - Math.acos(Math.min(1, near));
      // (What is farther out gives way more. Two that stand in one place part to either side.)
      if (off > 0) { const by = off * 0.5, same = near > 0.99999, away: V3 = same ? unit(sum(at[j], 1, to[j], 0.01)) : at[j]; push(i, away, by * (rank(i) < rank(j) ? 0.5 : 1)); push(j, same ? unit(sum(at[i], 1, cross(at[i], to[i]), 0.01)) : at[i], by); }
      const [p, q, r] = tip[i], under = 0.33 * broad[i] + 0.44 * broad[j] - Math.acos(Math.max(-1, Math.min(1, p * u + q * v + r * w)));
      if (under > 0 && list[j].up !== i) push(j, tip[i], under * 0.4);
    }
    for (const n of order) { const one = move[n], old = had.has(list[n].key) ? 0.4 : 1; at[n] = unit([at[n][0] + one[0] * old, at[n][1] + one[1] * old, at[n][2] + one[2] * old]); one[0] = one[1] = one[2] = 0; point(n); }
  }
  return new Map(list.map(({ key, long }, n) => {
    const a = (MIDDLE * long) / size, foot = unit(sum(at[n], Math.cos(a), to[n], -Math.sin(a))), way = unit(sum(to[n], Math.cos(a), at[n], Math.sin(a))), far = Math.max(0.001, between(HEART, foot)), turn = Math.atan2(foot[1], foot[0]), c = Math.cos(turn), s = Math.sin(turn);
    return [key, { far: far * size, way: turn - Math.PI / 2, lean: Math.atan2(-s * way[0] + c * way[1], Math.cos(far) * (c * way[0] + s * way[1]) - Math.sin(far) * way[2]) }];
  }));
}
/** How large it has to be for them all: so large that they cover it not quite to the back, and that the first of them can be read from
 * the front. */
export function sized(list: readonly Wants[], heart: number) {
  const cover = list.reduce((all, { long, wide }) => all + long * wide * 0.74, Math.PI * heart ** 2), first = list.filter(({ up }) => up < 0), reach = first.reduce((all, { long }) => all + long, 0) / Math.max(1, first.length);
  return Math.max(230, Math.sqrt(cover / (7.2 + Math.min(3, list.length / 80))), (heart + reach * 0.62) / 0.82);
}

/** How a lantern is turned: by hand, by what that leaves it, or to bring something to the front. It hangs, so it goes round its
 * thread, and is looked at from higher or lower; which way up it is stays as it was. */
export class Spin {
  private yaw = 0;
  private pitch = 0;
  private going: [number, number] = [0, 0];
  private to: readonly [number, number] | null = null;
  private before = 0;
  /** How fast it goes round, and how long it has been still, s. */
  quick = 0;
  still = 9;
  /** How fast it is to go round by itself, as one does that is turned by the heat of its candle; it comes to that slowly. */
  turns = 0;
  private drift = 0;
  /** Where its own right, bottom and front have got to, with a little more to either side for the wind. */
  axes(yaw = 0, pitch = 0): readonly [V3, V3, V3] { const [a, b] = [this.yaw + yaw, this.pitch + pitch], c = Math.cos(a), s = Math.sin(a), d = Math.cos(b), t = Math.sin(b); return [[c, -s * t, -s * d], [0, d, -t], [s, c * t, c * d]]; }
  /** And where they will have got to. */
  get ends(): readonly [V3, V3, V3] { const [yaw, pitch] = this.to ?? [this.yaw, this.pitch]; return this.axes(yaw - this.yaw, pitch - this.pitch); }
  /** What of it is to the front. */
  get front(): V3 { const [x, y, z] = this.axes(); return [x[2], y[2], z[2]]; }
  /** Its front is drawn so far over (in its own sizes), in so many seconds. */
  drag(dx: number, dy: number, dt: number) {
    const share = Math.min(1, dt * 14), quick = Math.max(dt, 0.008);
    this.to = null;
    this.yaw += dx / Math.max(0.45, Math.cos(this.pitch));
    this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch + dy));
    this.going = [this.going[0] + (dx / quick - this.going[0]) * share, this.going[1] + (dy / quick - this.going[1]) * share];
  }
  hold() { this.going = [0, 0]; this.to = null; }
  /** Bring something of it to the front: all the way, or part of it; slowly, or so that it is there already. */
  face([x, y, z]: V3, share = 1, now = false) {
    const yaw = -Math.atan2(x, z) - this.yaw, pitch = Math.max(-1.25, Math.min(1.25, -Math.atan2(y, Math.hypot(x, z)))) - this.pitch;
    this.going = [0, 0];
    this.to = [this.yaw + (yaw - Math.round(yaw / (2 * Math.PI)) * 2 * Math.PI) * share, this.pitch + pitch * share];
    if (now) { [this.yaw, this.pitch] = this.to; this.before = this.yaw; this.to = null; }
  }
  rest(now = false) { if (now) { this.yaw = this.pitch = this.before = 0; this.hold(); } else this.face(HEART); }
  /** Whether it is still turning. */
  step(dt: number, calm = false): boolean {
    const from = this.yaw + this.pitch, turning = this.on(dt, calm);
    this.still = Math.abs(this.yaw + this.pitch - from) + Math.abs(this.yaw - this.before) > 1e-4 ? 0 : this.still + dt;
    if (dt > 0) this.quick += ((this.yaw - this.before) / dt - this.quick) * (1 - Math.exp(-dt / 0.14));
    this.before = this.yaw;
    return turning;
  }
  private on(dt: number, calm: boolean) {
    const { going } = this;
    if (this.to) {
      this.drift = 0;
      const [yaw, pitch] = this.to, share = calm ? 1 : 1 - Math.exp(-dt / 0.2);
      this.yaw += (yaw - this.yaw) * share;
      this.pitch += (pitch - this.pitch) * share;
      if (Math.hypot(yaw - this.yaw, pitch - this.pitch) < 0.0015) { this.yaw = yaw; this.pitch = pitch; this.to = null; }
      return this.to !== null;
    }
    if (calm || Math.hypot(...going) < 0.012) {
      this.going = [0, 0];
      this.drift += (this.turns - this.drift) * (1 - Math.exp(-dt / (this.turns ? 1.6 : 0.5)));
      if (calm || Math.abs(this.drift) < 0.004) { this.drift = calm || !this.turns ? 0 : this.drift; return false; }
      this.yaw += this.drift * dt;
      this.pitch *= Math.exp(-dt / 3);
      return true;
    }
    this.yaw += going[0] * dt;
    this.pitch = Math.max(-1.25, Math.min(1.25, this.pitch + going[1] * dt));
    const slow = Math.exp(-dt * 2.1);
    this.going = [going[0] * slow, going[1] * slow];
    return true;
  }
}
