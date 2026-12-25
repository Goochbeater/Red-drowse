// The page's part of a verse: under each character a drop of dye, in the colour of the kind of neuron that wrote it, and the character itself,
// which a brush writes there (hand.ts). Once dry, what is written is the page's own text, and only the dye is left here.
import { DRY, FACE, MARGIN, brushed, flow, hash, noise, sits, soaking, type Setting, type Shape } from "./hand";
import { KINDS, dyed } from "./kinds";

export interface Drop {
  /** The middle of its character's place on the sheet, px. */
  x: number;
  y: number;
  /** The kind of neuron it is the colour of. */
  kind: number;
  /** When it lands, and the character. */
  at: number;
  letter: string;
  /** A mark isn't drawn: the page's own fades in. */
  plain: boolean;
  /** Half of how wide its dye spreads and half of how high, px, where that isn't as a drop does. */
  over?: readonly [number, number];
  /** No dye is left of it. */
  dry?: boolean;
  /** Where it goes once it has formed, how large it is there, and when. */
  sinks?: { x: number; y: number; size: number; at: number };
}
/** An English word that comes up where its characters stood: where its box is on the sheet, how it is set, the kind of neuron it is the colour
 * of, from where along its line the ink comes, when it begins to, and how long all of it takes. */
export interface Soak { x: number; y: number; set: Setting; kind: number; from: readonly number[]; at: number; takes: number }

/** How long a brush takes to write a character, and until that is dry; how long a drop takes to spread, and a character to go to its place. */
export const WRITES = 0.56, FORMS = WRITES + DRY, SINKS = 0.62;
const SPREADS = 0.95;
/** Until when a word that comes up is the sheet's, and not yet the page's own text. */
export const soaked = ({ at, takes }: Soak) => at + takes + DRY;
/** Room round the sheet for dye that runs over its edge. */
export const BLEED = 44;

// ---------- the dye

const SIZE = 160, SHAPES = 6;
/** What a verse is written in. */
const INKS = { day: "#322f29", night: "#ece4d4" };
/** And what stands small under its English. */
const FAINT = { day: "#726d63", night: "#a49c90" };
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

// ---------- the ink

const channels = (hex: string) => [1, 3, 5].map((at) => parseInt(hex.slice(at, at + 2), 16));

const mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** What is being written: its shape, and the picture it is drawn on. */
interface Wet { shape: Shape; canvas: HTMLCanvasElement; image: ImageData }

/** One sheet's ink. */
export class Ink {
  private ctx: CanvasRenderingContext2D;
  /** The dye that has dried. */
  private dried = document.createElement("canvas");
  private set = new Set<number>();
  /** What is wet: the characters by number, and after them the words. */
  private wet = new Map<number, Wet>();
  /** What will be written, the first of it first. (Of the shapes that takes, one is made at every step before it is needed.) */
  private ahead: number[];
  private light: Light = "day";
  /** Where the canvas is on the screen, in its own px. (A browser draws it from the nearest whole one of those. It draws any text from the
   * nearest one down, but across from where it is: and that is where the ink has to be.) */
  private at = [0, 0];

  constructor(private canvas: HTMLCanvasElement, private wide: number, private high: number, private font: number, private drops: readonly Drop[], private words: readonly Soak[] = [], private sharp = Math.min(devicePixelRatio || 1, 3)) {
    for (const one of [canvas, this.dried]) { one.width = Math.round((wide + BLEED * 2) * this.sharp); one.height = Math.round((high + BLEED * 2) * this.sharp); }
    // (It is as large as what was drawn on it, until something else is.)
    canvas.style.width = `${wide + BLEED * 2}px`;
    canvas.style.height = `${high + BLEED * 2}px`;
    this.ctx = canvas.getContext("2d")!;
    this.ahead = [...drops.map(({ at }) => at), ...words.map(({ at }) => at)].map((at, n) => ({ at, n })).filter(({ at, n }) => at > 0 && !drops[n]?.plain).sort((a, b) => a.at - b.at).map(({ n }) => n);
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

  private wetted(n: number) {
    let one = this.wet.get(n);
    if (!one) {
      const { drops, sharp } = this, word = this.words[n - drops.length], over = this.across(word ?? drops[n]) % 1, shape = word ? soaking(word.set, word.from, sharp, over) : brushed(drops[n].letter, this.font * sharp, Math.round(over * 16) / 16), canvas = document.createElement("canvas");
      [canvas.width, canvas.height] = [shape.wide, shape.high];
      this.wet.set(n, (one = { shape, canvas, image: new ImageData(shape.wide, shape.high) }));
    }
    return one;
  }
  private across({ x }: { x: number }) { return this.at[0] + (x + BLEED) * this.sharp - Math.round(this.at[0]); }
  private down(y: number) { return Math.round(this.at[1] + (y + BLEED) * this.sharp) - Math.round(this.at[1]); }
  /** What there is of a character or a word `s` seconds after its ink first touched the paper. */
  private write(n: number, s: number, kind: number, much = 1) {
    const { ctx, sharp, light, drops } = this, { shape, canvas, image } = this.wetted(n), word = this.words[n - drops.length], font = (word?.set.size ?? this.font) * sharp, margin = Math.ceil(font * MARGIN);
    flow(shape, image.data, s, word?.takes ?? WRITES, word ? 0.13 : 0.045, font, sharp, channels(KINDS[kind].ink[light === "night" ? 1 : 0]), channels(INKS[light]));
    canvas.getContext("2d")!.putImageData(image, 0, 0);
    ctx.globalAlpha = much;
    const left = Math.floor(this.across(word ?? drops[n])), top = word ? this.down(word.y + word.set.base) - Math.round(word.set.base * sharp) - margin : this.down(drops[n].y) - shape.high / 2;
    ctx.drawImage(canvas, left - (word ? margin : shape.wide / 2), top);
    ctx.globalAlpha = 1;
  }

  /** The sheet `pen` seconds into its verse, by day or by night. What is dry is the page's own from then on: that looks just like it, and takes its
   * place from one frame to the next. */
  draw(pen: number, night: boolean) {
    const { ctx, canvas, dried, drops, words } = this, light = night ? "night" : "day";
    const { left, top } = canvas.getBoundingClientRect();
    this.at = [left * this.sharp, top * this.sharp];
    if (light !== this.light) { this.light = light; this.set.clear(); dried.getContext("2d")!.clearRect(0, 0, dried.width, dried.height); }
    drops.forEach(({ at, dry }, i) => { if (dry || pen < at + SPREADS || this.set.has(i)) return; this.set.add(i); this.dab(dried.getContext("2d")!, i, 1, 0.42); });
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(dried, 0, 0);
    drops.forEach(({ at, dry }, i) => {
      if (dry || pen <= at || this.set.has(i)) return;
      const t = (pen - at) / SPREADS;
      this.dab(ctx, i, 0.34 + 0.66 * (1 - (1 - t) ** 2.6), 0.42 * step(0, 0.35, t) * (1 + 0.5 * (1 - t)));
    });
    const soon = this.ahead.shift();
    if (soon !== undefined && !this.wet.has(soon)) this.wetted(soon);
    drops.forEach(({ at, plain, sinks, kind }, i) => {
      const s = pen - at, gone = sinks ? step(0, 0.16, pen - sinks.at) : 0, wet = s < FORMS && gone < 1;
      if (plain || s <= 0) return;
      if (wet) this.write(i, s, kind, 1 - gone); else this.wet.delete(i);
      if (sinks && (!wet || gone)) this.sink(i, (pen - sinks.at) / SINKS, wet ? gone : 1);
    });
    words.forEach((word, k) => {
      const n = drops.length + k;
      if (pen >= soaked(word)) this.wet.delete(n); else if (pen > word.at) this.write(n, pen - word.at, word.kind);
    });
  }

  /** A character that has been written, on its way to where it belongs: it grows small and fades to what is written small there, in a bow. */
  private sink(i: number, t: number, much: number) {
    if (t >= 1) return;
    const { ctx, sharp, font, light } = this, { x, y, letter, sinks } = this.drops[i], to = sinks!, e = step(0, 1, Math.max(0, t)), size = font + (to.size - font) * e, faint = channels(FAINT[light]), [r, g, b] = channels(INKS[light]).map((v, k) => Math.round(mix(v, faint[k], e)));
    ctx.globalAlpha = much;
    ctx.font = `400 ${size * sharp}px ${FACE}`;
    ctx.textAlign = "center";
    ctx.fillStyle = `rgb(${r} ${g} ${b})`;
    ctx.fillText(letter, (x + (to.x - x) * e + BLEED) * sharp, (y + (to.y - y) * e ** 1.4 + BLEED + size * sits()) * sharp);
    ctx.globalAlpha = 1;
  }
}
