// The circuits of one answer, as far as they have been traced: every word by itself, one after the other from where somebody
// is looking, and what led to a box that was pressed. One at a time, behind whatever is being read on purpose.
import { SvelteMap } from "svelte/reactivity";
import type { Circuit } from "../circuit";
import { cachedCircuit } from "../runtime/tokenReadoutCache";
import { readingError } from "../runtime/userFacingError";
import { genStatus } from "../stores/chat.svelte";

/** A box of the lens; without a layer the word itself, as it was written. */
export interface Spot { position: number; layer: number | null; id: number | null; /** The word, where it isn't the one that layer would have said first. */ text?: string }
/** A word that was pressed somewhere else, by its place in what was written: where the lens reads it from is only known once the answer has been read. */
export interface Pressed { index: number; layer: number | null; id: number | null; text: string }
interface Setting { node: string; raw: boolean; /** The words in their order: where each was read from, and which it was. */ list: readonly { position: number; id: number }[] }

export const spotKey = ({ position, layer, id }: Spot): string => `${position}|${layer ?? ""}|${id ?? ""}`;
/** An answer longer than this is only traced where it is looked at. */
const WHOLE = 160, AHEAD = 24;
/** Units told of beside a word, and of a box that is open. */
const FEW = { steps: 1, units: 12, words: 0, matches: false } as const, MANY = { steps: 3, units: 32, words: 4, matches: true } as const;

class Circuits {
  readonly words = new SvelteMap<number, Circuit>();
  readonly boxes = new SvelteMap<string, { value: Circuit | null; error: string | null }>();
  error = $state<string | null>(null);
  /** The word that is being traced. */
  at = $state<number | null>(null);
  #setting: Setting | null = null;
  #key = "";
  #view: readonly [number, number] = [0, 0];
  #rests = true;

  /** Trace the words of this answer; what was traced of another is dropped. */
  open(setting: Setting | null): void {
    this.#rests = false;
    const key = setting ? `${setting.node}|${setting.raw}|${setting.list[0]?.position}|${setting.list.length}` : "";
    if (key !== this.#key) { this.#key = key; this.words.clear(); this.boxes.clear(); this.error = null; }
    this.#setting = setting;
    void this.#next();
  }
  /** Nobody is looking. */
  rest(): void { this.#rests = true; }
  /** The words in view, by their place in the list. */
  see(from: number, to: number): void { if (from !== this.#view[0] || to !== this.#view[1]) { this.#view = [from, to]; void this.#next(); } }
  again(): void { this.error = null; for (const [key, one] of this.boxes) if (one.error) this.boxes.delete(key); void this.#next(); }

  /** How many of the words that are to be traced have been, of how many. */
  get done(): readonly [number, number] { const all = this.#setting?.list ?? [], wanted = all.length <= WHOLE ? all.length : Math.min(all.length, this.#view[1] - this.#view[0] + 1 + AHEAD); return [Math.min(this.words.size, wanted), wanted]; }

  #first(): { position: number; id: number } | null {
    const all = this.#setting?.list ?? [], [from, to] = this.#view, whole = all.length <= WHOLE, free = (i: number): boolean => i >= 0 && i < all.length && !this.words.has(all[i].position);
    for (let i = Math.max(0, from); i <= Math.min(all.length - 1, whole ? all.length - 1 : to + AHEAD); i += 1) if (free(i)) return all[i];
    for (let i = from - 1; i >= Math.max(0, whole ? 0 : from - AHEAD); i -= 1) if (free(i)) return all[i];
    return null;
  }
  async #next(): Promise<void> {
    const setting = this.#setting, key = this.#key;
    if (this.at !== null || this.#rests || !setting || this.error !== null || genStatus.active) return;
    const one = this.#first();
    if (!one) return;
    this.at = one.position;
    try {
      const read = await cachedCircuit(setting.node, { position: one.position, tokenId: one.id, raw: setting.raw, ...FEW }, "background");
      if (this.#key === key) this.words.set(one.position, read);
    } catch (error) { if (this.#key === key) this.error = readingError(error, "This answer could not be traced."); }
    finally { this.at = null; void this.#next(); }
  }

  /** What led to a box, as far as it is known; asked for if it isn't. */
  async want(spot: Spot): Promise<void> {
    const setting = this.#setting, key = this.#key, own = spotKey(spot);
    if (!setting || this.boxes.has(own)) return;
    this.boxes.set(own, { value: null, error: null });
    try {
      const value = await cachedCircuit(setting.node, { position: spot.position, layer: spot.layer, tokenId: spot.id, raw: setting.raw, ...MANY });
      if (this.#key === key) this.boxes.set(own, { value, error: null });
    } catch (error) { if (this.#key === key) this.boxes.set(own, { value: null, error: readingError(error, "This word could not be traced.") }); }
  }
}

export const circuits = new Circuits();
