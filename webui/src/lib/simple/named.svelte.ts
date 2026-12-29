// What a neuron or a head is called in a list: its label; or, in a model whose units have none, the words it writes or fires
// on, read from its weights, one unit after the other so that nothing else has to wait for them. (Only from files that are
// here: a name is no reason to download anything; and no heads, whose weights take seconds to read.)
import { untrack } from "svelte";
import { genStatus } from "../stores/chat.svelte";
import { checkReadingData, readingData } from "../stores/readingData.svelte";
import { requestUnitRead, unitRead } from "../stores/units.svelte";
import { isPoled, type UnitKind } from "../unitTerms";
import { isFittedRead, parseUnit } from "../units";
import { about, capital } from "./explore";
import { poleWords } from "./looks";
import type { UnitLabels } from "../../drawers/token/labels.svelte";

export interface Unnamed { unit: string; kind: UnitKind }
type Pole = "+" | "-" | null;
/** What the groups of `about` say of it, begun as a sentence. (What an attention neuron's gate opens on names it poorly.) */
const DOES: Record<UnitKind, (string | null)[]> = { mlp: ["Fires on", "Writes"], ov: ["Carries", null, "Writes"], qk: ["Looks for", "Looks from"], q: ["Looks for"], k: ["Marks"], head: ["Copies", "Holds back"], expert: [] };
export const NOUN: Record<UnitKind, string> = { mlp: "Neuron", ov: "OV neuron", qk: "QK neuron", q: "Query neuron", k: "Key neuron", head: "Attention head", expert: "Expert" };

export class Named {
  /** `wanted`: the units on screen that nothing else tells apart. */
  constructor(private readonly from: () => UnitLabels, wanted: () => readonly Unnamed[]) {
    $effect(() => {
      if (genStatus.active) return;
      const labels = from(), without = wanted().filter(({ unit, kind }) => kind !== "expert" && kind !== "head" && labels.without(unit, kind));
      if (without.length && readingData.state === "unknown") untrack(() => void checkReadingData());
      if (readingData.state !== "here") return;
      for (const { unit } of without) {
        const own = unitRead(unit, true);
        if (own?.status === "loading") return;
        if (!own) { requestUnitRead(unit, true); return; }
      }
    });
  }

  /** Its name is still on its way: nothing is said of it yet, so that it isn't called one thing and then another. */
  awaited(unit: string, kind: UnitKind, pole: Pole): boolean {
    const side = isPoled(kind) ? pole ?? "+" : null, labels = this.from();
    return !labels.known(unit, kind, side) || (kind !== "mlp" && labels.without(unit, kind) && unitRead(unit, true)?.status === "loading");
  }

  /** `writes`: what it writes says more here than what it fires on. */
  of(unit: string, kind: UnitKind, pole: Pole, writes = false): { text: string; /** It has a label, and one that can be relied on. */ sure: boolean } {
    const side = isPoled(kind) ? pole ?? "+" : null, labels = this.from(), label = labels.label(unit, kind, side);
    // (What a query-key neuron looks for was measured: once that is here, it comes before what anyone wrote about it, and a guess at it isn't told.)
    const weak = labels.rawRow(unit, kind, side)?.weak === true, measured = kind === "qk";
    if (label && !weak && !measured) return { text: capital(label.text), sure: true };
    const read = weak || measured || labels.without(unit, kind) ? unitRead(unit, true)?.value : null;
    if (read && isFittedRead(read)) {
      const at = read.poles.find((own) => own.pole === (side ?? "+")), words = at && poleWords(kind, at);
      if (words) return { text: `${DOES[kind][0]} ${words.join(", ")}`, sure: true };
    }
    if (label && !(weak && measured)) return { text: capital(label.text), sure: !weak };
    if (read && !isFittedRead(read)) {
      const does = about(read, side ?? "+", 3).map(({ words }, i) => ({ words, what: DOES[kind][i] }));
      const found = (writes ? does.toReversed() : does).find(({ words, what }) => what && words.length);
      if (found) return { text: `${found.what} ${found.words.join(", ")}`, sure: false };
    }
    return { text: `${kind === "head" ? "Head" : NOUN[kind]} ${parseUnit(unit)?.index ?? ""}`, sure: false };
  }
}
