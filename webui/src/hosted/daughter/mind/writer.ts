// How Daughter answers: as OpenAI's own sampler has it (openai.com/index/surprising-agent-behavior-in-eim1). The model only goes on
// with a text. It is given a ~, which begins a poem, and the visitor's line as the poem's opening, and draws one character
// after another, at some temperature and never the mark for an unknown one, until it ends the poem with a ~ of its own or has
// written 80. The same line, seed and temperature give the same poem here as there.
import { ALL, BLOSSOMS, DEPTHS, SIZE, SPAN, since, type Mind, type Tie } from "./mind";
import { BREAK, LETTERS, START, UNKNOWN, ends, isMark } from "./letters";

/** A character it wrote, and what could be seen as it did. */
export interface Stroke {
  id: number;
  /** How likely it was. */
  p: number;
  /** The character uppermost in its mind at each depth, the last being what it would most likely have written. */
  thoughts: number[];
  /** The neuron on the tree that did most for it: its number, layer 1's after layer 0's. */
  neuron: number;
  /** Others it might well have written. */
  near: number[];
  /** How hard each neuron fired. */
  act: Float32Array;
}
/** A verse: for each of its characters how likely it was and the neuron on the tree that did most for it; and, of one that is to
 * be seen being written, all that could be seen. */
export interface Verse { ids: number[]; p: number[]; by: number[]; seed?: number; strokes?: Stroke[] }
/** One that is written out in full. */
export type Written = Verse & { strokes: Stroke[] };

/** Everything there is to say of one character: what stood uppermost at each depth and by how much, which neurons wrote for
 * it, where it looked, and what else it might have been. */
export interface Reading {
  id: number;
  p: number;
  /** The share of its chance that came from copying. */
  copied: number;
  depths: [id: number, share: number][][];
  /** How many characters stood at least as high as it at each depth. */
  ranks: number[];
  /** The neurons it leaned on most: each with how likely the character would have been had it not fired, and how hard it did. */
  neurons: { n: number; without: number; act: number }[];
  /** From `from` in the run of characters on: each head's looks, then the copier's. */
  from: number;
  looks: number[][];
  choices: [id: number, p: number][];
}
/** What might stand at a place: a character's chance of being the one there, and the phrase that would most likely come of it. */
export interface Way { ids: number[]; share: number; by: number[] }

/** How many characters it writes at the most, as the sampler has it by itself; and how many it must, marks aside, for them to be an
 * answer: where a seed has it end the poem sooner, the next is tried. */
const LONGEST = 80, SHORTEST = 2;
/** What a ribbon does. A neuron tied open is given this share of what it can bear, at every character; the characters that
 * wake it are favoured by a strength that each draft tries anew, between these; and a draft is worth more the nearer the
 * neuron came to being awake this much of the time, by itself. */
const PUSH = 0.35, LEAN = [1.5, 7.5], AWAKE = 0.15, OPENS = 4.2;

export function seeded(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** A neuron the visitor has tied: how far open they want it (1), or shut (-1); and its own measures: how hard it fires at its
 * hardest, and how hard it can be pushed before the verse suffers (scripts/daughter/neurons.mjs). */
export interface Ribbon { n: number; want: number; most: number; bears: number }
/** What that comes to as it writes. */
const tied = (ribbons: readonly Ribbon[]) => ribbons.map(({ n, want, bears }): Tie => ({ n, push: Math.max(0, want) * bears * PUSH, hold: Math.max(0, -want) }));

/** Places a character might come in, to see which characters wake a neuron. */
const PLACES = ["~", "~今夜的", "~我在夢裏，", "~花開了。\n你", "~誰還記得"].map((text) => Array.from(text, (letter) => LETTERS.indexOf(letter)));
const NEXT = LETTERS.indexOf("的"), waking = new Map<number, Float32Array>();
/** How hard each character wakes a neuron, 0 to 1: how it fires as the character is taken in or, for one that carries
 * characters forward, just after. */
function wakes(mind: Mind, n: number) {
  let by = waking.get(n);
  if (by) return by;
  waking.set(n, (by = new Float32Array(SIZE)));
  mind.tie([]);
  for (let c = 2; c < SIZE; c += 1) {
    let now = 0, after = 0;
    for (const place of PLACES) {
      mind.hold([...place, c]);
      now += Math.max(0, mind.alone(n));
      if (n >= BLOSSOMS) { mind.step(NEXT); after += Math.max(0, mind.alone(n)); }
    }
    by[c] = Math.max(now, after);
  }
  const most = Math.max(...by, 1e-6);
  for (let c = 0; c < SIZE; c += 1) by[c] /= most;
  return by;
}
/** Which characters the ribbons favour, and which they would sooner do without. */
function leans(mind: Mind, ribbons: readonly Ribbon[]) {
  if (!ribbons.length) return null;
  const out = new Float32Array(SIZE);
  for (const { n, want } of ribbons) wakes(mind, n).forEach((by, c) => { out[c] += want * by; });
  return out;
}
/** A character that has just been said is favoured less, so that a verse isn't one character over and over. */
const SAID = 0.3;

const weights = new Float64Array(SIZE);
/** What each character weighs when the next is drawn at a temperature, and all of them together. */
function weigh(p: Float32Array, wind: number, lean: Float32Array | null) {
  let sum = 0;
  for (let c = 0; c < SIZE; c += 1) sum += weights[c] = c === UNKNOWN ? 0 : p[c] ** (1 / wind) * (lean ? Math.exp(lean[c]) : 1);
  return sum;
}
/** Draw the next character. */
function draw(p: Float32Array, wind: number, random: () => number, lean: Float32Array | null) {
  let at = random() * weigh(p, wind, lean);
  for (let c = 0; c < SIZE; c += 1) { at -= weights[c]; if (at < 0) return c; }
  return p.indexOf(Math.max(...p));
}

export const best = (list: ArrayLike<number>, count: number) => Array.from({ length: list.length }, (_, i) => i).sort((a, b) => list[b] - list[a]).slice(0, count);

/** Take in as much of a run of characters as it can keep in mind on the way to number `at`. */
const recall = (mind: Mind, ids: ArrayLike<number>, at: number) => mind.hold(ids, since(at), at);

const loose = (id: number) => id === BREAK || "， ".includes(LETTERS[id]);
const real = (ids: readonly number[]) => ids.reduce((sum, id) => sum + (isMark(id) ? 0 : 1), 0);
/** Write on from `ids` until the poem ends. Says too how much the tied neurons fired as it did, each in the way that is wanted of
 * it. */
function verse(mind: Mind, ids: number[], wind: number, seed: number, longest: number, ribbons: readonly Ribbon[], lean: Float32Array | null) {
  const out = [...ids], random = seeded(seed), strength = lean && LEAN[0] + (LEAN[1] - LEAN[0]) * random(), favour = lean?.map((by) => by * strength!) ?? null;
  const ps: number[] = [];
  let logp = 0, opened = 0, ended = false;
  while (out.length < ids.length + longest) {
    const p = recall(mind, out, out.length), id = draw(p, wind, random, favour);
    if (id === START) { ended = true; break; }
    logp += Math.log(p[id]);
    ps.push(p[id]);
    out.push(id);
    if (favour && favour[id] > 0) favour[id] *= SAID;
    // (The first of these is what the line itself set off.)
    if (out.length > ids.length + 1) for (const { n, want, most } of ribbons) opened += Math.sign(want) * Math.max(0, Math.min(1, mind.alone(n) / most));
  }
  let said = out.slice(ids.length);
  // (A poem that it hasn't ended by then is left after the last sentence that it has.)
  if (!ended && said.findLastIndex(ends) > 0) said = said.slice(0, said.findLastIndex(ends) + 1);
  while (said.length && (said.at(-1) === BREAK || LETTERS[said.at(-1)!] === " ")) said.pop();
  return { said, logp, opened, p: ps, seed };
}

/** The log of a verse's chance after some other run of characters. */
function chance(mind: Mind, after: number[], said: number[]) {
  const all = [...after, ...said];
  let sum = 0;
  for (let i = after.length; i < all.length; i += 1) sum += Math.log(recall(mind, all, i)[all[i]]);
  return sum;
}

/** How much of a verse is the same two characters over again, as when it falls to counting 一一一. */
function stutter(said: number[]) {
  const pairs = said.slice(1).map((id, i) => said[i] * SIZE + id);
  return 1 - new Set(pairs).size / Math.max(1, pairs.length);
}
/** Characters that come up whatever is being talked about. */
const EVERYDAY = new Set(Array.from("的了我你是在不有也這那一都還就要會想說來去到過時年日天人今上下中很太嗎呢吧啊呀麼什怎誰 ", (letter) => LETTERS.indexOf(letter)));
const says = (ids: readonly number[]) => ids.filter((id) => !isMark(id) && !EVERYDAY.has(id)), LOVE = LETTERS.indexOf("愛");
const sentences = (ids: number[]) => ids.map((id) => LETTERS[id]).join("").split(/[。？！，\s]+/).filter(Boolean);

export interface Asked {
  /** Everything so far, from the first ~ to where it is to write on. */
  ids: number[];
  /** How many of those are its own, of the verse it is in the middle of. */
  begun: number;
  /** The temperature. */
  wind: number;
  /** The first seed. The next verse has the next one. */
  seed: number;
  /** How many verses to give back. */
  count: number;
  /** Of how many drafts at the most it may choose them, by how much they have to do with the line, rather than give the first that come;
   * and how long it may take over that, in ms. */
  among?: number;
  time?: number;
  /** How many characters a verse must have, marks aside, and how many it may. */
  least?: number;
  longest?: number;
  /** The ribbons only raise or lower their neurons: nothing is favoured, and no drafts are chosen from. */
  bare?: boolean;
  ribbons?: readonly Ribbon[];
  /** Verses that are there already, and aren't wanted again: their characters, joined by commas. */
  not?: readonly string[];
}
/** How many drafts it chooses from under a ribbon, and how many at the least, whatever the time. (Judging them takes about as long as
 * writing them.) */
const DRAFTS = 48, FEWEST = 10, SHARE = 0.55;
/** What it counts against a verse that opens as one already chosen does, so that many of them are not all one. */
const ALIKE = 0.9;
/** Write verses that go on from there. The first is written out in full. */
export function reply(mind: Mind, { ids, begun, wind, seed, count, among = 0, time = 380, least = SHORTEST, longest = LONGEST, bare = false, ribbons = [], not = [] }: Asked): Verse[] {
  type Draft = ReturnType<typeof verse>;
  const lean = bare ? null : leans(mind, ribbons), start = performance.now(), had = new Set(not), drafts: Draft[] = [], many = Math.max(among, lean ? DRAFTS : 0);
  mind.tie(tied(ribbons));
  for (let n = 0; many ? n < Math.max(many, count * 3) && (n < Math.max(FEWEST, count + 2) || performance.now() - start < time * (lean ? 0.4 : SHARE)) : drafts.length < count && n < count * 8 + 40; n += 1) {
    const one = verse(mind, ids, wind, (seed + n) >>> 0, longest, ribbons, lean), key = one.said.join();
    if (!one.said.length || real(one.said) < least || had.has(key)) continue;
    had.add(key);
    drafts.push(one);
  }
  const chosen = many ? choose(mind, drafts, { ids, begun, count, ribbons, lean }) : drafts;
  mind.tie(tied(ribbons));
  return chosen.map(({ said, p, seed }, n) => ({ seed, ...(n ? { ids: said, p: p.slice(0, said.length), by: each(mind, ids, said) } : traced(mind, ids, said, ribbons)) }));
}
/** The drafts that the line had most to do with, and the ribbons, the first of them first. */
function choose(mind: Mind, drafts: ReturnType<typeof verse>[], { ids, begun, count, ribbons, lean }: { ids: number[]; begun: number; count: number; ribbons: readonly Ribbon[]; lean: Float32Array | null }) {
  // (They are judged as it is by itself, or a ribbon would seem to have made whatever it wrote come easily.)
  mind.tie([]);
  // What it would have been writing after, had there been no line: the same, with the last line taken out.
  let own = ids.length - begun;
  while (own > 0 && ids[own - 1] !== START) own -= 1;
  const without = [...ids.slice(0, own), ...ids.slice(ids.length - begun)], before = new Set(sentences(ids.slice(own))), lately = new Set(sentences(ids.slice(0, own)));
  const line = new Set(says(ids.slice(own + 1, ids.length - begun))), dear = [...before].some((one) => one.includes(LETTERS[LOVE]));
  const wanted = AWAKE * Math.max(...ribbons.map(({ want }) => Math.abs(want)), 0.1), found = drafts.map((draft) => {
    const { said, opened } = draft, logp = lean ? chance(mind, ids, said) : draft.logp;
    const parts = sentences(said), again = 1 - new Set(parts).size / Math.max(1, parts.length), echoes = parts.filter((part) => part.length > 1 && (lately.has(part) || before.has(part))).length / Math.max(1, parts.length);
    // What the line did for it; how easily it came; that it takes up a word of the line; against it, whatever it says over, now or since
    // earlier, that it begins with a mark, that it is long, or next to nothing, or falls back on "I love you" when nobody spoke of love; and
    // how far the tied neurons woke, or slept, by themselves while it was written.
    const long = said.length, fond = dear ? 0 : parts.filter((part) => part.length < 5 && part.includes(LETTERS[LOVE])).length;
    const worth = (logp - chance(mind, without, said)) / Math.sqrt(long) + (1.5 * logp) / long + (said.some((id) => line.has(id)) ? 0.9 : 0)
      - 2.5 * again - 1.2 * echoes - 4 * Math.max(0, stutter(said) - 0.25) - (isMark(said[0]) ? 1.5 : 0) - 0.9 * Math.max(0, Math.log(long / 22)) - 0.5 * Math.max(0, Math.log(5 / long)) - (fond ? (fond === parts.length ? 0.95 : 0.45) : 0)
      + (ends(said.at(-1)!) ? 0.3 : 0) + OPENS * Math.min(1, opened / long / wanted);
    return { draft, worth, opens: parts[0] };
  }).sort((a, b) => b.worth - a.worth);
  const chosen: typeof drafts = [], opened = new Map<string, number>();
  while (chosen.length < count && found.length) {
    let top = 0;
    const worth = (n: number) => found[n].worth - ALIKE * (opened.get(found[n].opens) ?? 0);
    for (let n = 1; n < found.length; n += 1) if (worth(n) > worth(top)) top = n;
    const [{ draft, opens }] = found.splice(top, 1);
    opened.set(opens, (opened.get(opens) ?? 0) + 1);
    chosen.push(draft);
  }
  return chosen;
}

const lens = new Float32Array(SIZE), credit = new Float32Array(ALL), fired = new Float32Array(ALL);
/** The neuron on the tree that seems to have done most for a character. */
function doer(mind: Mind, id: number) {
  mind.credit(id, mind.firing(fired, BLOSSOMS), credit, BLOSSOMS);
  let top = 0;
  for (let n = 1; n < BLOSSOMS; n += 1) if (credit[n] > credit[top]) top = n;
  return top;
}
/** The same for each character of a verse. */
function each(mind: Mind, after: number[], said: number[]) { const all = [...after, ...said]; return said.map((id, i) => { recall(mind, all, after.length + i); return doer(mind, id); }); }
/** The neurons that did most for a character, the first of them first: those that seem to have done most, each tried by
 * having the character written again without it. */
function doers(mind: Mind, id: number, among: number, tried: number) {
  mind.credit(id, mind.firing(fired), credit);
  const likely = best(credit.subarray(0, among), tried).filter((n) => credit[n] > 0), without = mind.without(id, likely), p = mind.p[id];
  return likely.map((n, i) => ({ n, without: without[i], act: fired[n] })).filter((one) => one.without < p).sort((a, b) => a.without - b.without);
}
/** A verse with what could be seen as each of its characters was written. */
export function traced(mind: Mind, after: number[], said: number[], ribbons: readonly Ribbon[] = []): Written {
  mind.tie(tied(ribbons));
  const all = [...after, ...said];
  const strokes = said.map((id, i): Stroke => {
    const at = after.length + i, p = recall(mind, all, at), firsts = best(p, 6), chosen = p[id];
    return {
      id, p: chosen, near: firsts.filter((c) => c !== id && c !== UNKNOWN && c !== START && p[c] > Math.max(0.03, chosen * 0.2)).slice(0, 3),
      thoughts: Array.from({ length: DEPTHS }, (_, depth) => (depth === DEPTHS - 1 ? firsts[0] : best(mind.lens(depth, lens), 1)[0])),
      neuron: doers(mind, id, BLOSSOMS, 6)[0]?.n ?? best(credit.subarray(0, BLOSSOMS), 1)[0], act: new Float32Array([...mind.act[0], ...mind.act[1]]),
    };
  });
  return { ids: said, p: strokes.map(({ p }) => p), by: strokes.map(({ neuron }) => neuron), strokes };
}

/** Read how it came to character `at`. */
export function read(mind: Mind, ids: number[], at: number, ribbons: readonly Ribbon[] = []): Reading {
  mind.tie(tied(ribbons));
  const from = since(at), p = recall(mind, ids, at).slice(), id = ids[at], ranks: number[] = [], rank = (list: Float32Array) => list.reduce((n, v) => n + (v > list[id] ? 1 : 0), 1);
  const depths = Array.from({ length: DEPTHS }, (_, depth) => {
    if (depth === DEPTHS - 1) { ranks.push(rank(p)); return best(p, 7).map((c): [number, number] => [c, p[c]]); }
    mind.lens(depth, lens);
    ranks.push(rank(lens));
    const most = Math.max(...lens), sum = lens.reduce((total, v) => total + Math.exp(v - most), 0);
    return best(lens, 7).map((c): [number, number] => [c, Math.exp(lens[c] - most) / sum]);
  });
  const neurons = doers(mind, id, ALL, 24).slice(0, 8);
  return {
    id, p: p[id], copied: mind.copied(id), depths, ranks, neurons,
    from, looks: mind.looks.map((look) => Array.from(look.subarray(0, mind.length))), choices: best(p, 16).filter((c) => p[c] > 0.002).map((c) => [c, p[c]]),
  };
}

/** How sure it is made to be as a way is followed to the end of its phrase, and how long that may be. */
const SURE = 0.45, PHRASE = 14;
/** What else might stand after a run of characters: the likeliest `count`, and `own` whether it is one of them or not, each
 * followed to the end of its phrase. */
export function ways(mind: Mind, { ids, wind, seed, ribbons = [] }: Pick<Asked, "ids" | "wind" | "seed" | "ribbons">, count: number, own: number): Way[] {
  const lean = leans(mind, ribbons)?.map((by) => by * 3.5) ?? null, random = seeded(seed);
  mind.tie(tied(ribbons));
  const sum = weigh(recall(mind, ids, ids.length), wind, lean), shares = Float32Array.from(weights, (one) => one / sum);
  const firsts = best(shares, count + 4).filter((id) => id !== START && id !== UNKNOWN && id !== BREAK && LETTERS[id] !== " " && shares[id] > 0.004).slice(0, count);
  if (!firsts.includes(own)) firsts.push(own);
  return firsts.map((first) => {
    const out = [...ids], run: number[] = [], by: number[] = [];
    for (let id = first; ; ) {
      const p = recall(mind, out, out.length);
      if (run.length) id = draw(p, SURE, random, lean);
      if (id === START) break;
      by.push(doer(mind, id));
      run.push(id);
      out.push(id);
      if (ends(id) || run.length === PHRASE) break;
    }
    while (run.length > 1 && loose(run.at(-1)!)) run.pop();
    return { ids: run, share: shares[first], by: by.slice(0, run.length) };
  });
}
export { SPAN };
