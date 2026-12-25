// Four ways to look into how Daughter came to a character, each painted as one of the Four Gentlemen that a Chinese painter
// learns the brush on. Every part of a painting is something read from it. Bamboo: a joint for each depth, and at each the
// characters it leaned to, a leaf apiece. Plum: a blossom for each neuron that did most. Orchid: a long leaf to every
// character it looked back at, and a flower where it copied. Chrysanthemum: a petal for each character it might have written.
import type { Stroke } from "./brush";
import { BREAK, LETTERS, START, UNKNOWN } from "./mind/letters";
import type { Reading } from "./mind/writer";
import { word } from "./neurons";

export type Plant = "bamboo" | "plum" | "orchid" | "chrysanthemum";
export const PLANTS: readonly { plant: Plant; letter: string; name: string; says: string }[] = [
  { plant: "chrysanthemum", letter: "菊", name: "Logits", says: "Its likeliest next characters. Press one to have it write that instead." },
  { plant: "bamboo", letter: "竹", name: "J-lens", says: "The characters each layer leans toward, read with the R-lens, a refined J-lens" },
  { plant: "plum", letter: "梅", name: "Neurons", says: "The MLP and attention neurons that did most for this character" },
  { plant: "orchid", letter: "蘭", name: "Attention", says: "What its attention heads looked back at, and what its copy head copied" },
];

/** Something written on a painting: where its middle is, and how large. */
export interface Note {
  key: string;
  x: number;
  y: number;
  size: number;
  text: string;
  /** The word for it, in English, which is then what is written large. */
  word?: string;
  /** How it is written: a character on a leaf or on the paper, or words. */
  as: "leaf" | "faint" | "letter" | "end";
  /** The character that was written. */
  own?: boolean;
  tip?: string;
  /** A character that can be pressed. */
  id?: number;
  under?: string;
  /** The petal it stands at the tip of: where its middle is, which way it runs, how long and how broad. */
  petal?: readonly [x: number, y: number, way: number, long: number, wide: number];
  at: number;
}
export interface Painting { strokes: Stroke[]; notes: Note[]; /** How much of the character's chance came from copying one, where that is painted. */ copied?: number; /** There is only room for each note on one line. */ low?: boolean }

/** The pigments, by day and by night. */
const INKS = {
  day: { deep: "#33634c", leaf: "#6f9f80", pale: "#cbdcc9", stem: "#54806a", ink: "#4a4038", red: "#97301f", gold: "#dba13a", straw: "#efd596", heads: ["#2f6a55", "#7f9a45", "#3f6f95", "#8a6aa3"], flower: "#b05a86" },
  night: { deep: "#8dc7ab", leaf: "#74a890", pale: "#3b5a55", stem: "#86b7a0", ink: "#9a8d86", red: "#c04e3b", gold: "#eab652", straw: "#c08f3c", heads: ["#86c9ac", "#b9cf78", "#8db9e2", "#c3a2dc"], flower: "#e39abf" },
} as const;
export type Light = keyof typeof INKS;
/** The colour each head's leaves are painted in, and the flower where it copied. */
export const headTone = (head: number, light: Light) => INKS[light].heads[head] ?? INKS[light].flower;

export const written = (id: number) => (id === BREAK ? "⏎" : LETTERS[id] === " " ? "␣" : LETTERS[id]);
/** The character that is written small by its word: none for a mark that is its own word. */
export const beside = (id: number) => (LETTERS[id].normalize("NFKC") === word(LETTERS[id]) ? "" : written(id));
export const share = (p: number) => (p >= 0.995 ? "99%" : p >= 0.095 ? `${Math.round(p * 100)}%` : p >= 0.0095 ? `${(p * 100).toFixed(0)}%` : p >= 0.001 ? `${(p * 100).toFixed(1)}%` : "under 0.1%");
export const nth = (n: number) => `${n}${n % 100 > 10 && n % 100 < 14 ? "th" : ["th", "st", "nd", "rd"][n % 10] ?? "th"}`;

/** A brush pressed down near its foot and drawn away to a point. */
function leaf(x: number, y: number, angle: number, long: number, half: number, bend: number): Stroke["line"] {
  const [c, s] = [Math.cos(angle), Math.sin(angle)], at = (t: number, off: number, wide: number) => [x + c * long * t - s * off, y + s * long * t + c * off, wide] as const;
  return [at(0, 0, 0.7), at(0.10, bend * 0.10, half * 0.55), at(0.26, bend * 0.36, half * 0.97), at(0.46, bend * 0.60, half * 0.96), at(0.68, bend * 0.62, half * 0.62), at(0.86, bend * 0.36, half * 0.26), at(1, 0, 0.1)];
}

/** Without the two it never writes in the middle of a verse: what starts one, and what stands for a character it doesn't know. */
const real = (list: readonly [number, number][]) => list.filter(([id]) => id !== START && id !== UNKNOWN);
const DEPTHS = ["Embedding", "Layer 0 attention", "Layer 0 MLP", "Layer 1 attention", "Layer 1 MLP"];

let rule: CanvasRenderingContext2D | null = null;
/** How broad an English word is in the page's face, at a size. */
export function broad(text: string, size: number) {
  rule ??= document.createElement("canvas").getContext("2d")!;
  rule.font = `400 100px Palatino, "Palatino Linotype", "Book Antiqua", "URW Palladio L", serif`;
  return (rule.measureText(text).width * size) / 100;
}

function bamboo(of: Reading, wide: number, high: number, light: Light, english: boolean): Painting {
  const ink = INKS[light], strokes: Stroke[] = [], notes: Note[] = [], side = wide < 420 ? 122 : 150, foot = high - 6, step = (high - (high < 222 ? 16 : 34)) / 5, x = (y: number) => wide - side - 12 + Math.sin((y / high) * 2.2 + 0.4) * 9;
  for (let depth = 0; depth < 5; depth += 1) {
    const top = foot - step * (depth + 1) + 18, bottom = depth ? foot - step * depth + 12 : foot, joint = foot - step * (depth + 0.5), at = depth * 0.16, thick = 6.6 - depth * 0.55;
    // The stalk: a stroke to a length, pressed at both ends.
    strokes.push({ key: `stalk ${depth}`, line: [[x(bottom), bottom, thick * 1.18], [x(bottom - 8), bottom - 8, thick], [x((top + bottom) / 2), (top + bottom) / 2, thick * 0.94], [x(top + 8), top + 8, thick], [x(top), top, thick * 1.2]], tone: ink.stem, wet: 0.5, at, takes: 0.3, sways: 0 });
    if (depth) strokes.push({ key: `joint ${depth}`, line: [[x(bottom) - thick * 1.5, bottom + 1, 0.5], [x(bottom) - thick * 0.6, bottom + 4, 1.5], [x(bottom) + thick * 0.6, bottom + 4, 1.5], [x(bottom) + thick * 1.6, bottom, 0.5]], tone: ink.deep, wet: 1, at: at + 0.1, takes: 0.12 });
    // At its joint, a leaf for each character, the likeliest nearest the stalk.
    let on = x(joint) - 20;
    const small = wide < 420, sizeOf = (p: number) => (english ? (small ? 15 : 16) + 6 * Math.sqrt(p) : (small ? 15 : 17) + 17 * Math.sqrt(p)), row: [number, number][] = [];
    // (In English a leaf is as long as its word, with the character after it.)
    const broadOf = ([id, p]: readonly [number, number]) => (english ? broad(word(LETTERS[id]), sizeOf(p)) + (beside(id) ? sizeOf(p) : 0) + 30 : sizeOf(p) * 1.72);
    // (As many as there is room for, with the tip of the last.)
    for (const [id, p] of real(of.depths[depth]).filter(([, p], i) => i < 3 || p > 0.012).slice(0, english ? 5 : small ? 5 : 7)) if ([...row, [id, p] as [number, number]].reduce((sum, one) => sum + broadOf(one), 0) + (english ? 0.41 * broadOf([id, p]) : 1.1 * sizeOf(p)) < on - 2 || !row.length) row.push([id, p]); else break;
    const sizes = row.map(([, p]) => sizeOf(p)), broads = row.map(broadOf);
    const end = on - broads.reduce((sum, one) => sum + one, 0) - 6;
    strokes.push({ key: `twig ${depth}`, line: [[x(joint), joint + 4, 1.9], [mix(on, end, 0.35), joint - 9, 1.3], [end, joint - 3, 0.5]], tone: ink.stem, wet: 0.8, at: at + 0.16, takes: 0.34 });
    row.forEach(([id, p], i) => {
      const size = sizes[i], own = id === of.id, strong = p > 0.2 || own;
      const half = english ? size * 0.5 + 8 : size * 0.74, cx = on - broads[i] / 2, long = Math.min(english ? broads[i] * 1.42 : size * 3.05, (cx - 3) / 0.64), angle = english ? Math.PI + (i % 2 ? 0.06 : -0.06) : Math.PI - 0.20 - 0.16 * ((i * 0.618) % 1) + (i % 2 ? 0.30 : 0), cy = joint + (i % 2 ? -3 : english ? 3 : 7), bend = (i % 2 ? -1 : 1) * size * 0.16;
      strokes.push({ key: `leaf ${depth} ${id}`, line: leaf(cx - Math.cos(angle) * long * 0.36, cy - Math.sin(angle) * long * 0.36, angle, long, half, bend), tone: own ? ink.red : strong ? ink.deep : ink.pale, wet: 0.92, at: at + 0.3 + i * 0.05, takes: 0.32, sways: 2.2, much: own || strong ? 1 : 0.9 });
      notes.push({ key: `leaf ${depth} ${id}`, x: cx, y: cy, size, text: english ? beside(id) : written(id), word: english ? word(LETTERS[id]) : undefined, as: strong ? "leaf" : "faint", own, tip: `Ranked ${nth(i + 1)} here, ${share(p)}`, id, at: at + 0.42 + i * 0.05 });
      on -= broads[i];
    });
    const rank = of.ranks[depth], there = row.some(([id]) => id === of.id);
    notes.push({ key: `depth ${depth}`, x: wide - side + 14, y: joint, size: 0, text: DEPTHS[depth], as: "end", under: there ? undefined : `${english ? word(LETTERS[of.id]) : written(of.id)} ${nth(rank)}`, at: at + 0.3 });
  }
  return { strokes, notes };
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t;

/** Where the blossoms stand on their branch: the notes are the page's, which has more to say of a neuron than a painting has room for. */
export const ROW = 74;
function plum(of: Reading, wide: number, high: number, light: Light): Painting {
  const ink = INKS[light], strokes: Stroke[] = [], many = Math.min(of.neurons.length, Math.floor((high - 4) / ROW)), foot = Math.min(high + 6, many * ROW + 34);
  const x = (y: number) => 17 + 8 * Math.sin(y * 0.021 + 0.6);
  strokes.push({ key: "bough", line: Array.from({ length: 7 }, (_, k) => { const y = mix(foot, 6, k / 6); return [x(y) + (k % 2 ? 2.4 : -1.6), y, mix(6.4, 1.5, k / 6)] as const; }), tone: ink.ink, wet: 0.12, at: 0, takes: 0.7 });
  for (let i = 0; i < many; i += 1) {
    const y = ROW * (i + 0.5), from = y + 20;
    strokes.push({ key: `spur ${i}`, line: [[x(from), from, 2.6], [x(from) + 11, y + 9, 1.8], [44, y, 0.8]], tone: ink.ink, wet: 0.3, at: 0.62 * (1 - from / foot) + 0.1, takes: 0.25 });
  }
  return { strokes, notes: [] };
}

/** The characters it could look back at stand along an arch, the oldest at the left, and a leaf goes up to each one it did look at. */
function orchid(of: Reading, ids: readonly number[], at: number, wide: number, high: number, light: Light, english: boolean): Painting {
  const ink = INKS[light], strokes: Stroke[] = [], notes: Note[] = [], cx = wide / 2, low = of.from + (ids[of.from] === START ? 1 : 0);
  const seen = of.looks.slice(0, 4).flatMap((look, head) => look.flatMap((much, k) => (of.from + k >= low && of.from + k < at && much >= 0.09 && ids[of.from + k] !== START ? [{ n: of.from + k, head, much }] : []))).sort((a, b) => b.much - a.much);
  // (One that was copied may stand in more places than one, and be copied from all of them.)
  const from = of.copied > 0.04 ? of.looks[4].flatMap((much, k) => (of.from + k >= low && ids[of.from + k] === of.id ? [{ n: of.from + k, much }] : [])).sort((a, b) => b.much - a.much) : [];
  let leaves = seen.slice(0, 13), flowers = from.filter(({ much }, i) => i < 3 && much > from[0].much * 0.4);
  const near = (n: number) => leaves.some((one) => one.n === n) || flowers.some((one) => one.n === n);
  // What is written at each place, as broad and as high as it is: a character that was looked at by its word, level, and any
  // other small, for how the verse ran between them. Null is some that are left out.
  const size = (n: number | null): readonly [number, number] => (n === null ? [15, 12] : !near(n) ? (english && beside(ids[n]) ? [broad(word(LETTERS[ids[n]]), 15), 18] : [18, 19]) : english ? [Math.max(20, broad(word(LETTERS[ids[n]]), 17)), beside(ids[n]) ? 38 : 21] : [25, 25]);
  const span = Math.PI * 1.07, over = english ? 44 : 30;
  let rx = 0, ry = 0, places: { n: number | null; angle: number }[] = [];
  /** They stand as far from one another as they are broad there, or high where the arch comes down; false where there isn't the room. */
  const stand = (shown: readonly (number | null)[]) => {
    const sizes = shown.map(size), side = Math.max(...sizes.map(([w], i) => (i < 3 || i > sizes.length - 4 ? w : 0)));
    rx = Math.min(cx - 9 - side, 240);
    ry = Math.min(high - 58 - over, rx * 1.02);
    let angles = shown.map((_, i) => (span * i) / Math.max(1, shown.length - 1)), full = 0;
    for (let turn = 0; turn < 7; turn += 1) {
      const takes = sizes.map(([w, h], i) => { const c = Math.abs(Math.cos(angles[i] - 0.035 * Math.PI)), s = Math.abs(Math.sin(angles[i] - 0.035 * Math.PI)); return (Math.min(w / Math.max(s, 0.001), h / Math.max(c, 0.001)) + (shown[i] !== null && near(shown[i]!) ? 9 : 6)) / Math.hypot(rx * s, ry * c); });
      let on = 0;
      const middles = takes.map((take, i) => (on += i ? (take + takes[i - 1]) / 2 : 0));
      full = on;
      angles = middles.map((one) => (full ? (one * span) / full : span / 2));
    }
    places = shown.map((n, i) => ({ n, angle: Math.PI * 1.035 - angles[i] }));
    return full <= span;
  };
  let faint = Array.from({ length: at - low }, (_, i) => low + i).filter((n) => ids[n] !== START && !near(n));
  const all = () => { const list: (number | null)[] = []; for (let n = low; n < at; n += 1) if (near(n) || faint.includes(n)) list.push(n); else if (ids[n] !== START && list.at(-1) !== null) list.push(null); return list; };
  while (!stand(all()) && (faint.length || leaves.length > 2)) { if (faint.length) faint = faint.slice(1); else leaves = leaves.slice(0, -1); }

  const root = high - 44 - Math.max(0, high - 58 - over - ry) * 0.45, spot = new Map(places.map(({ n, angle }) => {
    const x = cx + Math.cos(angle) * rx, y = root - 14 - Math.sin(angle) * ry, u = Math.cos(angle) / rx, v = -Math.sin(angle) / ry, l = Math.hypot(u, v);
    return [n ?? `gap ${angle}`, { x, y, u: u / l, v: v / l }] as const;
  }));
  leaves.forEach(({ n, head, much }, i) => {
    const { x, y } = spot.get(n)!, foot = cx + (head - 1.5) * 4.6, dx = x - foot, dy = y - root, long = Math.hypot(dx, dy), droop = 0.22 + 0.10 * head, tx = x - (dx / long) * 4, ty = y - (dy / long) * 4 + Math.abs(dx / rx) * 2;
    // It rises before it leans over, as a long leaf does under its own weight.
    const on = (t: number, half: number) => { const lift = Math.sin(t * Math.PI) * Math.abs(dx) * droop; return [foot + (tx - foot) * t ** 1.22, root - 2 + (ty - root) * t - lift * (1 - 0.35 * t), half] as const; };
    strokes.push({ key: `leaf ${head} ${n}`, line: [on(0, 1.6), on(0.14, 2.0 + much * 3.4), on(0.34, 1.9 + much * 6.8), on(0.56, 1.5 + much * 5.6), on(0.80, 1.0 + much * 3.0), on(1, 0.2)], tone: ink.heads[head], wet: 0.62, at: 0.08 + i * 0.05, takes: 0.6, sways: 2.6, much: 0.92 });
  });
  // A flower where it copied: five petals, on a stem of its own under the character that was copied.
  const whole = flowers.reduce((sum, { much }) => sum + much, 0);
  flowers = flowers.filter(({ n }) => spot.has(n));
  flowers.forEach(({ n, much }, f) => {
    const { x, y } = spot.get(n)!, dx = x - cx, dy = y - root, long = Math.hypot(dx, dy), large = Math.min(15 + 12 * Math.sqrt((of.copied * much) / whole), long * 0.2), back = Math.min(large * 1.5, long * 0.4), fx = cx + dx * (1 - back / long), fy = root + dy * (1 - back / long), way = Math.atan2(dy, dx);
    strokes.push({ key: `stem ${n}`, line: [[cx + 7, root, 1.6], [cx + 5 + (fx - cx) * 0.3, mix(root, fy, 0.5) - 8, 1.5], [fx, fy, 1.0]], tone: ink.stem, wet: 0.8, at: 0.45, takes: 0.5, sways: 1.4 });
    [-1.75, 1.75, 0, -0.85, 0.85].forEach((angle, k) => strokes.push({ key: `petal ${n} ${k}`, line: leaf(fx, fy, way + angle, large * (k === 2 ? 1.2 : k > 2 ? 1.05 : 1.25), large * 0.27, (k % 2 ? 1 : -1) * large * 0.18), tone: ink.flower, wet: 0.95, at: 0.9 + f * 0.12 + k * 0.06, takes: 0.24, sways: 1.6, much: 0.92 }));
  });
  places.forEach(({ n, angle }, i) => {
    // (Each stands just outside the arch, whichever way it goes there.)
    const { x, y, u, v } = spot.get(n ?? `gap ${angle}`)!, [w, h] = size(n), clear = (Math.abs(u) * w + Math.abs(v) * h) / 2 + 3, to = { x: x + u * clear, y: y + v * clear, at: 0.04 + (i / places.length) * 0.3 };
    if (n === null) { notes.push({ key: `gap ${i}`, ...to, size: 15, text: "…", as: "faint" }); return; }
    const by = seen.filter((one) => one.n === n).sort((a, b) => a.head - b.head), tip = by.map(({ head, much }) => `Layer ${head >> 1}, head ${head & 1}: ${share(much)}`).join("\n") || undefined;
    if (near(n) && english) notes.push({ key: `letter ${n}`, ...to, size: 17, text: beside(ids[n]), word: word(LETTERS[ids[n]]), as: "letter", tip, id: ids[n] });
    else if (english && beside(ids[n])) notes.push({ key: `letter ${n}`, ...to, size: 15, text: "", word: word(LETTERS[ids[n]]), as: "faint", tip, id: ids[n] });
    else notes.push({ key: `letter ${n}`, ...to, size: near(n) ? 24 : 18, text: written(ids[n]), as: near(n) ? "letter" : "faint", tip, id: ids[n] });
  });
  notes.push({ key: "own", x: cx, y: root + 23, size: english ? 22 : 27, text: english ? beside(of.id) : written(of.id), word: english ? word(LETTERS[of.id]) : undefined, as: "letter", own: true, at: 0 });
  return { strokes, notes, copied: flowers.length ? of.copied : undefined };
}

function chrysanthemum(of: Reading, wide: number, high: number, light: Light, english: boolean): Painting {
  const ink = INKS[light], strokes: Stroke[] = [], notes: Note[] = [], all = real(of.choices);
  // (In a low room how likely a character is stands beside it and not under it.)
  const low = high < (wide < 340 ? 200 : 240), cx = wide / 2, cy = high / 2, tall = Math.min(high / 2 - (low ? 30 : 57), 150), reaches = Math.min(wide / 2 - (english ? 74 : 44) - (low ? 28 : 0), tall * 1.55), most = Math.sqrt(all[0][1]);
  // The likeliest stands uppermost, and the rest go down either side of it by turns.
  const open = (many: number) => {
    const list = all.slice(0, many), own = list.some(([id]) => id === of.id) ? list : [...list.slice(0, -1), [of.id, of.p] as [number, number]];
    return own.map(([id, p], i) => {
      // (Down where the stalk is there is none, for no word to stand on it.)
      const angle = -Math.PI / 2 + (i % 2 ? 1 : -1) * Math.ceil(i / 2) * ((Math.PI * 1.8) / own.length), much = Math.sqrt(p) / most, reach = 0.42 + 0.58 * much;
      const ex = cx + Math.cos(angle) * reaches * reach, ey = cy + Math.sin(angle) * tall * reach, way = Math.atan2(ey - cy, ex - cx), size = english ? 18 + 5 * much : 22 + 7 * much, said = english ? broad(word(LETTERS[id]), size) / 2 : 0;
      const half = low ? (english ? said + (beside(id) ? 12 : 3) : size / 2 + 3) + broad(share(p), 14) / 2 : english ? Math.max(24, said) : 18;
      // (What is written at its tip, with how likely it is under that, stands clear of it whichever way it points, and to its own side of the stalk.)
      const [c, s] = [Math.cos(way), Math.sin(way)], deep = low ? 12 : 21, spot = (far: number) => {
        const y = ey + s * far, x = ex + c * far, beside = y + deep < cy + 12 ? x : c > 0 ? Math.max(x, cx + 21 + half) : Math.min(x, cx - 5 - half);
        return [Math.max(half + 2, Math.min(wide - half - 2, beside)), y] as const;
      };
      const over = ([x, y]: readonly [number, number]) => [0.6, 0.7, 0.8, 0.9, 0.98].some((t) => { const thick = t > 0.95 ? 1 : 5 + 5 * much; return Math.abs(mix(cx, ex, t) - x) < half + thick && Math.abs(mix(cy, ey, t) - y) < deep + thick; });
      let far = Math.min((half + 3) / Math.max(0.001, Math.abs(c)), (deep + 2) / Math.max(0.001, Math.abs(s))) + 3;
      while (far < 120 && over(spot(far))) far += 2;
      const [x, y] = spot(far), long = Math.hypot(ex - cx, ey - cy) - 10, broad_ = 5.5 + 6.5 * much, curl = (Math.cos(angle) >= 0 ? -1 : 1) * long * 0.13;
      const on = (t: number, off: number, thick: number) => [cx + c * (8 + long * t) - s * off, cy + s * (8 + long * t) + c * off, thick] as const;
      const line = [on(0, 0, 1.6), on(0.22, curl * 0.5, broad_ * 0.55), on(0.5, curl, broad_ * 0.82), on(0.76, curl * 0.72, broad_), on(0.93, curl * 0.2, broad_ * 0.72), on(1, 0, 0.4)];
      return { id, p, i, much, way, size, half, x, y, long, broad: broad_, line };
    });
  };
  // (As many as can stand clear of one another. An odd number, for none to hang down over the stalk.)
  let many = wide < 420 ? 9 : 11, petals = open(many);
  const close = (a: { x: number; y: number; half: number; size: number }, b: typeof a) => Math.abs(a.x - b.x) < a.half + b.half + 10 && Math.abs(a.y - b.y) < (a.size + b.size) * 0.58 + (low ? 6 : 23);
  while (many > 5 && petals.some((a, i) => petals.some((b, j) => j > i && close(a, b)))) petals = open(many -= 2);
  // What would touch a petal, its own or another's, goes to the nearest place that is free, if there is one.
  const painted_ = petals.flatMap(({ line }) => line.flatMap((to, i) => (i ? [0.5, 1].map((t) => [mix(line[i - 1][0], to[0], t), mix(line[i - 1][1], to[1], t), mix(line[i - 1][2], to[2], t)]) : [])));
  const touches = (x: number, y: number, half: number, room: number) => painted_.some(([px, py, thick]) => Math.hypot(Math.max(0, Math.abs(px - x) - half), Math.max(0, Math.abs(py - y) - (low ? 9 : 18))) < thick + room);
  for (const room of [5, 2]) for (const one of petals) {
    if (!touches(one.x, one.y, one.half, room)) continue;
    const places = Array.from({ length: 168 }, (_, n) => { const far = 3 * (1 + Math.floor(n / 12)), to = (n % 12) * (Math.PI / 6); return { ...one, x: one.x + Math.cos(to) * far, y: one.y + Math.sin(to) * far }; });
    const free = places.find((at) => at.x > at.half + 2 && at.x < wide - at.half - 2 && at.y > (low ? 9 : 18) && at.y < high - (low ? 9 : 18) && !touches(at.x, at.y, at.half, room) && !(at.y + 12 > cy + 12 && Math.abs(at.x - cx - 8) < at.half + 13) && petals.every((other) => other === one || !close(at, other)));
    if (free) { one.x = free.x; one.y = free.y; }
  }
  strokes.push({ key: "stalk", line: [[cx + 6, cy + 10, 2.4], [cx + 13, cy + tall * 0.55, 2.8], [cx + 4, high + 10, 3.4]], tone: ink.stem, wet: 0.4, at: 0, takes: 0.4 });
  petals.forEach(({ id, p, i, much, way, size, x, y, long, broad: half, line }) => {
    const it = id === of.id, [c, s] = [Math.cos(way), Math.sin(way)];
    strokes.push({ key: `petal ${id}`, line, tone: it ? ink.red : ink.gold, wet: 0.9, at: 0.12 + i * 0.05, takes: 0.42, sways: 1.8, much: it ? 1 : light === "night" ? 0.8 + 0.19 * much : 0.5 + 0.45 * much });
    notes.push({ key: `petal ${id}`, x, y, size, text: english ? beside(id) : written(id), word: english ? word(LETTERS[id]) : undefined, as: "letter", own: it, id, under: share(p), petal: [cx + c * (8 + long / 2), cy + s * (8 + long / 2), way, long, half * 2], tip: it ? undefined : "Write this instead", at: 0.36 + i * 0.05 });
  });
  // Its heart: the short petals that haven't opened, one ring within another.
  [[13, 0.24, 0.036], [9, 0.165, 0.036], [5, 0.09, 0.032]].forEach(([count, far, broad_], ring) => {
    for (let k = 0; k < count; k += 1) {
      const angle = ((k + ring * 0.4) / count) * Math.PI * 2 + 0.3, long = Math.max(5, tall * far * (0.9 + 0.2 * ((k * 0.618) % 1))), half = Math.max(2, tall * broad_), curl = (k % 2 ? 1 : -1) * long * 0.12, [c, s] = [Math.cos(angle), Math.sin(angle)];
      const on = (t: number, off: number, wide_: number) => [cx + c * long * t - s * off, cy + s * long * t + c * off, wide_] as const;
      strokes.push({ key: `heart ${ring} ${k}`, line: [on(0, 0, half * 0.5), on(0.3, curl * 0.6, half * 0.8), on(0.62, curl, half), on(0.86, curl * 0.6, half * 0.86), on(1, 0, half * 0.3)], tone: ring === 1 || k % 2 ? ink.gold : ink.straw, wet: 1, at: 0.36 + ring * 0.12 + k * 0.012, takes: 0.24, much: 1 });
    }
  });
  return { strokes, notes, low };
}

export function painted(plant: Plant, of: Reading, ids: readonly number[], at: number, wide: number, high: number, light: Light, english: boolean): Painting {
  switch (plant) {
    case "bamboo": return bamboo(of, wide, high, light, english);
    case "plum": return plum(of, wide, high, light);
    case "orchid": return orchid(of, ids, at, wide, high, light, english);
    case "chrysanthemum": return chrysanthemum(of, wide, high, light, english);
  }
}
