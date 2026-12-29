// The same pictures in plain lines: each stream one solid band as wide as what it stands for, a model's layers as upright
// lines, a unit that is looked at as a dot on its own. It is what is drawn for someone who chose plain lines, and wherever
// a page has nothing to draw light with.
import { SAMPLES, type Course, type Field, type Mark } from "./engine";
import { css, ramp, type Rgb } from "./colour";
import { lerp, smooth } from "./courses";

type Band = (i: number) => readonly [x: number, y: number, half: number];
export interface Plain { w: number; h: number; dpr: number; dark: boolean; layers: number; /** The glass: a ring round what is looked at. */ lens?: { x: number; y: number; r: number } | null; /** What runs out of the picture goes out: from so far in to its left side, and from here to there at the right. */ ends?: readonly [left: number, from: number, to: number]; /** Where it begins to go out at the top, and where it is gone. */ roof?: readonly [number, number] }

/** Every unit of a field is a dot in its cell, or a block of it where a cell is too small for one: the harder it fired the more it stands out. (Drawn once, and kept: it can be a few hundred thousand.) */
let kept: { field: Field; key: string; canvas: HTMLCanvasElement } | null = null;
function cells(field: Field, { w, h, dpr, dark, layers }: Pick<Plain, "w" | "h" | "dpr" | "dark" | "layers">): HTMLCanvasElement {
  const key = `${w} ${h} ${dpr} ${dark}`;
  if (kept?.field === field && kept.key === key) return kept.canvas;
  const canvas = kept?.canvas ?? document.createElement("canvas"), W = (canvas.width = Math.max(1, Math.round(w * dpr))), H = (canvas.height = Math.max(1, Math.round(h * dpr))), c = canvas.getContext("2d")!, deep = Math.max(1, layers - 1), ground: Rgb = dark ? [0.05, 0.055, 0.075] : [1, 1, 1];
  const small = field.step < 6, image = small ? c.createImageData(W, H) : null, px = image && new Uint32Array(image.data.buffer);
  for (const { layer, n, x, y, cols, cw, ch, gold, act } of field.cells) {
    const own = ramp(layer / deep, dark, gold), shades = Array.from({ length: 11 }, (_, i) => [0, 1, 2].map((k) => lerp(ground[k], own[k], act ? 0.2 + 0.8 * (i / 10) ** 1.4 : 0.42)) as unknown as Rgb);
    const words = shades.map(([r, g, b]) => (255 << 24) | (Math.round(b * 255) << 16) | (Math.round(g * 255) << 8) | Math.round(r * 255)), names = shades.map((shade) => css(shade));
    for (let i = 0; i < n; i += 1) {
      const shade = act ? Math.round(act[i] * 10) : 0, left = x + (i % cols) * cw, top = y + Math.floor(i / cols) * ch;
      if (px) {
        const x0 = Math.max(0, Math.round(left * dpr)), x1 = Math.min(W, Math.max(x0 + 1, Math.round((left + cw * 0.86) * dpr))), y1 = Math.min(H, Math.max(Math.round(top * dpr) + 1, Math.round((top + ch * 0.86) * dpr)));
        for (let row = Math.max(0, Math.round(top * dpr)); row < y1; row += 1) px.fill(words[shade], row * W + x0, row * W + x1);
        continue;
      }
      c.fillStyle = names[shade];
      c.beginPath();
      c.arc((left + cw / 2) * dpr, (top + ch / 2) * dpr, Math.min(cw, ch) * (act ? 0.24 + 0.012 * shade : 0.26) * dpr, 0, 7);
      c.fill();
    }
  }
  if (image) c.putImageData(image, 0, 0);
  kept = { field, key, canvas };
  return canvas;
}

export function plain(canvas: HTMLCanvasElement, courses: readonly Course[], marks: readonly Mark[], { w, h, dpr, dark, layers, lens, ends, roof }: Plain): void {
  const wide = Math.max(1, Math.round(w * dpr)), high = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high; }
  const c = canvas.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const ink: Rgb = dark ? [0.93, 0.945, 0.97] : [0.055, 0.067, 0.09], quiet: Rgb = dark ? [0.52, 0.56, 0.64] : [0.4, 0.44, 0.52], faint: Rgb = dark ? [0.43, 0.47, 0.55] : [0.55, 0.58, 0.65];
  /** One band as one shape: its upper edge there, its lower edge back. */
  const band = (at: Band, n: number, color: string | CanvasGradient) => {
    const over: [number, number][] = [], under: [number, number][] = [];
    for (let i = 0; i < n; i += 1) {
      const [x, y, half] = at(i), [ax, ay] = at(Math.max(0, i - 1)), [bx, by] = at(Math.min(n - 1, i + 1)), far = Math.hypot(bx - ax, by - ay) || 1, nx = -(by - ay) / far, ny = (bx - ax) / far;
      over.push([x + nx * half, y + ny * half]);
      under.push([x - nx * half, y - ny * half]);
    }
    c.fillStyle = color;
    c.beginPath();
    // (Through the middles between its points, each a bend: a curve has no corners however long it is.)
    const edge = (line: [number, number][]) => { for (let i = 1; i < line.length - 1; i += 1) c.quadraticCurveTo(line[i][0], line[i][1], (line[i][0] + line[i + 1][0]) / 2, (line[i][1] + line[i + 1][1]) / 2); c.lineTo(...line[line.length - 1]); };
    c.moveTo(...over[0]); edge(over);
    under.reverse(); c.lineTo(...under[0]); edge(under);
    c.closePath();
    c.fill();
  };
  /** Gold as far as it has come along a line, deep at its beginning and pale at its end; and where only one end is gold, over a pale middle to the line's own color. */
  const leaf = (at: Float32Array, own: Rgb, { from, to, come = 1, deep = 0.5 }: NonNullable<Course["gold"]>): CanvasGradient => {
    const end = 4 * (SAMPLES - 1), way = c.createLinearGradient(at[0], at[1], at[end], at[end + 1]), whole = (much: number) => (much >= 0.5 && much <= 1 ? 1 : much);
    for (let k = 0; k <= 12; k += 1) {
      const s = k / 12, much = s <= come ? Math.max(0, Math.min(1, lerp(whole(from), whole(to), smooth((s - 0.12) / 0.84)))) : 0, pale = 1.6 * much * (1 - much), gold = ramp(lerp(Math.max(0, deep - 0.42), Math.min(1, deep + 0.42), s), dark, true);
      way.addColorStop(s, css([0, 1, 2].map((i) => lerp(lerp(own[i], gold[i], much), quiet[i], pale)) as unknown as Rgb));
    }
    return way;
  };
  // (What matters less is drawn first, under what matters more.)
  for (const { at, from = 0, to = 1, second, pale = 0, light = 1, braid, units, come, gold, field } of [...courses].sort((a, b) => (b.pale ?? 0) - (a.pale ?? 0) || (a.light ?? 1) - (b.light ?? 1))) {
    if (field) { c.drawImage(cells(field, { w, h, dpr, dark, layers }), 0, 0, w, h); continue; }
    if (units) {
      // (A layer that is here has its depth's color, one still to come is thin and gray. With units picked out, all step back.)
      const told = come !== undefined && !marks.length && !lens;
      for (let layer = 0; layer < layers; layer += 1) {
        const f = ((layer + 0.5) / layers) * (SAMPLES - 1), i = Math.min(SAMPLES - 2, Math.floor(f)), u = f - i, value = (k: number) => at[4 * i + k] + (at[4 * i + 4 + k] - at[4 * i + k]) * u;
        const here = told && (layer + 0.5) / layers <= come, wide = here ? 3 : 2;
        c.fillStyle = here ? css(ramp(layer / Math.max(1, layers - 1), dark)) : css(faint, told ? 0.8 : 1);
        c.fillRect(Math.round((value(0) - wide / 2) * dpr) / dpr, value(1) - value(2), wide, 2 * value(2));
      }
      continue;
    }
    const plainly = pale > 0.5 || light < 0.6 ? quiet : ramp((from + to) / 2, dark, second), color = gold ? leaf(at, plainly, gold) : css(plainly);
    if (!braid) { band((i) => [at[4 * i], at[4 * i + 1], Math.max(1, at[4 * i + 2])], SAMPLES, color); continue; }
    const n = braid.layers.length, x0 = at[0], x1 = at[4 * SAMPLES - 4], y = at[1], x = (i: number) => x0 + ((x1 - x0) * i) / (n - 1);
    band((i) => [x(i), y, 0.75], n, css(faint));
    const own = braid.own ?? 0, strands = [...(braid.layers[0]?.strands.keys() ?? [])].sort((a, b) => Number(a === own) - Number(b === own));
    for (const s of strands) band((i) => { const one = braid.layers[i].strands[s]; return [x(i), y + one.off, one.half < 0.4 ? 0 : Math.max(1, one.half)]; }, n, css(s === own ? ramp(0.5, dark, second) : quiet));
  }
  for (const { x, y, size, kind, depth, second, light = 1, stem, rides } of marks) {
    if (light < 0.05) continue;
    const color = css(light < 1 ? quiet : ramp(depth, dark, second));
    c.fillStyle = c.strokeStyle = color;
    c.lineWidth = 2;
    if (stem && stem[2] > 0.05) { c.beginPath(); c.moveTo(stem[0], stem[1]); c.lineTo(x, y); c.stroke(); }
    c.beginPath();
    if (kind === 0) c.arc(x, y, size, 0, 7);
    else if (kind === 3) c.roundRect(x - size * 1.5, y - size * 0.56, size * 3, size * 1.12, size * 0.5);
    else if (kind === 1) c.roundRect(x - size, y - size, size * 2, size * 2, size * 0.4);
    else if (kind > 3) { const up = kind === 5 ? -1 : 1; c.moveTo(x - size * 1.6, y - up * size * 0.8); c.lineTo(x + size * 1.6, y - up * size * 0.8); c.lineTo(x, y + up * size * 0.8); }
    else { c.moveTo(x, y - size * 1.3); c.lineTo(x + size * 1.3, y); c.lineTo(x, y + size * 1.3); c.lineTo(x - size * 1.3, y); }
    // (What stands on a line of its own color is cut out of it.)
    if (rides) { c.globalCompositeOperation = "destination-out"; c.lineJoin = "round"; c.closePath(); c.stroke(); }
    c.fill();
    c.globalCompositeOperation = "source-over";
  }
  if (ends) {
    c.globalCompositeOperation = "destination-out";
    if (ends[2] < w) { c.fillStyle = "#000"; c.fillRect(ends[2], 0, w - ends[2], h); }
    for (const [from, to] of [[ends[0], 0], [ends[1], ends[2]]]) if (from !== to) { const out = c.createLinearGradient(from, 0, to, 0); out.addColorStop(0, "#0000"); out.addColorStop(1, "#000"); c.fillStyle = out; c.fillRect(Math.min(from, to), 0, Math.abs(to - from), h); }
    c.globalCompositeOperation = "source-over";
  }
  if (roof) {
    const out = c.createLinearGradient(0, roof[0], 0, roof[1]);
    out.addColorStop(0, "#0000"); out.addColorStop(1, "#000");
    c.globalCompositeOperation = "destination-out";
    c.fillStyle = out;
    c.fillRect(0, 0, w, roof[0]);
    c.globalCompositeOperation = "source-over";
  }
  if (lens) { c.strokeStyle = css(ink); c.lineWidth = 2; c.beginPath(); c.arc(lens.x, lens.y, lens.r, 0, 7); c.stroke(); }
}
