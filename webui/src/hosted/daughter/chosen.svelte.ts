// The character that is being read, wherever it stands, and what was found.
import { daughter } from "./mind/client.svelte";
import type { Reading } from "./mind/writer";
import type { Plant } from "./plants";
import { ribbons, talk } from "./talk.svelte";

class Chosen {
  /** Which verse of the page's it is in (by the line it answers), and which of its characters it is. */
  spot = $state.raw<{ turn: number; at: number } | null>(null);
  plant = $state<Plant>("chrysanthemum");
  /** What was found: kept up while the next is looked for. */
  found = $state.raw<{ of: Reading; ids: number[]; at: number; turn: number; i: number } | null>(null);
  /** One character after another is being gone through, quickly. */
  swift = $state(false);
  private asked = 0;
  private before = 0;

  readonly turn = $derived(this.spot ? talk.turns.find(({ you }) => you.id === this.spot!.turn) ?? null : null);
  readonly verse = $derived(this.turn?.its.flatMap(({ ids }) => ids) ?? []);

  async read(turn: number, at: number) {
    const asked = ++this.asked, now = performance.now();
    this.swift = now - this.before < 420;
    this.before = now;
    // (What it might have written instead comes first, whenever a character is taken up.)
    if (!this.spot) this.plant = "chrysanthemum";
    this.spot = { turn, at };
    const line = this.turn, verse = this.verse;
    if (!line || at < 0 || at >= verse.length) { this.close(); return; }
    const before = talk.way(line.you.id), ids = [...before, ...verse], knot = line.its.find((one, i) => at < line.its.slice(0, i + 1).reduce((sum, { ids: own }) => sum + own.length, 0));
    const of = await daughter.read(ids, before.length + at, ribbons(knot?.tied)).catch(() => null);
    if (asked === this.asked && of) this.found = { of, ids, at: before.length + at, turn, i: at };
  }
  close() { this.asked += 1; this.spot = null; }
}
export const chosen = new Chosen();
