// How each model on offer is built, from the config.json each was published with: its layers, and the neurons of each
// layer's MLP. What the model's river is drawn from before the model itself is here to say.
const SHAPES: readonly [starts: string, layers: number, each: number][] = [
  ["gemma3-270m", 18, 2048], ["gemma3-1b", 26, 6912], ["gemma3-4b", 34, 10240],
  ["qwen3-1.7b", 28, 6144], ["qwen3-4b", 36, 9728], ["qwen35-2b", 24, 6144],
  ["gpt2", 12, 3072], ["pythia-70m", 6, 2048],
];
export interface ModelShape { layers: number; each: number }
export function shapeOf(id: string | null | undefined): ModelShape {
  const own = SHAPES.find(([starts]) => (id ?? "").toLowerCase().startsWith(starts));
  return own ? { layers: own[1], each: own[2] } : { layers: 24, each: 4096 };
}
