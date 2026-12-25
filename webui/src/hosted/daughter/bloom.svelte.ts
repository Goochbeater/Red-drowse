// Which of the tree's flowers are open. Each is one of Daughter's MLP neurons, and opens as far as that fired: for the verse that was
// written last or, while a word of a verse is pointed at or read, for that word alone.
import { daughter } from "./mind/client.svelte";
import { BREAK, START } from "./mind/letters";
import { BLOSSOMS, neurons } from "./neurons";
import { ribbons, talk, type Turn } from "./talk.svelte";

/** A neuron counts as having fired when it reaches this share of the hardest it can fire. */
export const FIRED = 0.3;
const KEPT = "daughter.flowers";

class Bloom {
  /** They are all open, always. */
  all = $state(false);
  /** For each character of a verse, how hard each neuron fired, as a share of its hardest; by the verse's characters. */
  private seen = $state.raw<ReadonlyMap<string, readonly Float32Array[]>>(new Map());
  private asked = new Set<string>();
  /** The characters that are pointed at, and the line that their verse answers. */
  pointed = $state.raw<{ turn: number; letters: readonly number[] } | null>(null);

  constructor() { try { this.all = localStorage.getItem(KEPT) === "all"; } catch { /* as it comes */ } }
  keep(all: boolean) { this.all = all; try { localStorage.setItem(KEPT, all ? "all" : "fired"); } catch { /* until the page is left */ } }

  private key(turn: Turn) { return turn.its.map(({ ids, tied }) => `${ids.join()}|${JSON.stringify(tied ?? [])}`).join(";"); }
  /** What fired for each character of the verse that answers a line, once that is known. */
  acts(turn: Turn) { return this.seen.get(this.key(turn)); }
  async look(turn: Turn) {
    const key = this.key(turn);
    if (!turn.its.length || this.seen.has(key) || this.asked.has(key)) return;
    this.asked.add(key);
    try {
      const all: Float32Array[] = [];
      for (const knot of turn.its) for (const { act } of (await daughter.traced(talk.way(knot.up), knot.ids, ribbons(knot.tied))).strokes) all.push(Float32Array.from(act.subarray(0, BLOSSOMS), (much, n) => much / neurons[n].max));
      // (Of the verses that were looked at, the last few are kept in mind.)
      this.seen = new Map([...[...this.seen].slice(-7), [key, all]]);
    } catch { /* they stay as they are */ } finally { this.asked.delete(key); }
  }
  private took: readonly number[] = [];
  /** What is being written to it, as it would take that in after all that has been said: how hard each fires for what is new in it. */
  async hear(line: readonly number[]) {
    let same = 0;
    while (same < line.length && this.took[same] === line[same]) same += 1;
    this.took = line;
    if (same === line.length || !daughter.ready) return null;
    // (What is there as a character is written is what the one before it left.)
    try { const { strokes } = await daughter.traced([...talk.way(talk.path.at(-1)?.id ?? null), START], [...line, BREAK]); return this.took === line ? this.most(strokes.slice(same + 1).map(({ act }) => Float32Array.from(act.subarray(0, BLOSSOMS), (much, n) => much / neurons[n].max))) : null; } catch { return null; }
  }
  /** How hard each fired at its hardest, for all of a verse or some of its characters. */
  most(acts: readonly Float32Array[], letters?: readonly number[]) {
    const out = new Float32Array(BLOSSOMS);
    for (const act of letters ? letters.flatMap((at) => acts[at] ?? []) : acts) act.forEach((much, n) => { if (much > out[n]) out[n] = much; });
    return out;
  }
}
export const bloom = new Bloom();
export const fired = (levels: Float32Array) => levels.reduce((sum, much) => sum + (much >= FIRED ? 1 : 0), 0);
