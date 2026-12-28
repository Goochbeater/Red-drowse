// How each model on offer is built, from the config.json each was published with: its layers, the neurons of each layer's
// MLP, and its attention neurons where a gate gives it some. What the model's river is drawn from before the model itself
// is here to say, and the very same: when it opens, no light has to go anywhere. The base models are offered in this
// order, with who they are by.
const SHAPES: readonly [starts: string, layers: number, each: number, attention?: number, by?: string][] = [
  ["gemma3-270m", 18, 2048], ["gemma3-1b", 26, 6912, 0, "By Google"], ["gemma3-4b", 34, 10240],
  ["qwen3-1.7b", 28, 6144], ["qwen3-4b", 36, 9728],
  ["sprout-1.1-btga-bgdn-pico", 16, 3328, 1024, "By Standard Logits. The smallest of three"], ["sprout-1.1-btga-bgdn-nano", 16, 4992, 1536, "By Standard Logits"],
  ["sprout-1.1", 16, 6656, 2048, "By Standard Logits. The most interpretable model"],
  ["olmicro-275m", 10, 5120, 1024, "By Ai2. The smallest of five"], ["olmicro-450m", 15, 6144, 1024, "By Ai2"], ["olmicro-810m", 15, 8192, 2048, "By Ai2"], ["olmicro-1.4b", 20, 10240, 2048, "By Ai2"], ["olmicro-2.7b", 30, 12288, 2048, "By Ai2. The largest of five"],
  ["qwen35-2b", 24, 6144, 2048, "By Qwen"],
  ["gpt2", 12, 3072, 0, "By OpenAI in 2019"], ["pythia-70m", 6, 2048, 0, "By EleutherAI. The smallest here"],
];
/** The most neurons a layer of any of them has: how high the highest is drawn. */
export const MOST = Math.max(...SHAPES.map(([, , each]) => each));
export interface ModelShape { layers: number; each: number; attention: number }
const own = (id: string | null | undefined) => SHAPES.findIndex(([starts]) => (id ?? "").toLowerCase().startsWith(starts));
export function shapeOf(id: string | null | undefined): ModelShape {
  const at = SHAPES[own(id)];
  return at ? { layers: at[1], each: at[2], attention: at[3] ?? 0 } : { layers: 24, each: 4096, attention: 0 };
}
/** Who made it. */
export const makerOf = (id: string | null | undefined): string | null => SHAPES[own(id)]?.[4] ?? null;
/** Which comes before which: one maker's stand together, the small before the large. */
export const placeOf = (id: string | null | undefined): number => { const at = own(id); return at < 0 ? SHAPES.length : at; };
