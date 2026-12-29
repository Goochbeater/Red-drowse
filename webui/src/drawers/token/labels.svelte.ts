// The catalog's labels for the units a token view shows, asked once per unit (both poles of a
// neuron come back together) and kept for the view's life. Labels are disk reads on the server, so
// they skip the model queue. An unbound catalog is asked again only after a while, so binding one in
// the Units room reaches an open token view.

import { SvelteMap } from "svelte/reactivity";
import { apiInstruments } from "../../lib/runtime/services";
import type { UnitLabelJSON } from "../../lib/types";
import { labelText } from "./anatomy";
import { isPoled, type UnitKind } from "../../lib/unitTerms";

const RETRY_UNBOUND_MS = 30_000;
const MAX_PER_REQUEST = 128;

const keyOf = (unit: string, pole: "+" | "-" | null) => `${unit}|${pole ?? ""}`;

export class UnitLabels {
  /** The catalog's credit while it is bound ("Labels by Claude Haiku 5.5"). */
  credit: string | null = $state(null);
  #rows = new SvelteMap<string, UnitLabelJSON | null>();
  #asked = new Set<string>();
  #unboundAt = -Infinity;
  /** There is no catalog for this model. */
  #none = $state(false);

  /** The label a row shows: a poled unit's by its pole (none when the pole is unknown), a head's or
   *  an expert's. */
  label(unit: string, kind: UnitKind, pole: "+" | "-" | null): { text: string; tip: string } | null {
    if (isPoled(kind) && pole === null) return null;
    return labelText(this.#rows.get(keyOf(unit, isPoled(kind) ? pole : null)), kind);
  }

  /** The raw catalog label record for confidence, URL, and sibling-model attribution. */
  rawRow(unit: string, kind: UnitKind, pole: "+" | "-" | null): UnitLabelJSON | null {
    if (isPoled(kind) && pole === null) return null;
    return this.#rows.get(keyOf(unit, isPoled(kind) ? pole : null)) ?? null;
  }

  /** It was asked for, and has no label (on either side). */
  without(unit: string, kind: UnitKind): boolean {
    if (this.#none || !apiInstruments.unitLabels) return true;
    const own = (isPoled(kind) ? ["+", "-"] as const : [null]).map((pole) => this.#rows.get(keyOf(unit, pole)));
    return own.some((row) => row !== undefined) && own.every((row) => !labelText(row, kind));
  }

  /** Whether it has a label, and which, is known. */
  known(unit: string, kind: UnitKind, pole: "+" | "-" | null): boolean {
    return this.#none || !apiInstruments.unitLabels || this.#rows.has(keyOf(unit, isPoled(kind) ? pole : null));
  }

  /** Ask for the units not asked yet, as many at a time as a request may name. */
  want(units: readonly { unit: string }[]): void {
    const read = apiInstruments.unitLabels;
    if (!read || Date.now() - this.#unboundAt < RETRY_UNBOUND_MS) return;
    const all = [...new Set(units.map(u => u.unit))].filter(unit => !this.#asked.has(unit));
    for (const unit of all) this.#asked.add(unit);
    const none = (units: string[]): void => { for (const unit of units) for (const pole of ["+", "-", null] as const) if (!this.#rows.has(keyOf(unit, pole))) this.#rows.set(keyOf(unit, pole), null); };
    for (let at = 0; at < all.length; at += MAX_PER_REQUEST) {
      const fresh = all.slice(at, at + MAX_PER_REQUEST);
      read.call(apiInstruments, fresh)
        .then(answer => {
          if (!answer.catalog.bound) {
            this.credit = null;
            this.#none = true;
            this.#unboundAt = Date.now();
            for (const unit of fresh) this.#asked.delete(unit);
            return;
          }
          this.credit = answer.catalog.credit;
          this.#none = false;
          for (const row of answer.labels) this.#rows.set(keyOf(row.unit, row.pole), row.label);
          none(fresh);
        })
        .catch(() => {
          // Labels are optional: a failed read leaves the rows unlabelled and is not retried.
          none(fresh);
        });
    }
  }
}
