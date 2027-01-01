// Where everything lies on the loom. A conversation is a tree of passages: what was asked, and what was answered, cut
// wherever two answers part. Answers that begin alike are one passage up to the word they part at, as water is one stream
// until it divides, and each way on is as wide as the model thought it likely.
//
// A loom of this kind is janus's idea (generative.ink/posts/loom-interface-to-the-multiverse); going on in many ways at
// once, following one, cutting one and marking one follow transkatgirl's Tapestry Loom (github.com/transkatgirl/
// Tapestry-Loom). The passages are placed as in Reingold and Tilford's "Tidier Drawings of Trees" (1981), so that each
// stays where it was when another is read.
import { endsWell } from "../ends";
import { bezier, clamp, type Point } from "../river/courses";

/** Which way the stream runs: to the right, or down the page. */
export type Run = "across" | "down";

/** A word of an answer as the loom needs it. */
export interface Word {
  id: number | null; text: string;
  /** How likely it was. */
  p: number | null;
  /** Its place in what the model wrote, for forking there. */
  raw: number | null;
  /** What else the model might have written there, the likeliest first. */
  others?: readonly { id: number; text: string; p: number }[];
  /** It was thought before the answer, and isn't part of it. */
  thought?: boolean;
}
export interface Knot {
  id: string;
  up: string | null;
  role: "user" | "assistant" | "system";
  /** It is a stretch of one text, and nothing that is said to somebody. */
  runs?: boolean;
  text: string;
  words: readonly Word[] | null;
  /** Who said it, where that is somebody in particular. */
  name?: string | null;
  steered: string | null;
  starred: boolean;
  note: string;
  /** It is being written now. */
  live: boolean;
}

/** A line of a passage as it is set. */
export interface Line { text: string; /** Where in the passage's text it begins; -1: it says how much is folded away. */ at: number; wide: number }
/** Some of a passage's lines, one under another. A long passage goes on beside itself, along its stream. */
export interface Column { x: number; from: number; to: number }
export interface Passage {
  key: string;
  role: Knot["role"];
  /** Somebody says it to the model: it stands on the stream in a shape of its own. What was written into a text runs on with the rest of it. */
  asks: boolean;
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
  /** An answer that is being written has said so many of its words, and no other yet. */
  rides: number | null;
  starred: boolean;
  note: string;
  /** What steers it, said where it isn't what steers the passage before or beside it. */
  steered: string | null;
  /** What was thought before the answer. */
  thought: boolean;
  name: string | null;
  /** It is long enough to be told by its beginning and its end. */
  folds: boolean;
  /** Its numbers stand over it (Technical). */
  numbers: boolean;
  lines: Line[];
  columns: Column[];
  /** How much room is kept for its text, and how much of that is over the level of what it goes on from: as much as it takes, but while it is being written as much as it may take and as much as it likely will. Its stream runs right under what there is of it, and goes down as there is more. */
  tall: number;
  stands: number;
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
/** Down one column the stream is at 0: how far from it the text is, and that of a way not taken. */
const TEXT = 22, ASIDE = 50;
/** How far apart two passages are along the stream, and beside it. */
const GAP = 128, BESIDE = 40;
/** Lines a folded passage keeps at its beginning, and (where it goes on) at its end. */
const HEAD = 4, TAIL = 2;
/** How far apart the columns of a long passage are. */
const GUTTER = 44;
/** Half the width of the whole stream, and the least a way is wide so that it can be seen at all. */
export const FULL = 7, THIN = 1.1;

// ---- the passages ---------------------------------------------------------------------------------------------

/** What is drawn of a word: Markdown's marks are for a page, not for a line of text. */
const plain = (text: string) => text.replace(/\*+(?! )|(?<=\S)\*+|\*\*|__|`/g, "").replace(/(^|\n)#{1,6} ?/g, "$1").replace(/(^|\n)\* /g, "$1- ");

function passage(role: Knot["role"], knots: string[], from: number, words: readonly Word[], up: Passage | null, exact: boolean): Passage {
  const starts: number[] = [];
  let text = "";
  for (const word of words) {
    let own = exact ? word.text : plain(word.text);
    if (!text) own = own.replace(/^\s+/, "");
    if (!exact && /\n\s*$/.test(text)) own = own.replace(/^\s*\n/, "").replace(/^ +/, "");
    starts.push(text.length);
    text += exact ? own : own.replace(/\n{2,}/g, "\n");
  }
  return { key: `${knots[0]}:${from}`, role, knots, ends: [], from, to: from + words.length, asks: role === "user", text: text.replace(/\s+$/, ""), starts, words, up, kids: [], share: null, on: false, live: false, rides: null, starred: false, note: "", steered: null, thought: words[0]?.thought ?? false, name: null, folds: false, numbers: exact && role === "assistant", lines: [], columns: [], tall: 0, stands: 0, x: 0, y: 0, w: 0, h: 0, lane: 0, half: FULL, side: false, after: 0 };
}

export interface Delta { first: Passage[]; all: Passage[]; byKnot: Map<string, Passage> }

/** The tree of passages of a conversation. `way` is the one that is being read. `exact`: the text just as it was written,
    Markdown's marks and all, with the numbers of each answer over it. */
export function passages(knots: ReadonlyMap<string, Knot>, kidsOf: (id: string) => readonly string[], root: string, way: ReadonlySet<string>, exact = false): Delta {
  const all: Passage[] = [], byKnot = new Map<string, Passage>();
  /** What steers all the answers that run through a passage: undefined where they aren't steered alike. */
  const by = ({ knots: ids }: Passage): string | null | undefined => { const one = knots.get(ids[0])?.steered ?? null; return ids.every((id) => (knots.get(id)?.steered ?? null) === one) ? one : undefined; };
  const wordsOf = (knot: Knot): readonly Word[] => (knot.words?.length ? knot.words : [{ id: null, text: knot.text, p: null, raw: null }]);

  /** Answers to one thing, from their `from`th word on, all alike before it. */
  function part(group: readonly Knot[], from: number, up: Passage | null, out: Passage[]): void {
    const next = new Map<string, Knot[]>();
    for (const knot of group) {
      const word = wordsOf(knot)[from], key = !word ? `${knot.id} ends` : word.id === null ? `${knot.id} whole` : `${word.id}`;
      const list = next.get(key);
      if (list) list.push(knot); else next.set(key, [knot]);
    }
    for (const same of next.values()) {
      const lists = same.map(wordsOf), least = Math.min(...lists.map(({ length }) => length));
      let to = Math.min(from + 1, least);
      // (What was thought and what was answered are two passages, alike or not. An answer with no other beside it is one
      // passage whether or not its words are numbered: a phone model's aren't.)
      while (to < least && lists.every((words) => (lists.length === 1 || (words[to].id !== null && words[to].id === lists[0][to].id)) && !words[to].thought === !lists[0][from].thought)) to += 1;
      const own = passage(same[0].role, same.map(({ id }) => id), from, lists[0].slice(from, to), up, exact);
      own.ends = same.filter((_, i) => lists[i].length === to).map(({ id }) => id);
      own.on = same.some(({ id }) => way.has(id));
      if (from === 0) own.name = same.every(({ name }) => name === same[0].name) ? same[0].name ?? null : null;
      // (Steered in two ways, one word has two odds: those of the way that is read are told.)
      const told = Math.max(0, same.findIndex(({ id }) => way.has(id)));
      own.share = next.size > 1 || (from > 0 && up !== null && up.ends.length > 0) ? lists[told][from]?.p ?? null : null;
      // Answers that begin alike and are steered differently: it is said where they part.
      if (from > 0 && up && by(up) === undefined) own.steered = by(own) ?? null;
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
  /** Answers to one thing. One that is being written and has said only what another says too isn't told apart from it
      yet: it goes along the other's words, and the ways part where it says something else. */
  function answered(all_: readonly Knot[], up: Passage | null, out: Passage[]): void {
    // (One that is about to be written has no words at all, and there is nothing of it to be shown beside the others.)
    const some = all_.filter((knot) => knot.live || knot.text || knot.words?.length), own = some.length ? some : all_, live = own.find((knot) => knot.live), said = live?.words ?? [], n = said.length;
    const like = live && own.find((other) => other !== live && (other.words?.length ?? 0) >= Math.max(1, n) && said.every(({ id, thought }, i) => id !== null && id === other.words![i].id && !thought === !other.words![i].thought));
    if (!live || !like) { part(own, 0, up, out); return; }
    part(own.filter((knot) => knot !== live), 0, up, out);
    for (let one = out.find(({ knots: ids }) => ids.includes(like.id)); one; one = one.kids.find(({ role, knots: ids }) => role === "assistant" && ids.includes(like.id))) {
      one.on = true;
      // (Where all of a passage has been said it waits at its end: which way it goes from there nobody knows yet.)
      if (n > one.to) continue;
      one.rides = n - one.from;
      byKnot.set(live.id, one);
      break;
    }
  }
  function grow(id: string, up: Passage | null, out: Passage[]): void {
    const kids = kidsOf(id).flatMap((kid) => knots.get(kid) ?? []), before = out.length;
    // (What people wrote, and answers without words of their own to compare, are each their own passage.)
    for (const role of ["user", "assistant", "system"] as const) {
      const own = kids.filter((knot) => knot.role === role);
      if (!own.length) continue;
      if (role === "assistant") answered(own, up, out);
      else for (const knot of own) { const one = passage(role, [knot.id], 0, [{ id: null, text: knot.text, p: null, raw: null }], up, exact); if (knot.runs) one.asks = false; one.ends = [knot.id]; one.name = knot.name ?? null; one.on = way.has(knot.id); one.starred = knot.starred; one.note = knot.note; out.push(one); all.push(one); byKnot.set(knot.id, one); grow(knot.id, one, one.kids); }
    }
    const ways = new Set(out.slice(before).map((one) => by(one) ?? ""));
    for (const one of out.slice(before)) { const own = by(one); if (own && (ways.size > 1 || own !== (up ? by(up) ?? null : null))) one.steered = own; }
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

/** A passage's lines in columns of so many, for one that is long would else be far taller than what is about it. (No
    paragraph begins on a column's last two lines: a heading stays with what it is over. Which column a line is in depends
    on nothing that comes after it, so what is written stays where it is while the rest is being written.) */
function columnsOf(lines: readonly Line[], text: string, wide: number, rows: number): Column[] {
  const out: Column[] = [];
  let from = 0;
  for (let i = 1; i <= lines.length; i += 1) {
    const next = lines[i], high = i - from;
    if (next && high < rows && !(high >= rows - 2 && next.at > 0 && text[next.at - 1] === "\n")) continue;
    // (An empty line begins no column: it is left at the foot of the one before.)
    while (i < lines.length && lines[i].at >= 0 && !lines[i].text.trim()) i += 1;
    out.push({ x: out.length * (wide + GUTTER), from, to: i });
    from = i;
  }
  return out;
}
/** Where a line of a passage begins, in the passage. */
export function lineAt(one: Passage, i: number): Point { const { x, from } = one.columns.find(({ to }) => i < to) ?? one.columns.at(-1)!; return [x, (i - from) * LINE + (one.asks ? 10 : 0)]; }
/** The column a place over a passage is in. */
export const columnAt = (one: Passage, x: number): Column => one.columns.findLast((column) => x >= column.x - GUTTER / 2) ?? one.columns[0];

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

export interface Setting {
  run: Run;
  /** How wide a passage's text may be, and how many lines of it stand one under another across the page. */
  wide: number; rows?: number;
  measure: (text: string) => number;
  /** What stands over a passage. (Its stream runs on under all of that before it parts.) */
  over?: (one: Passage) => readonly string[];
  /** How many lines what is being written will likely take, and how many it may take at most. There is room for them from the start, so that nothing that has been written has to move for what comes after it. */
  ahead?: readonly [likely: number, most: number];
  /** Every passage is there in full, and not just its beginning and its end. */
  whole: boolean;
  /** Those somebody has opened (or folded) by hand. */
  opened: ReadonlyMap<string, boolean>;
  /** The one that was picked: down a column, what can be done with it stands over it, on no other's text. */
  picked?: string | null;
}
export interface Bounds { left: number; top: number; right: number; bottom: number }

const widths = new WeakMap<(text: string) => number, Map<string, number>>(), broke = new WeakMap<(text: string) => number, Map<string, Line[]>>();

/** Set every passage in lines and give each its place. Those that have one now are what is returned with the bounds. */
export function place(delta: Delta, { run, wide, rows = 12, ahead = [0, 0], measure, over, whole, opened, picked = null }: Setting): Bounds & { all: Passage[] } {
  let known = widths.get(measure);
  if (!known || known.size > 60_000) widths.set(measure, (known = new Map()));
  const width = (text: string) => { let own = known.get(text); if (own === undefined) known.set(text, (own = measure(text))); return own; };
  let before = broke.get(measure);
  if (!before || before.size > 4000) broke.set(measure, (before = new Map()));
  const inLines = (text: string, to: number): Line[] => { const key = `${to}|${text}`; let own = before.get(key); if (!own) before.set(key, (own = broken(text, to, width))); return own; };
  function set(one: Passage, to: number): void {
    // (One that is still being written breaks anew at every word, and isn't worth remembering.)
    const set_ = (by: number) => (one.live ? broken(one.text || " ", by, width) : inLines(one.text || " ", by));
    const lines = set_(to);
    const tail = one.kids.length ? TAIL : 0;
    if (one.side) {
      // (A way that wasn't taken is told by how it begins, whole when it is asked for.)
      one.folds = lines.length > 4;
      one.lines = one.folds && !opened.get(one.key) ? [...lines.slice(0, 2), more(lines.slice(2))] : lines;
    } else {
      one.folds = lines.length > HEAD + tail + 2;
      // (What was thought is folded until somebody wants to read it.)
      const shut = one.folds && !(opened.get(one.key) ?? (whole && !one.thought));
      if (shut && one.live) one.lines = [{ text: "…", at: -1, wide: 0 }, ...lines.slice(-HEAD - TAIL)];
      else if (shut) {
        one.lines = [...lines.slice(0, HEAD), more(lines.slice(HEAD, lines.length - tail)), ...lines.slice(lines.length - tail)];
      } else one.lines = lines;
    }
    const columned = run === "across" ? rows : Infinity; one.columns = columnsOf(one.lines, one.text, to, columned);
    const last = one.columns.at(-1)!, own = last.x + Math.ceil(Math.max(44, ...one.lines.slice(last.from, last.to).map((line) => line.wide)));
    const heads = over && run === "across" && !one.asks && one.kids.length ? over(one) : [];
    one.w = one.asks ? own + 2 * PAD : one.live ? last.x + to : Math.max(own, Math.min(480, heads.reduce((sum, text) => sum + width(text) * SMALL + 8, 0)));
    // (What runs under it is always a line or two ahead of what is being written, and never in its way.)
    const writes = one.live && run === "across", next = writes ? Math.min(one.lines.at(-1)!.wide > to * 0.33 ? 2 : 1, Math.max(0, rows - (last.to - last.from))) : 0;
    one.h = Math.max(...one.columns.map(({ from, to: end }) => Math.min(columned, end - from) + (end === one.lines.length ? next : 0))) * LINE + (one.asks ? 20 : 0);
    one.tall = writes ? Math.max(one.h, Math.min(rows, ahead[1]) * LINE) : one.h;
    one.stands = writes ? Math.max(1, Math.min(rows, ahead[0])) * LINE : one.h;
  }
  const all = run === "down" ? column(delta, (one) => set(one, one.side ? wide - ASIDE + TEXT : wide), picked) : (delta.all.forEach((one) => { one.side = false; set(one, wide); }), tidy(delta), delta.all);
  part(delta.first, FULL, run);
  if (run === "across") for (const one of all) one.y -= lift(one);
  const box = { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
  for (const one of all) { box.left = Math.min(box.left, one.x); box.top = Math.min(box.top, one.y); box.right = Math.max(box.right, one.x + one.w); box.bottom = Math.max(box.bottom, one.y + one.h); }
  if (run === "down" && all.length) { box.left = -12; box.right = TEXT + wide; }
  return all.length ? { ...box, all } : { left: 0, top: 0, right: 0, bottom: 0, all };
}
/** The line that stands for those that are folded away. */
const more = (lines: readonly Line[]): Line => ({ text: `${lines.reduce((sum, { text }) => sum + text.split(" ").filter(Boolean).length, 0)} more words`, at: -1, wide: 0 });

const TOOLS = 54;
/** Down one column, for a page that is taller than wide: the way that is being read, and where it parts the ways that
    weren't taken, each in a line or two. */
function column(delta: Delta, set: (one: Passage) => void, picked: string | null): Passage[] {
  const shown: Passage[] = [], follow = (one: Passage): number => one.kids.reduce((sum, kid) => sum + 1 + follow(kid), 0);
  let y = 0;
  for (let ways: readonly Passage[] = delta.first; ways.length;) {
    const main = ways.find(({ on }) => on) ?? null;
    for (const one of ways) {
      if (one === main) continue;
      one.side = true; one.after = follow(one); set(one);
      y += (headed(one) || one.after ? 32 : 14) + (one.key === picked ? TOOLS : 0);
      one.x = one.asks ? ASIDE - 26 : ASIDE; one.y = y; y += one.h;
      shown.push(one);
    }
    if (!main) break;
    main.side = false; main.after = 0; set(main);
    y += (main.asks ? 26 : headed(main) ? 34 : 14) + (ways.length > 1 ? 6 : 0) + (main.key === picked ? TOOLS : 0);
    main.x = main.asks ? -12 : TEXT; main.y = y; y += main.h;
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
    one.y = -(foot(one) - one.h + one.stands);
    reach.cover(at, at + one.w + GAP * 0.6, one.y - (headed(one) ? 24 : 0), one.y + one.tall + (one.asks ? 0 : 10));
    return reach;
  }
  function shift(one: Passage, by: number): void { one.y += by; for (const kid of one.kids) shift(kid, by); }

  const all = new Reach(), offs: number[] = [];
  delta.first.forEach((one, i) => { const own = settle(one, 0), by = i ? all.past(own, BESIDE) : 0; all.take(own, by); offs.push(by); });
  if (delta.first.length > 1) { const middle = offs.at(-1)! / 2; delta.first.forEach((one, i) => shift(one, offs[i] - middle)); }
}

/** Something is said over it: how likely it was, whose it is, what steered it, a note, its numbers. */
export const headed = (one: Passage): boolean => one.share !== null || one.steered !== null || one.name !== null || Boolean(one.note) || one.starred || one.thought || one.numbers;

/** How near the model came to writing something else at a word, from 0 (it never would have) to 1 (as likely, or likelier). */
export const undecided = ({ p, others }: Word): number => { const other = others?.[0]?.p ?? 0; return other <= 0 ? 0 : clamp(other / Math.max(p ?? 1, 1e-6), 0, 1); };
/** How far down a passage its stream is where it runs across the page. */
export const lineOf = (one: Passage): number => foot(one) + lift(one);
const foot = (one: Passage): number => (one.asks ? one.h / 2 : one.h + 10);
/** A wide stream reaches further up, so what stands on it stands that much higher. */
const lift = (one: Passage): number => (one.asks ? 0 : Math.max(0, one.half - 3) * 0.9);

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
export interface Label { /** What it says: as much of the passage as goes into its lines, up to the end of a phrase or a word. */ text?: string; wide: number; lines: number; /** How high it stands on the screen. */ tall: number; /** How far over the middle of its stream, and in from where the passage begins. */ over: number; inset: number }
/** The type a label is set in, against a passage's 16 px. */
const SMALL = 13 / 16 * 1.03, ROW = 17;

/** What has a place on the screen already, to be asked quickly whether something else would lie on it. */
class Taken {
  private cells = new Map<string, Set<Bounds>>();
  private at({ left, top, right, bottom }: Bounds): string[] { const keys: string[] = []; for (let i = Math.floor(left / 120); i <= right / 120; i += 1) for (let j = Math.floor(top / 120); j <= bottom / 120; j += 1) keys.push(`${i}:${j}`); return keys; }
  free(box: Bounds, but: Bounds | null = null): boolean { return !this.at(box).some((key) => { for (const own of this.cells.get(key) ?? []) if (own !== but && own.left < box.right && own.right > box.left && own.top < box.bottom && own.bottom > box.top) return true; return false; }); }
  add(box: Bounds): void { for (const key of this.at(box)) { const own = this.cells.get(key); if (own) own.add(box); else this.cells.set(key, new Set([box])); } }
  drop(box: Bounds): void { for (const key of this.at(box)) this.cells.get(key)?.delete(box); }
}

const setAt = new WeakMap<(text: string) => number, Map<string, { n: number; split: boolean }>>(), saidAt = new WeakMap<(text: string) => number, Map<string, string>>();

/** Which passages are told by a label at this zoom. What matters most goes first, and the rest where there is still room:
    all of them are gone through, on the screen or not, so that none comes or goes when the loom is only moved. Once each
    has its line, those that are cut take what room is left over them. */
export function labels(all: readonly Passage[], { zoom: z, run, measure, first, across: whole, slim = 1 }: { zoom: number; run: Run; measure: (text: string) => number; first: Passage | null; /** How wide the screen is, for one column. */ across: number; /** How much of their width the streams are drawn with. */ slim?: number }): Map<string, Label> {
  const out = new Map<string, Label>(), taken = new Taken(), streams = new Taken(), column = run === "down";
  const weight = (one: Passage) => (one.asks ? (one.on ? 0 : 3) : one === first ? 1 : one.starred || one.note ? 2 : one.on ? 4 : 6 - (one.share ?? 1)) + (one.kids.length || one.asks ? 0 : -0.4);
  const flat = (one: Passage) => one.text.slice(0, 200).replace(/\n/g, " ");
  /** Half a stream's width on the screen. */
  const half = (one: Passage) => Math.max(1, one.half * slim * z), over = (one: Passage) => half(one) + 5;
  /** (Clear of its own stream, where that comes down to it from above.) */
  const inset = (one: Passage) => (!column && one.up && one.up.y + lineOf(one.up) < one.y + lineOf(one) - 1 ? 7 : 0);
  if (!column) for (const one of all) {
    const line = streamOf(one, run, [one.x - 60, one.y + lineOf(one)]), thick = half(one);
    for (let i = 0; i < line.length - 1; i += 4) { const some = line.slice(i, i + 5), xs = some.map(([x]) => x * z), ys = some.map(([, y]) => y * z); streams.add({ left: Math.min(...xs) - 1, top: Math.min(...ys) - thick, right: Math.max(...xs) + 1, bottom: Math.max(...ys) + thick }); }
  }
  const boxOf = (one: Passage, { wide, tall }: Label): Bounds => {
    const asks = one.asks, x = asks && !column ? (one.x + one.w / 2) * z - wide / 2 : one.x * z + inset(one), y = asks || column ? (one.y + one.h / 2) * z - tall / 2 : (one.y + lineOf(one)) * z - over(one) - tall;
    return { left: x - (asks || column ? 5 : 3), top: y - 1, right: x + wide + 5, bottom: y + tall + 1 };
  };
  const tell = (one: Passage, own: Label): Bounds => { const box = boxOf(one, own); taken.add(box); out.set(one.key, own); return box; };
  const rest: [Passage, number, Bounds | null][] = [], open = (box: Bounds, but: Bounds | null) => taken.free(box, but) && streams.free(box);
  let known = setAt.get(measure);
  if (!known || known.size > 20_000) setAt.set(measure, (known = new Map()));
  /** How many lines a text takes at a width, and whether a word of it is wider than that. */
  const sets = (text: string, wide: number) => { const key = `${Math.round(wide)}|${text}`; let own = known.get(key); if (!own) { const lines = broken(text, wide / SMALL, measure); known.set(key, (own = { n: lines.length, split: lines.some((line, i) => i > 0 && line.at > 0 && text[line.at - 1] !== " ") })); } return own; };
  for (const one of all.map((own) => [weight(own), own] as const).sort((a, b) => a[0] - b[0]).map(([, own]) => own)) {
    // (A word or two of it says nothing.)
    if (!/[\p{L}\p{N}]{2}/u.test(one.text)) continue;
    const text = flat(one), full = measure(text) * SMALL;
    if (one.asks && !column) {
      // A question is told whole where it can be, on two lines if it is long.
      const one_ = (wide: number): Label => ({ wide, lines: 1, tall: 24, over: 0, inset: 0 });
      let ways: Label[] = [one_(Math.ceil(Math.min(full + 20, Math.max(one.w * z, 116))))];
      if (full + 20 > ways[0].wide) { let to = Math.max(96, full / 2 + 6); while (to < 190 && sets(text, to).n > 2) to += 8; ways = [{ wide: Math.ceil(Math.min(190, to) + 20), lines: 2, tall: 2 * ROW + 7, over: 0, inset: 0 }, ...ways]; }
      const own = ways.find((way) => taken.free(boxOf(one, way)));
      if (own) tell(one, own);
      continue;
    }
    const lines = column ? 1 : clamp(Math.floor((one.h * z + 4) / ROW), 1, 3), wide = Math.ceil(Math.min(column ? whole - one.x * z : one.w * z + (one.kids.length ? 0 : 36), full + (one.asks ? 20 : 1)));
    const own: Label = { wide, lines, tall: one.asks ? 24 : Math.min(lines, Math.ceil(full / wide)) * ROW, over: over(one), inset: inset(one) };
    if (column && !taken.free(boxOf(one, own))) continue;
    if (!column && (wide < Math.min(full, 62) || !open(boxOf(one, own), null))) { rest.push([one, full, null]); continue; }
    const box = tell(one, own);
    if (!column && full > wide * lines * 0.96) rest.push([one, full, box]);
  }
  for (let [one, full, box] of rest) {
    let own = out.get(one.key) ?? null;
    // One that is short of room on its own stream reaches past the end of it, or takes what little there is.
    for (let wide = Math.ceil(Math.min(full + 1, 118)); !own && wide >= Math.min(full, 54); wide -= 8) { const next: Label = { wide, lines: 1, tall: ROW, over: over(one), inset: inset(one) }; if (open(boxOf(one, next), null)) { own = next; box = tell(one, own); } }
    if (!own) continue;
    // As much of it as there is room for: over up to four lines, and past its own stream, as long as nothing is in the way.
    const text = flat(one);
    let best = own, most = 0;
    for (let lines = 1; lines <= 4; lines += 1) for (let wide = own.wide; wide <= Math.min(230, full + 9); wide += 8) {
      const now = sets(text, wide), next: Label = { wide: Math.min(wide, Math.ceil(full + 1)), lines, tall: Math.min(lines, now.n) * ROW, over: over(one), inset: inset(one) };
      if (!open(boxOf(one, next), box)) break;
      if (now.split && lines > 1) continue;
      const shown = Math.min(1, lines / now.n) - 0.03 * lines - wide * 0.0004;
      if (shown > most) { most = shown; best = next; }
      if (now.n <= lines) break;
    }
    if (best !== own) { taken.drop(box!); tell(one, best); }
  }
  let told = saidAt.get(measure);
  if (!told || told.size > 20_000) saidAt.set(measure, (told = new Map()));
  for (const one of all) {
    const own = out.get(one.key);
    if (!own) continue;
    const text = flat(one), wide = own.wide - (one.asks ? 20 : 0), key = `${Math.round(wide)}|${own.lines}|${text}`, fits = (part: string) => (own.lines === 1 ? measure(part) * SMALL <= wide : broken(part, wide / SMALL, measure).length <= own.lines);
    let said = told.get(key);
    if (said === undefined) { said = endsWell(text, fits, true); told.set(key, (said = fits(said) && (said === text || said.length > 6) ? said : "")); }
    if (said) own.text = said; else out.delete(one.key);
  }
  return out;
}

// ---- the stream -----------------------------------------------------------------------------------------------

/** Where a passage is now, and how far down it its stream is: it may be on its way to its place. */
export type Spot = (one: Passage) => readonly [x: number, y: number, down: number];
export const settled: Spot = (one) => [one.x, one.y, lineOf(one)];

/** Where the stream comes into a passage and where it leaves it. */
function wayThrough(one: Passage, run: Run, spot: Spot): [Point, Point] {
  const [x, y, down] = spot(one), { w, h } = one;
  // Down one column it runs along the text; a way not taken turns off beside its own.
  if (run === "down") return one.side ? [[ASIDE - 14, y + 12], [ASIDE - 14, y + h]] : [[0, y], [0, y + h]];
  // An answer stands on its stream like a line of writing on a rule; a question lies in it.
  const level = y + down;
  return one.asks ? [[x, level], [x + w, level]] : [[x - 10, level], [x + (one.kids.length ? w + 12 : Math.max(40, w)), level]];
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
// ---- ways that weren't taken ------------------------------------------------------------------------------------

/** A word the model nearly wrote, as the beginning of a way of its own. It leaves the stream under the column its place is
    in, as far along that as its place is in what stands there, and like everything else that was written it stands on
    what flows under it. */
export interface Byway { key: string; one: Passage; /** The passage's word it would have stood for. */ n: number; id: number; text: string; p: number; /** Where it leaves the stream, from where the passage begins. */ x: number; wide: number }
/** How far along its word begins, and how far under the stream it leaves its own is. */
export const OFF = 58, UNDER = 46;
/** (As much as says more than chance would: from there on it is a way the model might well have gone.) */
const NEARLY = 0.4;
/** Little words say little about another way. */
const LITTLE = new Set("a an and are as at be but by for from had has have he her his i if in into is it its me my no not of on or our she so than that the their them then there these they this those to was we were what when which while who will with would you your".split(" "));
/** The tokens after which a word has gone on: the first piece of a word is no word. */
const begun = new WeakMap<readonly Word[], number[]>();
function piecesIn(words: readonly Word[]): number[] { let own = begun.get(words); if (!own) begun.set(words, (own = words.flatMap(({ id }, i) => (id !== null && /^[\p{L}\p{N}]/u.test(words[i + 1]?.text ?? "") ? [id] : [])))); return own; }

/** The strongest of them on the way that is read, wherever there is room under its stream: nothing moves for them. */
export function byways(all: readonly Passage[], run: Run, { wide, measure, most = 2 }: { wide: number; measure: (text: string) => number; /** So many to a column. */ most?: number }): Byway[] {
  if (run === "down") return [];
  const taken = new Taken(), out: Byway[] = [], pieces = new Set(all.flatMap(({ words }) => piecesIn(words)));
  for (const one of all) {
    taken.add({ left: one.x - 12, top: one.y - (headed(one) ? 28 : 4), right: one.x + one.w + 12, bottom: one.y + one.h + (one.asks ? 8 : 12 + one.half) });
    const line = streamOf(one, run, [one.x - 60, one.y + lineOf(one)]).slice(0, -1);
    for (let i = 0; i < line.length - 1; i += 4) { const some = line.slice(i, i + 5), xs = some.map(([x]) => x), ys = some.map(([, y]) => y); taken.add({ left: Math.min(...xs) - 8, top: Math.min(...ys) - one.half - 8, right: Math.max(...xs) + 8, bottom: Math.max(...ys) + one.half + 8 }); }
  }
  for (const one of all) {
    if (!one.on || one.role !== "assistant" || one.live || one.lines.some(({ at }) => at < 0)) continue;
    const level = one.y + lineOf(one), said = new Set<string>();
    for (const { x, from, to } of one.columns) {
      const first = one.lines[from].at, last = one.lines[to - 1], end = Math.max(first + 1, last.at + last.text.length), room = Math.min(wide, one.w - x);
      const some = one.words.flatMap((word, n) => {
        const other = word.others?.[0], text = other?.text.trim() ?? "", start = one.starts[n], much = undecided(word);
        if (!n || !other || word.raw === null || start < first || start >= end || much < NEARLY || !/^\s/.test(other.text) || !/^[\p{L}\p{N}][\p{L}\p{N}'’-]*$/u.test(text) || LITTLE.has(text.toLowerCase()) || pieces.has(other.id)) return [];
        // (Another ending of the same word, or the first piece of one, is no other way.)
        let to = n + 1;
        while (to < one.words.length && /^[\p{L}\p{N}]/u.test(one.words[to].text)) to += 1;
        const here = one.words.slice(n, to).map((some) => some.text).join("").trim().toLowerCase(), there = text.toLowerCase();
        if (here.startsWith(there) || there.startsWith(here)) return [];
        return [{ n, id: other.id, text, p: other.p, x: x + ((start - first) / (end - first)) * room, wide: Math.ceil(measure(text)), rank: much * Math.min(1, 0.4 + text.length * 0.12) }];
      }).sort((a, b) => b.rank - a.rank);
      let many = 0;
      for (const { rank: _, ...way } of some) {
        if (many >= most) break;
        const left = one.x + way.x, box = { left: left + 14, top: level + 12, right: left + OFF + way.wide + 52, bottom: level + UNDER + 8 };
        if (said.has(way.text.toLowerCase()) || !taken.free(box)) continue;
        taken.add(box); said.add(way.text.toLowerCase()); many += 1;
        out.push({ key: `${one.key}~${one.from + way.n}`, one, ...way });
      }
    }
  }
  return out;
}
/** The way of one, from the middle of the stream it leaves. */
export function bywayOf({ x, wide }: Byway, [from, level]: Point): Point[] { const at = from + x; return [...bezier([at, level], [at + OFF * 0.5, level], [at + OFF * 0.36, level + UNDER], [at + OFF, level + UNDER], 18), [at + OFF + wide + 40, level + UNDER]]; }

/** A passage's stream in pieces, one under each of its columns: a course is told at a few dozen places, too few for one that
    is long. (The pieces there are stay as they are when a passage that is being written goes on into another column.) */
export const piecesOf = (one: Passage, run: Run): number => (run === "across" ? one.columns.length : 1);
export function partsOf(one: Passage, run: Run, line: readonly Point[]): Point[][] {
  if (piecesOf(one, run) < 2) return [[...line]];
  const [end, level] = line.at(-1)!, left = line.at(-2)![0] + 10, cuts = one.columns.slice(1).map(({ x }) => left + x - GUTTER / 2);
  return [[...line.slice(0, -1), [cuts[0], level]], ...cuts.map((x, i): Point[] => [[x, level], [cuts[i + 1] ?? end, level]])];
}
