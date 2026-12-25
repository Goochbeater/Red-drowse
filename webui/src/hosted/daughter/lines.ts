// How a verse is set in English: a sentence to a line, and of many short ones as many to a line as fill one, in a size that a short
// verse has more of than a long one. What is known of that is only how many characters it has: a verse is set before it is all
// in English.
import { LETTERS as ALL, STOP, ends, isMark, spelled } from "./mind/letters";
import { neurons } from "./neurons";
import { sentences, type Sentence } from "./talk.svelte";
import { tongue } from "./tongue.svelte";

/** With more sentences than this, short ones share a line, up to as many characters as this. */
const FEW = 7, FILLS = 9;
/** Particles, which say nothing by themselves. */
const ENDINGS = new Set(Array.from("嗎呢吧啊呀了的麼嘛啦兮", (letter) => ALL.indexOf(letter)));
/** `adds`: where a part begins that was written on to a verse that was whole: what stood there already stays as it is. `you`: the
 * visitor's line; if that was left open, a verse may begin with no more than the end of it, and says so only with the rest. */
export function lined(ids: readonly number[], adds: readonly number[] = [], you: readonly number[] = []): Sentence[][] {
  const all = sentences(ids), out: Sentence[][] = [];
  if (all.length && you.length && !ends(you.at(-1)!) && !isMark(ids[0]) && all[0].ids.every((id) => isMark(id) || ENDINGS.has(id))) all[0].lead = you.slice(you.findLastIndex(ends) + 1);
  [0, ...adds].forEach((from, k) => {
    const own = all.filter((one) => one.from >= from && one.from < (adds[k] ?? Infinity));
    let full = Infinity;
    for (const one of own) if (own.length > FEW && full + one.ids.length <= FILLS) { out.at(-1)!.push(one); full += one.ids.length; } else { out.push([one]); full = one.ids.length; }
  });
  return out;
}

const SIZES = [46, 40, 35, 31, 28, 25], SMALL = [33, 30, 27, 24, 22];
/** About how many letters of English a character comes to, and how wide one is, over its size. */
const LETTERS = 3.7, WIDE = 0.45;
/** How large the English is written: as large as lets all of it be seen at once, if that can be. */
export function size(asked: number, lines: readonly Sentence[][], [wide, high, tight]: readonly [number, number, number], small: boolean) {
  const all = lines.reduce((sum, line) => sum + line.reduce((many, { ids }) => many + ids.length, 0), 0), sizes = small ? SMALL : SIZES;
  const tall = (big: number) => 1 + (asked ? big * 1.91 + 9 - tight * 2 : 0) + lines.reduce((sum, line) => sum + Math.max(1, Math.ceil((line.reduce((many, { ids }) => many + ids.length, 0) * LETTERS * WIDE * big) / wide)) * big * 1.2 + big * 0.5 + 34.5 - tight * 2, 0);
  // (Only a verse of a few words is written as large as a title.)
  const from = all <= 8 ? 0 : all <= 18 ? 1 : 2;
  return sizes.slice(from).find((big) => tall(big) <= high) ?? sizes.at(-1)!;
}

export interface Word { text: string; /** Its line, and the kind of neuron that did most for it. */ line: number; kind: number; /** The characters it was made from, the most telling first, and those that turn into it. */ of: number[]; own: number[]; /** And how much of it is each of those. */ sure: number[]; /** Where its sentence ends. */ last: number }
/** Every word of a verse in turn, as far as it is in English, and for each line where its own begin. */
export function worded(its: readonly number[], by: readonly number[], lines: readonly Sentence[][]) {
  const words: Word[] = [], starts: number[] = [], likes = new Map<number, readonly [word: number, share: number]>();
  lines.forEach((line, l) => {
    starts.push(words.length);
    for (const one of line) {
      const { lead = [] } = one, sense = tongue.sense([...lead, ...one.ids]), first = words.length;
      // (Now and then all it writes is a full stop.)
      if (!sense.line && one.ids.length && one.ids.every(isMark)) words.push({ text: spelled(one.ids).trim().replace(/。/g, ".").replace(/？/g, "?").replace(/，/g, ",") || "…", line: l, kind: neurons[by[one.at[0]]]?.kind ?? 5, of: [...one.at], own: [one.at[0]], sure: [1], last: one.at.at(-1)! });
      if (!sense.line) continue;
      const text = sense.line + (one.ids.findLast((id) => !isMark(id) || id === STOP) === STOP && !/[.?!…]$/.test(sense.line) ? "." : "");
      text.split(" ").forEach((word, w) => {
        const from = (sense.from[w] ?? []).map(([k, share]) => [one.at[k - lead.length], share] as const).filter(([at]) => at !== undefined), of = from.map(([at]) => at);
        for (const [at, share] of from) if (share >= 0.2 && share > (likes.get(at)?.[1] ?? 0)) likes.set(at, [words.length, share]);
        words.push({ text: word, line: l, kind: neurons[by[of[0]]]?.kind ?? 5, of, own: [], sure: [], last: one.at.at(-1)! });
      });
      // One that comes of no character (the, a, in) is read by what the word after it comes of, or the one before.
      const its_ = words.slice(first);
      its_.forEach((word, w) => { if (!word.of.length) word.of = (its_.slice(w + 1).find(({ of }) => of.length) ?? its_.slice(0, w).findLast(({ of }) => of.length))?.of.slice(0, 1) ?? [one.at[0]]; });
    }
  });
  starts.push(words.length);
  for (const [at, [w, share]] of [...likes].sort((a, b) => a[0] - b[0])) { words[w].own.push(at); words[w].sure.push(share); }
  return { words, starts };
}
