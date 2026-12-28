// What a neuron's mark is cut from (src/lib/ui/UnitMark.svelte): for each shape how much of its color there is, place by
// place, by the same law as the river draws them (src/lib/river/shaders.ts, MARK), and `grain`, the fine lights in them.
//   node scripts/make-marks.mjs
import { mkdirSync, writeFileSync } from "node:fs";
import { crc32, deflateSync } from "node:zlib";

const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v)), mix = (a, b, v) => a + (b - a) * v, smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const box = (x, y, w, h, r) => { const ex = Math.abs(x) - w + r, ey = Math.abs(y) - h + r; return Math.hypot(Math.max(ex, 0), Math.max(ey, 0)) + Math.min(Math.max(ex, ey), 0) - r; };
/** Half of the diamond with all three corners round: its point up, its middle at 0. */
const half = (x, y) => {
  const h = 1.0135, u = Math.abs(x), v = y + 0.507, along = clamp((u + v) / (2 * h)), a = [u - h * along, v - h * along], b = [u - clamp(u, 0, h), v - h];
  return -Math.sqrt(Math.min(a[0] ** 2 + a[1] ** 2, b[0] ** 2 + b[1] ** 2)) * Math.sign(Math.min(h * (v - u), h - v)) - 0.26;
};
/** Half as wide and as high as its picture, how far outside of its edge a place is, and how deep it is. In dots' radii. */
const SHAPES = {
  dot: [1, 1, (x, y) => Math.hypot(x, y) - 1, 1],
  ov: [0.92, 0.92, (x, y) => box(x, y, 0.92, 0.92, 0.42), 0.92],
  qk: [1.2, 1.2, (x, y) => box((x + y) * Math.SQRT1_2, (y - x) * Math.SQRT1_2, 0.92, 0.92, 0.26), 0.92],
  k: [1.28, 0.78, (x, y) => half(x, y), 0.68],
  q: [1.28, 0.78, (x, y) => half(x, -y), 0.68],
  head: [1.45, 0.7, (x, y) => box(x, y, 1.45, 0.7, 0.36), 0.7],
  expert: [1.45, 0.7, (x, y) => box(x, y, 1.45, 0.7, 0.7), 0.7],
};
function shape([w, h, outside, deep]) {
  const W = 128, H = Math.round((W * h) / w), step = (2 * w) / W, e = 0.02;
  return [W, H, (px, py) => {
    let sum = 0;
    for (let i = 0; i < 16; i += 1) {
      const x = (px + ((i % 4) + 0.5) / 4) * step - w, y = (py + (Math.floor(i / 4) + 0.5) / 4) * step - h, d = outside(x, y);
      if (d > 0) continue;
      const rim = smooth(0.4, 1, clamp(1 + d / deep)), gx = outside(x + e, y) - outside(x - e, y), gy = outside(x, y + e) - outside(x, y - e), n = Math.max(Math.hypot(gx, gy), 0.01), r = Math.max(Math.hypot(x, y), 0.25);
      let fx = (gx / n + x / r) / 2, fy = (gy / n + y / r) / 2; const f = Math.max(Math.hypot(fx, fy), 0.3); fx /= f; fy /= f;
      sum += clamp(0.68 + rim * mix(0.06, 0.4, 0.5 - 0.5 * (0.42 * fx + 0.9 * fy)));
    }
    return [255, 255, 255, sum / 16];
  }];
}

/** A tile without a seam: small lights, few of them large. 24 px on the page, on a screen with three points to each. */
function grain() {
  const N = 72, wrap = (d) => d - N * Math.round(d / N); let seed = 11;
  const next = () => { seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  const all = Array.from({ length: 19 }, () => [next() * N, next() * N, 1.1 + 1.5 * next() ** 2.4, 0.5 + 0.4 * next()]);
  return [N, N, (x, y) => { let sum = 0; for (const [px, py, r, much] of all) sum = 1 - (1 - sum) * (1 - much * Math.exp(-((Math.hypot(wrap(x - px), wrap(y - py)) / r) ** 2))); return [255, 255, 255, 0.85 * sum]; }];
}

function png([W, H, at]) {
  const rows = Buffer.alloc((4 * W + 1) * H);
  for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const [r, g, b, a] = at(x, y); rows.set([r, g, b, Math.round(255 * a)], (4 * W + 1) * y + 1 + 4 * x); }
  const chunk = (name, data) => { const body = Buffer.concat([Buffer.from(name), data]), size = Buffer.alloc(4), sum = Buffer.alloc(4); size.writeUInt32BE(data.length); sum.writeUInt32BE(crc32(body)); return Buffer.concat([size, body, sum]); };
  const head = Buffer.alloc(13); head.writeUInt32BE(W, 0); head.writeUInt32BE(H, 4); head.set([8, 6, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows, { level: 9 })), chunk("IEND", Buffer.alloc(0))]);
}
const to = new URL("../src/lib/ui/marks/", import.meta.url); mkdirSync(to, { recursive: true });
for (const [name, picture] of [...Object.entries(SHAPES).map(([name, one]) => [name, shape(one)]), ["grain", grain()]]) { const file = png(picture); writeFileSync(new URL(`${name}.png`, to), file); console.log(name, file.length); }
