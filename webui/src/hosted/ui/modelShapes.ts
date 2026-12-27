// How each model on offer is built, from the config.json each was published with: its layers, the neurons of each layer's
// MLP, and its attention neurons where a gate gives it some. What the model's river is drawn from before the model itself
// is here to say, and the very same: when it opens, no light has to go anywhere.
const SHAPES: readonly [starts: string, layers: number, each: number, attention?: number][] = [
  ["gemma3-270m", 18, 2048], ["gemma3-1b", 26, 6912], ["gemma3-4b", 34, 10240],
  ["qwen3-1.7b", 28, 6144], ["qwen3-4b", 36, 9728], ["qwen35-2b", 24, 6144, 2048],
  ["gpt2", 12, 3072], ["pythia-70m", 6, 2048],
];
export interface ModelShape { layers: number; each: number; attention: number }
export function shapeOf(id: string | null | undefined): ModelShape {
  const own = SHAPES.find(([starts]) => (id ?? "").toLowerCase().startsWith(starts));
  return own ? { layers: own[1], each: own[2], attention: own[3] ?? 0 } : { layers: 24, each: 4096, attention: 0 };
}
