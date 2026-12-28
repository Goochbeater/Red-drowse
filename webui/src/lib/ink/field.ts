// A run of text as it is on the page: how much of each pixel its letters cover, drawn the way the browser draws the page's
// own words, so that one can take the other's place without anything being seen to change. And where its ink lies, for the
// grains it comes apart into (shaders.ts).
import { GRAINS } from "./shaders";

/** What a run of text is drawn with. */
export interface Face { font: string; /** Letter spacing in px. */ spacing: number; size: number }
export interface Run {
  /** How wide it is, and how far it reaches over and under its baseline, in the page's px. */
  wide: number; over: number; under: number;
  /** The room around it, and how many of its pixels are one of the page's. */
  room: number; scale: number;
  w: number; h: number; cover: Uint8Array;
}

let pen: CanvasRenderingContext2D | null = null;
/** (It stands in the page, unseen: a canvas smooths its letters as the page around it does.) */
function own(): CanvasRenderingContext2D {
  if (pen) return pen;
  const canvas = document.createElement("canvas");
  canvas.setAttribute("aria-hidden", "true");
  canvas.style.cssText = "display:none;-webkit-font-smoothing:antialiased;-moz-osx-font-smoothing:grayscale";
  document.body.append(canvas);
  return (pen = canvas.getContext("2d", { willReadFrequently: true })!);
}

/** How a run of text would be set, without drawing it. */
export function measured(text: string, face: Face): TextMetrics {
  const to = own();
  to.font = face.font;
  if ("letterSpacing" in to) to.letterSpacing = `${face.spacing}px`;
  return to.measureText(text);
}

const drops = new Map<string, number>();
/** How far a line of this face has its baseline under the top of its letters' box, as the page lays it out. */
export function drop(face: Face): number {
  let by = drops.get(face.font);
  if (by === undefined) {
    const line = document.createElement("div"), text = document.createElement("span"), foot = document.createElement("i");
    line.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${face.font}`;
    foot.style.cssText = "display:inline-block;width:0;height:0";
    text.textContent = "x";
    line.append(text, foot);
    document.body.append(line);
    drops.set(face.font, (by = foot.getBoundingClientRect().bottom - text.getBoundingClientRect().top));
    line.remove();
  }
  return by;
}

/** Draw a run of text. `scale`: how many of its pixels to one of the page's; `shift`: how far into a pixel it begins;
 * `ink`: how light its color is, since light letters are drawn a little differently from dark ones. */
export function drawn(text: string, face: Face, scale: number, shift: number, ink: number): Run {
  const m = measured(text, face), to = own(), spaced = "letterSpacing" in to ? 0 : face.spacing, canvas = to.canvas;
  const wide = m.width + spaced * [...text].length, over = Math.ceil(Math.max(m.fontBoundingBoxAscent, m.actualBoundingBoxAscent)), under = Math.ceil(Math.max(m.fontBoundingBoxDescent, m.actualBoundingBoxDescent)), room = 3;
  const w = Math.ceil((wide + 2 * room) * scale) + 1, h = Math.ceil((over + under + 2 * room) * scale);
  if (canvas.width < w || canvas.height < h) { canvas.width = Math.max(w, canvas.width); canvas.height = Math.max(h, canvas.height); }
  to.setTransform(1, 0, 0, 1, 0, 0);
  to.clearRect(0, 0, w, h);
  to.setTransform(scale, 0, 0, scale, shift, 0);
  to.font = face.font;
  if (!spaced && "letterSpacing" in to) to.letterSpacing = `${face.spacing}px`;
  to.textBaseline = "alphabetic";
  const tone = Math.round(255 * ink);
  to.fillStyle = `rgb(${tone} ${tone} ${tone})`;
  const base = Math.round((room + over) * scale) / scale;
  if (!spaced) to.fillText(text, room, base);
  // (Where the browser can't space a canvas's letters, each goes where the whole line would put it.)
  else { let before = ""; for (const letter of text) { before += letter; to.fillText(letter, room + to.measureText(before).width - to.measureText(letter).width + spaced * ([...before].length - 1), base); } }
  const data = to.getImageData(0, 0, w, h).data, cover = new Uint8Array(w * h);
  for (let i = 0; i < cover.length; i += 1) cover[i] = data[4 * i + 3];
  return { wide, over, under, room, scale, w, h, cover };
}

/** Places in a run's ink, from left to right: where its grains lie, as shares of its box. */
export function sown({ w, h, cover, room, scale, wide, over, under }: Run): Float32Array {
  const sum = new Float32Array(w * h), out = new Float32Array(2 * GRAINS);
  let all = 0, seed = 977, i = 0;
  // (Column by column, so that they are in order as they are drawn.)
  for (let x = 0, n = 0; x < w; x += 1) for (let y = 0; y < h; y += 1, n += 1) { all += cover[y * w + x]; sum[n] = all; }
  const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; };
  for (let n = 0; n < GRAINS; n += 1) {
    const want = ((n + random()) / GRAINS) * all;
    while (i < sum.length - 1 && sum[i] < want) i += 1;
    out[2 * n] = ((Math.floor(i / h) + random()) / scale - room) / Math.max(1, wide);
    out[2 * n + 1] = (((i % h) + random()) / scale - room) / Math.max(1, over + under);
  }
  return out;
}
