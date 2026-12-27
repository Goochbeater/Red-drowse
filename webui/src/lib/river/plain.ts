// The same pictures in plain lines: each stream one solid band as wide as what it stands for, a model's layers as upright
// lines, a unit that is looked at as a dot on its own. It is what is drawn for someone who chose plain lines, and wherever
// a page has nothing to draw light with.
import { SAMPLES, type Course, type Mark } from "./engine";
import { css, ramp, type Rgb } from "./colour";

type Band = (i: number) => readonly [x: number, y: number, half: number];
export interface Plain { w: number; h: number; dpr: number; dark: boolean; layers: number; /** The glass: a ring round what is looked at. */ lens?: { x: number; y: number; r: number } | null }

export function plain(canvas: HTMLCanvasElement, courses: readonly Course[], marks: readonly Mark[], { w, h, dpr, dark, layers, lens }: Plain): void {
  const wide = Math.max(1, Math.round(w * dpr)), high = Math.max(1, Math.round(h * dpr));
  if (canvas.width !== wide || canvas.height !== high) { canvas.width = wide; canvas.height = high; }
  const c = canvas.getContext("2d");
  if (!c) return;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.clearRect(0, 0, w, h);
  const ink: Rgb = dark ? [0.93, 0.945, 0.97] : [0.055, 0.067, 0.09], quiet: Rgb = dark ? [0.52, 0.56, 0.64] : [0.4, 0.44, 0.52], faint: Rgb = dark ? [0.43, 0.47, 0.55] : [0.55, 0.58, 0.65];
  /** One band as one shape: its upper edge there, its lower edge back. */
  const band = (at: Band, n: number, color: string) => {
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
  // (What matters less is drawn first, under what matters more.)
  for (const { at, from = 0, to = 1, second, pale = 0, light = 1, braid, units, come } of [...courses].sort((a, b) => (b.pale ?? 0) - (a.pale ?? 0) || (a.light ?? 1) - (b.light ?? 1))) {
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
    const color = css(pale > 0.5 || light < 0.6 ? quiet : ramp((from + to) / 2, dark, second));
    if (!braid) { band((i) => [at[4 * i], at[4 * i + 1], Math.max(1, at[4 * i + 2])], SAMPLES, color); continue; }
    const n = braid.layers.length, x0 = at[0], x1 = at[4 * SAMPLES - 4], y = at[1], x = (i: number) => x0 + ((x1 - x0) * i) / (n - 1);
    band((i) => [x(i), y, 0.75], n, css(faint));
    const own = braid.own ?? 0, strands = [...(braid.layers[0]?.strands.keys() ?? [])].sort((a, b) => Number(a === own) - Number(b === own));
    for (const s of strands) band((i) => { const one = braid.layers[i].strands[s]; return [x(i), y + one.off, one.half < 0.4 ? 0 : Math.max(1, one.half)]; }, n, css(s === own ? ramp(0.5, dark, second) : quiet));
  }
  for (const { x, y, size, kind, depth, second, light = 1, stem } of marks) {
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
    c.fill();
  }
  if (lens) { c.strokeStyle = css(ink); c.lineWidth = 2; c.beginPath(); c.arc(lens.x, lens.y, lens.r, 0, 7); c.stroke(); }
}
