// The light of a picture falls on what stands about it. Every body that says so (`data-catch`: a button, a bubble, a bar)
// is lit along its rim from the side the light comes from, in its color and as strong as it is there. A picture tells
// where it has light by a small copy of itself, read back from the graphics card a few times a second (engine, `ask`),
// and what of it reaches each of a few places along a body's rim is added up here: anew with each picture of the page that
// is scrolled, since a bar that stays where it is passes over the light. The style sheet lays that on the body (drowse.css,
// `data-shed`).
import { reducedMotion } from "@stdlogits/logprob";
import { night, onNight } from "../night";
import { due, onPassing, passing } from "./moves";

/** A small copy of a picture's light: red, green, blue and how dense it is on paper, cell by cell and row by row, the upper left one first. */
export interface Glow { cell: number; cols: number; rows: number; light: Float32Array }
export interface Box { x: number; y: number; w: number; h: number; /** How round its corners are. */ round: number }
/** Where on a rim the light is told: from its body's middle, which way it looks there, and at what part of a turn from the top. */
export interface Place { x: number; y: number; nx: number; ny: number; turn: number }
/** What a picture has about it to light. */
export interface Stood { /** How many bodies are near enough. */ length: number; picture: Element; at: DOMRect }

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
/** How far light goes, in px: it is nothing from there on. */
export const FAR = 440;
/** How much light reaches each place of a rim: what faces it, the less the farther away it is. What lies behind the body lights nothing of it. */
export function reach(cells: Float32Array, cell: number, box: Box, rim: readonly Place[]): Float32Array {
  const out = new Float32Array(4 * rim.length), mx = box.x + box.w / 2, my = box.y + box.h / 2, a = box.w / 2, b = box.h / 2, whole = (cell * cell) / (2 * Math.PI);
  for (let i = 0; i < cells.length; i += 6) {
    const x = cells[i] - mx, y = cells[i + 1] - my;
    if (Math.abs(y) > b + FAR || Math.abs(x) > a + FAR) continue;
    const off = Math.max(Math.abs(x) - a, Math.abs(y) - b) / cell + 0.5;
    if (off <= 0) continue;
    const some = whole * Math.min(1, off);
    for (let k = 0; k < rim.length; k += 1) {
      const p = rim[k], dx = x - p.x, dy = y - p.y, dd = dx * dx + dy * dy, face = ((dx * p.nx + dy * p.ny) / Math.sqrt(dd + 1) + GRAZE) / (1 + GRAZE);
      if (face <= 0 || dd >= FAR * FAR) continue;
      const much = (some * face * (1 - (dd / (FAR * FAR)) ** 2) ** 2) / (dd + NEAR * NEAR);
      out[4 * k] += much * cells[i + 2]; out[4 * k + 1] += much * cells[i + 3]; out[4 * k + 2] += much * cells[i + 4]; out[4 * k + 3] += much * cells[i + 5];
    }
  }
  return out;
}

/** How much of the light that reaches a rim is seen on it. */
const MUCH = 12;
const seen = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
/** What reaches a rim, as it is seen there: place by place red, green and blue, each as strong as it shows, and how much that covers. */
export function shown(light: ArrayLike<number>, dark: boolean): Float32Array {
  const out = new Float32Array(light.length);
  for (let i = 0; i < out.length; i += 4) {
    if (dark) { for (let c = 0; c < 3; c += 1) out[i + c] = seen(1 - Math.exp(-light[i + c] * MUCH)); out[i + 3] = Math.max(out[i], out[i + 1], out[i + 2]); }
    else { const a = (out[i + 3] = 1 - Math.exp(-light[i + 3] * MUCH)); for (let c = 0; c < 3; c += 1) out[i + c] = (a * light[i + c]) / Math.max(light[i + 3], 1e-5); }
  }
  return out;
}
/** The same for the style sheet: a color all the way around. Nothing where there is none to speak of. */
export function told(on: ArrayLike<number>, rim: readonly Place[]): string {
  let most = 0;
  const stops = rim.map(({ turn }, k) => {
    const a = on[4 * k + 3], own = Math.max(a, 1e-5), full = [0, 1, 2].map((c) => Math.min(255, 5 * Math.round((on[4 * k + c] / own) * 51)));
    most = Math.max(most, a);
    return { turn, color: `rgb(${full.join(" ")}/${a.toFixed(2)})` };
  });
  if (most < 0.02) return "";
  const at = ({ turn, color }: { turn: number; color: string }, more = 0) => `${color} ${(360 * (turn + more)).toFixed(1)}deg`;
  return `conic-gradient(${[at(stops.at(-1)!, -1), ...stops.map((one) => at(one)), at(stops[0], 1)].join(",")})`;
}

/** What light falls on: every switch, every round button and every quiet one, and what says so (`data-catch`, or `data-catch="of"` for a layer that catches it for what it lies in). What one of them holds, or a pane of glass or a sheet, is covered by it: no light comes there but from a picture that is in it too. */
const BODIES = "[data-catch], .seg, .icon, .dw-quiet", HOLDS = '[data-catch], .pane-field, [role="dialog"]';
interface Body { box: Box; rim: readonly Place[]; /** What it lies in, that covers it. */ over: Element | null; /** Nobody can use it, or it isn't on the page any more: no light falls on it. */ gone: boolean;
  /** What each picture sheds on it, and which of its copies that was reckoned from, and from where. */ from: Map<object, { nth: number; x: number; y: number; light: Float32Array }>;
  /** What is to be seen on its rim, and what is. */ to: Float32Array; now: Float32Array; /** What is to be seen has to be reckoned anew. */ stale: boolean; on: boolean; said: string }
interface Picture { el: Element; box: DOMRect; cells: Float32Array; cell: number; nth: number }
const bodies = new Map<HTMLElement, Body>(), pictures = new Map<object, Picture>(), NONE = new Float32Array(0);
let listed = -1e9, placed = -1e9, copies = 0;

/** Every body there is, and where each stands, as far as that may have changed. */
function look(now: number): void {
  if (due(now, placed)) {
    placed = now;
    if (now - listed > 120) {
      listed = now;
      for (const body of bodies.values()) body.gone = true;
      for (const el of document.querySelectorAll<HTMLElement>(BODIES)) {
        let body = bodies.get(el);
        if (!body) bodies.set(el, (body = { box: { x: 0, y: 0, w: 0, h: 0, round: 0 }, rim: [], over: null, gone: false, from: new Map(), to: NONE, now: NONE, stale: true, on: false, said: "" }));
        body.gone = el.closest("[inert]") !== null;
        body.over = (el.dataset.catch === "of" ? el.parentElement : el)?.parentElement?.closest(HOLDS) ?? null;
      }
    }
    for (const [el, body] of bodies) {
      if (body.gone) continue;
      const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect(), old = body.box;
      if (Math.abs(old.w - w) < 0.5 && Math.abs(old.h - h) < 0.5) { old.x = x; old.y = y; continue; }
      body.box = { x, y, w, h, round: (w / (el.offsetWidth || w || 1)) * (Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) };
      body.rim = around(body.box);
      body.from.clear();
      body.stale = true;
      if (body.now.length !== 4 * body.rim.length) { body.now = new Float32Array(4 * body.rim.length); body.to = new Float32Array(4 * body.rim.length); }
    }
    for (const [by, one] of pictures) if (one.el.isConnected) one.box = one.el.getBoundingClientRect(); else pictures.delete(by);
  }
}
/** Whether light can come from there to here at all. */
const near = ({ gone, box: { x, y, w, h }, over }: Body, el: HTMLElement, picture: Element, at: DOMRect): boolean =>
  !gone && w >= 8 && h >= 8 && x <= innerWidth && y <= innerHeight && x + w >= 0 && y + h >= 0 && Math.max(at.left - x - w, x - at.right, at.top - y - h, y - at.bottom) < FAR && !el.contains(picture) && (!over || over.contains(picture));

/** What there is that this picture may light. */
export function standing(picture: Element): Stood {
  look(performance.now());
  const at = picture.getBoundingClientRect();
  let length = 0;
  for (const [el, body] of bodies) if (near(body, el, picture, at)) length += 1;
  return { length, picture, at };
}
/** What a picture looks like now. (Where it is by now is looked at with everything else.) */
export function shed(by: object, glow: Glow, { picture, at }: Stood): void {
  pictures.set(by, { el: picture, box: pictures.get(by)?.box ?? at, cells: lit(glow, 0, 0), cell: glow.cell, nth: (copies += 1) });
  wake();
}
/** A picture has gone, and its light with it. */
export function dim(by: object): void { if (pictures.delete(by)) wake(); }

let frame = 0, last = 0, dark = false;
onPassing(() => { if (pictures.size) wake(); });
if (typeof document !== "undefined") onNight(() => { for (const body of bodies.values()) { body.from.clear(); body.stale = true; } wake(); });
function wake(): void { if (frame) return; const now = performance.now(); if (now - last > 120) last = now - 16; frame = requestAnimationFrame(pulse); }
/** How long light takes to come and to go, in ms, and what of it is too little to be told of: at rest a stream flickers a little all the time. */
const SOFT = 80, LITTLE = 0.03;
function pulse(now: number): void {
  frame = 0;
  // (Thirty times a second is plenty for light that is this soft, unless it is passed over.)
  if (now - last < 28 && !passing(now)) { frame = requestAnimationFrame(pulse); return; }
  const part = reducedMotion() ? 1 : 1 - Math.exp(-Math.min(120, Math.max(0, now - last)) / SOFT), said: [HTMLElement, string][] = [];
  last = now;
  dark = night();
  look(now);
  let on = false;
  for (const [el, body] of bodies) {
    for (const by of body.from.keys()) if (!pictures.has(by)) { body.from.delete(by); body.stale = true; }
    for (const [by, one] of pictures) {
      const x = body.box.x - one.box.left, y = body.box.y - one.box.top, had = body.from.get(by);
      if (!near(body, el, one.el, one.box)) { if (had) { body.from.delete(by); body.stale = true; } continue; }
      if (had && had.nth === one.nth && Math.abs(had.x - x) < 0.5 && Math.abs(had.y - y) < 0.5) continue;
      body.from.set(by, { nth: one.nth, x, y, light: reach(one.cells, one.cell, { ...body.box, x, y }, body.rim) });
      body.stale = true;
    }
    if (body.stale) {
      body.stale = false;
      const sum = new Float32Array(body.now.length);
      for (const { light } of body.from.values()) for (let i = 0; i < sum.length; i += 1) sum[i] += light[i];
      body.to = shown(sum, dark);
    }
    let off = 0, most = 0;
    for (let i = 0; i < body.now.length; i += 1) { off = Math.max(off, Math.abs(body.to[i] - body.now[i])); if (i % 4 === 3) most = Math.max(most, body.to[i]); }
    // (Once it has begun it goes all the way, and so does light that goes out: what is left of it would be seen.)
    if (off > (most > 0.02 && !body.on ? LITTLE : 0)) {
      body.on = off * (1 - part) > 0.008;
      for (let i = 0; i < body.now.length; i += 1) body.now[i] = body.on ? body.now[i] + (body.to[i] - body.now[i]) * part : body.to[i];
      if (body.on) on = true;
      const say = told(body.now, body.rim);
      if (say !== body.said) said.push([el, (body.said = say)]);
    }
    if (body.gone && !body.on && !body.said) bodies.delete(el);
  }
  // (All that was asked of the page has been asked by now.)
  for (const [el, say] of said) if (say) { el.style.setProperty("--shed", say); el.dataset.shed = ""; } else { el.style.removeProperty("--shed"); delete el.dataset.shed; }
  if (on) frame = requestAnimationFrame(pulse);
}
