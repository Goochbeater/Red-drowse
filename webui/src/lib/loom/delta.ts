// Where everything lies on the loom. A conversation is a tree of passages: what was asked, and what was answered, cut
// wherever two answers part. Answers that begin alike are one passage up to the word they part at, as water is one stream
// until it divides, and each way on is as wide as the model thought it likely.
//
// A loom of this kind is janus's idea (generative.ink/posts/loom-interface-to-the-multiverse); going on in many ways at
// once, following one, cutting one and marking one follow transkatgirl's Tapestry Loom (github.com/transkatgirl/
// Tapestry-Loom). The passages are placed as in Reingold and Tilford's "Tidier Drawings of Trees" (1981), so that each
// stays where it was when another is read.
import { bezier, clamp, type Point } from "../river/courses";

/** Which way the stream runs: to the right, or down the page. */
export type Run = "across" | "down";

/** A word of an answer as the loom needs it. */
export interface Word { id: number | null; text: string; /** How likely it was. */ p: number | null; /** Its place in what the model wrote, for forking there. */ raw: number | null }
export interface Knot {
  id: string;
  up: string | null;
  role: "user" | "assistant" | "system";
  text: string;
  words: readonly Word[] | null;
  steered: string | null;
  starred: boolean;
  note: string;
  /** It is being written now. */
  live: boolean;
}

/** A line of a passage as it is set. */
export interface Line { text: string; /** Where in the passage's text it begins; -1: it says how much is folded away. */ at: number; wide: number }
export interface Passage {
  key: string;
  role: Knot["role"];
  /** The answers that run through it, the oldest first, and those that end with it. */
  knots: string[];
  ends: string[];
  /** Which of their words it is: from, and up to. */
  from: number;
  to: number;
  text: string;
  /** Where in the text each of its words begins. */
  starts: number[];
  words: readonly Word[];
  up: Passage | null;
  kids: Passage[];
  /** How likely it was to go this way from where it parts, or null. */
  share: number | null;
  /** On the way that is being read. */
  on: boolean;
  live: boolean;
  starred: boolean;
  note: string;
  /** What steers it, said where it isn't what steers the passage before or beside it. */
  steered: string | null;
  folds: boolean;
  lines: Line[];
  x: number;
  y: number;
  w: number;
  h: number;
  /** Where across the stream it leaves by its own begins, in px from the middle, and half its width. */
  lane: number;
  half: number;
  /** Down one column: a way that wasn't taken, told in a line or two where it parts, and how many passages follow it. */
  side: boolean;
  after: number;
}

export const LINE = 24, PAD = 16;
/** The type a passage is set in. */
export const TYPE = "400 16px/24px";
/** Down one column the stream is at 0: how far from it the text is, and that of a way not taken. */
const TEXT = 22, ASIDE = 50;
/** How far apart two passages are along the stream, and beside it. */
const GAP = 128, BESIDE = 40;
/** Lines a folded passage keeps at its beginning, and (where it goes on) at its end. */
const HEAD = 4, TAIL = 2;
/** Half the width of the whole stream, and the least a way is wide so that it can be seen at all. */
export const FULL = 7, THIN = 1.1;

// ---- the passages ---------------------------------------------------------------------------------------------

/** What is drawn of a word: Markdown's marks are for a page, not for a line of text. */
const plain = (text: string) => text.replace(/\*+(?! )|(?<=\S)\*+|\*\*|__|`/g, "").replace(/(^|\n)#{1,6} ?/g, "$1").replace(/(^|\n)\* /g, "$1- ");

function passage(role: Knot["role"], knots: string[], from: number, words: readonly Word[], up: Passage | null): Passage {
  const starts: number[] = [];
  let text = "";
  for (const word of words) {
    let own = plain(word.text);
    if (!text) own = own.replace(/^\s+/, "");
    if (/\n\s*$/.test(text)) own = own.replace(/^\s*\n/, "").replace(/^ +/, "");
    starts.push(text.length);
    text += own.replace(/\n{2,}/g, "\n");
  }
  return { key: `${knots[0]}:${from}`, role, knots, ends: [], from, to: from + words.length, text: text.replace(/\s+$/, ""), starts, words, up, kids: [], share: null, on: false, live: false, starred: false, note: "", steered: null, folds: false, lines: [], x: 0, y: 0, w: 0, h: 0, lane: 0, half: FULL, side: false, after: 0 };
}

export interface Delta { first: Passage[]; all: Passage[]; byKnot: Map<string, Passage> }

/** The tree of passages of a conversation. `way` is the one that is being read. */
export function passages(knots: ReadonlyMap<string, Knot>, kidsOf: (id: string) => readonly string[], root: string, way: ReadonlySet<string>): Delta {
  const all: Passage[] = [], byKnot = new Map<string, Passage>();
  const wordsOf = (knot: Knot): readonly Word[] => (knot.words?.length ? knot.words : [{ id: null, text: knot.text, p: null, raw: null }]);

  /** Answers to one thing, from their `from`th word on, all alike before it. */
  function part(group: readonly Knot[], from: number, up: Passage | null, out: Passage[]): void {
    const by = new Map<string, Knot[]>();
    for (const knot of group) {
      const word = wordsOf(knot)[from], key = !word ? `${knot.id} ends` : word.id === null ? `${knot.id} whole` : `${word.id}`;
      const list = by.get(key);
      if (list) list.push(knot); else by.set(key, [knot]);
    }
    for (const same of by.values()) {
      const lists = same.map(wordsOf), least = Math.min(...lists.map(({ length }) => length));
      let to = Math.min(from + 1, least);
      while (to < least && lists.every((words) => words[to].id !== null && words[to].id === lists[0][to].id)) to += 1;
      const own = passage(same[0].role, same.map(({ id }) => id), from, lists[0].slice(from, to), up);
      own.ends = same.filter((_, i) => lists[i].length === to).map(({ id }) => id);
      own.on = same.some(({ id }) => way.has(id));
      own.share = by.size > 1 || from > 0 ? own.words[0]?.p ?? null : null;
      out.push(own);
      all.push(own);
      for (const id of own.ends) byKnot.set(id, own);
      const rest = same.filter((_, i) => lists[i].length > to);
      if (rest.length) part(rest, to, own, own.kids);
      const ended = same.filter(({ id }) => own.ends.includes(id));
      own.live = ended.some(({ live }) => live);
      own.starred = ended.some(({ starred }) => starred);
      own.note = ended.find(({ note }) => note)?.note ?? "";
      for (const { id } of ended) grow(id, own, own.kids);
    }
  }
  function grow(id: string, up: Passage | null, out: Passage[]): void {
    const kids = kidsOf(id).flatMap((kid) => knots.get(kid) ?? []), before = out.length;
    // (What people wrote, and answers without words of their own to compare, are each their own passage.)
    for (const role of ["user", "assistant", "system"] as const) {
      const own = kids.filter((knot) => knot.role === role);
      if (!own.length) continue;
      if (role === "assistant") part(own, 0, up, out);
      else for (const knot of own) { const one = passage(role, [knot.id], 0, [{ id: null, text: knot.text, p: null, raw: null }], up); one.ends = [knot.id]; one.on = way.has(knot.id); one.starred = knot.starred; one.note = knot.note; out.push(one); all.push(one); byKnot.set(knot.id, one); grow(knot.id, one, one.kids); }
    }
    const ways = new Set(out.slice(before).map(({ knots: ids }) => knots.get(ids[0])?.steered ?? ""));
    for (const one of out.slice(before)) { const by = knots.get(one.knots[0])?.steered ?? null; if (by && (ways.size > 1 || by !== (up ? knots.get(up.knots[0])?.steered ?? null : null))) one.steered = by; }
  }
  const first: Passage[] = [];
  grow(root, null, first);
  return { first, all, byKnot };
}

/** The word of a passage at a place in its text. */
export function wordAt(one: Passage, at: number): number {
  let lo = 0, hi = one.starts.length - 1;
  while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (one.starts[mid] <= at) lo = mid; else hi = mid - 1; }
  return lo;
}

// ---- setting them ---------------------------------------------------------------------------------------------

/** Break a passage's text into lines no wider than `wide`. */
function broken(text: string, wide: number, measure: (text: string) => number): Line[] {
  const out: Line[] = [], space = measure(" ");
  let at = 0;
  for (const paragraph of text.split("\n")) {
    let from = 0, used = 0, i = 0;
    while (i < paragraph.length) {
      let to = paragraph.indexOf(" ", i);
      if (to < 0) to = paragraph.length;
      const own = measure(paragraph.slice(i, to)), room = i > from ? used + space + own : own;
      if (room > wide && i > from) { out.push({ text: paragraph.slice(from, i - 1), at: at + from, wide: used }); from = i; used = 0; continue; }
      // (A word longer than a line is cut where the line ends.)
      if (own > wide * 1.02 && i === from) { let n = to - i; while (n > 1 && measure(paragraph.slice(i, i + n)) > wide) n -= 1; out.push({ text: paragraph.slice(i, i + n), at: at + i, wide }); from = i += n; used = 0; continue; }
      used = room;
      i = to + 1;
    }
    if (from < paragraph.length || !paragraph) out.push({ text: paragraph.slice(from), at: at + from, wide: used });
    at += paragraph.length + 1;
  }
  return out;
}

/** How far to either side something reaches, step by step along the stream. */
const STEP = 16;
class Reach {
  private lo: number[] = [];
  private hi: number[] = [];
  cover(from: number, to: number, lo: number, hi: number): void { for (let n = Math.max(0, Math.floor(from / STEP)); n <= to / STEP; n += 1) { this.lo[n] = Math.min(this.lo[n] ?? lo, lo); this.hi[n] = Math.max(this.hi[n] ?? hi, hi); } }
  /** How far over something has to be for there to be room between this and it. */
  past(other: Reach, room: number): number { let by = -Infinity; other.lo.forEach((lo, n) => { if (this.hi[n] !== undefined) by = Math.max(by, this.hi[n] - lo + room); }); return by; }
  take(other: Reach, by: number): void { other.lo.forEach((lo, n) => { this.lo[n] = Math.min(this.lo[n] ?? Infinity, lo + by); this.hi[n] = Math.max(this.hi[n] ?? -Infinity, other.hi[n] + by); }); }
}

export interface Setting { run: Run; /** How wide a passage's text may be. */ wide: number; measure: (text: string) => number; /** Those that are read in full. */ open: ReadonlySet<string> }
export interface Bounds { left: number; top: number; right: number; bottom: number }

const widths = new WeakMap<(text: string) => number, Map<string, number>>(), broke = new WeakMap<(text: string) => number, Map<string, Line[]>>();

/** Set every passage in lines and give each its place. Those that have one now are what is returned with the bounds. */
export function place(delta: Delta, { run, wide, measure, open }: Setting): Bounds & { all: Passage[] } {
  let known = widths.get(measure);
  if (!known || known.size > 60_000) widths.set(measure, (known = new Map()));
  const width = (text: string) => { let own = known.get(text); if (own === undefined) known.set(text, (own = measure(text))); return own; };
  let before = broke.get(measure);
  if (!before || before.size > 4000) broke.set(measure, (before = new Map()));
  const inLines = (text: string, to: number): Line[] => { const key = `${to}|${text}`; let own = before.get(key); if (!own) before.set(key, (own = broken(text, to, width))); return own; };
  function set(one: Passage, to: number): void {
    // (One that is still being written breaks anew at every word, and isn't worth remembering.)
    const lines = one.live ? broken(one.text || " ", to, width) : inLines(one.text || " ", to), tail = one.kids.length ? TAIL : 0;
    if (one.side) { one.folds = false; one.lines = lines.length > 2 ? [lines[0], ending(lines[1], to, width)] : lines; }
    else {
      one.folds = lines.length > HEAD + tail + 2;
      if (one.folds && one.live) one.lines = [{ text: "…", at: -1, wide: 0 }, ...lines.slice(-HEAD - TAIL)];
      else if (one.folds && !open.has(one.key)) {
        const cut = lines.slice(HEAD, lines.length - tail), words = cut.reduce((sum, { text }) => sum + text.split(" ").filter(Boolean).length, 0);
        one.lines = [...lines.slice(0, HEAD), { text: `${words} more words`, at: -1, wide: 0 }, ...lines.slice(lines.length - tail)];
      } else one.lines = lines;
    }
    const own = Math.ceil(Math.max(44, ...one.lines.map((line) => line.wide)));
    one.w = one.role === "user" ? own + 2 * PAD : one.live ? to : own;
    one.h = one.lines.length * LINE + (one.role === "user" ? 20 : 0);
  }
  const all = run === "down" ? column(delta, (one) => set(one, one.side ? wide - ASIDE + TEXT : wide)) : (delta.all.forEach((one) => { one.side = false; set(one, wide); }), tidy(delta), delta.all);
  part(delta.first, FULL, run);
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const one of all) { box.left = Math.min(box.left, one.x); box.top = Math.min(box.top, one.y); box.right = Math.max(box.right, one.x + one.w); box.bottom = Math.max(box.bottom, one.y + one.h); }
  if (run === "down" && all.length) { box.left = -12; box.right = TEXT + wide; }
  return all.length ? { ...box, all } : { left: 0, top: 0, right: 0, bottom: 0, all };
}
/** A line that says that there is more after it. */
function ending(line: Line, wide: number, width: (text: string) => number): Line { let text = line.text.trimEnd(); while (text && width(`${text}…`) > wide) text = text.slice(0, -1).trimEnd(); return { text: `${text}…`, at: line.at, wide: width(`${text}…`) }; }

/** Down one column, for a page that is taller than wide: the way that is being read, and where it parts the ways that
    weren't taken, each in a line or two. */
function column(delta: Delta, set: (one: Passage) => void): Passage[] {
  const shown: Passage[] = [], follow = (one: Passage): number => one.kids.reduce((sum, kid) => sum + 1 + follow(kid), 0);
  let y = 0;
  for (let ways: readonly Passage[] = delta.first; ways.length;) {
    const main = ways.find(({ on }) => on) ?? null;
    for (const one of ways) {
      if (one === main) continue;
      one.side = true; one.after = follow(one); set(one);
      y += headed(one) || one.after ? 32 : 14;
      one.x = one.role === "user" ? ASIDE - 26 : ASIDE; one.y = y; y += one.h;
      shown.push(one);
    }
    if (!main) break;
    main.side = false; main.after = 0; set(main);
    y += (main.role === "user" ? 26 : headed(main) ? 34 : 14) + (ways.length > 1 ? 6 : 0);
    main.x = main.role === "user" ? -12 : TEXT; main.y = y; y += main.h;
    shown.push(main);
    ways = main.kids;
  }
  return shown;
}

/** Across the page: a tree in which nothing moves when another way is read. */
function tidy(delta: Delta): void {
  function settle(one: Passage, at: number): Reach {
    const reach = new Reach();
    one.x = at;
    if (one.kids.length) {
      const offs: number[] = [], all = new Reach();
      one.kids.forEach((kid, i) => { const own = settle(kid, at + one.w + GAP), by = i ? all.past(own, BESIDE) : 0; all.take(own, by); offs.push(by); });
      // Its stream is in the middle of those that go on from it.
      const middle = offs.at(-1)! / 2;
      one.kids.forEach((kid, i) => shift(kid, offs[i] - middle));
      reach.take(all, -middle);
    }
    // An answer stands on its stream, a question lies in it.
    one.y = -lineOf(one);
    reach.cover(at, at + one.w + GAP * 0.6, one.y - (headed(one) ? 24 : 0), one.y + one.h + (one.role === "user" ? 0 : 10));
    return reach;
  }
  function shift(one: Passage, by: number): void { one.y += by; for (const kid of one.kids) shift(kid, by); }

  const all = new Reach(), offs: number[] = [];
  delta.first.forEach((one, i) => { const own = settle(one, 0), by = i ? all.past(own, BESIDE) : 0; all.take(own, by); offs.push(by); });
  if (delta.first.length > 1) { const middle = offs.at(-1)! / 2; delta.first.forEach((one, i) => shift(one, offs[i] - middle)); }
}

/** Something is said over it: how likely it was, what steered it, a note. */
export const headed = (one: Passage): boolean => one.share !== null || one.steered !== null || Boolean(one.note) || one.starred;
/** How far down a passage its stream is where it runs across the page. */
export const lineOf = (one: Passage): number => (one.role === "user" ? one.h / 2 : one.h + 10);

/** Give each way its share of the stream: as wide as it was likely, one beside another where they leave. */
function part(ways: readonly Passage[], whole: number, run: Run): void {
  for (const one of ways) one.half = ways.length === 1 && one.share === null ? FULL : Math.max(THIN, FULL * clamp(one.share ?? 1 / ways.length));
  // (Down one column the first to leave is the outermost, so that none crosses another.)
  const order = run === "down" ? [...ways.filter(({ side }) => !side), ...ways.filter(({ side }) => side).reverse()] : ways;
  const all = ways.reduce((sum, { half }) => sum + 2 * half, 0), fit = Math.min(1, (2 * whole) / Math.max(1e-6, all));
  let at = -(all * fit) / 2;
  for (const one of order) { one.lane = at + one.half * fit; at += 2 * one.half * fit; part(one.kids, one.half, run); }
}

// ---- from far off ---------------------------------------------------------------------------------------------

/** A passage as a map would have it: its beginning, in type that keeps its size however far off the loom is. */
export interface Label { wide: number; lines: number }
/** The type a label is set in, against a passage's 16 px. */
const SMALL = 13 / 16 * 1.03, ROW = 17;

/** Which passages are told by a label at this zoom. What matters most goes first, and the rest where there is still room:
    all of them are gone through, on the screen or not, so that none comes or goes when the loom is only moved. */
export function labels(all: readonly Passage[], { zoom: z, run, measure, first, across: whole }: { zoom: number; run: Run; measure: (text: string) => number; first: Passage | null; /** How wide the screen is, for one column. */ across: number }): Map<string, Label> {
  const out = new Map<string, Label>(), cells = new Map<string, Bounds[]>(), CELL = 120;
  const weight = (one: Passage) => (one.role === "user" ? (one.on ? 0 : 3) : one === first ? 1 : one.starred || one.note ? 2 : one.on ? 4 : 6 - (one.share ?? 1)) + (one.kids.length || one.role === "user" ? 0 : -0.4);
  const cellsOf = (box: Bounds): string[] => { const keys: string[] = []; for (let i = Math.floor(box.left / CELL); i <= box.right / CELL; i += 1) for (let j = Math.floor(box.top / CELL); j <= box.bottom / CELL; j += 1) keys.push(`${i}:${j}`); return keys; };
  for (const one of all.map((own) => [weight(own), own] as const).sort((a, b) => a[0] - b[0]).map(([, own]) => own)) {
    const asks = one.role === "user", full = measure(one.text.slice(0, 160).replace(/\n/g, " ")) * SMALL, lines = asks || run === "down" ? 1 : clamp(Math.floor((one.h * z + 4) / ROW), 1, 3), column = run === "down";
    const room = column ? whole - one.x * z : asks ? Math.max(one.w * z, 116) : one.w * z + (one.kids.length ? 0 : 36), wide = Math.ceil(Math.min(room, asks ? full + 20 : full + 1));
    // (A word or two of it says nothing.)
    if (wide < Math.min(full, 62) || !/[\p{L}\p{N}]{2}/u.test(one.text)) continue;
    const tall = asks ? 24 : Math.min(lines, Math.ceil(full / wide)) * ROW, x = asks && !column ? (one.x + one.w / 2) * z - wide / 2 : one.x * z, y = asks || column ? (one.y + one.h / 2) * z - tall / 2 : run === "across" ? (one.y + lineOf(one)) * z - 7 - tall : one.y * z;
    const box = { left: x - 5, top: y - 1, right: x + wide + 5, bottom: y + tall + 1 }, keys = cellsOf(box);
    if (keys.some((key) => cells.get(key)?.some((own) => own.left < box.right && own.right > box.left && own.top < box.bottom && own.bottom > box.top))) continue;
    for (const key of keys) { const own = cells.get(key); if (own) own.push(box); else cells.set(key, [box]); }
    out.set(one.key, { wide, lines });
  }
  return out;
}

// ---- the stream -----------------------------------------------------------------------------------------------

/** Where a passage is now: it may be on its way to its place. */
export type Spot = (one: Passage) => Point;
export const settled: Spot = ({ x, y }) => [x, y];

/** Where the stream comes into a passage and where it leaves it. */
function wayThrough(one: Passage, run: Run, spot: Spot): [Point, Point] {
  const [x, y] = spot(one), { w, h } = one;
  // Down one column it runs along the text; a way not taken turns off beside its own.
  if (run === "down") return one.side ? [[ASIDE - 14, y + 12], [ASIDE - 14, y + h]] : [[0, y], [0, y + h]];
  // An answer stands on its stream like a line of writing on a rule; a question lies in it.
  const level = y + lineOf(one);
  return one.role === "user" ? [[x, level], [x + w, level]] : [[x - 10, level], [x + (one.kids.length ? w + 12 : Math.max(40, w)), level]];
}

/** The whole way of a passage's stream: from where the one before it ends, over, and along. */
export function streamOf(one: Passage, run: Run, source: Point, spot: Spot = settled): Point[] {
  const [to, last] = wayThrough(one, run, spot), end = one.up ? wayThrough(one.up, run, spot)[1] : source;
  if (run === "across") {
    const from: Point = [end[0], end[1] + one.lane], far = to[0] - from[0];
    return [...bezier(from, [from[0] + far * 0.55, from[1]], [to[0] - far * 0.55, to[1]], to, 24), last];
  }
  const from: Point = [end[0] + one.lane, end[1]], far = to[1] - from[1];
  if (one.side) { const turn = Math.max(from[1], to[1] - 34); return [from, ...bezier([from[0], turn], [from[0], turn + 22], [to[0], to[1] - 22], to, 18), last]; }
  return [...bezier(from, [from[0], from[1] + far * 0.55], [to[0], to[1] - far * 0.55], to, 24), last];
}
