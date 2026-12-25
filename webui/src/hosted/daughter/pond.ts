// Water as it moves: how high it stands in every square of a grid, and how fast that changes. Whatever falls into it sends waves out,
// the short ones ahead of the long, as on a pond. The bed isn't even, so they go faster in one place than in another and no ring of
// them stays round; they cross one another, and die away. (water.ts draws it, and knows what falls.)
import { seeded } from "./tree";

/** Squares beyond the edges of what is seen, where the waves run out. */
export const SHORE = 10;
/** Steps a second. */
const RATE = 360;
/** How fast long waves go (squares a second), how much faster short ones do, how soon all of them die away, and how much sooner the short. */
const SPEED = 80, HASTE = 5000, RESTS = 0.75, THICK = 1.6;

/** Something uneven, about -1 to 1: much the same from one square to the next, and another `every` squares on. */
function uneven(cols: number, rows: number, every: number, random: () => number) {
  const wide = Math.ceil(cols / every) + 4, points = Float32Array.from({ length: wide * (Math.ceil(rows / every) + 4) }, () => (random() * 2 - 1) * 1.9), out = new Float32Array(cols * rows);
  const weights = (f: number) => [(1 - f) ** 3 / 6, (3 * f ** 3 - 6 * f * f + 4) / 6, (3 * (1 - f) ** 3 - 6 * (1 - f) ** 2 + 4) / 6, f ** 3 / 6], across = Array.from({ length: cols }, (_, x) => weights((x / every) % 1));
  for (let y = 0; y < rows; y += 1) {
    const down = weights((y / every) % 1), top = Math.floor(y / every) * wide;
    for (let x = 0; x < cols; x += 1) {
      const from = top + Math.floor(x / every);
      let sum = 0;
      for (let b = 0; b < 4; b += 1) for (let a = 0; a < 4; a += 1) sum += points[from + b * wide + a] * across[x][a] * down[b];
      out[y * cols + x] = sum;
    }
  }
  return out;
}

export class Pond {
  readonly cols: number;
  readonly rows: number;
  /** How high it stands, px. */
  readonly height: Float32Array;
  private readonly rises: Float32Array;
  private readonly bent: Float32Array;
  /** How fast waves go in each square, 1 being as fast as on an even bed. */
  private readonly quick: Float32Array;
  private readonly pull: Float32Array;
  private readonly calm: Float32Array;
  private owed = 0;

  /** As large as a window, in squares of `cell` px. */
  constructor(readonly wide: number, readonly high: number, readonly cell: number) {
    const cols = (this.cols = Math.ceil(wide / cell) + SHORE * 2), rows = (this.rows = Math.ceil(high / cell) + SHORE * 2), n = cols * rows, random = seeded(n < 20000 ? 39 : 1);
    this.height = new Float32Array(n);
    this.rises = new Float32Array(n);
    this.bent = new Float32Array(n);
    // (Of many such beds these two bend what comes from the site's name most evenly.)
    const broad = uneven(cols, rows, 23, random), fine = uneven(cols, rows, 9, random);
    this.quick = broad.map((v, i) => Math.max(0.6, Math.min(1.42, 1 + 0.25 * v + 0.16 * fine[i])));
    this.pull = this.quick.map((v) => (SPEED * v) ** 2);
    this.calm = new Float32Array(n);
    for (let y = 0; y < rows; y += 1) for (let x = 0; x < cols; x += 1) {
      const out = Math.max(0, 1 - Math.min(x, y, cols - 1 - x, rows - 1 - y) / SHORE);
      this.calm[y * cols + x] = Math.exp(-(RESTS + 46 * out * out) / RATE);
    }
  }

  /** Something falls in there: how wide it is (px), and how hard it falls (px a second that it pushes the water down). */
  fall(x: number, y: number, wide: number, hard: number) {
    const { cols, rows, cell, rises } = this, at = x / cell + SHORE - 0.5, down = y / cell + SHORE - 0.5, r = wide / cell, reach = Math.ceil(r * 3.2);
    for (let b = Math.max(2, Math.floor(down) - reach); b < Math.min(rows - 2, down + reach); b += 1) for (let a = Math.max(2, Math.floor(at) - reach); a < Math.min(cols - 2, at + reach); a += 1) {
      const q = ((a - at) ** 2 + (b - down) ** 2) / (r * r);
      // (What is pushed down in the middle comes up round it.)
      rises[b * cols + a] -= hard * (1 - q) * Math.exp(-q);
    }
  }

  /** The water is pushed up along an edge, `edge` squares' worth of `far` from where that was measured. */
  push(far: Float32Array, edge: number, wide: number, hard: number) {
    const { rises } = this;
    for (let i = 0; i < far.length; i += 1) { const u = (far[i] - edge) / wide; if (u > -3 && u < 3) rises[i] += hard * (1 - 2 * u * u) * Math.exp(-u * u); }
  }

  /** How far every square is from a place as waves go there: how many px one would have gone on an even bed in that time. */
  far(x: number, y: number) {
    const { cols, rows, cell, quick } = this, at = x / cell + SHORE - 0.5, down = y / cell + SHORE - 0.5, out = new Float32Array(cols * rows);
    for (let b = 0; b < rows; b += 1) for (let a = 0; a < cols; a += 1) {
      const off = Math.hypot(a - at, b - down), stops = Math.max(4, Math.min(28, Math.ceil(off / 5)));
      let slow = 0;
      for (let k = 0; k < stops; k += 1) { const t = (k + 0.5) / stops; slow += 1 / quick[Math.max(0, Math.min(rows - 1, Math.round(down + (b - down) * t))) * cols + Math.max(0, Math.min(cols - 1, Math.round(at + (a - at) * t)))]; }
      out[b * cols + a] = (off * cell * slow) / stops;
    }
    return out;
  }

  /** Only so much is left of how it moves. */
  still(share: number) { for (const all of [this.height, this.rises]) for (let i = 0; i < all.length; i += 1) all[i] *= share; }

  step(seconds: number) {
    for (this.owed += seconds; this.owed >= 1 / RATE; this.owed -= 1 / RATE) this.once();
  }
  private once() {
    const { cols, rows, height, rises, bent, pull, calm } = this, dt = 1 / RATE;
    for (let y = 1; y < rows - 1; y += 1) for (let i = y * cols + 1, end = i + cols - 2; i < end; i += 1) bent[i] = height[i - 1] + height[i + 1] + height[i - cols] + height[i + cols] - 4 * height[i];
    for (let y = 2; y < rows - 2; y += 1) for (let i = y * cols + 2, end = i + cols - 4; i < end; i += 1) rises[i] = (rises[i] + dt * (pull[i] * bent[i] - HASTE * (bent[i - 1] + bent[i + 1] + bent[i - cols] + bent[i + cols] - 4 * bent[i]))) * calm[i];
    for (let i = cols * 2, end = cols * (rows - 2); i < end; i += 1) height[i] += dt * (rises[i] + THICK * bent[i]);
  }
}
