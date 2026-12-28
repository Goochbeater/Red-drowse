// The light of a picture falls on what stands about it. Every body that says so (`data-catch`: a button, a bubble, a bar)
// is lit along its rim from the side the light comes from, in its color and as strong as it is there. A picture tells
// where it has light by a small copy of itself, read back from the graphics card a few times a second (engine, `ask`),
// and what of it reaches each of a few places along a body's rim is added up here. The style sheet lays that on the body
// (drowse.css, `data-shed`).
import { reducedMotion } from "@stdlogits/logprob";
import { night } from "../night";

/** A small copy of a picture's light: red, green, blue and how dense it is on paper, cell by cell and row by row, the upper left one first. */
export interface Glow { cell: number; cols: number; rows: number; light: Float32Array }
export interface Box { x: number; y: number; w: number; h: number; /** How round its corners are. */ round: number }
/** Where on a rim the light is told: from its body's middle, which way it looks there, and at what part of a turn from the top. */
export interface Place { x: number; y: number; nx: number; ny: number; turn: number }
/** A body as it stood when a picture was asked for its light. */
export interface Stood extends Box { el: HTMLElement }

const FLAT = Math.SQRT1_2;
/** Around a body, clockwise from the top: its corners, and along each side the more places the longer it is. */
export function around({ w, h, round }: Pick<Box, "w" | "h" | "round">): Place[] {
  const a = w / 2, b = h / 2, r = Math.min(round, a, b), all: Place[] = [], put = (x: number, y: number, nx: number, ny: number) => { all.push({ x, y, nx, ny, turn: (Math.atan2(x, -y) / (2 * Math.PI) + 1) % 1 }); };
  const along = (half: number, tell: (at: number) => void) => { const n = half < 14 ? 1 : 2 + Math.min(3, Math.floor(half / 46)); for (let i = 0; i < n; i += 1) tell(n === 1 ? 0 : half * ((2 * i) / (n - 1) - 1)); };
  along(a - r, (x) => { put(x, -b, 0, -1); put(x, b, 0, 1); });
  along(b - r, (y) => { put(-a, y, -1, 0); put(a, y, 1, 0); });
  if (r > 3) for (const sx of [-1, 1]) for (const sy of [-1, 1]) put(sx * (a - r + r * FLAT), sy * (b - r + r * FLAT), sx * FLAT, sy * FLAT);
  return all.sort((one, other) => one.turn - other.turn);
}

/** The cells of a picture that have light in them, in the window's px: where, and how much of each color. */
export function lit({ cell, cols, rows, light }: Glow, left: number, top: number): Float32Array {
  let n = 0;
  const all = new Float32Array(6 * cols * rows);
  for (let j = 0, i = 0; j < rows; j += 1) for (let c = 0; c < cols; c += 1, i += 4) {
    if (light[i] + light[i + 1] + light[i + 2] + light[i + 3] < 0.012) continue;
    all[n] = left + (c + 0.5) * cell; all[n + 1] = top + (j + 0.5) * cell;
    all[n + 2] = light[i]; all[n + 3] = light[i + 1]; all[n + 4] = light[i + 2]; all[n + 5] = light[i + 3];
    n += 6;
  }
  return all.subarray(0, n);
}

/** Within how many px light doesn't get any stronger, and how much of it reaches a place it only grazes. */
const NEAR = 24, GRAZE = 0.16;
/** How much light reaches each place of a rim: what faces it, the less the farther away it is. What lies behind the body lights nothing of it. */
export function reach(cells: Float32Array, cell: number, box: Box, rim: readonly Place[]): Float32Array {
  const out = new Float32Array(4 * rim.length), mx = box.x + box.w / 2, my = box.y + box.h / 2, a = box.w / 2, b = box.h / 2, whole = (cell * cell) / (2 * Math.PI);
  for (let i = 0; i < cells.length; i += 6) {
    const x = cells[i] - mx, y = cells[i + 1] - my, off = Math.max(Math.abs(x) - a, Math.abs(y) - b) / cell + 0.5;
    if (off <= 0) continue;
    const some = whole * Math.min(1, off);
    for (let k = 0; k < rim.length; k += 1) {
      const p = rim[k], dx = x - p.x, dy = y - p.y, dd = dx * dx + dy * dy, face = ((dx * p.nx + dy * p.ny) / Math.sqrt(dd + 1) + GRAZE) / (1 + GRAZE);
      if (face <= 0) continue;
      const much = (some * face) / (dd + NEAR * NEAR);
      out[4 * k] += much * cells[i + 2]; out[4 * k + 1] += much * cells[i + 3]; out[4 * k + 2] += much * cells[i + 4]; out[4 * k + 3] += much * cells[i + 5];
    }
  }
  return out;
}

/** How much of the light that reaches a rim is seen on it. */
const MUCH = 12;
const seen = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
/** What reaches a rim, as the style sheet has it: a color all the way around. Nothing where there is none to speak of. */
export function told(light: ArrayLike<number>, rim: readonly Place[], dark: boolean): string {
  let most = 0;
  const stops = rim.map(({ turn }, k) => {
    let [r, g, b] = [light[4 * k], light[4 * k + 1], light[4 * k + 2]], a: number;
    if (dark) { [r, g, b] = [r, g, b].map((v) => seen(1 - Math.exp(-v * MUCH))); a = Math.max(r, g, b); }
    else a = 1 - Math.exp(-light[4 * k + 3] * MUCH);
    const own = Math.max(dark ? a : light[4 * k + 3], 1e-5), full = [r, g, b].map((v) => Math.min(255, 5 * Math.round((v / own) * 51)));
    most = Math.max(most, a);
    return { turn, color: `rgb(${full.join(" ")}/${a.toFixed(2)})` };
  });
  if (most < 0.02) return "";
  const at = ({ turn, color }: { turn: number; color: string }, on = 0) => `${color} ${(360 * (turn + on)).toFixed(1)}deg`;
  return `conic-gradient(${[at(stops.at(-1)!, -1), ...stops.map((one) => at(one)), at(stops[0], 1)].join(",")})`;
}

interface Caught { box: Box; rim: readonly Place[]; /** What each picture sheds on it. */ from: Map<object, Float32Array>; now: Float32Array; said: string }
const caught = new Map<HTMLElement, Caught>();
let frame = 0, last = 0;

/** What light falls on: every switch, every round button and every quiet one, and what says so (`data-catch`, or `data-catch="of"` for a layer that catches it for what it lies in). What one of them holds, or a pane of glass or a sheet, is covered by it: no light comes there but from a picture that is in it too. */
const BODIES = "[data-catch], .seg, .icon, .dw-quiet", HOLDS = '[data-catch], .pane-field, [role="dialog"]';
/** Every body that this picture may light, and where it stands. */
export function standing(picture: Element): Stood[] {
  const all: Stood[] = [];
  for (const el of document.querySelectorAll<HTMLElement>(BODIES)) {
    const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect();
    if (w < 8 || h < 8 || x > innerWidth || y > innerHeight || x + w < 0 || y + h < 0 || el.closest("[inert]") || el.contains(picture)) continue;
    const over = (el.dataset.catch === "of" ? el.parentElement : el)?.parentElement?.closest(HOLDS);
    if (over && !over.contains(picture)) continue;
    const old = caught.get(el)?.box, near = w / (el.offsetWidth || w);
    all.push({ el, x, y, w, h, round: old && Math.abs(old.w - w) < 1 && Math.abs(old.h - h) < 1 ? old.round : near * (Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) });
  }
  return all;
}

/** What a picture looks like now, of which this is the upper left corner, and where everything stood in it. */
export function shed(by: object, glow: Glow, left: number, top: number, bodies: readonly Stood[]): void {
  const cells = lit(glow, left, top), here = new Set(bodies.map(({ el }) => el));
  // (What it doesn't light any more, because it has gone or something lies over it, has nothing left of it.)
  for (const [el, one] of caught) if (!here.has(el)) one.from.delete(by);
  for (const body of bodies) {
    let one = caught.get(body.el);
    if (!one) caught.set(body.el, (one = { box: body, rim: around(body), from: new Map(), now: new Float32Array(0), said: "" }));
    else if (Math.abs(one.box.w - body.w) > 0.5 || Math.abs(one.box.h - body.h) > 0.5) { const rim = around(body); if (rim.length !== one.rim.length) { one.now = new Float32Array(0); one.from.clear(); } one.rim = rim; }
    one.box = { x: body.x, y: body.y, w: body.w, h: body.h, round: body.round };
    if (one.now.length !== 4 * one.rim.length) one.now = new Float32Array(4 * one.rim.length);
    one.from.set(by, reach(cells, glow.cell, body, one.rim));
  }
  wake();
}
/** A picture has gone, and its light with it. */
export function dim(by: object): void { let had = false; for (const one of caught.values()) had = one.from.delete(by) || had; if (had) wake(); }

function wake(): void { if (!frame) { last = performance.now(); frame = requestAnimationFrame(pulse); } }
function pulse(now: number): void {
  frame = 0;
  // (Thirty times a second is plenty for light that is this soft.)
  if (now - last < 28) { frame = requestAnimationFrame(pulse); return; }
  const part = reducedMotion() ? 1 : 1 - Math.exp(-Math.min(120, now - last) / 120), dark = night();
  last = now;
  let on = false;
  for (const [el, one] of caught) {
    if (!el.isConnected) { caught.delete(el); continue; }
    let off = 0;
    for (let i = 0; i < one.now.length; i += 1) { let to = 0; for (const from of one.from.values()) to += from[i]; const more = to - one.now[i]; one.now[i] += more * part; off = Math.max(off, Math.abs(more)); }
    if (off > 0.002) on = true;
    const said = told(one.now, one.rim, dark);
    if (said === one.said) continue;
    one.said = said;
    if (said) { el.style.setProperty("--shed", said); el.dataset.shed = ""; } else { el.style.removeProperty("--shed"); delete el.dataset.shed; }
  }
  if (on) frame = requestAnimationFrame(pulse);
}
