// Looking for a neuron by a word it writes or fires on, or by its address.
import { apiInstruments } from "../runtime/services";
import { wordSearchError } from "../runtime/userFacingError";
import { sessionState } from "../stores/session.svelte";
import { readingData } from "../stores/readingData.svelte";
import { fitsAttention, noteUnread } from "../stores/units.svelte";
import { absentUnit, parseQuery } from "../units";
import type { UnitTopHitJSON } from "../types";
import type { UnitLabels } from "../../drawers/token/labels.svelte";

export class Finder {
  query = $state("");
  hits: { by: "writes" | "fires"; list: UnitTopHitJSON[] }[] = $state.raw([]);
  looking = $state(false);
  nothing: string | null = $state(null);
  /** The model's neurons were left out at the download, so there is nothing to look through until they are fetched. */
  left = $state(false);
  readonly asked = $derived(parseQuery(this.query));
  /** The address names nothing this model has: why. */
  readonly missing = $derived(this.asked.mode === "id" && this.asked.ref ? absentUnit(this.asked.ref, sessionState.info?.architecture, fitsAttention()) : null);
  readonly word = $derived(this.query.trim() && this.asked.mode === "word" ? this.query.trim() : null);
  #timer: ReturnType<typeof setTimeout> | null = null;
  #serial = 0;

  constructor(private readonly labels: UnitLabels, private readonly by: readonly ("writes" | "fires")[], private readonly k = 8) {}

  /** The query has changed. `able`: this runtime can look units up by a word. */
  search(able: boolean): void {
    this.stop();
    const own = ++this.#serial, { asked } = this;
    this.hits = []; this.nothing = null; this.looking = false; this.left = false;
    if (asked.mode === "id") { this.nothing = this.missing; if (asked.ref && !this.missing) this.labels.want([{ unit: asked.ref.id }]); return; }
    const word = this.word;
    if (!word || !able) return;
    if (readingData.state === "missing") { this.left = true; return; }
    this.looking = true;
    this.#timer = setTimeout(async () => {
      try {
        for (const by of this.by) {
          const list = (await apiInstruments.unitTop?.(word, { by, k: this.k }))?.hits ?? [];
          if (own !== this.#serial) return;
          if (list.length) this.hits = [...this.hits, { by, list }];
          this.labels.want(list);
        }
        if (!this.hits.length) this.nothing = `No neuron stands out for “${word}”.`;
      } catch (error) { noteUnread(error); if (own === this.#serial && !this.hits.length) this.nothing = wordSearchError(error, `“${word}” can't be looked up right now.`); }
      finally { if (own === this.#serial) this.looking = false; }
    }, 240);
  }
  clear(): void { this.query = ""; this.search(false); }
  stop(): void { if (this.#timer !== null) clearTimeout(this.#timer); this.#timer = null; }
}
