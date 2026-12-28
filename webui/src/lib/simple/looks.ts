// A word's attention in words: the earlier words it took something from, each whole, and what the neurons between them are
// about. Only sums over what was read (lib/attention.ts), so a recorded word is told the same way.
import { stem } from "@stdlogits/logprob";
import type { AttentionLook, AttentionPart, AttentionWord, FittedPoleJSON, TokenAttention } from "../attention";
import type { UnitKind } from "../unitTerms";

/** Which rows of a word's context are something that was said, and not what a chat is held together by between the turns.
 *  `reply`: the row at which the answer itself begins; `texts`: what the turns before it say, in order. */
export function spoken(context: readonly string[], reply: number, texts: readonly string[]): boolean[] {
  const all = context.join(""), begins: number[] = [];
  let at = 0;
  for (const piece of context) { begins.push(at); at += piece.length; }
  const said = context.map((_, row) => row >= reply);
  let ends = begins[reply] ?? all.length, found = 0;
  for (const text of texts.toReversed()) {
    const from = text.trim() ? all.lastIndexOf(text, ends - text.length) : -1;
    if (from < 0) continue;
    ends = from; found += 1;
    for (let row = 0; row < context.length; row += 1) if (begins[row] + context[row].length > from && begins[row] < from + text.length) said[row] = true;
  }
  // (Where they can't be found again, everything but the marks themselves may have been.)
  return found || !texts.some((text) => text.trim()) ? said : context.map((piece, row) => said[row] || !/^\s*<[^<>\s]+>\s*$/u.test(piece));
}

/** A piece of a word that a word before it goes on with. (In scripts without spaces every token is one by itself.) */
const GOES_ON = /^(?![\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Thai}\p{Script=Lao}\p{Script=Khmer}\p{Script=Myanmar}])[\p{L}\p{M}\p{N}'’]/u, ENDS = /[\p{L}\p{M}\p{N}'’]$/u;

export interface Seen { /** The first of its rows. */ row: number; to: number; text: string; push: number; /** Of all that the earlier words did. */ share: number; looks: (AttentionLook & { row: number })[] }
/** The earlier words that did the most for the one that was written, or the most against it, the strongest first. */
export function seen(read: TokenAttention, said: readonly boolean[], most: number): Seen[] {
  const { context, words, gross } = read, out = new Map<number, Seen>();
  for (const word of words) {
    if (word.row < 1 || !said[word.row] || !/[\p{L}\p{N}]/u.test(context[word.row])) continue;
    let from = word.row, to = word.row + 1;
    while (from > 1 && GOES_ON.test(context[from]) && ENDS.test(context[from - 1])) from -= 1;
    while (to < context.length && GOES_ON.test(context[to]) && ENDS.test(context[to - 1])) to += 1;
    const own = out.get(from) ?? { row: from, to, text: context.slice(from, to).join(""), push: 0, share: 0, looks: [] };
    own.push += word.push;
    own.looks.push(...word.looks.map((look) => ({ ...look, row: word.row })));
    out.set(from, own);
  }
  for (const own of out.values()) { own.share = Math.abs(own.push) / Math.max(1e-9, gross); own.looks = own.looks.filter(({ push }) => push * own.push > 0).sort((a, b) => Math.abs(b.push) - Math.abs(a.push)); }
  return [...out.values()].filter(({ looks }) => looks.length).sort((a, b) => Math.abs(b.push) - Math.abs(a.push)).slice(0, most);
}

const SIGNS: [RegExp, string][] = [
  [/^\s*\n\s*$/u, "line breaks"], [/^\s+$/u, "spaces"], [/^\s*\p{N}[\p{N}.,]*$/u, "numbers"], [/^\s*[,，、]$/u, "commas"], [/^\s*[.。]$/u, "periods"], [/^\s*[:：]$/u, "colons"], [/^\s*[;；]$/u, "semicolons"],
  [/^\s*[!！]+$/u, "exclamation marks"], [/^\s*[?？]+$/u, "question marks"], [/^\s*["“”«»„]$/u, "quotation marks"], [/^\s*['‘’`]$/u, "apostrophes"], [/^\s*[-–—]+$/u, "dashes"], [/^\s*[()[\]{}（）]+$/u, "brackets"],
  [/^<(?:bos|s|\|begin_of_text\||\|endoftext\|)>$/u, "the very start"],
];
/** One token as a word a reader knows, or null for a piece of one. */
function word(token: string): string | null {
  for (const [sign, name] of SIGNS) if (sign.test(token)) return name;
  const text = token.trim();
  if (/^<.*>$/u.test(text) || text.includes("\uFFFD") || !/^\p{L}[\p{L}\p{M}'’-]*$/u.test(text)) return null;
  const alone = /^\s/u.test(token), latin = /^\p{Script=Latin}/u.test(text);
  if (latin && !alone && !/^\p{Lu}/u.test(text)) return null;
  return latin && text.length < 2 && !/^[aioyeàé]$/iu.test(text) ? null : text;
}
const LATIN = /^\p{Script=Latin}/u;
/** What a neuron was seen with, as words: whole ones, each once, however they are written. */
export function known(tokens: readonly string[], most = 4): string[] {
  const out = new Map<string, string>();
  for (const token of tokens) {
    const text = word(token);
    if (text === null) continue;
    const small = text.toLowerCase(), key = stem(small).replace(/(?<=\p{L}{3})s$/u, ""), before = out.get(key);
    if (before === undefined || (before.toLowerCase() === small && text === small)) out.set(key, text);
  }
  // (The same thing said in other scripts says no more to a reader of this one.)
  const all = [...out.values()], own = all.filter((text) => LATIN.test(text));
  return (own.length > 1 ? own : all).slice(0, most);
}

interface Seen_ { fires: readonly string[]; ends: readonly string[]; focus: number; aim: number; fires_alike: number; ends_alike: number }
/** Which of its two lists says what a neuron is about: what a word looks for and what is carried are told by the words at
 *  the other end (a QK neuron's too, seen from the word that looks), what a word is found by by the words it fires on. `hold`: how much of its firing those hold; `alike`: how
 *  much the words have to do with each other. */
export const telling = (kind: UnitKind, facts: Seen_): { tokens: readonly string[]; hold: number; alike: number } => (kind === "k" ? { tokens: facts.fires, hold: facts.focus, alike: facts.fires_alike } : { tokens: facts.ends, hold: facts.aim, alike: facts.ends_alike });
/** Its words are a name only where they belong together (nineteen in twenty lists put together at random are less alike) and
 *  are not just a few of the many it was seen with. */
export const ALIKE = 0.95;
const HOLDS = 0.18, ALONE = 0.6;
function nameOf(kind: UnitKind, facts: Seen_, most?: number): string[] | null {
  // (Five different numbers are "numbers", and as good as five words. One word written in five ways is one.)
  const { tokens, hold, alike } = telling(kind, facts), words = known(tokens, most), each = new Set(tokens.filter((token) => word(token) !== null).map((token) => token.trim().toLowerCase())).size;
  return alike >= ALIKE && hold >= (each > 1 ? HOLDS : ALONE) && words.length ? words : null;
}

export interface Named { part: AttentionPart; words: string[] }
/** Of the neurons on one side of a look, the strongest that has a name; null: none of them has. */
export function naming(parts: readonly AttentionPart[]): Named | null {
  for (const part of parts) { const words = part.facts && nameOf(part.kind, part.facts); if (words) return { part, words }; }
  return null;
}
/** The heads that looked at a word and are told of: in each layer the one that says the most, the strongest first. */
export function heads(looks: Seen["looks"], most = 3): Seen["looks"] {
  const says = (look: AttentionLook) => [look.asked, look.found, look.brought].filter((parts) => naming(parts) || parts.some(({ fitted }) => !fitted)).length, out: Seen["looks"] = [];
  for (const look of looks) { const at = out.findIndex(({ layer }) => layer === look.layer); if (at < 0) out.push(look); else if (says(look) > says(out[at])) out[at] = look; }
  return out.slice(0, most);
}
/** The one a reader is shown first: one that says something. */
export const telltale = (looks: Seen["looks"]): Seen["looks"][number] | null => looks.find((look) => [look.asked, look.found, look.brought].filter((parts) => naming(parts) || parts.some(({ fitted }) => !fitted)).length > 1) ?? looks[0] ?? null;
/** What a fitted neuron is called by what was measured of it, or null. */
export const factWords = (kind: UnitKind, facts: Seen_, most = 4): string[] | null => nameOf(kind, facts, most);
/** What one side of a fitted neuron is called, or null. */
export const poleWords = (kind: UnitKind, pole: FittedPoleJSON, most = 4): string[] | null => nameOf(kind, { ...pole, fires: pole.fires.map(({ token }) => token), ends: pole.ends.map(({ token }) => token) }, most);
export type { AttentionWord };
