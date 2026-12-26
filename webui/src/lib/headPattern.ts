// A head's whole attention pattern over a conversation (a lower triangle, row by row) and what it amounts to.
import type { HeadPatternJSON } from "./runtime/contracts";
import { decodeFloat16 } from "./units";

export interface HeadPattern { total: number; prompt: number; columns: HeadPatternJSON["columns"]; weights: Float32Array }

export const patternOf = (read: HeadPatternJSON): HeadPattern => ({ total: read.total, prompt: read.prompt_length, columns: read.columns, weights: decodeFloat16(read.weights) });

/** How much position `from` looks at each position up to itself. */
export const rowOf = ({ weights }: HeadPattern, from: number): Float32Array => weights.subarray((from * (from + 1)) / 2, ((from + 1) * (from + 2)) / 2);

/** The most looked at from one position, strongest first. */
export function lookedAt(pattern: HeadPattern, from: number, count: number, skipFirst = false): { position: number; weight: number }[] {
  return Array.from(rowOf(pattern, from), (weight, position) => ({ position, weight })).filter(({ position }) => !(skipFirst && position === 0)).sort((a, b) => b.weight - a.weight).slice(0, count);
}

export interface PatternFact { name: string; about: string; /** Mean attention over the positions it can be asked of (null: none). */ value: number | null; /** From here on it names the head. */ from: number }

/** The five things a head's pattern is asked, as Neuron Lens asks them, here over one conversation. The first position is
 *  left out of the asking: it has only itself to look at. */
export function patternFacts(pattern: HeadPattern): PatternFact[] {
  const { total, columns } = pattern, id = columns.map((c) => c.token_id), sums = [0, 0, 0, 0, 0], asked = [0, 0, 0, 0, 0];
  const before = new Map<number, number[]>();
  for (let q = 0; q < total; q += 1) {
    const copies = before.get(id[q]) ?? [];
    if (q > 0) {
      const row = rowOf(pattern, q);
      sums[0] += row[0]; sums[1] += row[q - 1]; sums[2] += row[q];
      for (const i of [0, 1, 2]) asked[i] += 1;
      if (copies.length) {
        for (const t of copies) { sums[3] += row[t + 1] ?? 0; sums[4] += row[t]; }
        asked[3] += 1; asked[4] += 1;
      }
    }
    copies.push(q); before.set(id[q], copies);
  }
  const value = (i: number) => (asked[i] ? sums[i] / asked[i] : null);
  return [
    { name: "Sink", about: "The first token", value: value(0), from: 0.9 },
    { name: "Previous", about: "The token before", value: value(1), from: 0.5 },
    { name: "Self", about: "Itself", value: value(2), from: 0.5 },
    { name: "Induction", about: "Just past an earlier copy", value: value(3), from: 0.3 },
    { name: "Duplicate", about: "An earlier copy", value: value(4), from: 0.3 },
  ];
}
