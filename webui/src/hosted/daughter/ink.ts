// The page's part of a verse: under each character a drop of dye, in the colour of the kind of neuron that wrote it, and the
// character itself, which forms out of the wet as ink does. While it forms it passes through what stood uppermost in
// Daughter's mind at each depth, so that a character it had known from the first comes up at once, and one it came to late is
// seen to change. Once dry, the character is the page's own text, and only the dye is left here.
import { dyed } from "./kinds";

export interface Drop {
  /** The middle of its character's place on the sheet, px. */
  x: number;
  y: number;
  /** The kind of neuron it is the colour of. */
  kind: number;
  /** When it lands, and the characters it passes through to the last. */
  at: number;
  through: string[];
  /** A mark isn't drawn: the page's own fades in. */
  plain: boolean;
  /** Half of how wide its dye spreads and half of how high, px, where that isn't as a drop does. */
  over?: readonly [number, number];
  /** No dye is left of it. */
  dry?: boolean;
  /** Where it goes once it has formed, how large it is there, and when. */
  sinks?: { x: number; y: number; size: number; at: number };
}

/** How long a character takes to form, a drop to spread, and a character to go to its place. */
export const FORMS = 0.66, SPREADS = 0.95, SINKS = 0.62;
/** Room round the sheet for dye that runs over its edge. */
export const BLEED = 44;

// ---------- the dye

const SIZE = 160, SHAPES = 6;
/** What a verse is written in. */
const INKS = { day: "#322f29", night: "#ece4d4" };
/** And what stands small under its English. */
const FAINT = { day: "#726d63", night: "#a49c90" };
function hash(x: number, y: number) { let h = Math.imul(x, 374761393) + Math.imul(y, 668265263); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; }
function noise(x: number, y: number) {
  const i = Math.floor(x), j = Math.floor(y), f = x - i, g = y - j, u = f * f * (3 - 2 * f), v = g * g * (3 - 2 * g);
  return (hash(i, j) * (1 - u) + hash(i + 1, j) * u) * (1 - v) + (hash(i, j + 1) * (1 - u) + hash(i + 1, j + 1) * u) * v;
}
function clouds(x: number, y: number) { let sum = 0, by = 0.5; for (let k = 0; k < 4; k += 1) { sum += noise(x, y) * by; [x, y] = [x * 1.63 + y * 1.21 + 7, y * 1.63 - x * 1.21 + 3]; by *= 0.5; } return sum / 0.9375; }
const step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
/** A drop of pigment on wet paper: ragged, uneven, a little darker where it dried. By night it is a light that has soaked in, and has
 * no edge. */
function drop(seed: number, night: boolean) {
  const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d")!, image = new ImageData(SIZE, SIZE);
  canvas.width = canvas.height = SIZE;
  for (let j = 0; j < SIZE; j += 1) for (let i = 0; i < SIZE; i += 1) {
    const u = ((i + 0.5) / SIZE) * 2 - 1, v = ((j + 0.5) / SIZE) * 2 - 1, d = Math.hypot(u, v);
    if (d > 1) continue;
    const slow = clouds(u * 1.5 + seed * 7.3 + 20, v * 1.5 + seed * 3.1 + 20), fine = clouds(u * 6 + seed * 5 + 40, v * 6 + 49), inside = Math.min(0.99, 0.74 + 0.62 * (slow - 0.5) + 0.1 * (fine - 0.5)) - d;
    const wet = step(0, 0.2, inside), rim = step(0, 0.03, inside) * Math.exp(-Math.max(inside, 0) * 15) * step(0.35, 0.6, fine), pool = step(0.3, 0.75, slow * 0.5 + fine * 0.5);
    image.data[(j * SIZE + i) * 4 + 3] = 255 * (night ? step(0, 0.62, inside) * (0.62 + 0.38 * pool) : Math.min(1, wet * (0.42 + 0.4 * pool) + rim * 0.34));
  }
  ctx.putImageData(image, 0, 0);
  return canvas;
}
const drops = { day: [] as HTMLCanvasElement[], night: [] as HTMLCanvasElement[] }, tinted = new Map<string, HTMLCanvasElement>();
type Light = keyof typeof drops;
const shape = (n: number, light: Light) => (drops[light][n] ??= drop(n + 1, light === "night"));
function dye(n: number, kind: number, light: Light) {
  const key = `${n} ${kind} ${light}`;
  let one = tinted.get(key);
  if (!one) {
    one = document.createElement("canvas");
    one.width = one.height = SIZE;
    const ctx = one.getContext("2d")!;
    ctx.drawImage(shape(n, light), 0, 0);
    ctx.globalCompositeOperation = "source-in";
    ctx.fillStyle = dyed(kind, light === "night");
    ctx.fillRect(0, 0, SIZE, SIZE);
    tinted.set(key, one);
  }
  return one;
}
/** Make the drops ahead, one to a turn of the page's clock, so that the first verse needn't. */
export async function grind(light: Light) { for (let n = 0; n < SHAPES; n += 1) { shape(n, light); await new Promise((on) => setTimeout(on, 30)); } }

// ---------- the characters

/** The page's own face for them (`--chinese`, in daughter.css). */
export const FACE = '"Songti TC", "STSong", "Noto Serif CJK TC", "Noto Serif TC", "Source Han Serif TC", "Daughter Song", PMingLiU, serif';
let middle = 0;
/** How far over its line the middle of a character is, of one that is 1 high: faces don't agree about that. */
export function sits() {
  if (middle) return middle;
  plate.font = `400 100px ${FACE}`;
  const all = [..."我夢風愛年"].map((one) => plate.measureText(one)), found = all.reduce((sum, { actualBoundingBoxAscent: up, actualBoundingBoxDescent: down }) => sum + (up - down) / 2, 0) / all.length / 100;
  if (document.fonts.status === "loaded") middle = found;
  return found;
}

/** How far each point of a square is inside a character's strokes (outside, under 0), in its own px. */
const fields = new Map<string, Float32Array>();
const board = document.createElement("canvas"), plate = board.getContext("2d", { willReadFrequently: true })!;
// (It is part of the page, unseen, for its letters to be smoothed as the page's are: they would be a fifth heavier otherwise.)
board.style.cssText = "position:fixed;left:0;top:0;width:0;height:0;visibility:hidden;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale";
board.setAttribute("aria-hidden", "true");
function field(letter: string, size: number, font: number) {
  // (One that was drawn before the page's faces had come is drawn again in them.)
  const key = `${document.fonts.status} ${size} ${font} ${letter}`, had = fields.get(key);
  if (had) return had;
  // (Asked before the plate is set for the letter: asking sets it too.)
  const down = size / 2 + font * sits();
  if (!board.isConnected) document.body.append(board);
  if (board.width !== size) board.width = board.height = size;
  plate.clearRect(0, 0, size, size);
  plate.font = `400 ${font}px ${FACE}`;
  plate.textAlign = "center";
  plate.fillStyle = "#000";
  plate.fillText(letter, size / 2, down);
  const { data } = plate.getImageData(0, 0, size, size), out = new Float32Array(size * size), far = 1e6, inside = new Float32Array(size * size), beyond = new Float32Array(size * size);
  for (let i = 0; i < out.length; i += 1) { const a = data[i * 4 + 3] / 255; beyond[i] = a >= 1 ? 0 : a <= 0 ? far : Math.max(0, 0.5 - a) ** 2; inside[i] = a <= 0 ? 0 : a >= 1 ? far : Math.max(0, a - 0.5) ** 2; }
  spread(beyond, size);
  spread(inside, size);
  for (let i = 0; i < out.length; i += 1) out[i] = Math.sqrt(inside[i]) - Math.sqrt(beyond[i]);
  if (fields.size > 700) fields.clear();
  fields.set(key, out);
  return out;
}
/** The squared distance to the nearest point that has none, by columns and then by rows (Felzenszwalb and Huttenlocher). */
function spread(grid: Float32Array, size: number) {
  const f = new Float32Array(size), d = new Float32Array(size), v = new Int16Array(size), z = new Float32Array(size + 1);
  const line = (at: number, by: number) => {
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
  for (let x = 0; x < size; x += 1) line(x, size);
  for (let y = 0; y < size; y += 1) line(y * size, 1);
}

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

/** One sheet's ink. */
export class Ink {
  private ctx: CanvasRenderingContext2D;
  /** The dye that has dried. */
  private dried = document.createElement("canvas");
  private set = new Set<number>();
  private size: number;
  private stamp = document.createElement("canvas");
  private image: ImageData;
  private light: Light = "day";

  constructor(private canvas: HTMLCanvasElement, private wide: number, private high: number, private font: number, private drops: readonly Drop[], private sharp = Math.min(devicePixelRatio || 1, 3)) {
    for (const one of [canvas, this.dried]) { one.width = Math.round((wide + BLEED * 2) * this.sharp); one.height = Math.round((high + BLEED * 2) * this.sharp); }
    // (It is as large as what was drawn on it, until something else is.)
    canvas.style.width = `${wide + BLEED * 2}px`;
    canvas.style.height = `${high + BLEED * 2}px`;
    this.ctx = canvas.getContext("2d")!;
    this.size = Math.ceil((font * 1.28 * this.sharp) / 2) * 2;
    this.stamp.width = this.stamp.height = this.size;
    this.image = new ImageData(this.size, this.size);
  }

  private dab(ctx: CanvasRenderingContext2D, i: number, grown: number, much: number) {
    const { x, y, kind, over } = this.drops[i], own = hash(i * 13 + 5, kind * 91 + 7), r = this.font * (1.25 + 0.38 * own) * grown;
    ctx.save();
    ctx.globalAlpha = much;
    // (Two lights that meet are brighter there, where two washes would be darker.)
    if (this.light === "night") ctx.globalCompositeOperation = "screen";
    ctx.translate((x + BLEED + (hash(i, 3) - 0.5) * 8) * this.sharp, (y + BLEED + (hash(i, 9) - 0.5) * 8) * this.sharp);
    if (over) ctx.scale((over[0] * grown) / r, (over[1] * grown) / r);
    ctx.rotate(own * 6.28);
    ctx.drawImage(dye(Math.floor(hash(i, 21) * SHAPES), kind, this.light), -r * this.sharp, -r * this.sharp, r * 2 * this.sharp, r * 2 * this.sharp);
    ctx.restore();
  }

  /** The sheet `pen` seconds into its verse, by day or by night. A character that has formed is the page's from then on: that looks just
   * like it, and takes its place from one frame to the next. */
  draw(pen: number, night: boolean) {
    const { ctx, canvas, dried, drops, sharp, size } = this, light = night ? "night" : "day", colour = channels(INKS[light]);
    if (light !== this.light) { this.light = light; this.set.clear(); dried.getContext("2d")!.clearRect(0, 0, dried.width, dried.height); }
    drops.forEach(({ at, dry }, i) => { if (dry || pen < at + SPREADS || this.set.has(i)) return; this.set.add(i); this.dab(dried.getContext("2d")!, i, 1, 0.42); });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(dried, 0, 0);
    drops.forEach(({ at, dry }, i) => {
      if (dry || pen <= at || this.set.has(i)) return;
      const t = (pen - at) / SPREADS;
      this.dab(ctx, i, 0.34 + 0.66 * (1 - (1 - t) ** 2.6), 0.42 * step(0, 0.35, t) * (1 + 0.5 * (1 - t)));
    });
    for (const { at, x, y, through, plain, sinks } of drops) {
      const u = (pen - at) / FORMS;
      if (sinks && u >= 1 && !plain) this.sink(through.at(-1)!, x, y, sinks, (pen - sinks.at) / SINKS, night);
      if (plain || u <= 0 || u >= 1) continue;
      this.form(through, u, colour);
      ctx.drawImage(this.stamp, Math.round((x + BLEED) * sharp - size / 2), Math.round((y + BLEED) * sharp - size / 2));
    }
  }

  /** A character that has formed, on its way to where it belongs: it grows small and fades to what is written small there, in a bow. */
  private sink(letter: string, x: number, y: number, to: NonNullable<Drop["sinks"]>, t: number, night: boolean) {
    if (t >= 1) return;
    const { ctx, sharp, font } = this, e = step(0, 1, Math.max(0, t)), size = font + (to.size - font) * e, [r, g, b] = channels(INKS[night ? "night" : "day"]).map((v, i) => Math.round(v + (channels(FAINT[night ? "night" : "day"])[i] - v) * e));
    ctx.font = `400 ${size * sharp}px ${FACE}`;
    ctx.textAlign = "center";
    ctx.fillStyle = `rgb(${r} ${g} ${b})`;
    ctx.fillText(letter, (x + (to.x - x) * e + BLEED) * sharp, (y + (to.y - y) * e ** 1.4 + BLEED + size * sits()) * sharp);
  }

  /** A character part of the way to being itself. */
  private form(through: string[], u: number, [r, g, b]: number[]) {
    const { size, font, sharp, image: { data } } = this, last = through.length - 1, along = Math.min(1, u / 0.82) * last, k = Math.min(Math.max(0, last - 1), Math.floor(along)), f = step(0.12, 0.88, along - k);
    const a = field(through[k], size, font * sharp), z = last ? field(through[k + 1], size, font * sharp) : a, soft = (0.5 + 5 * (1 - u) ** 1.7) * sharp * 0.5, much = 255 * step(0, 0.3, u) * (0.45 + 0.55 * u), thin = 1.4 * (1 - u) * sharp;
    for (let i = 0; i < a.length; i += 1) {
      const v = (a[i] + (z[i] - a[i]) * f - thin * 0.35) / (soft * 2) + 0.5, at = i * 4;
      data[at] = r; data[at + 1] = g; data[at + 2] = b;
      data[at + 3] = v <= 0 ? 0 : v >= 1 ? much : much * v * v * (3 - 2 * v);
    }
    this.stamp.getContext("2d")!.putImageData(this.image, 0, 0);
  }
}
