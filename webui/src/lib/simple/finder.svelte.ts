// Looking for a neuron by a word it writes or fires on, or by its address.
import { apiInstruments } from "../runtime/services";
import { sessionState } from "../stores/session.svelte";
import { absentUnit, parseQuery } from "../units";
import type { UnitTopHitJSON } from "../types";
import type { UnitLabels } from "../../drawers/token/labels.svelte";

export class Finder {
  query = $state("");
  hits: { by: "writes" | "fires"; list: UnitTopHitJSON[] }[] = $state.raw([]);
  looking = $state(false);
  nothing: string | null = $state(null);
  readonly asked = $derived(parseQuery(this.query));
  /** The address names nothing this model has: why. */
  readonly missing = $derived(this.asked.mode === "id" && this.asked.ref ? absentUnit(this.asked.ref, sessionState.info?.architecture) : null);
  readonly word = $derived(this.query.trim() && this.asked.mode === "word" ? this.query.trim() : null);
  #timer: ReturnType<typeof setTimeout> | null = null;
  #serial = 0;

  constructor(private readonly labels: UnitLabels, private readonly by: readonly ("writes" | "fires")[], private readonly k = 8) {}

  /** The query has changed. `able`: this runtime can look units up by a word. */
  search(able: boolean): void {
    this.stop();
    const own = ++this.#serial, { asked } = this;
    this.hits = []; this.nothing = null; this.looking = false;
    if (asked.mode === "id") { this.nothing = this.missing; if (asked.ref && !this.missing) this.labels.want([{ unit: asked.ref.id }]); return; }
    const word = this.word;
    if (!word || !able) return;
    this.looking = true;
    this.#timer = setTimeout(async () => {
      try {
        const found = await Promise.all(this.by.map(async (by) => ({ by, list: (await apiInstruments.unitTop?.(word, { by, k: this.k }))?.hits ?? [] })));
        if (own !== this.#serial) return;
        this.hits = found.filter(({ list }) => list.length);
        this.labels.want(found.flatMap(({ list }) => list));
        if (!this.hits.length) this.nothing = `No neuron stands out for “${word}”.`;
      } catch { if (own === this.#serial) this.nothing = `“${word}” can't be looked up in this model right now.`; }
      finally { if (own === this.#serial) this.looking = false; }
    }, 240);
  }
  clear(): void { this.query = ""; this.search(false); }
  stop(): void { if (this.#timer !== null) clearTimeout(this.#timer); this.#timer = null; }
}
