// The petals of the loom's flowers. Seen whole, each verse is one: painted wet, from the colour of the neurons that wrote most
// of it, at the foot, into that of those that wrote the next most, at the tip.
import { KINDS } from "./kinds";
import { curve, seeded, type Point } from "./tree";

/** How many ways each is painted, and how large. */
export const SHAPES = 3;
const LONG = 420, WIDE = 280;
/** By night they are silk, dyed deep, that a light catches at the foot: the words on them are pale. In the order of the kinds. */
export const DYED = [["#d2626d", "#8f3b50", "#532c47"], ["#79b8a0", "#3d7469", "#284a52"], ["#e2b257", "#97723a", "#564740"], ["#ad8ed8", "#6a4f98", "#40386a"], ["#86aee0", "#40679d", "#2a4169"], ["#e6a7a1", "#97617b", "#53405f"]] as const;
const rgba = (hex: string, alpha: number) => `rgba(${[1, 3, 5].map((from) => parseInt(hex.slice(from, from + 2), 16)).join()},${alpha})`;

/** The outline of each, from its foot at (0, 0) round by its tip at (1, 0) and back, half as wide as it goes to either side: the places it
 * goes through, with two between each that it bends towards. It is a little uneven, and nicked at the tip. */
const OUTLINES = Array.from({ length: SHAPES }, (_, shape): Point[] => {
  const random = seeded(106 + shape * 43), j = (v: number, by = 0.03) => v + (random() - 0.5) * by, up = j(-0.47, 0.05), down = j(0.47, 0.05), nick = (random() - 0.5) * 0.16;
  return [
    [0, 0], [j(0.13), j(-0.05)], [j(0.24), up], [j(0.56, 0.05), up],
    [j(0.8), up], [j(0.965, 0.02), j(-0.33, 0.06)], [0.985, nick - 0.1],
    [0.99, nick - 0.04], [0.97, nick - 0.02], [j(0.958, 0.015), nick],
    [0.972, nick + 0.02], [0.992, nick + 0.05], [0.984, nick + 0.11],
    [j(0.965, 0.02), j(0.33, 0.06)], [j(0.8), down], [j(0.55, 0.05), down],
    [j(0.24), down], [j(0.13), j(0.05)], [0, 0],
  ];
});
function outline(ctx: CanvasRenderingContext2D, shape: number) {
  const at = OUTLINES[shape];
  ctx.beginPath();
  ctx.moveTo(0, 0);
  for (let n = 1; n < at.length; n += 3) ctx.bezierCurveTo(...at[n], ...at[n + 1], ...at[n + 2]);
  ctx.closePath();
}

/** How far each reaches to either side (up, and down) at every step along it. */
const FINE = 80, SIDES = OUTLINES.map((at) => [0, 12].map((first) => {
  const out: number[] = [], bow = (n: number, k: number, t: number) => at[n][k] * (1 - t) ** 3 + 3 * at[n + 1][k] * t * (1 - t) ** 2 + 3 * at[n + 2][k] * t * t * (1 - t) + at[n + 3][k] * t ** 3;
  for (const n of [first, first + 3]) for (let i = 0; i <= 200; i += 1) out[Math.round(bow(n, 0, i / 200) * FINE)] = Math.abs(bow(n, 1, i / 200));
  for (let n = 0; n <= FINE; n += 1) out[n] ??= n > FINE * 0.98 ? 0 : out[n - 1] ?? 0;
  return out;
}));
/** How far one that is 1 wide and 1 long reaches to one side of its middle (`side` under 0: up, as it is painted), some way along it. */
export function half(at: number, shape: number, side: number) {
  if (at <= 0 || at >= 1) return 0;
  const own = SIDES[shape][side < 0 ? 0 : 1], n = Math.floor(at * FINE);
  return own[n] + (own[n + 1] - own[n]) * (at * FINE - n);
}

export function petal(first: number, second: number, shape: number, night: boolean): HTMLCanvasElement {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!, random = seeded(101 + shape * 37 + first * 7 + second);
  canvas.width = LONG;
  canvas.height = WIDE;
  ctx.translate(4, WIDE / 2);
  ctx.scale(LONG - 8, WIDE - 8);
  const [foot, middle, rim] = night ? DYED[first] : KINDS[first].pigment, [light, other, pale] = night ? DYED[second] : KINDS[second].pigment;
  outline(ctx, shape);
  ctx.save();
  ctx.clip();
  const wash = ctx.createLinearGradient(0, 0, 1, 0);
  for (const [at, tone, alpha] of night ? ([[0, foot, 1], [0.15, middle, 0.96], [0.42, rim, 0.94], [0.7, pale, 0.94], [1, other, 0.96]] as const) : ([[0, foot, 0.85], [0.13, middle, 0.66], [0.42, rim, 0.72], [0.74, pale, 0.78], [1, other, 0.62]] as const)) wash.addColorStop(at, rgba(tone, alpha));
  ctx.fillStyle = wash;
  ctx.fillRect(-0.1, -0.6, 1.2, 1.2);
  // The pigment settles unevenly: a few pools, darker, or paler where water ran back.
  for (let n = 0; n < 11; n += 1) {
    const x = 0.12 + random() * 0.85, y = (random() - 0.5) * 0.9, r = 0.1 + random() * 0.2, back = random() < 0.4, pool = ctx.createRadialGradient(x, y, 0, x, y, r), tone = x < 0.5 ? middle : other;
    ctx.globalCompositeOperation = back ? "destination-out" : "source-over";
    pool.addColorStop(0, rgba(tone, back ? 0.22 : 0.17));
    pool.addColorStop(0.75, rgba(tone, back ? 0.13 : 0.15));
    pool.addColorStop(1, rgba(tone, 0));
    ctx.fillStyle = pool;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = "source-over";
  // Veins, fanning from the foot and lost before the rim.
  ctx.lineCap = "round";
  ctx.lineWidth = 0.0042;
  for (let n = -4; n <= 4; n += 1) {
    if (!n) continue;
    const lean = (n / 4) * 0.4 + (random() - 0.5) * 0.03, long = 0.88 - Math.abs(n) * 0.05 - random() * 0.09, ink = ctx.createLinearGradient(0, 0, long, 0);
    ink.addColorStop(0, rgba(foot, 0.42));
    ink.addColorStop(0.5, rgba(foot, 0.16));
    ink.addColorStop(1, rgba(foot, 0));
    ctx.strokeStyle = ink;
    ctx.beginPath();
    ctx.moveTo(0.02, n * 0.004);
    ctx.bezierCurveTo(long * 0.3, lean * 0.42, long * 0.6, lean * 1.04, long, lean * 0.98);
    ctx.stroke();
  }
  // And a thin darker line just inside the edge, where it has dried.
  for (const [wide, alpha] of [[0.07, 0.07], [0.036, 0.1], [0.016, 0.17], [0.007, 0.3]]) {
    outline(ctx, shape);
    ctx.strokeStyle = rgba(night ? light : other, alpha * (night ? 0.75 : 1));
    ctx.lineWidth = wide;
    ctx.stroke();
  }
  ctx.restore();
  return canvas;
}

/** The drawing of a petal alone, for one that is coloured where it is lit: red says where it is, green where it dried darker, and
 * blue whether the pigment lies thick there or thin. It leaves a margin of a twentieth all round. */
export function relief(shape: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!, random = seeded(115 + shape * 43);
  canvas.width = 512;
  canvas.height = 340;
  ctx.fillStyle = "#000080";
  ctx.fillRect(0, 0, 512, 340);
  ctx.translate(512 * 0.05, 170);
  ctx.scale(512 * 0.9, 340 * 0.9);
  outline(ctx, shape);
  ctx.fillStyle = "#ff0080";
  ctx.fill();
  ctx.save();
  ctx.clip();
  for (let n = 0; n < 16; n += 1) {
    const x = 0.08 + random() * 0.92, y = (random() - 0.5) * 0.95, r = 0.09 + random() * 0.2, pool = ctx.createRadialGradient(x, y, 0, x, y, r), tone = random() < 0.5 ? "255,0,255" : "255,0,0";
    pool.addColorStop(0, `rgba(${tone},0.3)`);
    pool.addColorStop(0.72, `rgba(${tone},0.24)`);
    pool.addColorStop(1, `rgba(${tone},0)`);
    ctx.fillStyle = pool;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  for (let n = -4; n <= 4; n += 1) {
    const lean = (n / 4) * 0.4 + (random() - 0.5) * 0.03, long = 0.9 - Math.abs(n) * 0.05 - random() * 0.09, ink = ctx.createLinearGradient(0, 0, long, 0);
    ink.addColorStop(0, "rgba(0,255,0,0.5)");
    ink.addColorStop(0.5, "rgba(0,255,0,0.2)");
    ink.addColorStop(1, "rgba(0,255,0,0)");
    ctx.strokeStyle = ink;
    ctx.lineWidth = n ? 0.005 : 0.007;
    ctx.beginPath();
    ctx.moveTo(0.02, n * 0.004);
    ctx.bezierCurveTo(long * 0.3, lean * 0.42, long * 0.6, lean * 1.04, long, lean * 0.98);
    ctx.stroke();
  }
  for (const [wide, alpha] of [[0.075, 0.08], [0.04, 0.12], [0.018, 0.2], [0.008, 0.35]]) { outline(ctx, shape); ctx.strokeStyle = `rgba(0,255,0,${alpha})`; ctx.lineWidth = wide; ctx.stroke(); }
  ctx.restore();
  return canvas;
}
/** The line round it, for one that is chosen; and, in green, how that soaks inward. */
export function rim(shape: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!;
  canvas.width = 512;
  canvas.height = 340;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, 512, 340);
  ctx.translate(512 * 0.05, 170);
  ctx.scale(512 * 0.9, 340 * 0.9);
  outline(ctx, shape);
  ctx.save();
  ctx.clip();
  ctx.globalCompositeOperation = "lighter";
  for (const [wide, tone] of [[0.17, "rgba(0,255,0,0.12)"], [0.11, "rgba(0,255,0,0.18)"], [0.06, "rgba(0,255,0,0.3)"], [0.026, "#f00"]] as const) { outline(ctx, shape); ctx.strokeStyle = tone; ctx.lineWidth = wide; ctx.stroke(); }
  ctx.restore();
  return canvas;
}

/** What is painted on a lantern's back, for whoever turns it round: a bough of plum, and the page's seal. Red says where there is
 * ink, and green where there is rouge. */
export function bough(chinese: string): HTMLCanvasElement {
  const canvas = document.createElement("canvas"), side = 640, ctx = canvas.getContext("2d")!, random = seeded(1224);
  canvas.width = canvas.height = side;
  ctx.fillStyle = "#000";
  ctx.fillRect(0, 0, side, side);
  ctx.globalCompositeOperation = "lighter";
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  /** A brush drawn along: a wash, and on that its bristles, each with ink for part of the way. */
  const drawn = (through: Point[], from: number, to: number) => {
    const line = curve(through, 4), many = Math.max(6, Math.round(from * 1.1)), side = (n: number) => { const [ax, ay] = line[Math.max(0, n - 1)], [bx, by] = line[Math.min(line.length - 1, n + 1)], long = Math.hypot(bx - ax, by - ay) || 1; return [-(by - ay) / long, (bx - ax) / long]; };
    const wide = (n: number) => { const t = n / line.length; return (from + (to - from) * t) * (1 + 0.10 * Math.sin(n * 0.21 + from) + 0.06 * Math.sin(n * 0.53)); };
    ctx.fillStyle = "rgba(255,0,0,0.42)";
    ctx.beginPath();
    for (const way of [1, -1]) for (let i = 0; i < line.length; i += 1) { const n = way > 0 ? i : line.length - 1 - i, [nx, ny] = side(n), at = (way * wide(n)) / 2; ctx.lineTo(line[n][0] + nx * at, line[n][1] + ny * at); }
    ctx.fill();
    for (let b = 0; b < many; b += 1) {
      const off = (b / (many - 1) - 0.5) * 0.94, own = random() * 9, begin = random() < 0.55 ? 0 : Math.floor(random() * line.length * 0.6), end = Math.min(line.length, begin + Math.floor(line.length * (0.3 + random() * 0.8)));
      ctx.strokeStyle = `rgba(255,0,0,${0.16 + random() * 0.34})`;
      ctx.lineWidth = Math.max(0.9, (from / many) * (0.7 + random() * 1.1));
      ctx.beginPath();
      for (let n = begin; n < end; n += 1) { const [nx, ny] = side(n), at = (off + 0.035 * Math.sin(n * 0.16 + own)) * wide(n); ctx.lineTo(line[n][0] + nx * at, line[n][1] + ny * at); }
      ctx.stroke();
    }
  };
  drawn([[96, 560], [150, 470], [172, 392], [250, 330], [292, 246], [380, 196], [452, 118]], 26, 6);
  drawn([[172, 392], [150, 318], [176, 236], [160, 158]], 12, 3);
  drawn([[250, 330], [340, 338], [408, 298], [498, 306]], 13, 3);
  drawn([[292, 246], [276, 178], [306, 112]], 9, 2.4);
  drawn([[380, 196], [452, 214], [520, 184]], 8, 2.2);
  drawn([[408, 298], [440, 352], [492, 384]], 7, 2);
  drawn([[150, 470], [220, 462], [262, 420]], 9, 2.2);
  const flower = (x: number, y: number, r: number, turn: number, open = 5) => {
    // (Where two petals meet, the darker of them shows, not both.)
    ctx.globalCompositeOperation = "lighten";
    for (let n = 0; n < open; n += 1) {
      const a = turn + (n * 2 * Math.PI) / 5, px = x + Math.cos(a) * r * 0.62, py = y + Math.sin(a) * r * 0.62, own = r * (0.52 + random() * 0.08), wash = ctx.createRadialGradient(px + Math.cos(a) * own * 0.3, py + Math.sin(a) * own * 0.3, own * 0.1, px, py, own);
      wash.addColorStop(0, "rgb(0,66,0)"); wash.addColorStop(0.7, "rgb(0,112,0)"); wash.addColorStop(0.93, "rgb(0,176,0)"); wash.addColorStop(1, "rgba(0,120,0,0)");
      ctx.fillStyle = wash;
      ctx.beginPath(); ctx.arc(px, py, own, 0, Math.PI * 2); ctx.fill();
    }
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = "rgba(255,0,0,0.6)";
    ctx.fillStyle = "rgba(255,0,0,0.85)";
    for (let n = 0; n < 9; n += 1) { const a = turn + 0.3 + n * 0.7, long = r * (0.34 + random() * 0.26), [tx, ty] = [x + Math.cos(a) * long, y + Math.sin(a) * long]; ctx.lineWidth = 1.1; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(tx, ty); ctx.stroke(); ctx.beginPath(); ctx.arc(tx, ty, 1.7, 0, Math.PI * 2); ctx.fill(); }
  };
  const bud = (x: number, y: number, r: number) => { ctx.fillStyle = "rgba(0,255,0,0.75)"; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = "rgba(255,0,0,0.7)"; ctx.beginPath(); ctx.arc(x - r * 0.3, y + r * 0.9, r * 0.45, 0, Math.PI * 2); ctx.fill(); };
  for (const [x, y, r, turn, open] of [[300, 236, 33, 0.2, 5], [176, 232, 27, 1.1, 5], [402, 296, 31, 0.7, 5], [452, 128, 27, 2, 5], [246, 424, 26, 0.4, 5], [500, 304, 21, 1.6, 4], [310, 118, 22, 0.9, 5], [372, 206, 24, 2.6, 4], [160, 330, 20, 0.1, 5]] as const) flower(x, y, r, turn, open);
  for (const [x, y, r] of [[160, 150, 8], [150, 176, 6], [522, 180, 8], [494, 386, 8], [470, 368, 6], [318, 98, 6], [466, 104, 7], [518, 318, 6], [264, 414, 6], [454, 336, 6]]) bud(x, y, r);
  // The seal: a square of rouge, its characters left bare.
  ctx.globalCompositeOperation = "source-over";
  ctx.fillStyle = "rgb(0,232,0)";
  ctx.beginPath(); ctx.roundRect(366, 420, 62, 108, 7); ctx.fill();
  ctx.fillStyle = "#000";
  ctx.font = `700 45px ${chinese}`;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("瞌", 397, 450);
  ctx.fillText("睡", 397, 499);
  return canvas;
}
