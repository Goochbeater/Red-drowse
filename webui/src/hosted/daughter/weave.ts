// Where everything hangs on the loom. A conversation is a tree of passages: each line put to Daughter and each verse it wrote,
// cut wherever something else was once made to follow. All of it is hung up at once, each passage by a thread from the one it
// goes on from. Daughter's characters are written downward, so there the threads hang down, and a passage is set in columns
// from right to left; read in English, the loom is turned on its side: the threads run across, with the words along them and
// the characters hanging below.
//
// A loom of this kind is janus's idea (generative.ink/posts/loom-interface-to-the-multiverse), and what can be done with this
// one (ask for so many ways on from any place, follow them, go back up, cut) follows transkatgirl's Tapestry Loom
// (github.com/transkatgirl/Tapestry-Loom). The threads are placed as in Reingold and Tilford's "Tidier Drawings of Trees"
// (1981), which keeps each where it was when another is taken up.
import { columns } from "./columns";
import { BREAK, LETTERS, ends } from "./mind/letters";
import type { Way } from "./mind/writer";
import { neuron } from "./neurons";
import type { Knot } from "./talk.svelte";

export type Run = "down" | "across";

/** A character on a thread. */
export interface Bead {
  key: string;
  /** Which of its passage's it is. */
  i: number;
  id: number;
  tone: number;
  piece: Piece;
  /** Where it hangs, from where its passage's thread comes in; how large it is written; and how wide its petal is. */
  x: number;
  y: number;
  size: number;
  bloom: number;
  /** What it hangs from, if that is another. */
  over: Bead | null;
  /** How far along its passage it comes, from 0 to 1. */
  at: number;
}
/** A passage, and its thread. */
export interface Piece {
  key: string;
  /** Which knot of the conversation it is, and from which of its characters on. */
  knot: number;
  first: number;
  who: Knot["who"];
  ids: readonly number[];
  /** It is on the way that the page shows. */
  on: boolean;
  /** One that hasn't been gone, only might be: which of those it is. */
  ghost: number;
  /** How likely it was to go this way, where that is known; under 0 where it isn't. */
  share: number;
  /** What it says in English, whichever way the loom runs, or "" while that isn't known; and that in lines, where it is read so. */
  says: string;
  lines: string[];
  beads: Bead[];
  /** Where its thread comes in, how far that has run by itself till then, how far it runs from there, where it goes on from,
   * and where it divides. */
  x: number;
  y: number;
  lead: number;
  long: number;
  end: readonly [number, number];
  fork: readonly [number, number] | null;
  /** What it covers: left, top, right, bottom. */
  box: readonly [number, number, number, number];
  up: Piece | null;
  kids: Piece[];
  /** Its place among those that go on from the same one. */
  order: number;
}
/** A character that is held, to see what else might stand there. */
export interface Held { knot: number; at: number; ways: readonly Way[] }

interface Hanging {
  knots: ReadonlyMap<number, Knot>;
  path: readonly Knot[];
  run: Run;
  /** How wide a line of English may be, how many characters a column may have, and in how many ranks many ways from one place
   * may stand. */
  wide: number;
  tall: number;
  ranks?: number;
  held?: Held | null;
  /** What some characters say in English ("" while that isn't known), or a phrase that breaks off, and how long a line of it is. */
  say?: (ids: readonly number[]) => string;
  part?: (ids: readonly number[]) => string;
  measure?: (text: string) => number;
}

/** How far apart lines of English are, characters that hang below them, petals that are shut, and characters in columns. */
export const LINE = 22, HUNG = 20, SHUT = 12, DOWN = 27, COLUMN = 31;
const UNDER = 18, NEXT = 25, TWIG = 20;
/** As many ways from one place as stand side by side; more stand in ranks, the threads of those behind passing between the ones in
 * front, with this much room from rank to rank. */
const BESIDE = 10, RANK = 34;

/** How far to either side something reaches, step by step along the threads. */
const STEP = 14;
class Reach {
  private lo: number[] = [];
  private hi: number[] = [];
  cover(from: number, to: number, lo: number, hi: number) {
    for (let n = Math.max(0, Math.floor(from / STEP)); n <= to / STEP; n += 1) { this.lo[n] = Math.min(this.lo[n] ?? lo, lo); this.hi[n] = Math.max(this.hi[n] ?? hi, hi); }
  }
  /** How far over something has to be for there to be room between this and it. */
  past(other: Reach, room: number) {
    let by = -Infinity;
    other.lo.forEach((lo, n) => { if (this.hi[n] !== undefined) by = Math.max(by, this.hi[n] - lo + room); });
    return by;
  }
  take(other: Reach, by: number) { other.lo.forEach((lo, n) => { this.lo[n] = Math.min(this.lo[n] ?? Infinity, lo + by); this.hi[n] = Math.max(this.hi[n] ?? -Infinity, other.hi[n] + by); }); }
  move(by: number) { this.lo.forEach((_, n) => { this.lo[n] += by; this.hi[n] += by; }); }
}

/** Break a line of English in as few lines as it takes, of about one length. */
export function broken(text: string, wide: number, measure: (text: string) => number): string[] {
  const words = text.split(" ").filter(Boolean), set = (most: number) => {
    const lines: string[] = [];
    for (const word of words) { const last = lines.at(-1); if (last !== undefined && measure(`${last} ${word}`) <= most) lines[lines.length - 1] = `${last} ${word}`; else lines.push(word); }
    return lines;
  };
  const lines = set(wide);
  if (lines.length < 2) return lines;
  let least = measure(text) / lines.length, most = wide;
  while (most - least > 6) { const try_ = (least + most) / 2; if (set(try_).length > lines.length) least = try_; else most = try_; }
  return set(most);
}

const loose = (id: number) => id === BREAK || "， ".includes(LETTERS[id]);
/** The characters of a phrase that isn't finished yet. */
function unfinished(ids: readonly number[]) { let from = ids.length; while (from > 0 && !ends(ids[from - 1]) && !loose(ids[from - 1])) from -= 1; return ids.slice(from); }

export function woven({ knots, path, run, wide, tall, ranks = 1, held, say, part, measure = (text) => text.length * 8 }: Hanging): Piece[] {
  const across = run === "across", kidsOf = new Map<number | null, Knot[]>(), pieces: Piece[] = [];
  for (const knot of knots.values()) { const list = kidsOf.get(knot.up); if (list) list.push(knot); else kidsOf.set(knot.up, [knot]); }

  /** What a passage says. A phrase that began before it is said from its beginning; one that it leaves open, as far as it goes. */
  function told(all: readonly number[], open: boolean): string {
    if (!say) return "";
    const tail = open ? unfinished(all) : [], whole = all.slice(0, all.length - tail.length), out: string[] = [];
    let from = 0;
    whole.forEach((id, i) => {
      if (!ends(id) && i < whole.length - 1) return;
      const one = whole.slice(from, i + 1);
      from = i + 1;
      if (one.every((of) => ends(of) || loose(of))) return;
      const said = say(one);
      out.push(said && (/[.?!…]$/.test(said) ? said : `${said}.`));
    });
    if (tail.length) out.push(part?.(tail) ?? "");
    if (out.includes("")) return "";
    return out.join(" ") + (tail.length ? "…" : "");
  }

  /** Hang a passage's characters on its thread. Read in English, only those on the way that is shown are open: along the others
   * their petals are shut, and the words are what there is to read. */
  const ranked = (count: number) => Math.max(1, Math.min(ranks, Math.ceil(count / BESIDE)));
  function string(piece: Piece, tones: readonly number[], keys: (i: number) => string, text: string, most: number) {
    const { ids } = piece, wide = most, seen = ids.map((_, i) => i).filter((i) => ids[i] !== BREAK && !(ids[i] >= 0 && LETTERS[ids[i]] === " "));
    const bead = (i: number, x: number, y: number, size: number, bloom: number): Bead => ({ key: keys(i), i, id: ids[i], tone: neuron(tones[i] ?? -1)?.kind ?? 5, piece, x, y, size, bloom, over: null, at: seen.length > 1 ? seen.indexOf(i) / (seen.length - 1) : 0 });
    if (across) {
      piece.lines = text ? broken(text, wide, measure) : [];
      const words = piece.lines.length ? Math.max(...piece.lines.map(measure)) : seen.length ? Math.min(wide, Math.max(56, seen.length * 24)) : 24, open = piece.on || piece.ghost >= 0;
      // (In as many rows as they take, of about one length: a last one or two are not left to hang by themselves.)
      const rows = open ? Math.ceil((seen.length * HUNG) / (wide * 1.12)) : 0, row = Math.max(1, Math.ceil(seen.length / Math.max(1, rows))), apart = Math.min(HUNG, wide / row);
      piece.long = Math.max(words, open ? row * apart : Math.min(wide, seen.length * SHUT)) + 12;
      const shut = Math.min(SHUT, (piece.long - 12) / Math.max(1, seen.length));
      piece.beads = seen.map((i, n) => (open ? bead(i, 4 + ((n % row) + 0.5) * apart, UNDER + Math.floor(n / row) * NEXT, 15, 27) : bead(i, 5 + (n + 0.5) * shut, n % 2 ? 1.6 : -1.2, 0, Math.min(13, shut * 1.15))));
      if (open) piece.beads.forEach((one, n) => { one.over = piece.beads[n - row] ?? null; });
      return { lo: -Math.max(1, piece.lines.length) * LINE - 9, hi: rows ? UNDER + (rows - 1) * NEXT + 14 : 8, out: 0 };
    }
    const { cells, count } = columns(ids, tall, 5), top = count > 1 ? TWIG : 8, foot = new Map<number, Bead>();
    piece.beads = cells.filter(({ i }) => LETTERS[ids[i]] !== " ").map(({ i, col, row }) => {
      const one = bead(i, ((count - 1) / 2 - col) * COLUMN, top + (row + 0.5) * DOWN, 20, 38);
      one.over = foot.get(col) ?? null;
      foot.set(col, one);
      return one;
    });
    const half = (Math.max(1, count) * COLUMN) / 2 + 2, last = foot.get(count - 1);
    piece.long = Math.max(top, ...piece.beads.map(({ y }) => y + DOWN / 2)) + 6;
    // (It goes on from the foot of its last column, which is the leftmost.)
    piece.end = [last?.x ?? 0, last ? last.y + DOWN / 2 + 2 : 10];
    return { lo: -half, hi: half, out: ((Math.max(1, count) - 1) / 2) * COLUMN };
  }

  const shape = new Map<Piece, { lo: number; hi: number; out: number; from: number; split: boolean; centre: Piece | null }>();
  function gather(knot: Knot, up: Piece | null, before: readonly number[], order: number, most: number): Piece[] {
    const on = path.includes(knot), at = held?.knot === knot.id ? held.at : -1, kids = kidsOf.get(knot.id) ?? [];
    const make = (of: { first: number; ids: readonly number[]; ghost?: number; share?: number; on?: boolean }, to: Piece | null, n: number): Piece => {
      const start = (knot.from ?? 0) + of.first, ghost = of.ghost ?? -1;
      const piece: Piece = { key: ghost >= 0 ? `way ${ghost}` : `${knot.of ?? knot.id}:${start}`, knot: knot.id, first: of.first, who: knot.who, ids: of.ids, on: of.on ?? on, ghost, share: of.share ?? -1, says: "", lines: [], beads: [], x: 0, y: 0, lead: 0, long: 0, end: [0, 0], fork: null, box: [0, 0, 0, 0], up: to, kids: [], order: n };
      pieces.push(piece);
      return piece;
    };
    const finish = (piece: Piece, tones: readonly number[], lead: readonly number[], open: boolean, split: boolean) => {
      const own = piece.who === "you" ? (knot.said ?? (piece.ids.length ? told(piece.ids, false) : "")) : told([...lead, ...piece.ids], open);
      piece.says = own;
      const size = string(piece, tones, piece.ghost >= 0 ? (i) => `way ${piece.ghost}:${i}` : (i) => `${knot.of ?? knot.id}:${(knot.from ?? 0) + piece.first + i}`, own, most);
      shape.set(piece, { ...size, from: 0, split, centre: null });
    };
    // (In ranks, they are given shorter lines.)
    const tie = (piece: Piece, lead: readonly number[]) => { let n = piece.kids.length; const room = ranked(kids.length) > 1 ? Math.min(wide, 400) : wide; for (const kid of kids) for (const one of gather(kid, piece, kid.who === "it" ? lead : [], n, room)) { piece.kids.push(one); n += 1; } };
    const goes = kids.some(({ who }) => who === "it"), split = kids.some(({ from }) => from !== undefined);
    if (at < 0) {
      const piece = make({ first: 0, ids: knot.ids }, up, order), all = [...before, ...knot.ids];
      finish(piece, knot.by ?? [], before, knot.who === "it" && goes, split);
      tie(piece, unfinished(all));
      return [piece];
    }
    // It is held: it divides there for as long as it is, and what might have been said hangs to either side of what was.
    const { ways } = held!, others = ways.filter(({ ids }) => ids[0] !== knot.ids[at]), share = ways.find(({ ids }) => ids[0] === knot.ids[at])?.share ?? -1;
    const head = at > 0 ? make({ first: 0, ids: knot.ids.slice(0, at) }, up, order) : null, lead = unfinished([...before, ...knot.ids.slice(0, at)]);
    if (head) finish(head, knot.by ?? [], before, true, true);
    const rest = make({ first: at, ids: knot.ids.slice(at), share }, head ?? up, 0);
    finish(rest, (knot.by ?? []).slice(at), lead, goes, split);
    const ghosts = others.map((way, n) => { const one = make({ first: at, ids: way.ids, ghost: n, share: way.share, on: false }, head ?? up, 0); finish(one, way.by, lead, false, false); return one; });
    const list = [...ghosts.filter((_, n) => n % 2).reverse(), rest, ...ghosts.filter((_, n) => n % 2 === 0)];
    tie(rest, unfinished([...lead, ...knot.ids.slice(at)]));
    if (!head) return list;
    head.kids = list;
    head.kids.forEach((kid, n) => { kid.order = n; });
    shape.get(head)!.centre = rest;
    return [head];
  }

  /** How long a thread is before those that go on from one place have spread. */
  const spread = (count: number) => (across ? (count === 1 ? 44 : 56 + Math.min(150, count * 9)) : count === 1 ? 36 : 50 + Math.min(110, count * 8));
  // Along the threads: those that answer one line begin side by side, and what follows any of them begins past them all, so
  // that nothing that hangs there is pushed out of its place. Only where a verse was cut does it go on at once.
  function run_(kids: readonly Piece[], from: number) {
    const deep = kids.some(({ ghost }) => ghost >= 0) ? 1 : ranked(kids.length), begins = [0];
    for (let rank = 0; rank < deep; rank += 1) begins.push(begins[rank] + Math.max(0, ...kids.filter((_, n) => n % deep === rank).map(({ long }) => long)) + RANK);
    kids.forEach((kid, n) => { kid.lead = begins[n % deep]; });
    const past = from + begins[deep] - RANK;
    for (const kid of kids) {
      const own = shape.get(kid)!;
      own.from = from + kid.lead;
      if (kid.kids.length) run_(kid.kids, (own.split ? own.from + kid.long : past) + spread(kid.kids.length));
    }
  }
  // And across them: each as near the one before it as there is room, and what they go on from in the middle.
  const aside = new Map<Piece, number>();
  function place(piece: Piece): Reach {
    const own = shape.get(piece)!, reach = new Reach(), { kids } = piece;
    if (kids.length) {
      const all = new Reach(), at: number[] = [];
      kids.forEach((kid, n) => { const one = place(kid), by = n ? all.past(one, across ? 11 : 24) : 0; at.push(by); all.take(one, by); });
      const centre = own.centre ? at[kids.indexOf(own.centre)] : (at[0] + at.at(-1)!) / 2, over = own.out - centre, begin = shape.get(kids[0])!.from - kids[0].lead;
      kids.forEach((kid, n) => aside.set(kid, at[n] + over));
      reach.take(all, over);
      reach.cover(begin - spread(kids.length) * 0.55, begin, at[0] + over, at.at(-1)! + over);
      reach.cover(own.from + piece.long, begin - spread(kids.length) * 0.55, own.out - 5, own.out + 5);
    }
    reach.cover(own.from, own.from + piece.long, own.lo, own.hi);
    if (piece.lead) reach.cover(own.from - piece.lead, own.from, -2, 2);
    return reach;
  }
  const roots = (kidsOf.get(null) ?? []).map((knot) => gather(knot, null, [], 0, wide)), all = new Reach();
  let middle = 0;
  roots.forEach((list, n) => {
    run_(list, 0);
    for (const root of list) { const one = place(root), by = n || list.indexOf(root) ? all.past(one, across ? 74 : 90) : 0; aside.set(root, by); all.take(one, by); if (root.on) middle = by; }
  });
  // (Counted from right to left, where the columns are.)
  const set = (piece: Piece, over: number) => {
    const own = shape.get(piece)!, b = over + aside.get(piece)!, { from, lo, hi, out } = own;
    [piece.x, piece.y] = across ? [from, b] : [-b, from];
    piece.end = across ? [from + piece.long, b] : [piece.x + piece.end[0], from + piece.end[1]];
    piece.box = across ? [from, b + lo, from + piece.long, b + hi] : [-b - hi, from, -b - lo, from + piece.long];
    if (piece.kids.length) { const at = shape.get(piece.kids[0])!.from - piece.kids[0].lead - spread(piece.kids.length); piece.fork = across ? [Math.max(at, piece.end[0]), b + out] : [piece.end[0], Math.max(at, piece.end[1])]; }
    for (const kid of piece.kids) set(kid, b);
  };
  for (const list of roots) for (const root of list) set(root, -middle);
  return pieces;
}
