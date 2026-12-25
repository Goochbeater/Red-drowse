// How a verse is set on a petal: lines of English about one axis, columns of characters with their heads level, as they are on a
// page; and each as long as there is room for where it stands, as on a painted fan. So a petal need be no larger than its words.
import { half } from "./petals";
import { MIDDLE } from "./sphere";

/** A line of it: which of its parts are in it, and where its middle is, from where the middle of the petal's words is. */
export interface Row { from: number; to: number; x: number; y: number }
interface Poured { long: number; wide: number; rows: Row[] }

/** How far off a petal's edge its words keep, px: 7, or as much of how long it is. */
const EDGE = 7, SHARE = 0.03;
const FAR = 0.7, STEPS = 70, LONG = 34;
/** From where to where a petal of some shape has room at each step over, if it is 1 long and points some way: along lines, or down columns. */
const rooms = new Map<string, Float32Array>();
function room(turn: number, ratio: number, down: boolean, bend: number, lies: number, shape: number) {
  const key = `${shape} ${turn.toFixed(3)} ${down} ${bend} ${lies}`, had = rooms.get(key);
  if (had) return had;
  const c = Math.cos(turn), s = Math.sin(turn), out = new Float32Array(2 * STEPS + 2);
  // (Its tip bends away from the plane its words are on, the longer it is the more, and so does its foot once it is brought to the
  // front, the farther round its lantern it goes: so it looks shorter than it is, and at the foot narrower.)
  const bent = (u: number, by: number) => (u * 4 * by < 1 ? (1 - Math.sqrt(1 - 4 * by * u)) / (2 * by) : 1), foot = Math.max(0.12, 0.4 * lies - 0.04), along = (u: number) => (u > 0 ? bent(u, bend) : -bent(-u, foot));
  const within = (x: number, y: number) => { const u = along(x * c + y * s), aside = y * c - x * s; return MIDDLE + u < 0.955 && Math.abs(aside) < half(MIDDLE + u, shape, aside) * ratio * (1 - Math.max(0, -u - 0.22) * lies * 0.36); };
  for (let n = 0; n <= STEPS; n += 1) {
    const over = ((n / STEPS) * 2 - 1) * FAR, there = (at: number) => (down ? within(over, at) : within(at, over));
    // (Felt for in long steps, and then its ends found more nearly.)
    let begin = -1, from = -1, to = -1;
    for (let i = 0; i <= LONG + 1; i += 1) {
      const is = i <= LONG && there((i / LONG) * 2 * FAR - FAR);
      if (is && begin < 0) begin = i;
      if (!is && begin >= 0) { if (i - begin > to - from) { from = begin; to = i; } begin = -1; }
    }
    if (from < 0) continue;
    const edge = (inside: number, outside: number) => { let a = (inside / LONG) * 2 * FAR - FAR, b = (outside / LONG) * 2 * FAR - FAR; for (let i = 0; i < 4; i += 1) { const m = (a + b) / 2; if (there(m)) a = m; else b = m; } return a; };
    out[2 * n] = edge(from, from - 1);
    out[2 * n + 1] = edge(to - 1, to);
  }
  rooms.set(key, out);
  return out;
}

/** Pour parts that are so long, with so much between them, into lines this far apart, on the smallest petal that points some way and
 * holds them all: lines of words, or (`down`) columns of characters, from right to left. `size`: how large the lantern is that it is on;
 * `shape`: how it is painted. `rests`: those that a sentence ends with; `floor`: how long it is to be at the least. */
export function pour(parts: readonly number[], gap: number, apart: number, turn: number, down: boolean, size: number, shape: number, rests: ReadonlySet<number> = new Set(), floor = 0): Poured {
  const flat = Math.abs(down ? Math.sin(turn) : Math.cos(turn)), ratio = 0.76 - 0.14 * flat, all = parts.reduce((sum, part) => sum + part + gap, -gap), reach = apart * (down ? 0.42 : 0.34), longest = Math.max(...parts), larger = rests.size > 1 && !down ? 1.25 : 1.13;
  let found: Poured | null = null, least = Infinity, first = Infinity;
  for (let long = Math.max(74, floor, Math.sqrt((all * apart) / 0.4)); long < first * larger; long *= 1.035) {
    const table = room(turn, ratio, down, Math.max(2, Math.min(7, Math.round(long / 40))) / 10, Math.round(Math.min(1.6, long / size) * 5) / 5, shape), edge = Math.max(EDGE, long * SHARE);
    /** From where to where there is room for a line, at some way over (in quarters of what is between lines). */
    const had: [number, number][] = [], free = (quarters: number) => (had[quarters + 400] ??= around(quarters * apart * 0.25)), around = (over: number): [number, number] => {
      let l = -Infinity, r = Infinity;
      for (let side = -1; side <= 1; side += 1) { const n = Math.round((((over + side * reach) / long / FAR + 1) / 2) * STEPS); if (n < 0 || n > STEPS) return [0, 0]; l = Math.max(l, table[2 * n]); r = Math.min(r, table[2 * n + 1]); }
      return [l * long + edge, r * long - edge];
    };
    const most = Math.min(parts.length, Math.floor((1.3 * long) / apart));
    for (let many = 1; many <= most; many += 1) for (const shift of [0, -0.25, 0.25, -0.5, 0.5]) {
      // (What it comes to at the least: most are given up here.)
      const low = many * 0.35 + Math.abs(shift) * 0.5 - (rests.size > 1 ? 0.8 : 0) + (long / Math.min(first, long) - 1) * 9;
      if (low >= least) continue;
      const spaces: [number, number][] = [], side = down ? -1 : 1;
      let holds_ = 0;
      for (let n = 0; n < many; n += 1) { const one = free(side * (4 * n - 2 * (many - 1)) + shift * 4); if (one[1] - one[0] < 12) break; spaces.push(one); holds_ += one[1] - one[0]; }
      if (spaces.length < many || holds_ < all * 0.86) continue;
      const overs = Array.from({ length: many }, (_, n) => (side * (n - (many - 1) / 2) + shift) * apart);
      const lows = spaces.map(([l]) => l), ends = spaces.map(([, r]) => r), from = down ? Math.min(...lows) : Math.max(...lows), to = down ? Math.max(...lows) : Math.min(...ends);
      if (from > to) continue;
      // The axis they are all on: their middle; or where columns begin, but for those at either side that there is less room for.
      for (let axis = from; axis <= to + 0.01; axis += 5) {
        if (!down && low + (Math.abs(axis) / long) * 2 >= least) continue;
        const begins = lows.map((l) => (down ? Math.max(l, axis) : axis)), holds = ends.map((r, n) => (down ? r - begins[n] : 2 * Math.min(axis - lows[n], r - axis)));
        if (holds.reduce((sum, one) => sum + one, 0) < all * 0.86) continue;
        /** With only a part of that room used, for them to come out even. */
        const fill = (share: number, keep: boolean) => {
          const rows: Row[] = [];
          let next = 0;
          for (const [n, hold] of holds.entries()) {
            const room_ = Math.min(hold, Math.max(longest, hold * share));
            let used = 0, end = next;
            while (end < parts.length && used + parts[end] + (end > next ? gap : 0) <= room_) { used += parts[end] + (end > next ? gap : 0); end += 1; if (keep && rests.has(end - 1)) break; }
            if (end > next) { const middle = down ? begins[n] + used / 2 : axis; rows.push(down ? { from: next, to: end, x: overs[n], y: middle } : { from: next, to: end, x: middle, y: overs[n] }); }
            next = end;
            if (next === parts.length) return rows;
          }
          return null;
        };
        // (A petal that much larger is only for sentences on lines of their own.)
        let kept = rests.size > 1, rows = (kept && fill(1, true)) || (long < first * 1.13 ? ((kept = false), fill(1, false)) : null);
        if (!rows || rows.length < many) continue;
        for (let share = 0.94; share > 0.4; share -= 0.06) { const tighter = fill(share, kept); if (!tighter || tighter.length < many) break; rows = tighter; }
        if (long < first) first = long;
        // (Fewer lines are better, and lines that lie about the middle; and no word by itself at either end, or anywhere if sentences are
        // kept to lines of their own, unless it is one: a petal may be a little larger for that.)
        const lone = ({ from: one, to: next }: Row) => next - one === 1 && (down || !(rests.has(one) && (!one || rests.has(one - 1))));
        const alone = parts.length > 3 ? (kept && !down ? rows : [rows[0], rows.at(-1)!]).filter(lone).length : 0, off = down ? begins.reduce((sum, begin) => sum + begin - axis, 0) / apart / many : (Math.abs(axis) / long) * 2;
        const cost = many * 0.35 + Math.abs(shift) * 0.5 + off + alone * 0.8 - (kept ? 0.8 : 0) + (long / first - 1) * 9;
        if (cost < least) { least = cost; found = { long, wide: long * ratio, rows }; }
      }
    }
  }
  return found!;
}
