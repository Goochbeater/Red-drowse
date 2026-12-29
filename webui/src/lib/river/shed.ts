// The light of a picture falls on what stands about it. Every body that says so (`data-catch`: a button, a bubble, a bar)
// is lit along its rim from the side the light comes from, in its color and as strong as it is there. A picture tells
// where it has light by a small copy of itself, read back from the graphics card a few times a second (engine, `ask`),
// and what of it reaches each of a few places along a body's rim is added up here: anew with each picture of the page that
// is scrolled, since a bar that stays where it is passes over the light. It is one law from beside a picture to the other
// side of the window: how much light there is and of what color, how far away, and at what angle it meets the rim. The style
// sheet lays it on the body (drowse.css, `data-shed`).
import { reducedMotion } from "@stdlogits/logprob";
import { look as looks } from "../look.svelte";
import { night, onNight } from "../night";
import { due, film, onPassing, onSign, passing, sizing, unsettled } from "./moves";

/** A small copy of a picture's light: red, green, blue and how dense it is on paper, cell by cell and row by row, the upper left one first. */
export interface Glow { cell: number; cols: number; rows: number; light: Float32Array }
export interface Box { x: number; y: number; w: number; h: number; /** How round its corners are. */ round: number }
/** Where on a rim the light is told: from its body's middle, which way it looks there, and at what part of a turn from the top. */
export interface Place { x: number; y: number; nx: number; ny: number; turn: number }
/** What a picture has about it to light. */
export interface Stood { /** How many bodies there are in the window. */ length: number; picture: Element; at: DOMRect }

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

/** A place that shines, for a picture that isn't drawn with light itself: where its middle is, how large it is (px, squared), its color as it is on the screen, and how much of that there is. */
export function bright(places: readonly { x: number; y: number; size: number; color: readonly [number, number, number]; much: number }[], cell: number, dark: boolean): Float32Array {
  const all = new Float32Array(6 * places.length);
  places.forEach(({ x, y, size, color, much }, i) => { const own = (much * size) / (cell * cell); all.set(dark ? [x, y, ...color.map((v) => v ** 2.2 * own), 0] : [x, y, ...color.map((v) => v * own), own], 6 * i); });
  return all;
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

/** What shines in a picture and can be seen, in groups: for each its middle (where most of its light is), how much of each color and of all, and which of the cells are its own. */
export interface Lights { cells: Float32Array; groups: Float32Array; cell: number }
const GROUP = 8, SPAN = 128;
/** How far beyond the window's edge light still counts, in px, the less the farther: a picture that comes in lights the edge of a thing that stands there before it is all there. */
const OUT = 160;
/** The cells of a picture that stands `at`, in the window's px, without what has been scrolled out of it and what lies under something. */
export function gather(cells: Float32Array, cell: number, at: { x: number; y: number; wide?: number; high?: number }, window_: { w: number; h: number }, covers: readonly Pick<Box, "x" | "y" | "w" | "h">[] = []): Lights {
  // (`wide`, `high`: how much larger the picture is than when it was read, as while a window is resized.)
  const by = new Map<number, number[]>(), wide = at.wide ?? 1, high = at.high ?? 1;
  let n = 0;
  for (let i = 0; i < cells.length; i += 6) {
    const x = cells[i] * wide + at.x, y = cells[i + 1] * high + at.y;
    if (Math.max(-x, x - window_.w, -y, y - window_.h) >= OUT || covers.some((one) => x > one.x && y > one.y && x < one.x + one.w && y < one.y + one.h)) continue;
    const key = Math.floor(cells[i] / SPAN) * 512 + Math.floor(cells[i + 1] / SPAN), own = by.get(key);
    if (own) own.push(i); else by.set(key, [i]);
    n += 6;
  }
  const all = new Float32Array(n), groups = new Float32Array(GROUP * by.size);
  let to = 0, g = 0;
  for (const own of by.values()) {
    let sum = 0;
    groups[g + 6] = to;
    for (const i of own) {
      const x = cells[i] * wide + at.x, y = cells[i + 1] * high + at.y, here = Math.min(1, 1 - Math.max(-x, x - window_.w, -y, y - window_.h) / OUT);
      all[to] = x; all[to + 1] = y;
      for (let c = 2; c < 6; c += 1) { all[to + c] = cells[i + c] * here; groups[g + c] += all[to + c]; }
      const much = Math.max(all[to + 2], all[to + 3], all[to + 4], all[to + 5]);
      groups[g] += much * x; groups[g + 1] += much * y; sum += much; to += 6;
    }
    groups[g] /= Math.max(sum, 1e-9); groups[g + 1] /= Math.max(sum, 1e-9); groups[g + 7] = to;
    g += GROUP;
  }
  return { cells: all, groups, cell: cell * Math.sqrt(wide * high) };
}

/** Within how many px light doesn't get any stronger, and how it falls off from there: nearly as from a point. */
const NEAR = 24, FALLS = 1.85, PIVOT = 90 ** (FALLS - 2);
/** How much arrives of a light so far away (squared). */
const arrives = (dd: number): number => PIVOT / (dd + NEAR * NEAR) ** (FALLS / 2);
/** How much light reaches each place of a rim: what faces it, the less the farther away it is and the more it only grazes it. What lies behind the body lights nothing of it. */
export function reach({ cells, groups, cell }: Lights, box: Box, rim: readonly Place[]): Float32Array {
  const out = new Float32Array(4 * rim.length), mx = box.x + box.w / 2, my = box.y + box.h / 2, a = box.w / 2, b = box.h / 2, whole = (cell * cell) / (2 * Math.PI);
  const from = (x: number, y: number, some: number, all: Float32Array, i: number) => {
    for (let k = 0; k < rim.length; k += 1) {
      const p = rim[k], dx = x - p.x, dy = y - p.y, face = dx * p.nx + dy * p.ny;
      if (face <= 0) continue;
      const dd = dx * dx + dy * dy, much = (some * face * face * arrives(dd)) / (dd + 1);
      for (let c = 0; c < 4; c += 1) out[4 * k + c] += much * all[i + 2 + c];
    }
  };
  for (let g = 0; g < groups.length; g += GROUP) {
    const x = groups[g] - mx, y = groups[g + 1] - my;
    // (From some way off all of a group is as good as in its middle.)
    if (Math.max(Math.abs(x) - a, Math.abs(y) - b) > 1.4 * SPAN) { from(x, y, whole, groups, g); continue; }
    for (let i = groups[g + 6]; i < groups[g + 7]; i += 6) {
      const cx = cells[i] - mx, cy = cells[i + 1] - my, off = Math.max(Math.abs(cx) - a, Math.abs(cy) - b) / cell + 0.5;
      if (off > 0) from(cx, cy, whole * Math.min(1, off), cells, i);
    }
  }
  return out;
}
/** From which side most of the light comes that reaches something, and how much of each color: for all that lies in a sheet or a panel, which is lit from the side its holder is. */
export interface Lamp { x: number; y: number; light: readonly number[] }
export function lamp({ groups, cell }: Lights, box: Box): Lamp | null {
  const mx = box.x + box.w / 2, my = box.y + box.h / 2, light = [0, 0, 0, 0];
  let x = 0, y = 0, sum = 0;
  for (let g = 0; g < groups.length; g += GROUP) {
    const dx = groups[g] - mx, dy = groups[g + 1] - my, ox = Math.max(0, Math.abs(dx) - box.w / 2), oy = Math.max(0, Math.abs(dy) - box.h / 2);
    if (!ox && !oy) continue;
    const much = ((cell * cell) / (2 * Math.PI)) * arrives(ox * ox + oy * oy), k = (much * Math.max(groups[g + 2], groups[g + 3], groups[g + 4], groups[g + 5])) / Math.hypot(dx, dy);
    x += k * dx; y += k * dy; sum += k * Math.hypot(dx, dy);
    for (let c = 0; c < 4; c += 1) light[c] += much * groups[g + 2 + c];
  }
  const long = Math.hypot(x, y);
  // (What comes from all around comes from no side.)
  return long > 0 ? { x: x / long, y: y / long, light: light.map((v) => (v * long) / sum) } : null;
}
/** Light has a side it comes from: what reaches a rim from all around alike is left out, or it would be an outline. */
export function sided(on: Float32Array): Float32Array {
  let least = Infinity;
  for (let i = 0; i < on.length; i += 4) least = Math.min(least, Math.max(on[i], on[i + 1], on[i + 2], on[i + 3]));
  if (least > 0 && least < Infinity) for (let i = 0; i < on.length; i += 4) { const part = 1 - least / Math.max(on[i], on[i + 1], on[i + 2], on[i + 3]); for (let c = 0; c < 4; c += 1) on[i + c] *= part; }
  return on;
}
/** Warm light and cool light on one rim: together as strong as both, and at each place in the color of the stronger, more than half and half would be. Gold and cyan added up would be gray, or green. */
export function blend(warm: Float32Array, cool: Float32Array): Float32Array {
  const out = new Float32Array(warm.length);
  for (let i = 0; i < out.length; i += 4) {
    const w = Math.max(warm[i], warm[i + 1], warm[i + 2], warm[i + 3]), c = Math.max(cool[i], cool[i + 1], cool[i + 2], cool[i + 3]);
    if (!w || !c) { for (let k = i; k < i + 4; k += 1) out[k] = warm[k] + cool[k]; continue; }
    const part = w ** 4 / (w ** 4 + c ** 4), a = ((w + c) * part) / w, b = ((w + c) * (1 - part)) / c;
    for (let k = i; k < i + 4; k += 1) out[k] = a * warm[k] + b * cool[k];
  }
  return out;
}
/** The warm places of a picture, and the cool ones. */
export function apart(cells: Float32Array): readonly [Float32Array, Float32Array] {
  const warm: number[] = [], cool: number[] = [];
  for (let i = 0; i < cells.length; i += 6) (cells[i + 2] > cells[i + 4] ? warm : cool).push(...cells.subarray(i, i + 6));
  return [Float32Array.from(warm), Float32Array.from(cool)];
}
/** What a lamp sheds on a rim that lies in what it shines on. */
export function lean(out: Float32Array, { x, y, light }: Lamp, rim: readonly Place[], part: number): void {
  for (let k = 0; k < rim.length; k += 1) { const face = x * rim[k].nx + y * rim[k].ny; if (face > 0) for (let c = 0; c < 4; c += 1) out[4 * k + c] += part * face * face * light[c]; }
}

/** How much of the light that reaches a rim is seen on it; and by day an eye tells a little color as well as it tells a little light in the dark. */
const MUCH = 12, DAY = 0.5, FULL = 0.55, PALE = 0.3;
const seen = (v: number) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
/** What reaches a rim, as it is seen there: place by place red, green and blue, each as strong as it shows, and how much that covers. */
export function shown(light: ArrayLike<number>, dark: boolean): Float32Array {
  const out = new Float32Array(light.length);
  for (let i = 0; i < out.length; i += 4) {
    const r = light[i], g = light[i + 1], b = light[i + 2], top = Math.max(r, g, b), low = Math.min(r, g, b), much = dark ? top : light[i + 3];
    if (much <= 0) continue;
    // (Where two colors meet, as gold and blue do, their middle would be gray: it stays as full as they are, as far as it can.)
    const full = Math.min(2.4, Math.max(1, (FULL * much) / Math.max(top - low, 1e-6))), mid = dark ? top : (top + low) / 2, a = dark ? 0 : (1 - Math.exp(-much * MUCH)) ** DAY;
    // (Strong light turns pale, as on a film, but only so far that its color can still be told: a violet edge is violet however near the light is.)
    const most = Math.max(mid + (top - mid) * full, 1e-9), all = dark ? 1 - Math.exp(-most * MUCH) : 0;
    for (let c = 0; c < 3; c += 1) {
      const own = Math.max(0, mid + (light[i + c] - mid) * full);
      out[i + c] = dark ? seen(PALE * (1 - Math.exp(-own * MUCH)) + (1 - PALE) * all * (own / most)) : a * Math.min(1, own / much);
    }
    out[i + 3] = dark ? Math.max(out[i], out[i + 1], out[i + 2]) : a;
  }
  return out;
}
/** The same for the style sheet: a color all the way around. Nothing where there is none to speak of. */
const say = (on: ArrayLike<number>, k: number): string => { const a = on[4 * k + 3], own = Math.max(a, 1e-5); return `rgb(${[0, 1, 2].map((c) => Math.min(255, 5 * Math.round((on[4 * k + c] / own) * 51))).join(" ")}/${a.toFixed(2)})`; };
const none = (on: ArrayLike<number>): boolean => { for (let i = 3; i < on.length; i += 4) if (on[i] >= 0.02) return false; return true; };
export function told(on: ArrayLike<number>, rim: readonly Place[]): string {
  if (none(on)) return "";
  const at = (k: number, more = 0) => `${say(on, k)} ${(360 * (rim[k].turn + more)).toFixed(1)}deg`;
  return `conic-gradient(${[at(rim.length - 1, -1), ...rim.map((_, k) => at(k)), at(0, 1)].join(",")})`;
}
/** And for what has no layer of its own to lay it on (a field, or something that scrolls): the same light as a shadow turned inside out, along with the `shadow` it has anyway. */
export function flat(on: ArrayLike<number>, rim: readonly Place[], shadow: string): string {
  if (none(on)) return "";
  let x = 0, y = 0, best = 0;
  for (let k = 0; k < rim.length; k += 1) { x += on[4 * k + 3] * rim[k].nx; y += on[4 * k + 3] * rim[k].ny; if (on[4 * k + 3] > on[4 * best + 3]) best = k; }
  const long = Math.max(1e-3, Math.hypot(x, y)), dx = -x / long, dy = -y / long, color = say(on, best), px = (v: number) => `${v.toFixed(1)}px`;
  return [`inset ${px(dx)} ${px(dy)} 0 0 ${color}`, `inset ${px(5 * dx)} ${px(5 * dy)} 10px -5px ${color.replace(/[\d.]+\)$/, (a) => `${(Number.parseFloat(a) * 0.4).toFixed(2)})`)}`, ...(shadow && shadow !== "none" ? [shadow] : [])].join(", ");
}

/** What light falls on: whatever has a ground of its own. What there is everywhere is named here, and all else says so itself (`data-catch`, or `data-catch="of"` for a layer that catches it for what it lies in). */
const ALWAYS = "[data-catch], .seg, .icon, .dw-quiet", BODIES = `${ALWAYS}, .glide-thumb, .dw-button, .dw-model, .dw-user, .dw-empty, .dw-term, .dw-nodeRow[aria-current="true"], .switch > .track`;
/** And what has a ground of its own only at times, or in some places: its style is asked. (A word in a text or a cell of a chart is not a thing that lies on the page.) */
const MAYBE = ':is(button, a, label, pre, details[open], textarea, select, input:not([type="checkbox"], [type="radio"], [type="range"], [type="file"], [type="color"]), [role="dialog"], [role="menu"], [role="listbox"], [role="tooltip"], [role="alert"], [role="status"]):not(.tok, [role="gridcell"], [data-w], [data-shines])';
/** What one of them holds, or a pane of glass or a sheet, is covered by it: no light comes there but from a picture that is in it too, and of the others less, from the side that it has it from itself. */
const HOLDS = '[data-catch], .pane-field, [role="dialog"], [role="menu"]', COVERED = 0.5, OPAQUE = '[role="dialog"], [role="menu"], [role="listbox"]';
interface Body { box: Box; rim: readonly Place[]; /** What it lies in, that covers it, from the inside out. */ over: Element | null; /** Nobody can use it, or it isn't on the page any more: no light falls on it. */ gone: boolean; /** It can be seen. */ seen: boolean;
  /** It takes the light off what lies under it. */ opaque: boolean; /** It is lit by a shadow, along with this one of its own. */ flat: string | null;
  /** What each picture sheds on it, and which of its copies that was reckoned from, and from where. (`light`: once around with the warm light, and once around with the cool.) */ from: Map<object, { nth: number; scene: number; x: number; y: number; light: Float32Array }>;
  /** What its rim shows once every light has come or gone, and what is still missing to that: it is made up for by and by. A light that changes goes into the second, a body or a light that moves only into the first. */ to: Float32Array; rest: Float32Array; rate: Float32Array; /** What is to be seen has to be reckoned anew. */ stale: boolean; said: string; /** What the style sheet was told last. */ shows: Float32Array }
interface Picture { el: Element; box: DOMRect; /** The warm ones, and the cool ones. */ cells: readonly [Float32Array, Float32Array]; /** All of them, as bright as they could be. */ full: Float32Array; cell: number; nth: number; /** Which picture it is, of those that are drawn on one canvas after another. */ scene: number; host: Element | null; /** How large it was when it was read. */ w: number; h: number; /** What can be seen of it, where it stood when that was told, and what it was told from. */ lights: readonly [Lights, Lights]; x: number; y: number; as: string }
const bodies = new Map<HTMLElement, Body>(), pictures = new Map<object, Picture>(), NONE = new Float32Array(0), DARK: Lights = { cells: NONE, groups: NONE, cell: 1 };
let listed = -1e9, placed = -1e9, copies = 0, sight: IntersectionObserver | null = null;

/** Whether something has a ground of its own, as long as it is what it is now. (Under a pointer much gets one that has none.) */
const CLEAR = /^(transparent|rgba\(0, 0, 0, 0\))$|\/ 0\)$/, grounds = new WeakMap<HTMLElement, { as: string; has: boolean; color: string; sure: boolean; since: number; read: number }>();
function grounded(el: HTMLElement, now: number): boolean {
  const as = `${el.className}|${el.ariaPressed}|${el.ariaCurrent}|${el.ariaSelected}|${el.ariaExpanded}|${(el as HTMLButtonElement).disabled ?? (el as HTMLDetailsElement).open ?? ""}`, had = grounds.get(el);
  // (One that comes or goes slowly counts once it has: until then what it was before. What the pointer gives it is no ground of its own.)
  const since = had?.as === as ? had.since : now;
  if (had && had.as === as && had.sure && had.read - since > 700) return had.has;
  if (el.matches(":hover, :active")) { grounds.set(el, { as, has: had?.has ?? false, color: "", sure: false, since: now, read: now }); return had?.has ?? false; }
  const color = getComputedStyle(el).backgroundColor, sure = !had || had.color === color, has = sure ? !CLEAR.test(color) : had.has;
  grounds.set(el, { as, has, color, sure, since, read: now });
  return has;
}
const FIELD = /^(INPUT|TEXTAREA|SELECT)$/;

/** What is told around one rim, told around another: as a body is resized, the light stays where it was on it. */
function turned(on: Float32Array, was: readonly Place[], rim: readonly Place[]): Float32Array {
  const out = new Float32Array(4 * rim.length);
  if (!was.length || on.length !== 4 * was.length) return out;
  for (let k = 0, at = 0; k < rim.length; k += 1) {
    while (at < was.length && was[at].turn < rim[k].turn) at += 1;
    const next = at % was.length, last = (at + was.length - 1) % was.length, wide = (was[next].turn - was[last].turn + 1) % 1 || 1, u = ((rim[k].turn - was[last].turn + 1) % 1) / wide;
    for (let c = 0; c < 4; c += 1) out[4 * k + c] = on[4 * last + c] + (on[4 * next + c] - on[4 * last + c]) * Math.min(1, u);
  }
  return out;
}
/** Every body there is, and where each stands, as far as that may have changed. */
function look(now: number): void {
  if (due(now, placed)) {
    placed = now;
    if (film.exact || now - listed > 120) {
      listed = now;
      for (const body of bodies.values()) body.gone = true;
      sight ??= new IntersectionObserver((all) => { for (const { target, isIntersecting } of all) { const body = bodies.get(target as HTMLElement); if (body) body.seen = isIntersecting; } wake(); });
      const list = (el: HTMLElement) => {
        let body = bodies.get(el);
        if (!body) {
          const own = getComputedStyle(el), still = FIELD.test(el.tagName) || el.dataset.catch === "flat" || /auto|scroll/.test(own.overflowY) || (el.dataset.shed === undefined && !/^(none|normal)$/.test(getComputedStyle(el, "::after").content));
          bodies.set(el, (body = { box: { x: 0, y: 0, w: 0, h: 0, round: 0 }, rim: [], over: null, gone: false, seen: true, opaque: el.matches(OPAQUE), flat: still ? own.boxShadow : null, from: new Map(), to: NONE, rest: NONE, rate: NONE, shows: NONE, stale: true, said: "" }));
          sight!.observe(el);
        }
        body.gone = el.closest("[inert]") !== null;
        body.over = (el.dataset.catch === "of" ? el.parentElement : el)?.parentElement?.closest(HOLDS) ?? null;
      };
      // (Of all else only what has a ground of its own.)
      for (const el of document.querySelectorAll<HTMLElement>(`${BODIES}, ${MAYBE}`)) if (el.matches(ALWAYS) || grounded(el, now)) list(el);
    }
    for (const [el, body] of bodies) {
      if (body.gone || !(body.seen || film.exact)) continue;
      const { left: x, top: y, width: w, height: h } = el.getBoundingClientRect(), old = body.box;
      if (Math.abs(old.w - w) < 0.5 && Math.abs(old.h - h) < 0.5) { old.x = x; old.y = y; continue; }
      const rim = body.rim, first = !rim.length;
      body.box = { x, y, w, h, round: (w / (el.offsetWidth || w || 1)) * (Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0) };
      body.rim = around(body.box);
      body.to = turned(body.to, rim, body.rim); body.rest = turned(body.rest, rim, body.rim); body.rate = turned(body.rate, rim, body.rim);
      for (const one of body.from.values()) { const half = one.light.length / 2, light = new Float32Array(8 * body.rim.length); light.set(turned(one.light.subarray(0, half), rim, body.rim)); light.set(turned(one.light.subarray(half), rim, body.rim), 4 * body.rim.length); one.light = light; one.x = Number.NaN; }
      // (One that takes the place of another goes on from what that one had.)
      if (first) for (const [other, one] of bodies) if (other !== el && one.rim.length && one.said && Math.abs(one.box.x - x) < 3 && Math.abs(one.box.y - y) < 3 && Math.abs(one.box.w - w) < 3 && Math.abs(one.box.h - h) < 3) { const had = turned(one.to, one.rim, body.rim), more = turned(one.rest, one.rim, body.rim); body.rest = had.map((v, i) => Math.max(0, v + more[i])); break; }
    }
    // (A canvas that has been taken elsewhere shows another scene there: that one's light comes when it is drawn, and this one's goes.)
    for (const [by, one] of pictures) if (one.el.isConnected && one.el.parentElement === one.host) one.box = one.el.getBoundingClientRect(); else pictures.delete(by);
  }
}
/** Whether a body is there for any light. */
const there = ({ gone, seen, box: { x, y, w, h } }: Body): boolean => !gone && (seen || film.exact) && w >= 8 && h >= 8 && x <= innerWidth && y <= innerHeight && x + w >= 0 && y + h >= 0;
/** The outermost thing that covers this one and not the picture: what lies in it is lit from the side it is lit from itself. */
function cover(body: Body, picture: Element): Element | null { let own: Element | null = null; for (let at = body.over; at && !at.contains(picture); at = at.parentElement?.closest(HOLDS) ?? null) own = at; return own; }

/** What there is that this picture may light. */
export function standing(picture: Element): Stood {
  look(performance.now());
  const at = picture.getBoundingClientRect();
  let length = 0;
  for (const body of bodies.values()) if (there(body)) length += 1;
  return { length, picture, at };
}
/** What a picture looks like now. (Where it is by now is looked at with everything else.) */
export function shed(by: object, glow: Glow, { picture, at }: Stood): void { glows(by, picture, lit(glow, 0, 0), glow.cell, at); }
/** Six numbers for each place, of which four are light: as bright as someone wants it. */
const shaded = (cells: Float32Array): Float32Array => (looks.light === 1 ? cells : cells.map((v, i) => (i % 6 < 2 ? v : v * looks.light)));
/** The same for a picture that knows by itself where it is bright: six numbers for each place, where it is in the picture, how much of each color, and how much of all. */
export function glows(by: object, picture: Element, cells: Float32Array, cell: number, at = picture.getBoundingClientRect()): void {
  if (looks.plain) { dim(by); return; }
  const had = pictures.get(by), host = picture.parentElement;
  // (Where another scene is drawn on the same canvas, that one's light goes and this one's comes.)
  pictures.set(by, { el: picture, box: had?.box ?? at, cells: apart(shaded(cells)), full: cells, cell, nth: (copies += 1), scene: had && had.host === host ? had.scene : copies, host, w: at.width, h: at.height, lights: [DARK, DARK], x: 0, y: 0, as: "" });
  wake();
}
/** A picture has gone, and its light with it. */
export function dim(by: object): void { if (pictures.delete(by)) wake(); }

let frame = 0, last = 0, dark = false, looked = 0, going = false;
onPassing(() => { if (pictures.size) wake(); });
// (Something may come or go, or be chosen, without any picture changing.)
onSign(() => { if (pictures.size) wake(); });
const anew = () => { for (const [el, body] of bodies) { body.stale = true; if (body.flat !== null && !body.said) body.flat = getComputedStyle(el).boxShadow; } wake(); };
if (typeof document !== "undefined") { onNight(anew); looks.heard((plain) => { if (plain) { pictures.clear(); anew(); } }); looks.shone(() => { for (const one of pictures.values()) { one.cells = apart(shaded(one.full)); one.as = ""; one.nth = copies += 1; } wake(); }); }
function wake(): void { looked = -1e9; if (!frame) frame = requestAnimationFrame(pulse); }
/** How long light takes to come and to go, in ms, and what of it is too little to be told of: at rest a stream flickers a little all the time. */
const SOFT = 90, LITTLE = 0.03, STEP = 0.03, SEEN = 0.025;
/** For a film: everything as it is at this moment. */
export function atOnce(now: number): void { if (typeof document !== "undefined") pulse(now); }
function pulse(now: number): void {
  cancelAnimationFrame(frame);
  frame = 0;
  // (Only the time that a frame is told counts, so that a film whose clock is moved by hand gets the same. Thirty times a second is plenty for light that is this soft, unless what it lies on gets another size.)
  if (!film.exact && now - last < 28 && now >= last && !sizing(now)) { frame = requestAnimationFrame(pulse); return; }
  if (!film.exact && !going && now - looked < 100 && now >= looked) { if (unsettled(now)) frame = requestAnimationFrame(pulse); return; }
  const still = reducedMotion(), since = now < last ? 16 : Math.min(34, now - last), step = sizing(now) ? 1 : passing(now) ? 0.08 : STEP, said: [HTMLElement, Body][] = [];
  last = looked = now;
  dark = night();
  look(now);
  going = false;
  const window_ = { w: innerWidth, h: innerHeight }, over = [...bodies].filter(([, body]) => body.opaque && there(body)), lamps = new Map<object, Map<Element, (Lamp | null)[]>>();
  for (const one of pictures.values()) {
    const { left: x, top: y, right, bottom } = one.box, on = over.filter(([el, { box }]) => !el.contains(one.el) && box.x < right && box.y < bottom && box.x + box.w > x && box.y + box.h > y).map(([, { box }]) => box);
    // (As long as all of it can be seen it is the same wherever it goes.)
    const wide = one.box.width / Math.max(1, one.w), high = one.box.height / Math.max(1, one.h), as = `${Math.round(one.box.width)} ${Math.round(one.box.height)} ${on.map((box) => [box.x - x, box.y - y, box.w, box.h].map(Math.round).join(" ")).join()} ${x < 0 || y < 0 || right > window_.w || bottom > window_.h ? `${Math.round(x)} ${Math.round(y)}` : ""}`;
    if (as === one.as) continue;
    if (one.as) one.nth = copies += 1;
    const seen_ = (cells: Float32Array) => (cells.length ? gather(cells, one.cell, { x, y, wide, high }, window_, on) : DARK);
    one.lights = [seen_(one.cells[0]), seen_(one.cells[1])]; one.x = x; one.y = y; one.as = as;
  }
  for (const [el, body] of bodies) {
    const here = there(body), size = body.to.length, sum = () => { const all = new Float32Array(2 * size); for (const { light } of body.from.values()) for (let i = 0; i < all.length; i += 1) all[i] += light[i]; return shown(sided(blend(all.subarray(0, size), all.subarray(size))), dark); };
    // A light that has come or gone, or is another now: what that changes comes by and by.
    const before = body.to;
    let other = body.stale, moved = false;
    body.stale = false;
    const now_: [object, { nth: number; scene: number; x: number; y: number; light: Float32Array }][] = [];
    for (const by of body.from.keys()) if (!pictures.has(by) || !here) { body.from.delete(by); other = true; }
    if (here) for (const [by, one] of pictures) {
      if (el.contains(one.el)) { if (body.from.delete(by)) other = true; continue; }
      const x = body.box.x - one.box.left, y = body.box.y - one.box.top, had = body.from.get(by), went = had !== undefined && had.scene === one.scene && !(Math.abs(had.x - x) < 0.5 && Math.abs(had.y - y) < 0.5);
      if (had && had.nth === one.nth && had.scene === one.scene && !went) continue;
      const holder = cover(body, one.el), hold = holder && bodies.get(holder as HTMLElement)?.box;
      const light = new Float32Array(2 * size), halves = [light.subarray(0, size), light.subarray(size)];
      if (holder && hold) {
        let of = lamps.get(by);
        if (!of) lamps.set(by, (of = new Map()));
        let from = of.get(holder);
        if (!from) of.set(holder, (from = one.lights.map((lights) => lamp(lights, { ...hold, x: hold.x - one.box.left + one.x, y: hold.y - one.box.top + one.y }))));
        from.forEach((lamp_, i) => { if (lamp_) lean(halves[i], lamp_, body.rim, COVERED); });
      } else one.lights.forEach((lights, i) => { if (lights.groups.length) halves[i].set(reach(lights, { ...body.box, x: x + one.x, y: y + one.y }, body.rim)); });
      if (went) { had.light = light; had.nth = one.nth; had.x = x; had.y = y; moved = true; } else { other = true; now_.push([by, { nth: one.nth, scene: one.scene, x, y, light }]); }
    }
    // What has only moved is there at once.
    if (moved) {
      const was = body.to;
      body.to = sum();
      // (Not what is somewhere else all of a sudden, but where a window is resized.)
      let most = 0;
      for (let i = 0; i < size; i += 1) most = Math.max(most, Math.abs(body.to[i] - was[i]));
      if (most > step) for (let i = 0; i < size; i += 1) body.rest[i] += (was[i] - body.to[i]) * (1 - step / most);
    }
    if (other) {
      const was = body.to;
      for (const [by, one] of now_) body.from.set(by, one);
      const to = sum();
      let most = 0, much = 0;
      for (let i = 0; i < size; i += 1) { most = Math.max(most, Math.abs(to[i] - was[i])); if (i % 4 === 3) much = Math.max(much, to[i]); }
      // (What goes out goes all the way: what is left of it would be seen.)
      if (most > (much > 0.02 && !film.exact ? LITTLE : 0)) { for (let i = 0; i < size; i += 1) body.rest[i] += was[i] - to[i]; body.to = to; }
    }
    let rest = 0;
    // (It starts and ends softly.)
    for (let i = 0; i < size; i += 1) {
      const x = body.rest[i], v = body.rate[i];
      if (still || (!x && !v)) continue;
      const push = v + x / SOFT, less = Math.exp(-since / SOFT);
      body.rest[i] = (x + push * since) * less; body.rate[i] = (v - (push * since) / SOFT) * less;
      rest = Math.max(rest, Math.abs(body.rest[i]));
    }
    if (rest < 0.008) { body.rest.fill(0); body.rate.fill(0); } else going = true;
    if (rest > 0 || body.to !== before || (body.gone && body.said)) {
      const on = rest < 0.008 ? body.to : body.to.map((v, i) => Math.max(0, v + body.rest[i])), say = body.flat === null ? told(on, body.rim) : flat(on, body.rim, body.flat);
      // (On its way it is told where it has changed enough to be seen: each time the page works out the style anew.)
      let far = film.exact || rest < 0.008 || !say || body.shows.length !== size || sizing(now) ? 1 : 0;
      for (let i = 0; !far && i < size; i += 1) if (Math.abs(on[i] - body.shows[i]) > SEEN) far = 1;
      if (say !== body.said && far) { body.said = say; body.shows = on.slice(); said.push([el, body]); }
    }
    if (body.gone && rest < 0.008 && !body.said) { bodies.delete(el); sight?.unobserve(el); }
  }
  // (All that was asked of the page has been asked by now.)
  for (const [el, { said: say, flat }] of said) if (say) { el.style.setProperty("--shed", say); el.dataset.shed = flat === null ? "" : "flat"; } else { el.style.removeProperty("--shed"); delete el.dataset.shed; }
  if (going || (pictures.size && (film.exact || unsettled(now)))) frame = requestAnimationFrame(pulse);
}
