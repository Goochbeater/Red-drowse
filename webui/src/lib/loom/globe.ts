// Spherical 3D layout and upright Spin camera for Drowse's Immersive Globe.
// Adapted from Daughter's sphere.ts geometry (geodesic repulsion, upright yaw/pitch inertia,
// smooth face-to-front transitions) in pure Logprob style (no lantern or candle motifs).

export type V3 = readonly [number, number, number];

export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];

export const cross = (a: V3, b: V3): V3 => [
  a[1] * b[2] - a[2] * b[1],
  a[2] * b[0] - a[0] * b[2],
  a[0] * b[1] - a[1] * b[0],
];

export const sum = (a: V3, s: number, b: V3, t: number): V3 => [
  a[0] * s + b[0] * t,
  a[1] * s + b[1] * t,
  a[2] * s + b[2] * t,
];

export const unit = (a: V3): V3 => {
  const len = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / len, a[1] / len, a[2] / len];
};

export const round = (v: V3, axis: V3, by: number): V3 => {
  const c = Math.cos(by);
  const s = Math.sin(by);
  const x = cross(axis, v);
  const d = dot(axis, v) * (1 - c);
  return [
    v[0] * c + x[0] * s + axis[0] * d,
    v[1] * c + x[1] * s + axis[1] * d,
    v[2] * c + x[2] * s + axis[2] * d,
  ];
};

const between = (a: V3, b: V3): number => Math.acos(Math.max(-1, Math.min(1, dot(a, b))));

export const MIDDLE = 0.52;
export const TIP = 0.94;
const HEART: V3 = [0, 0, 1];

export interface GlobePlace {
  far: number;
  way: number;
  lean: number;
}

export interface GlobeItem {
  key: string;
  up: number;
  long: number;
  wide: number;
  order: number;
  on: boolean;
}

export function stands({ far, way, lean }: GlobePlace, radius: number): { at: V3; to: V3 } {
  const a = far / radius;
  const c = Math.cos(way + Math.PI / 2);
  const s = Math.sin(way + Math.PI / 2);
  const ca = Math.cos(a);
  const sa = Math.sin(a);
  const at: V3 = [sa * c, sa * s, ca];
  const out: V3 = [ca * c, ca * s, -sa];
  const side: V3 = [-s, c, 0];
  return { at, to: sum(out, Math.cos(lean), side, Math.sin(lean)) };
}

const onward = (from: V3, at: V3): V3 => unit(sum(at, dot(at, from), from, -1));

export function sized(list: readonly GlobeItem[], heart: number): number {
  const cover = list.reduce((acc, { long, wide }) => acc + long * wide * 0.72, Math.PI * heart ** 2);
  const first = list.filter(({ up }) => up < 0);
  const reach = first.reduce((acc, { long }) => acc + long, 0) / Math.max(1, first.length);
  return Math.max(240, Math.sqrt(cover / (6.8 + Math.min(3, list.length / 70))), (heart + reach * 0.62) / 0.8);
}

function aboutRoots(first: readonly GlobeItem[], heart: number, aspect: number): number[] {
  const count = first.length;
  if (count === 0) return [];
  const tall = aspect < 1.15;
  const stretch = count > 12 ? 1 : tall ? 1.5 : aspect > 2.2 ? 0.55 : 0.78;
  const own = Math.max(0, first.findIndex(({ on }) => on));
  if (tall && count <= 8) {
    const above = Math.ceil(count / 2);
    const from = (first[own]?.order ?? 0) - ((above - 1) >> 1);
    return first.map(({ order }) => {
      const k = (((order - from) % count) + count) % count;
      const isUp = k < above;
      const many = isUp ? above : count - above;
      const at = isUp ? k : k - above;
      return (isUp ? -0.5 : 0.5) * Math.PI + (at - (many - 1) / 2) * Math.min(0.72, 1.7 / Math.max(1, many - 1));
    });
  }
  let best: number[] = [];
  let least = Infinity;
  for (let n = 0; n < 24 * count; n += 1) {
    const turns = first.map(({ order }) => {
      const a = ((order + n / 24) / count) * 2 * Math.PI - Math.PI / 2;
      return Math.atan2(Math.sin(a) * stretch, Math.cos(a));
    });
    const span =
      Math.max(
        0,
        ...first.map(({ long, wide }, i) =>
          (heart + long) * Math.abs(tall ? Math.cos(turns[i]) : Math.sin(turns[i])) +
          wide * 0.3 * Math.abs(tall ? Math.sin(turns[i]) : Math.cos(turns[i])),
        ),
      ) +
      (heart + first[own].long) * 0.7 * Math.abs(tall ? Math.cos(turns[own]) : Math.sin(turns[own]));
    if (span < least - 0.5) {
      least = span;
      best = turns;
    }
  }
  return best;
}

export function arrangeGlobe(
  list: readonly GlobeItem[],
  heart: number,
  radius: number,
  aspect: number,
  previous: ReadonlyMap<string, GlobePlace>,
): Map<string, GlobePlace> {
  const many = list.length;
  if (many === 0) return new Map();
  const count = new Map<number, number>();
  const ranks: number[] = [];
  const rank = (n: number): number => (ranks[n] ??= list[n].up < 0 ? 0 : rank(list[n].up) + 1);
  for (const { up } of list) count.set(up, (count.get(up) ?? 0) + 1);

  const order = list.map((_, n) => n).sort((a, b) => rank(a) - rank(b));
  const at: V3[] = [];
  const to: V3[] = [];
  const tip: V3[] = [];
  const reach = list.map(({ up, long }) => ((up < 0 ? heart + 10 : 14) + MIDDLE * long) / radius);
  const broad = list.map(({ wide }) => wide / radius);
  const over = list.map(({ long }) => ((TIP - MIDDLE) * long) / radius);

  const point = (n: number) => {
    const { up } = list[n];
    to[n] = up < 0 ? onward(HEART, at[n]) : unit(sum(onward(tip[up], at[n]), 1, onward(HEART, at[n]), 0.65));
    tip[n] = sum(at[n], Math.cos(over[n]), to[n], Math.sin(over[n]));
  };

  const first = list.filter(({ up }) => up < 0);
  const turns = new Map(aboutRoots(first, heart, aspect).map((t, i) => [first[i].key, t]));

  let fresh = 0;
  for (const n of order) {
    const { key, up, long, order: k } = list[n];
    const prev = previous.get(key);
    const of = count.get(up) ?? 1;
    if (prev) {
      const { at: foot, to: way } = stands(prev, radius);
      const a = (MIDDLE * long) / radius;
      at[n] = sum(foot, Math.cos(a), way, Math.sin(a));
    } else {
      fresh += 1;
      const from = up < 0 ? HEART : tip[up];
      const turn = up < 0 ? (turns.get(key) ?? 0) : (k - (of - 1) / 2) * Math.min(0.85, 2.5 / of);
      const way: V3 =
        up < 0
          ? [Math.cos(turn), Math.sin(turn), 0]
          : round(sum(to[up], Math.cos(over[up]), at[up], -Math.sin(over[up])), from, turn);
      const a = reach[n] + (up < 0 ? ((k * 0.618) % 1) * 0.45 * Math.max(0, of / 9 - 1) : 0);
      at[n] = unit(sum(from, Math.cos(a), way, Math.sin(a)));
    }
    point(n);
  }

  const move: [number, number, number][] = list.map(() => [0, 0, 0]);
  const push = (n: number, away: V3, by: number) => {
    const one = move[n];
    const way = onward(away, at[n]);
    one[0] += way[0] * by;
    one[1] += way[1] * by;
    one[2] += way[2] * by;
  };

  const steps = fresh > 0 ? (many < 40 ? 96 : many < 140 ? 52 : 30) : 0;
  for (let left = steps; left > 0; left -= 1) {
    for (const n of order) {
      const from = list[n].up < 0 ? HEART : tip[list[n].up];
      const off = between(from, at[n]) - reach[n];
      const near = (heart + 6 + MIDDLE * list[n].long * (list[n].up < 0 ? 1 : 1.12)) / radius - between(HEART, at[n]);
      push(n, from, off > 0 ? -Math.min(0.05, off * 0.16) : -off * 0.5);
      if (near > 0) push(n, HEART, near);
    }
    for (let a = 0; a < many; a += 1) {
      for (let b = a + 1; b < many; b += 1) {
        const i = order[a];
        const j = order[b];
        const [x, y, z] = at[i];
        const [u, v, w] = at[j];
        const need = 0.52 * (broad[i] + broad[j]);
        const near = x * u + y * v + z * w;
        if (near < 0.25) continue;
        const off = need - Math.acos(Math.min(1, near));
        if (off > 0) {
          const by = off * 0.5;
          const same = near > 0.99999;
          const away: V3 = same ? unit(sum(at[j], 1, to[j], 0.01)) : at[j];
          push(i, away, by * (rank(i) < rank(j) ? 0.5 : 1));
          push(j, same ? unit(sum(at[i], 1, cross(at[i], to[i]), 0.01)) : at[i], by);
        }
      }
    }
    for (const n of order) {
      const one = move[n];
      const damping = previous.has(list[n].key) ? 0.45 : 1;
      at[n] = unit([at[n][0] + one[0] * damping, at[n][1] + one[1] * damping, at[n][2] + one[2] * damping]);
      one[0] = one[1] = one[2] = 0;
      point(n);
    }
  }

  return new Map(
    list.map(({ key, long }, n) => {
      const a = (MIDDLE * long) / radius;
      const foot = unit(sum(at[n], Math.cos(a), to[n], -Math.sin(a)));
      const way = unit(sum(to[n], Math.cos(a), at[n], Math.sin(a)));
      const far = Math.max(0.001, between(HEART, foot));
      const turn = Math.atan2(foot[1], foot[0]);
      const c = Math.cos(turn);
      const s = Math.sin(turn);
      const lean = Math.atan2(
        -s * way[0] + c * way[1],
        Math.cos(far) * (c * way[0] + s * way[1]) - Math.sin(far) * way[2],
      );
      return [key, { far: far * radius, way: turn - Math.PI / 2, lean }];
    }),
  );
}

/** Upright yaw/pitch sphere controller with inertia, smooth target focus, and optional quiet drift. */
export class GlobeSpin {
  private yaw = 0;
  private pitch = 0;
  private vel: [number, number] = [0, 0];
  private target: readonly [number, number] | null = null;
  private drift = 0;
  stillSeconds = 0;
  /** Gentle resting drift speed (rad/s); set to 0 under reduced motion or user interaction. */
  idleDrift = 0;

  axes(): readonly [V3, V3, V3] {
    const c = Math.cos(this.yaw);
    const s = Math.sin(this.yaw);
    const d = Math.cos(this.pitch);
    const t = Math.sin(this.pitch);
    return [
      [c, -s * t, -s * d],
      [0, d, -t],
      [s, c * t, c * d],
    ];
  }

  project(p: V3): V3 {
    const [rx, ry, rz] = this.axes();
    return [
      p[0] * rx[0] + p[1] * ry[0] + p[2] * rz[0],
      p[0] * rx[1] + p[1] * ry[1] + p[2] * rz[1],
      p[0] * rx[2] + p[1] * ry[2] + p[2] * rz[2],
    ];
  }

  drag(dx: number, dy: number, dt: number): void {
    const share = Math.min(1, dt * 14);
    const safeDt = Math.max(dt, 0.008);
    this.target = null;
    this.drift = 0;
    this.stillSeconds = 0;
    this.yaw += dx / Math.max(0.45, Math.cos(this.pitch));
    this.pitch = Math.max(-1.22, Math.min(1.22, this.pitch + dy));
    this.vel = [
      this.vel[0] + (dx / safeDt - this.vel[0]) * share,
      this.vel[1] + (dy / safeDt - this.vel[1]) * share,
    ];
  }

  hold(): void {
    this.vel = [0, 0];
    this.target = null;
    this.drift = 0;
    this.stillSeconds = 0;
  }

  face([x, y, z]: V3, immediate = false): void {
    const dyaw = -Math.atan2(x, z) - this.yaw;
    const targetPitch = Math.max(-1.22, Math.min(1.22, -Math.atan2(y, Math.hypot(x, z))));
    this.vel = [0, 0];
    this.drift = 0;
    this.stillSeconds = 0;
    const wrapped = dyaw - Math.round(dyaw / (2 * Math.PI)) * 2 * Math.PI;
    this.target = [this.yaw + wrapped, targetPitch];
    if (immediate) {
      this.yaw = this.target[0];
      this.pitch = this.target[1];
      this.target = null;
    }
  }

  reset(immediate = false): void {
    if (immediate) {
      this.yaw = 0;
      this.pitch = 0;
      this.hold();
    } else {
      this.face(HEART, false);
    }
  }

  step(dt: number, calm = false): boolean {
    if (this.target) {
      const [ty, tp] = this.target;
      const share = calm ? 1 : 1 - Math.exp(-dt / 0.18);
      this.yaw += (ty - this.yaw) * share;
      this.pitch += (tp - this.pitch) * share;
      this.stillSeconds = 0;
      if (Math.hypot(ty - this.yaw, tp - this.pitch) < 0.0015) {
        this.yaw = ty;
        this.pitch = tp;
        this.target = null;
        return false;
      }
      return true;
    }

    const speed = Math.hypot(this.vel[0], this.vel[1]);
    if (!calm && speed >= 0.012) {
      this.yaw += this.vel[0] * dt;
      this.pitch = Math.max(-1.22, Math.min(1.22, this.pitch + this.vel[1] * dt));
      const decay = Math.exp(-dt * 2.2);
      this.vel = [this.vel[0] * decay, this.vel[1] * decay];
      this.stillSeconds = 0;
      return true;
    }

    this.vel = [0, 0];
    this.stillSeconds += dt;
    if (calm || this.idleDrift === 0 || this.stillSeconds < 2.5) {
      this.drift = 0;
      return !calm && this.idleDrift !== 0 && this.stillSeconds < 2.6;
    }
    this.drift += (this.idleDrift - this.drift) * (1 - Math.exp(-dt / 1.4));
    this.yaw += this.drift * dt;
    this.pitch *= Math.exp(-dt / 3.2);
    return true;
  }
}
