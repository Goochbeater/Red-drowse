// A poem as a picture, to keep or to send to someone: its verse on ruled paper under the tree that wrote it, with the flowers in full
// colour that had a part in it, what it says in English, and where it is from. It is one width wherever it is made.
import { columns } from "./columns";
import type { Word } from "./lines";
import { director } from "./director.svelte";
import { FACE, sits } from "./hand";
import { BLEED, Ink, type Drop } from "./ink";
import { LETTERS, ends, isMark } from "./mind/letters";
import { neurons } from "./neurons";
import type { Fallen } from "./stage";
import { broken } from "./weave";

/** A line that was put to it and what it answered: their characters, the neuron that did most for each of its own, and both in English,
 * where that is wanted, a line to each line of the verse. */
export interface Part { you: readonly number[]; its: readonly number[]; by: readonly number[]; asked: string; lines: readonly { ids: readonly number[]; at: readonly number[]; words: readonly Word[] }[] }
interface Wanted {
  parts: readonly Part[];
  /** How far each neuron fired for it, 0 to 1. */
  awake: ArrayLike<number>;
  night: boolean; english: boolean; address: boolean;
}

/** Its width and least height, in px of its own; how many device pixels there are to each, and how many a picture may be long. */
const WIDE = 600, HIGH = 800, SHARP = 2, LONGEST = 8000;
/** The room at its sides, at the foot, and over a sheet's columns; between two exchanges; and how far down the tree comes. */
const SIDE = 46, FOOT = 82, PAD = 14, GAP = 34, TREE = 336;
/** The columns it is set in, the widest that there is room for; and the last of them that a sentence is kept whole in. */
const CELLS = [[70, 57], [64, 52], [58, 47], [52, 43], [46, 38], [40, 33], [35, 29], [31, 26]] as const, WHOLE = 5;
/** The sizes of the English. */
const ENGLISH = [46, 42, 38, 34, 31, 28, 25, 23] as const;
const SERIF = 'Palatino, "Palatino Linotype", "Book Antiqua", "URW Palladio L", serif';
const COLOURS = {
  day: { ink: "#322f29", ink2: "#56514a", ink3: "#726d63", red: "#a43b2c", rule: "#a43b2c3d", stamp: "#a43b2c", paper: "#f8f6f0" },
  night: { ink: "#ece4d4", ink2: "#c9c0b1", ink3: "#a79f92", red: "#e88672", rule: "#e0826e42", stamp: "#b34a38", paper: "#1b1f2c" },
};
/** Where petals have fallen, unless there is something written there. */
const PETALS: readonly Omit<Fallen, "kind">[] = [
  { x: 206, y: 574, size: 18, own: 0.445 }, { x: 70, y: 552, size: 15, own: 0.68 }, { x: 134, y: 630, size: 15, own: 0.039 },
  { x: 254, y: 678, size: 14, own: 0.898 }, { x: 566, y: 596, size: 15, own: 0.977 },
];
type Colours = (typeof COLOURS)["day"];
type Pen = CanvasRenderingContext2D;
type Box = readonly [left: number, top: number, right: number, bottom: number];
/** Something laid out: how much room it takes, where in that there is anything, which of the columns or of the sizes it is set in, and
 * how it is drawn. */
interface Laid { wide: number; high: number; on: readonly Box[]; type: number; draw: (x: number, y: number) => void }

/** Take away the petals that would lie on words: any with a part of it in one of these places. */
function clear({ data, width, height }: ImageData, sharp: number, places: readonly Box[], paper: string) {
  const STEP = 3, TREED = 2500, across = Math.ceil(width / STEP), down = Math.ceil(height / STEP), [r, g, b] = [1, 3, 5].map((at) => parseInt(paper.slice(at, at + 2), 16));
  const marked = (i: number, j: number) => {
    for (let y = j * STEP; y < Math.min(height, (j + 1) * STEP); y += 1) for (let x = i * STEP; x < Math.min(width, (i + 1) * STEP); x += 1) { const at = (y * width + x) * 4; if (Math.abs(data[at] - r) + Math.abs(data[at + 1] - g) + Math.abs(data[at + 2] - b) > 5) return true; }
    return false;
  };
  // (Each small square that has something on it, and those that touch it, back to where nothing does.)
  const seen = new Uint8Array(across * down), at = (v: number) => Math.max(0, Math.floor((v * sharp) / STEP));
  for (const [left, top, right, bottom] of places) for (let j = at(top); j < Math.min(down, at(bottom)); j += 1) for (let i = at(left); i < Math.min(across, at(right)); i += 1) {
    if (seen[j * across + i] || !marked(i, j)) continue;
    const all = [[i, j]], next = [[i, j]];
    seen[j * across + i] = 1;
    while (next.length && all.length < TREED) {
      const [x, y] = next.pop()!;
      for (let v = Math.max(0, y - 1); v <= Math.min(down - 1, y + 1); v += 1) for (let u = Math.max(0, x - 1); u <= Math.min(across - 1, x + 1); u += 1) if (!seen[v * across + u] && marked(u, v)) { seen[v * across + u] = 1; all.push([u, v]); next.push([u, v]); }
    }
    // (What is as large as that is the tree.)
    if (all.length < TREED) for (const [x, y] of all) for (let v = y * STEP; v < Math.min(height, (y + 1) * STEP); v += 1) for (let u = x * STEP; u < Math.min(width, (x + 1) * STEP); u += 1) data.set([r, g, b], (v * width + u) * 4);
  }
}

/** A seal of two characters, one over the other. */
function seal(ctx: Pen, letters: string, x: number, y: number, wide: number, tone: string) {
  const high = wide * 1.72, size = wide * 0.64;
  ctx.save();
  ctx.translate(x + wide / 2, y + high / 2);
  ctx.rotate(-0.035);
  ctx.beginPath();
  ctx.roundRect(-wide / 2, -high / 2, wide, high, [wide * 0.16, wide * 0.1, wide * 0.16, wide * 0.13]);
  ctx.fillStyle = tone;
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(-wide * 0.41, -high / 2 + wide * 0.09, wide * 0.82, high - wide * 0.18, wide * 0.08);
  ctx.strokeStyle = "#fbebd5";
  ctx.lineWidth = Math.max(0.6, wide * 0.036);
  ctx.stroke();
  ctx.fillStyle = "#fff9f0";
  ctx.textAlign = "center";
  ctx.font = `400 ${size}px ${FACE}`;
  [...letters].forEach((letter, n) => ctx.fillText(letter, 0, (n - 0.5) * size * 1.06 + size * sits()));
  ctx.restore();
}

/** One line and its answer as Daughter writes them, in columns, set no larger than `from`. */
function upright(ctx: Pen, { you, its, by }: Part, night: boolean, tones: Colours, tall: number, sharp: number, from: number): Laid {
  const room = WIDE - SIDE * 2;
  const sheet = ([wide, high]: (typeof CELLS)[number], rows: number, most: number) => {
    const line = columns(you, rows, 99), verse = columns(its, rows, Math.max(3, most - line.count)), { col = 0, row = -1 } = verse.cells.at(-1) ?? {}, sealed = row > rows - 3 ? col + 1 : col;
    const count = line.count + Math.max(verse.count, sealed + 1), long = Math.min(rows, Math.max(5, ...[...line.cells, ...verse.cells].map((one) => one.row + 1), sealed === col ? row + 3 : 0));
    return { wide: count * wide, high: long * high + PAD * 2, cell: [wide, high] as const, count, line, verse, sealed };
  };
  const laid = ({ wide, high, cell: [w, h], count, line, verse, sealed }: ReturnType<typeof sheet>, type: number): Laid => ({ wide, high, type, on: [[0, 0, wide, high]], draw(x, y) {
    const font = Math.min(w * 0.65, h * 0.74), place = (col: number, row: number): [number, number] => [wide - (col + 0.5) * w, PAD + (row + 0.5) * h];
    ctx.fillStyle = tones.rule;
    for (let i = 0; i <= count; i += 1) ctx.fillRect(x + i * w - 0.25, y, 0.75, high);
    const dye = document.createElement("canvas");
    new Ink(dye, wide, high, font, verse.cells.map(({ i, col, row }) => { const [dx, dy] = place(line.count + col, row); return { x: dx, y: dy, kind: neurons[by[i]]?.kind ?? 5, at: -9, letter: "", plain: isMark(its[i]) }; }), [], sharp).draw(0, night);
    ctx.drawImage(dye, x - BLEED, y - BLEED, wide + BLEED * 2, high + BLEED * 2);
    ctx.font = `400 ${font}px ${FACE}`;
    ctx.textAlign = "center";
    for (const [cells, ids, tone, from] of [[line.cells, you, tones.red, 0], [verse.cells, its, tones.ink, line.count]] as const) {
      ctx.fillStyle = tone;
      for (const { i, col, row } of cells) { const [dx, dy] = place(from + col, row); ctx.fillText(LETTERS[ids[i]], x + dx, y + dy + font * sits()); }
    }
    const own = w * 0.47;
    seal(ctx, "花兒", x + wide - (line.count + sealed + 0.5) * w - own / 2, y + high - PAD - own * 1.72, own, tones.stamp);
  } });
  const long = (ids: readonly number[]) => { let most = 0, from = 0; ids.forEach((id, i) => { if (ends(id) || i === ids.length - 1) { most = Math.max(most, i + 1 - from); from = i + 1; } }); return most; }, longest = Math.max(long(you), long(its));
  for (const whole of [true, false]) for (let n = Math.max(from, whole ? 0 : 1); n < (whole ? WHOLE + 1 : CELLS.length); n += 1) {
    const cell = CELLS[n], rows = Math.max(5, Math.min(11, Math.floor((tall - PAD * 2) / cell[1])));
    if (whole && longest > rows) continue;
    const one = sheet(cell, rows, Math.floor(room / cell[0]));
    if (one.wide <= room && one.high <= tall) return laid(one, n);
  }
  // (Otherwise it is the whole width, in as many rows as it takes.)
  const cell = CELLS[WHOLE];
  let one = sheet(cell, 9, Math.floor(room / cell[0]));
  for (let rows = 10; one.wide > room && rows < 200; rows += 1) one = sheet(cell, rows, Math.floor(room / cell[0]));
  return laid(one, CELLS.length - 1);
}

/** And in English, on the same paper turned on its side: the English large on the rules, and what Daughter wrote small beneath. */
function across(ctx: Pen, { you, its, by, asked, lines }: Part, night: boolean, tones: Colours, tall: number, sharp: number, from: number): Laid {
  const wide = WIDE - SIDE * 2, runs = (size: number, slanted = false) => `${slanted ? "italic " : ""}400 ${size}px ${SERIF}`;
  interface Row { text: string; x: number; y: number }
  const set = (big: number) => {
    const says: Row[] = [], letters: { id: number; x: number; y: number; red: boolean }[] = [], drops: Drop[] = [], on: Box[] = [], rules = [0], red = Math.max(19, Math.min(26, big * 0.66)), own = Math.max(14, Math.min(18, big * 0.46));
    let y = 0;
    const small = (all: readonly number[], size: number, isRed: boolean) => {
      // (A line that it began with a blank begins where the others do.)
      const ids = all.slice(Math.max(0, all.findIndex((id) => LETTERS[id].trim()))), step = size * 1.14, most = Math.floor((wide - 4) / step);
      ids.forEach((id, k) => letters.push({ id, x: 2 + ((k % most) + 0.5) * step, y: y + (Math.floor(k / most) + 0.5) * size * 1.4, red: isRed }));
      const from = y;
      y += Math.ceil(ids.length / most) * size * 1.4;
      if (ids.length) on.push([-6, from, 8 + Math.min(ids.length, most) * step, y]);
    };
    if (you.length) {
      y += 9;
      ctx.font = runs(red, true);
      for (const text of broken(asked, wide - 4, (one) => ctx.measureText(one).width)) { says.push({ text, x: 2, y: (y += red * 1.25) }); on.push([-6, y - red, 8 + ctx.measureText(text).width, y + 6]); }
      y += red * 0.34;
      small(you, own * 0.93, true);
      rules.push((y += 9));
    }
    const heard = says.length;
    let ends = 0;
    for (const { ids, words } of lines) {
      y += big * 0.2 + 2;
      ctx.font = runs(big);
      let w = 0;
      for (const text of broken(words.map((one) => one.text).join(" "), wide - 4, (one) => ctx.measureText(one).width)) {
        y += big * 1.14;
        says.push({ text, x: 2, y });
        ends = 2 + ctx.measureText(text).width;
        on.push([-10, y - big, ends + 10, y + big * 0.3]);
        let before = "";
        for (const word of text.split(" ")) {
          const left = 2 + ctx.measureText(before).width, across = ctx.measureText(word).width, { own: mine, kind } = words[w++], high = big * 0.92;
          mine.forEach((at, k) => { const apart = Math.max(across / mine.length, high * 0.96); if (!isMark(its[at])) drops.push({ x: left + across / 2 + (k - (mine.length - 1) / 2) * apart, y: y - big * 0.29, kind: neurons[by[at]]?.kind ?? kind, at: -9, letter: "", plain: false, over: [Math.max(across / mine.length, high) * 0.5 + big * 0.62, big * 0.98] }); });
          before += `${word} `;
        }
      }
      y += big * 0.32;
      small(ids, own, false);
      rules.push((y += big * 0.12 + 7));
    }
    // (The seal at the end of the last line, or under it where that is full.)
    const seal_ = 22, beside = ends < wide - 56;
    return { says, heard, letters, drops, on, rules, big, red, own, seal: [wide - seal_ - 3, beside ? y - 9 - seal_ * 1.72 : y + 9] as const, high: beside ? y : y + 9 + seal_ * 1.72 };
  };
  let n = Math.max(from, its.length <= 8 ? 0 : its.length <= 18 ? 1 : 2), one = set(ENGLISH[n]);
  while (one.high > tall && n < ENGLISH.length - 1) one = set(ENGLISH[++n]);
  const { says, heard, letters, drops, on, rules, big, red, own, seal: [sx, sy], high } = one;
  return { wide, high, type: n, on: [...on, [sx - 6, sy - 4, wide + 6, sy + 44]], draw(x, y) {
    ctx.fillStyle = tones.rule;
    for (const at of rules) ctx.fillRect(x, y + at - 0.4, wide, 0.8);
    const dye = document.createElement("canvas");
    new Ink(dye, wide, high, big * 0.92, drops, [], sharp).draw(0, night);
    ctx.drawImage(dye, x - BLEED, y - BLEED, wide + BLEED * 2, high + BLEED * 2);
    ctx.textAlign = "left";
    says.forEach((row, k) => { ctx.font = k < heard ? runs(red, true) : runs(big); ctx.fillStyle = k < heard ? tones.red : tones.ink; ctx.fillText(row.text, x + row.x, y + row.y); });
    ctx.textAlign = "center";
    for (const { id, x: dx, y: dy, red: isRed } of letters) { const size = isRed ? own * 0.93 : own; ctx.font = `400 ${size}px ${FACE}`; ctx.fillStyle = isRed ? tones.red : tones.ink3; ctx.fillText(LETTERS[id], x + dx, y + dy + size * sits()); }
    seal(ctx, "花兒", x + sx, y + sy, 22, tones.stamp);
  } };
}

/** Paint it. */
export async function picture({ parts, awake, night, english, address }: Wanted): Promise<HTMLCanvasElement> {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!, tones = COLOURS[night ? "night" : "day"];
  // (It is part of the page while it is painted, unseen, for its letters to be smoothed as the page's are.)
  canvas.style.cssText = "position:fixed;left:0;top:0;width:1px;height:1px;visibility:hidden;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale";
  document.body.append(canvas);
  try {
    await document.fonts.ready;
    // (Without a tree over it, it begins higher up.)
    const top = director.plain ? 72 : TREE, tall = HIGH - TREE - FOOT, set = (sharp: number, from: number) => parts.map((part) => (english && part.lines.some(({ words }) => words.length) ? across : upright)(ctx, part, night, tones, tall, sharp, from));
    // (All of a conversation is set alike, as large as the longest of it can be.)
    let type = 0, laid = set(SHARP, type);
    for (let tries = 0; tries < CELLS.length && laid.some((one) => one.type !== type); tries += 1) laid = set(SHARP, (type = Math.max(...laid.map((one) => one.type))));
    const all = laid.reduce((sum, { high }) => sum + high, 0) + GAP * (laid.length - 1), high = Math.max(top - TREE + HIGH, Math.ceil(top + all + FOOT)), sharp = Math.min(SHARP, LONGEST / high);
    if (sharp < SHARP) laid = set(sharp, type);
    let y = top + Math.max(0, (high - top - FOOT - all) / 2);
    const right = (WIDE + Math.max(...laid.map(({ wide }) => wide))) / 2, at = laid.map(({ wide, high: own }) => { const spot = [right - wide, y] as const; y += own + GAP; return spot; });
    const kinds = parts.flatMap(({ by }) => by.map((n) => neurons[n]?.kind ?? 5)), fallen = PETALS.map((petal, n) => ({ ...petal, kind: kinds[Math.floor((n * kinds.length) / PETALS.length)] ?? 5 }));
    const tree = await director.print(WIDE, HIGH, sharp, TREE - 18, awake, fallen, night);
    canvas.width = Math.round(WIDE * sharp);
    canvas.height = Math.round(high * sharp);
    ctx.fillStyle = tones.paper;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    if (tree) { clear(tree, sharp, [...laid.flatMap(({ on }, n) => on.map(([l, t, r, b]): Box => [at[n][0] + l - 6, at[n][1] + t, at[n][0] + r + 6, at[n][1] + b])), [0, high - FOOT, 270, high]], tones.paper); ctx.putImageData(tree, 0, 0); }
    ctx.scale(sharp, sharp);
    laid.forEach(({ draw }, n) => draw(...at[n]));
    if (address) {
      seal(ctx, "瞌睡", SIDE, high - 55, 15, tones.stamp);
      ctx.font = `400 17px ${SERIF}`;
      ctx.textAlign = "left";
      ctx.fillStyle = tones.ink2;
      ctx.fillText("drowse.ai/daughter", SIDE + 25, high - 36.5);
    }
    return canvas;
  } finally { canvas.remove(); }
}
