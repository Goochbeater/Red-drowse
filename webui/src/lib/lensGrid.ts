// The lens grid's arithmetic, store-free so the node suites load it directly: which runs of positions to read next, what a
// cell says, and how strongly it is shaded.
import type { LensGridJSON } from "./runtime/contracts";

/** Positions read in one go. */
export const RUN = 32;

export type Density = "shades" | "words" | "numbers";
/** What a cell is shaded by: its own likeliest token, the token that came next (or was read), or a watched one. */
export type Shade = "top" | "target" | number;

export const runOf = (position: number): number => Math.floor(position / RUN);

/** The run to read next: what is in view first, from the middle outward, then what lies next to it, then the rest, nearest
 *  first. Null when all that is wanted is there. */
export function nextRun(has: (run: number) => boolean, total: number, view: readonly [number, number], reach: number): number | null {
  const last = runOf(Math.max(0, total - 1)), [from, to] = [runOf(Math.max(0, view[0])), Math.min(last, runOf(Math.max(0, view[1])))], middle = (from + to) / 2;
  let best: number | null = null, least = Infinity;
  for (let run = Math.max(0, from - reach); run <= Math.min(last, to + reach); run += 1) {
    if (has(run)) continue;
    const outside = run < from ? from - run : run > to ? run - to : 0, far = outside * 1000 + Math.abs(run - middle);
    if (far < least) { least = far; best = run; }
  }
  return best;
}

export const isWord = (token: string): boolean => /[\p{L}\p{N}]/u.test(token);

export interface Cell { id: number; token: string; value: number; /** Its place among the cell's tokens (0: the likeliest). */ rank: number }

/** What a cell shows: its likeliest token, or its likeliest word with the place it has. */
export function cellOf(grid: LensGridJSON, layer: number, column: number, words: boolean): Cell | null {
  const at = (layer * grid.columns.length + column) * grid.k;
  for (let rank = 0; rank < grid.k; rank += 1) {
    const id = grid.ids[at + rank], token = grid.tokens[id] ?? "";
    if (!words || isWord(token)) return { id, token, value: grid.values[at + rank], rank };
  }
  return null;
}

/** Every token of a cell, best first. */
export function cellTokens(grid: LensGridJSON, layer: number, column: number): Cell[] {
  const at = (layer * grid.columns.length + column) * grid.k;
  return Array.from({ length: grid.k }, (_, rank) => { const id = grid.ids[at + rank]; return { id, token: grid.tokens[id] ?? "", value: grid.values[at + rank], rank }; });
}

const clamp = (v: number): number => Math.max(0, Math.min(1, v));

/** How strongly a value is shaded, 0 to 1: a probability by its root, so that a tenth can be told from nothing; a
 *  footprint z from 3 (what chance gives) to 30. */
export function strengthOf(value: number, unit: string): number {
  return unit === "probability" ? clamp(value) ** 0.6 : clamp((value - 3) / 27) ** 0.7;
}

/** How strongly a rank is shaded: the likeliest fully, the ten-thousandth not at all. */
export function rankStrength(rank: number): number {
  return clamp(1 - Math.log10(rank + 1) / 4) ** 1.25;
}

/** A reading's number as short as it can be told: `0.41`, `.004`, `<.001`; a footprint z as `12.3`. */
export function short(value: number, unit: string): string {
  if (unit !== "probability") return value.toFixed(1);
  if (value >= 0.995) return "1.0";
  if (value >= 0.01) return value.toFixed(2).slice(1);
  return value >= 0.001 ? value.toFixed(3).slice(1) : "<.001";
}

/** A rank as people count: the likeliest is 1st. */
export function place(rank: number): string {
  const n = rank + 1;
  return n >= 10000 ? `${Math.round(n / 1000)}k` : n.toLocaleString("en-US");
}
