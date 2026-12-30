import type { RuntimeInstrumentsService } from "../runtime/contracts";
import { ToolError } from "./types";

export interface Difference { toward: string[]; away: string[]; layers?: number[] | string }

/** What tells some texts from others: at each layer, the mean residual over the first ones less the mean over the second. Each text
 *  runs by itself and counts once, however long it is. Its first token is left out: it is the start token, which stands far from all others. */
export async function differenceOf(instruments: Pick<RuntimeInstrumentsService, "activations">, { toward, away, layers = "workspace" }: Difference, signal?: AbortSignal): Promise<Record<number, Float32Array>> {
  if (!instruments.activations) throw new ToolError("INSTRUMENT_UNAVAILABLE", "This runtime does not read activations.");
  const sides: Map<number, Float64Array>[] = [];
  for (const texts of [toward, away]) {
    if (!texts.length) throw new ToolError("INVALID_INPUT", "Give at least one text on each side.");
    const sum = new Map<number, Float64Array>();
    for (const text of texts) {
      signal?.throwIfAborted();
      const read = await instruments.activations({ text }, { layers }), count = read.stop - read.start, first = count > 1 ? 1 : 0;
      read.layers.forEach((layer, i) => {
        const own = sum.get(layer) ?? new Float64Array(read.width), share = 1 / ((count - first) * texts.length);
        for (let at = first; at < count; at += 1) for (let j = 0, from = (i * count + at) * read.width; j < read.width; j += 1) own[j] += read.data[from + j] * share;
        sum.set(layer, own);
      });
    }
    sides.push(sum);
  }
  return Object.fromEntries([...sides[0]].map(([layer, own]) => [layer, Float32Array.from(own, (value, j) => value - sides[1].get(layer)![j])]));
}
