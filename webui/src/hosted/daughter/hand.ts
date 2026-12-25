// How ink comes to what is written on a sheet. A character is written with a brush, its strokes one after another in the order a hand makes
// them (data/strokes.json, by scripts/daughter/strokes.py). An English word comes out of the characters it is made from: the ink runs into it
// from where they stood, further through some of the paper than the rest. Where the ink has only just come it is wet: broader, softer, and the
// colour of the neuron that wrote it. As it dries it draws together and becomes the page's own text, point for point.
import STROKES from "./data/strokes.json";

/** The page's own faces (`--chinese` and `--serif`, in daughter.css). */
export const FACE = '"Songti TC", "STSong", "Noto Serif CJK TC", "Noto Serif TC", "Source Han Serif TC", "Daughter Song", PMingLiU, serif';
const SERIF = 'Palatino, "Palatino Linotype", "Book Antiqua", "URW Palladio L", "Songti TC", "Noto Serif CJK TC", "Noto Serif TC", "Source Han Serif TC", "Daughter Song", serif';

/** What is written, by the points of its picture that ink can come to: how far inside its strokes each lies (outside, under 0) in the picture's
 * px, when the ink is there (0 to 1), and how much of it there is once it is dry (0 to 1). */
export interface Shape { wide: number; high: number; at: Uint32Array; inside: Float32Array; when: Float32Array; full: Float32Array }

const board = document.createElement("canvas"), plate = board.getContext("2d", { willReadFrequently: true })!;
// (It is part of the page, unseen, for its letters to be smoothed as the page's are: they would be a fifth heavier otherwise.)
board.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale";
board.setAttribute("aria-hidden", "true");
/** Whether a canvas can be told what to keep between two letters. */
const SPACES: boolean = "letterSpacing" in plate;

let middle = 0;
/** How far over its line the middle of a character is, of one that is 1 high: faces don't agree about that. */
export function sits() {
  if (middle) return middle;
  plate.font = `400 100px ${FACE}`;
  const all = [..."我夢風愛年"].map((one) => plate.measureText(one)), found = all.reduce((sum, { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down }) => sum + (up - down) / 2, 0) / all.length / 100;
  if (document.fonts.status === "loaded") middle = found;
  return found;
}

/** The squared distance to the nearest point that has none, by columns and then by rows (Felzenszwalb and Huttenlocher). */
function spread(grid: Float32Array, wide: number, high: number) {
  const long = Math.max(wide, high), f = new Float32Array(long), d = new Float32Array(long), v = new Int16Array(long), z = new Float32Array(long + 1);
  const line = (at: number, by: number, size: number) => {
    for (let q = 0; q < size; q += 1) f[q] = grid[at + q * by];
    let k = 0;
    v[0] = 0; z[0] = -1e9; z[1] = 1e9;
    for (let q = 1; q < size; q += 1) {
      let s = 0;
      do { const r = v[k]; s = (f[q] - f[r] + q * q - r * r) / (q - r) / 2; } while (s <= z[k] && --k > -1);
      k += 1;
      v[k] = q; z[k] = s; z[k + 1] = 1e9;
    }
    k = 0;
    for (let q = 0; q < size; q += 1) { while (z[k + 1] < q) k += 1; const r = v[k]; d[q] = f[r] + (q - r) * (q - r); }
    for (let q = 0; q < size; q += 1) grid[at + q * by] = d[q];
  };
  for (let x = 0; x < wide; x += 1) line(x, wide, high);
  for (let y = 0; y < high; y += 1) line(y * wide, 1, wide);
}
/** How far wet ink may reach beyond a stroke, of the size it is written in. */
const REACH = 0.09;
/** What `write` puts on a plate of this size, and when the ink gets to each point of it (over 1: never). */
function shape(wide: number, high: number, font: number, write: () => void, arrives: (inside: Float32Array) => (x: number, y: number) => number): Shape {
  if (!board.isConnected) document.body.append(board);
  if (board.width !== wide || board.height !== high) { board.width = wide; board.height = high; }
  plate.clearRect(0, 0, wide, high);
  plate.fillStyle = "#000";
  write();
  const { data } = plate.getImageData(0, 0, wide, high), count = wide * high, far = 1e6, inside = new Float32Array(count), beyond = new Float32Array(count);
  for (let i = 0; i < count; i += 1) { const a = data[i * 4 + 3] / 255; beyond[i] = a >= 1 ? 0 : a <= 0 ? far : Math.max(0, 0.5 - a) ** 2; inside[i] = a <= 0 ? 0 : a >= 1 ? far : Math.max(0, a - 0.5) ** 2; }
  spread(beyond, wide, high);
  spread(inside, wide, high);
  for (let i = 0; i < count; i += 1) inside[i] = Math.sqrt(inside[i]) - Math.sqrt(beyond[i]);
  const near = Uint32Array.from({ length: inside.reduce((n, v) => n + (v > -font * REACH ? 1 : 0), 0) }), when = arrives(inside);
  for (let i = 0, k = 0; i < count; i += 1) if (inside[i] > -font * REACH) near[k++] = i;
  return { wide, high, at: near, inside: Float32Array.from(near, (i) => inside[i]), full: Float32Array.from(near, (i) => data[i * 4 + 3] / 255), when: Float32Array.from(near, (i) => when((i % wide) + 0.5, Math.floor(i / wide) + 0.5)) };
}

// ---------- a character, with a brush

const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
/** What it takes to lift the brush and set it down again, over the character's height; and how long the ink takes to a point beside its way,
 * by how far off that is squared. */
const LIFTS = 0.16, WICKS = 6.4;
const characters = new Map<string, Shape>();
/** A character in the middle of a square, `font` px high, or `over` of one of the picture's px right of that. */
export function brushed(letter: string, font: number, over = 0): Shape {
  // (One that was drawn before the page's faces had come is drawn again in them.)
  const key = `${document.fonts.status} ${font} ${over} ${letter}`, had = characters.get(key);
  if (had) return had;
  const size = Math.ceil((font * 1.28) / 2) * 2, down = size / 2 + font * sits();
  const made = shape(size, size, font, () => { plate.font = `400 ${font}px ${FACE}`; plate.textAlign = "center"; plate.fillText(letter, size / 2 + over, down); }, (inside) => {
    const strokes = ((STROKES as Record<string, string>)[letter] ?? "").split(" ").filter(Boolean).map((line) => Array.from({ length: line.length / 2 }, (_, i): [number, number] => [ALPHABET.indexOf(line[i * 2]) / 63, ALPHABET.indexOf(line[i * 2 + 1]) / 63]));
    if (!strokes.length) return () => 0;
    // The face this is in has its strokes elsewhere than the one they were taken from: they are fitted to where its ink is.
    let [left, top, right, bottom] = [size, size, 0, 0];
    for (let i = 0; i < inside.length; i += 1) if (inside[i] > 0) { const x = i % size, y = Math.floor(i / size); left = Math.min(left, x); right = Math.max(right, x + 1); top = Math.min(top, y); bottom = Math.max(bottom, y + 1); }
    const fit = (own: number[], from: number, to: number) => { const [least, most] = [Math.min(...own), Math.max(...own)], by = Math.max(font * 0.8, Math.min(font * 1.25, (to - from - font * 0.05) / Math.max(0.02, most - least))); return (v: number) => (from + to) / 2 + (v - (least + most) / 2) * by; };
    const across = fit(strokes.flat().map(([x]) => x), left, right), along = fit(strokes.flat().map(([, y]) => y), top, bottom), parts: number[][] = [];
    let way = 0;
    for (const line of strokes) {
      for (let i = 1; i < line.length; i += 1) { const [ax, ay] = [across(line[i - 1][0]), along(line[i - 1][1])], [dx, dy] = [across(line[i][0]) - ax, along(line[i][1]) - ay], long = Math.hypot(dx, dy); parts.push([ax, ay, dx, dy, long * long || 1, way, long]); way += long; }
      way += LIFTS * font;
    }
    way -= LIFTS * font;
    return (x, y) => {
      let soonest = 1;
      for (const [ax, ay, dx, dy, square, from, long] of parts) { const u = Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / square)), ex = x - ax - u * dx, ey = y - ay - u * dy; soonest = Math.min(soonest, (from + u * long) / way + ((ex * ex + ey * ey) / (font * font)) * WICKS); }
      return soonest;
    };
  });
  if (characters.size > 260) characters.clear();
  characters.set(key, made);
  return made;
}

// ---------- an English word

export function hash(x: number, y: number) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
export function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
/** A word as the page has set it: what it says, how wide and high its box is, how far down that its line runs, in what size it is, and what is
 * kept between two of its letters. */
export interface Setting { text: string; wide: number; high: number; base: number; size: number; apart: number }
const lines = new Map<string, number>();
export function set(word: HTMLElement): Setting {
  const { width, height } = word.getBoundingClientRect(), { fontSize, letterSpacing } = getComputedStyle(word), key = `${document.fonts.status} ${fontSize} ${height}`;
  let base = lines.get(key);
  if (base === undefined) {
    // (Browsers round what they know of a face, each in its own way: so it is measured on a word that is set the same.)
    const probe = word.cloneNode() as HTMLElement, foot = document.createElement("i");
    probe.style.cssText = "position:absolute;visibility:hidden";
    foot.style.cssText = "display:inline-block;width:0;height:0";
    probe.append("x", foot);
    word.after(probe);
    base = foot.getBoundingClientRect().bottom - probe.getBoundingClientRect().top;
    probe.remove();
    lines.set(key, base);
  }
  return { text: word.textContent!, wide: width, high: height, size: parseFloat(fontSize), apart: parseFloat(letterSpacing) || 0, base };
}
/** Write a word in one, for the browser to set its letters as it does on the page. Where a canvas can't be told what to keep between them, each
 * goes where the line up to it ends, less its own width: two that stand closer than others are measured together so. */
function spell(text: string, x: number, y: number, apart: number) {
  plate.textAlign = "left";
  // (Letters that are kept apart aren't run together on the page, but Safari does that here: what stands between these two has no width.)
  if (SPACES) { plate.letterSpacing = `${apart}px`; plate.fillText(text.replace(/f(?=[il])/g, "f\u200c"), x, y); plate.letterSpacing = "0px"; return; }
  let said = "", n = 0;
  for (const letter of text) { said += letter; plate.fillText(letter, x + plate.measureText(said).width - plate.measureText(letter).width + apart * n++, y); }
}
/** Room round a word for what runs over its box, of its size. */
export const MARGIN = 0.24;
/** A word whose ink comes from these places along its line (px from the left of its box). `over`: by how much of one of the picture's px
 * its box begins past the last whole one. */
export function soaking({ text, wide, high, base, size, apart }: Setting, from: readonly number[], sharp: number, over: number): Shape {
  const font = size * sharp, margin = Math.ceil(font * MARGIN), width = Math.ceil(wide * sharp) + margin * 2 + 1, height = Math.ceil(high * sharp) + margin * 2;
  const off = (x: number) => Math.min(...from.map((at) => Math.abs(x - at))), ends = [0, wide, ...from.map((at) => Math.max(0, Math.min(wide, at)))].map(off), [least, most] = [Math.min(...ends), Math.max(...ends)];
  return shape(width, height, font, () => { plate.font = `400 ${font}px ${SERIF}`; spell(text, margin + over, margin + Math.round(base * sharp), apart * sharp); }, () => (x, y) => {
    const far = Math.max(0, Math.min(1, (off((x - margin) / sharp) - least) / Math.max(size * 0.4, most - least)));
    return Math.min(1, far * 0.7 + (noise((x / font) * 4.6 + wide, (y / font) * 4.6) * 0.72 + noise((x / font) * 13, (y / font) * 13 + wide) * 0.28) * 0.3);
  });
}

// ---------- wet and dry

type Colour = readonly number[];
const mix = (a: number, b: number, t: number) => a + (b - a) * t, step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** How fast it dries, by the second, and after how long none of it is wet any more. */
const DRIES = 4.8;
export const DRY = 0.62;
/** Put on a picture what there is of it `s` seconds after the ink first touched the paper, where all of it is there after `takes`. `front`: how long
 * the ink takes to a point it has reached. */
export function flow({ at, inside, when, full }: Shape, data: Uint8ClampedArray, s: number, takes: number, front: number, font: number, sharp: number, wet: Colour, dry: Colour) {
  for (let k = 0; k < at.length; k += 1) {
    const i = at[k] * 4, age = s - when[k] * takes;
    if (age <= 0) { data[i + 3] = 0; continue; }
    const damp = age >= DRY ? 0 : Math.exp(-age * DRIES) * step(DRY, DRY * 0.6, age), v = (inside[k] + damp * 0.05 * font) / ((0.5 + 1.2 * damp) * sharp) + 0.5, drawn = v <= 0 ? 0 : v >= 1 ? 1 : v * v * (3 - 2 * v), there = age >= front ? 1 : step(0, front, age), tone = step(0.1, 0.78, damp);
    data[i] = mix(dry[0], wet[0], tone);
    data[i + 1] = mix(dry[1], wet[1], tone);
    data[i + 2] = mix(dry[2], wet[2], tone);
    data[i + 3] = 255 * there * mix(full[k], drawn, Math.min(1, damp * 7)) * (1 - 0.14 * damp);
  }
}
