// The flower the visitor has in hand, to tie a ribbon to, and the ways to find one.
import { gloss, leaves, named, neuron, neurons, type Neuron } from "./neurons";
import { talk } from "./talk.svelte";

/** Neurons whose verses show plainest what they are, to begin with: of wind, the moon, dreams, what falls, mothers and
 * daughters, colours, waiting and forgetting. */
export const FIRST: readonly number[] = [0, 279, 147, 331, 210, 200, 298, 65];

class Wish {
  /** The flowers are out, to choose from. */
  open = $state(false);
  /** The one in hand. */
  n = $state<number | null>(null);
  readonly want = $derived(this.n === null ? 0 : talk.tied.find(({ n }) => n === this.n)?.want ?? 0);

  /** It was taken up from the reading of a character, and goes back there. */
  back = $state(false);
  look(n: number | null = null, back = false) { this.open = true; this.n = n; this.back = back; }
  close() { this.open = false; }
}
export const wish = new Wish();

let entries: { n: number; one: Neuron; name: string; word: string; meaning: string; fires: string; writes: string }[] | null = null;
/** The neurons that a word, a character or a name is about, the nearest first. */
export function seek(text: string, most = 24): number[] {
  const asked = text.trim().toLowerCase();
  if (!asked) return [];
  entries ??= [...neurons.map((one, n) => [n, one] as const), ...leaves].map(([n, one]) => { const of = gloss(one.token); return { n, one, name: named(n).toLowerCase(), word: (of?.[1] ?? "").toLowerCase(), meaning: (of?.[2] ?? "").toLowerCase(), fires: one.fires.toLowerCase(), writes: one.writes.toLowerCase() }; });
  const letters = [...asked].filter((letter) => /\p{Script=Han}/u.test(letter)), words = asked.split(/[^\p{Script=Latin}\d]+/u).filter((word) => word.length > 1);
  return entries.map(({ n, one, name, word, meaning, fires, writes }) => {
    let worth = name === asked ? 400 : name.startsWith(asked) && asked.length > 2 ? 90 : 0;
    for (const letter of letters) worth += (one.token === letter ? 100 : 0) + (fires.includes(letter) ? 40 : 0) + (one.leans.includes(letter) ? 26 : 0);
    for (const of of words) { const starts = new RegExp(`(^|[^\\p{L}])${of}`, "u"); worth += (word === of ? 80 : 0) + (starts.test(fires) ? 44 : 0) + (starts.test(meaning) ? 20 : 0) + (starts.test(writes) ? 14 : 0); }
    return { n, worth: worth && worth + one.open * 20 + (n < neurons.length ? 6 : 0) };
  }).filter(({ worth }) => worth).sort((a, b) => b.worth - a.worth).slice(0, most).map(({ n }) => n);
}
export { neuron };
