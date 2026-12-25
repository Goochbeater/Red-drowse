// The conversation, kept as what it is: a tree. Every line put to Daughter and every verse it wrote is a knot in it, tied to
// the one it follows, and a verse that is taken up again half way is cut there in two. What the page shows is the path down
// it that was looked at last. It is kept in this browser and nowhere else.
import { daughter } from "./mind/client.svelte";
import { BREAK, LETTERS, START, ends, isMark, numbered } from "./mind/letters";
import type { Ribbon, Stroke, Verse } from "./mind/writer";
import { neuron } from "./neurons";

/** A neuron that is tied: how far open (1) or shut (-1). */
interface Tied { n: number; want: number }
/** The same with its measures, as the engine asks for it. */
export const ribbons = (tied: readonly Tied[] | undefined): Ribbon[] => (tied ?? []).flatMap(({ n, want }) => { const one = neuron(n); return one && want ? [{ n, want, most: one.max, bears: one.bears * one.max }] : []; });

export interface Knot {
  id: number;
  up: number | null;
  who: "you" | "it";
  ids: number[];
  /** What the visitor wrote, where that wasn't in Daughter's own characters. */
  said?: string;
  /** And how its characters read, where they couldn't say quite that. */
  reads?: string;
  /** For each character of a verse, how likely it was and the neuron that did most for it. */
  p?: number[];
  by?: number[];
  /** The temperature it was written at, the seed it was drawn with, and the ribbons that were tied. */
  wind?: number;
  seed?: number;
  tied?: readonly Tied[];
  /** The one after it that was looked at last. */
  on?: number;
  /** It goes on from a verse that was whole already. */
  adds?: boolean;
  /** Where one was cut in two, the knot that it was once part of, and from which character. */
  of?: number;
  from?: number;
}
/** Where on the screen a line comes from as it is sent: each of its characters, and what was typed in English; and, if it is on its way
 * already, for how much longer, ms. */
export interface Start { letters: From[]; line: From | null; goes?: number }
interface From { x: number; y: number; size: number; /** How it is turned there, in degrees. */ tilt?: number }
/** A line and the verse that answers it, which may be tied together from several knots. */
export interface Turn { you: Knot; its: Knot[] }

const KEPT = "daughter.talk", MOST = 600;
/** How many ways it may be asked to go on from one place, and how many it writes at a time, so that the first are there at once. */
export const WAYS = 48;
const BATCH = 8;
/** Of how many drafts at the most it chooses what to show, in as long as it may take. */
const DRAFTS = 400;
/** How many poems are kept, with the one that is being written. */
const POEMS = 12;

class Talk {
  knots = $state.raw<ReadonlyMap<number, Knot>>(new Map());
  /** The first line looked at last. */
  first = $state<number | null>(null);
  /** It has been asked, and hasn't begun to answer. */
  thinking = $state(false);
  /** It couldn't be asked: its weights didn't come. */
  failed = $state(false);
  /** The wind: the temperature it writes at. */
  wind = $state(0.85);
  /** How many characters a verse may have. */
  longest = $state(80);
  /** The first seed, where the visitor has given one. */
  seed = $state<number | null>(null);
  /** A ribbon only raises or lowers its neuron. */
  bare = $state(false);
  /** What is shown is chosen from many drafts, by how much each has to do with the line; or else it is whatever it drew first. */
  heeds = $state(true);
  /** How many ways it goes on from a place, unless that one is given its own number. */
  ways = $state(6);
  /** The neurons that are tied, the last first. */
  tied = $state.raw<readonly Tied[]>([]);
  /** What has just been written and is still to be seen being written, by its knot. */
  fresh = $state.raw<{ knot: number; strokes: Stroke[]; quick: boolean } | null>(null);
  private last = 0;
  private asked = 0;

  constructor() {
    try {
      const kept = JSON.parse(localStorage.getItem(KEPT) ?? "null") as { knots: Knot[]; first: number | null; wind: number; longest?: number; seed?: number | null; bare?: boolean; heeds?: boolean; ways?: number; tied?: Tied[] } | null;
      if (!kept?.knots.every(({ id, ids }) => Number.isInteger(id) && Array.isArray(ids) && ids.every((one) => one >= 0 && one < LETTERS.length))) return;
      this.knots = new Map(kept.knots.map((knot) => [knot.id, knot]));
      this.first = kept.first;
      this.wind = Math.min(1.6, Math.max(0.1, kept.wind || 0.85));
      this.longest = Math.min(160, Math.max(8, Math.round(kept.longest || 80)));
      this.seed = Number.isInteger(kept.seed) ? kept.seed! >>> 0 : null;
      this.bare = kept.bare === true;
      this.heeds = kept.heeds !== false;
      this.ways = Math.min(WAYS, Math.max(1, Math.round(kept.ways || 6)));
      this.tied = (kept.tied ?? []).filter(({ n, want }) => neuron(n) && Math.abs(want) <= 1);
      this.last = Math.max(0, ...this.knots.keys());
    } catch { /* nothing kept, or nothing that can be read */ }
    addEventListener("pagehide", () => { if (this.keeping) this.store(); });
  }
  /** (Once the hand rests: a slider would have it all written out again at every step.) */
  private keeping = 0;
  private keep() { clearTimeout(this.keeping); this.keeping = window.setTimeout(() => this.store(), 300); }
  private store() {
    clearTimeout(this.keeping);
    this.keeping = 0;
    try { localStorage.setItem(KEPT, JSON.stringify({ knots: [...this.knots.values()], first: this.first, wind: this.wind, longest: this.longest, seed: this.seed, bare: this.bare, heeds: this.heeds, ways: this.ways, tied: this.tied })); } catch { /* it isn't kept, then */ }
  }
  private change(change: (knots: Map<number, Knot>) => void) {
    // (Once anything else is done, what was cut off is gone.)
    this.off = null;
    const knots = new Map(this.knots);
    change(knots);
    this.knots = knots;
    this.keep();
  }

  /** The knots after one, in their order. */
  after(id: number | null) { return [...this.knots.values()].filter(({ up }) => up === id); }
  /** The path that is looked at. */
  readonly path = $derived.by(() => {
    const out: Knot[] = [];
    for (let at = this.first === null ? undefined : this.knots.get(this.first); at && out.length < MOST; at = at.on === undefined ? undefined : this.knots.get(at.on)) out.push(at);
    return out;
  });
  readonly turns = $derived.by(() => {
    const out: Turn[] = [];
    for (const knot of this.path) if (knot.who === "you") out.push({ you: knot, its: [] }); else out.at(-1)?.its.push(knot);
    return out;
  });
  /** Everything on the way down to a knot, as Daughter reads it. */
  way(to: number | null): number[] {
    const up: Knot[] = [];
    for (let at = to === null ? undefined : this.knots.get(to); at; at = at.up === null ? undefined : this.knots.get(at.up)) up.unshift(at);
    // (Each line begins a poem, as on OpenAI's page. One with nothing in it is only the beginning.)
    return up.flatMap(({ who, ids }) => (who === "you" ? [START, ...ids] : ids));
  }
  /** The characters of a verse down to a knot of it. */
  private verse(to: number | null): number[] {
    const up: Knot[] = [];
    for (let at = to === null ? undefined : this.knots.get(to); at?.who === "it"; at = at.up === null ? undefined : this.knots.get(at.up)) up.unshift(at);
    return up.flatMap(({ ids }) => ids);
  }
  /** What there is to do before a verse can be seen, with as much of it as there will be: it is put into English first. */
  before: ((verse: readonly number[]) => Promise<unknown>) | null = null;

  /** Everything before character `at` of a verse, and how much of that is the verse's own. */
  upTo(id: number, at: number) { const { up, ids } = this.knots.get(id)!; return { ids: [...this.way(up), ...ids.slice(0, at)], begun: this.verse(up).length + at, ribbons: ribbons(this.tied) }; }

  /** What it is to go on from at a knot, as the engine is asked. */
  private from(up: number) {
    // (From a seed that was given, each verse has the next one that none there has, and is shown as it is, even if it is only a full stop.)
    const held = ribbons(this.tied), used = new Set(this.own(up).map((knot) => knot.seed));
    let seed = this.seed ?? (Math.random() * 2 ** 32) >>> 0;
    if (this.seed !== null) while (used.has(seed)) seed = (seed + 1) >>> 0;
    return { ids: this.way(up), begun: this.verse(up).length, wind: this.wind, longest: this.longest, bare: this.bare, ribbons: held, seed, least: this.seed === null ? undefined : 0, among: this.heeds && this.seed === null ? DRAFTS : 0, time: held.length ? 460 : 380 };
  }
  /** A verse as a knot that is tied after another. */
  private made(up: number, { ids, p, by, seed }: Verse, tied = this.tied, wind = this.wind): Knot { return { id: ++this.last, up, who: "it", ids, p: p.map((one) => Math.round(one * 1e4) / 1e4), by, wind, ...(this.knots.get(up)?.who === "it" && ends(this.knots.get(up)!.ids.at(-1)!) && !this.after(up).some(({ of }) => of !== undefined) ? { adds: true } : {}), ...(seed === undefined ? {} : { seed }), ...(tied.length ? { tied } : {}) }; }

  /** Put a line to it, after whatever is on the page, or in a place that has been chosen: before character `at` of a knot, or `instead` of
   * another line, which stays on the loom with all that came of it. */
  say(text: string, said?: string, reads?: string | null, after?: { knot: number; at: number } | { instead: number } | null) {
    const up = after && "instead" in after ? this.knots.get(after.instead)?.up ?? null : after && this.knots.has(after.knot) ? this.split(after.knot, after.at) : this.path.at(-1)?.id ?? null, you: Knot = { id: ++this.last, up, who: "you", ids: numbered(text), ...(said ? { said } : {}), ...(reads ? { reads } : {}) };
    this.change((knots) => { knots.set(you.id, you); if (up === null) this.first = you.id; else knots.set(up, { ...knots.get(up)!, on: you.id }); });
    return this.answer(you.id);
  }
  /** Have it write on from a knot, in as many ways as are wanted. The best few come first, and the best of those is looked
   * at; the rest follow. */
  async answer(up: number, count = this.ways, opening: readonly number[] = []) {
    const asked = ++this.asked, { tied } = this, { ids, begun, ...how } = this.from(up);
    this.thinking = true;
    this.failed = false;
    try {
      let verses: Verse[] = [], { wind } = how;
      // (Now and then it has nothing to say to a line, or nothing new, and is asked again: a little warmer, unless it is held to a seed.)
      for (let tries = 0; !verses.length && tries < 6; tries += 1) {
        if (tries && this.seed === null) wind += 0.1;
        verses = await daughter.reply({ ...how, wind, seed: how.seed + tries, ids: [...ids, ...opening], begun: begun + opening.length, count: opening.length ? 1 : Math.min(count, BATCH), not: this.after(up).map((knot) => knot.ids.join()) });
        // (Its first characters were chosen for it, and are its own all the same.)
        if (opening.length) verses = [await daughter.traced(ids, [...opening, ...(verses[0]?.ids ?? [])], how.ribbons)];
        if (asked !== this.asked || !this.knots.has(up)) return;
      }
      if (!verses.length) throw new Error("Daughter had nothing to say");
      await this.before?.([...this.verse(up), ...verses[0].ids]);
      if (asked !== this.asked || !this.knots.has(up)) return;
      const made = verses.map((verse) => this.made(up, verse, tied, wind));
      this.fresh = { knot: made[0].id, strokes: verses[0].strokes!, quick: false };
      this.change((knots) => {
        // (Beside the one that was looked at, which is then the one before it.)
        const all = [...knots.values()], { on } = knots.get(up)!, at = on === undefined ? all.length : all.findIndex(({ id }) => id === on) + 1;
        knots.clear();
        for (const knot of [...all.slice(0, at), ...made, ...all.slice(at)]) knots.set(knot.id, knot);
        knots.set(up, { ...knots.get(up)!, on: made[0].id });
      });
      if (count > made.length && !opening.length) void this.spread(up, count);
    } catch {
      if (asked === this.asked) this.failed = true;
    } finally {
      if (asked === this.asked) this.thinking = false;
    }
  }
  /** The ways it went from a knot by itself. */
  own(up: number) { return this.after(up).filter(({ who }) => who === "it"); }
  /** How many ways are wanted from the knots that it is busy with, and those that were taken away again, the last of them last. */
  private wanted = new Map<number, number>();
  private busy = new Map<number, Promise<void>>();
  private spare = new Map<number, Knot[]>();
  /** Have it go on from a knot in just so many ways. More are written; of too many, the last that nothing came of are taken
   * away, and are the first to come back. `time`: how long it may take over them, in ms, if they are to come quickly. (Asked again
   * meanwhile it goes on until there are as many as were asked for last, and is done for both then.) */
  spread(up: number, count: number, time?: number) {
    this.wanted.set(up, count);
    let runs = this.busy.get(up);
    if (!runs) this.busy.set(up, (runs = this.fill(up, time).finally(() => { this.busy.delete(up); })));
    return runs;
  }
  private async fill(up: number, time?: number) {
    const spare = this.spare.get(up) ?? [];
    this.spare.set(up, spare);
    try {
      for (let idle = 0; idle < 3 && this.knots.has(up); ) {
        const kids = this.own(up), more = this.wanted.get(up)! - kids.length;
        if (!more) break;
        if (more < 0) {
          const { path } = this, off = kids.filter((knot) => !path.includes(knot) && !this.after(knot.id).length).slice(more);
          if (!off.length) break;
          this.change((knots) => { for (const { id } of off) knots.delete(id); });
          spare.push(...off.reverse());
          continue;
        }
        // (Those that were written in another wind, or under other ribbons, are not what is being asked for now.)
        const under = JSON.stringify(this.tied), kept = spare.filter(({ wind, tied }) => wind === this.wind && JSON.stringify(tied ?? []) === under);
        spare.splice(0, spare.length, ...kept);
        const back = spare.splice(-more).reverse();
        if (back.length) { this.change((knots) => { for (const knot of back) knots.set(knot.id, knot); }); continue; }
        const { tied } = this, verses = await daughter.reply({ ...this.from(up), time: time ?? 160, count: Math.min(BATCH, more), not: kids.map(({ ids }) => ids.join()) });
        if (verses[0]) await this.before?.(verses[0].ids);
        if (!this.knots.has(up)) break;
        if (!verses.length) { idle += 1; continue; }
        const made = verses.map((verse) => this.made(up, verse, tied));
        this.change((knots) => { for (const knot of made) knots.set(knot.id, knot); if (knots.get(up)!.on === undefined) knots.set(up, { ...knots.get(up)!, on: made[0].id }); });
      }
    } catch { /* it couldn't be asked: those that are there stay */ } finally { this.wanted.delete(up); }
  }
  /** Another verse in the place of this one. */
  again(knot: Knot) { if (knot.up !== null) return this.answer(knot.up, 1); }
  /** Look at another of those that follow the same knot. */
  async look(id: number) {
    const knot = this.knots.get(id);
    if (!knot) return;
    if (knot.who === "it") {
      const [written] = await Promise.all([daughter.traced(this.way(knot.up), knot.ids, ribbons(knot.tied)).catch(() => null), this.before?.([...this.verse(knot.up), ...knot.ids])]);
      if (!this.knots.has(id)) return;
      this.fresh = written && { knot: id, strokes: written.strokes, quick: true };
      if (written) this.change((knots) => { knots.set(id, { ...knots.get(id)!, by: written.by }); });
    }
    this.change((knots) => { if (knot.up === null) this.first = id; else knots.set(knot.up, { ...knots.get(knot.up)!, on: id }); });
  }
  /** Divide a knot before one of its characters, so that something else can be tied there. Gives back what it would be tied to. */
  split(id: number, at: number): number | null {
    const knot = this.knots.get(id)!;
    if (at <= 0) return knot.up;
    if (at >= knot.ids.length) return id;
    const part = (from: number, to?: number) => ({ ids: knot.ids.slice(from, to), p: knot.p?.slice(from, to), by: knot.by?.slice(from, to) });
    const rest: Knot = { ...knot, ...part(at), id: ++this.last, up: id, of: knot.of ?? id, from: (knot.from ?? 0) + at };
    this.change((knots) => {
      knots.set(id, { ...knot, ...part(0, at), on: rest.id });
      knots.set(rest.id, rest);
      for (const one of knots.values()) if (one.up === id && one.id !== rest.id) knots.set(one.id, { ...one, up: rest.id });
    });
    return id;
  }
  /** Go a different way from character `at` of a verse: what came before it stays, and `opening` stands in its place. */
  branch(id: number, at: number, opening: readonly number[]) {
    if (this.knots.get(id)?.who !== "it") return;
    return this.answer(this.split(id, at)!, 1, opening);
  }
  /** Take the page to a knot: every way that was passed over on the way down to it is taken. */
  go(id: number) {
    this.fresh = null;
    this.change((knots) => {
      for (let at = knots.get(id); at; at = at.up === null ? undefined : knots.get(at.up)) if (at.up === null) this.first = at.id; else knots.set(at.up, { ...knots.get(at.up)!, on: at.id });
    });
  }
  /** What was cut off last, to be put back. */
  off = $state.raw<{ knots: ReadonlyMap<number, Knot>; first: number | null } | null>(null);
  restore() { const { off } = this; if (!off) return; this.fresh = null; this.first = off.first; this.change((knots) => { knots.clear(); for (const [id, knot] of off.knots) knots.set(id, knot); }); }
  /** Cut a thread at one of its characters: it goes, and all that hangs from it. */
  cut(id: number, at = 0) {
    this.asked += 1;
    this.thinking = false;
    this.fresh = null;
    const was = { knots: this.knots, first: this.first }, whole = this.knots.get(id)!;
    this.change((knots) => {
      if (at > 0) {
        // (Its head stays, and nothing hangs from that now.)
        const off = [...knots.values()].filter(({ up }) => up === id).map((one) => one.id);
        while (off.length) { const one = off.pop()!; knots.delete(one); for (const next of knots.values()) if (next.up === one) off.push(next.id); }
        knots.set(id, { ...whole, ids: whole.ids.slice(0, at), p: whole.p?.slice(0, at), by: whole.by?.slice(0, at), on: undefined });
        return;
      }
      const { up } = knots.get(id)!, off = [id];
      while (off.length) { const one = off.pop()!; knots.delete(one); for (const next of knots.values()) if (next.up === one) off.push(next.id); }
      const left = [...knots.values()].filter((one) => one.up === up).at(-1)?.id;
      if (up === null) this.first = left ?? null; else knots.set(up, { ...knots.get(up)!, on: left });
    });
    this.off = was;
  }
  /** Begin another poem. Those before it stay on the loom, as many as are kept. */
  clear() {
    this.asked += 1;
    this.thinking = this.failed = false;
    this.fresh = null;
    this.first = null;
    this.change((knots) => {
      const off = this.after(null).slice(0, 1 - POEMS).map(({ id }) => id);
      while (off.length) { const one = off.pop()!; knots.delete(one); for (const next of knots.values()) if (next.up === one) off.push(next.id); }
    });
  }
  blow(wind: number) { this.wind = wind; this.keep(); }
  /** Set how it writes. */
  set(how: Partial<Pick<Talk, "wind" | "longest" | "seed" | "bare" | "heeds" | "ways">>) { Object.assign(this, how); this.keep(); }
  /** Tie a neuron, or tie it anew; with nothing wanted of it, let it go. */
  tie(n: number, want: number) {
    const had = this.tied.some((one) => one.n === n);
    this.tied = want ? (had ? this.tied.map((one) => (one.n === n ? { n, want } : one)) : [{ n, want }, ...this.tied]) : this.tied.filter((one) => one.n !== n);
    this.keep();
  }
}
export const talk = new Talk();

export interface Sentence { /** Where it starts. */ from: number; ids: number[]; /** Where each of its characters stands in the run. */ at: number[]; /** What it is the end of, where that was written by the visitor. */ lead?: readonly number[] }
/** A run of characters cut into its sentences. (Marks that stand by themselves go with what they follow, or, at the very beginning, with
 * what follows them.) */
export function sentences(ids: readonly number[]): Sentence[] {
  const out: Sentence[] = [];
  let one: Sentence = { from: 0, ids: [], at: [] }, says = false;
  const put = () => { const last = out.at(-1); if (says || !last) { if (says) { out.push(one); one = { from: 0, ids: [], at: [] }; says = false; } return; } last.ids.push(...one.ids); last.at.push(...one.at); one = { from: 0, ids: [], at: [] }; };
  ids.forEach((id, i) => {
    if (!one.ids.length) one.from = i;
    if (id !== BREAK) { one.ids.push(id); one.at.push(i); says ||= !isMark(id); }
    if (ends(id)) put();
  });
  if (one.ids.length) { put(); if (one.ids.length) out.push(one); }
  return out;
}
