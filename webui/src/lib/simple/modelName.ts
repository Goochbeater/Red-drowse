// What a model is called: "qwen3-1.7b" and "Qwen/Qwen3-1.7B" are both Qwen3 1.7B.
import type { ModelArchitectureJSON } from "../types";
import { kindsOf } from "./field";

const NAMES: Record<string, string> = {
  gpt2: "GPT-2", gpt: "GPT", llama: "Llama", smollm: "SmolLM", smollm2: "SmolLM2", smollm3: "SmolLM3", olmo: "OLMo", olmo2: "OLMo 2", olmo3: "OLMo 3", olmoe: "OLMoE", olmicro: "Olmicro",
  deepseek: "DeepSeek", gemma: "Gemma", gemma2: "Gemma 2", gemma3: "Gemma 3", gemma4: "Gemma 4", mistral: "Mistral", mixtral: "Mixtral", ministral: "Ministral", phi: "Phi", pythia: "Pythia", qwen: "Qwen", qwen2: "Qwen2", qwen25: "Qwen2.5", qwen3: "Qwen3", qwen35: "Qwen3.5", qwen36: "Qwen3.6", talkie: "Talkie", drowse: "Drowse", moe: "MoE",
};
/** Words a name carries for a download page's sake. */
const LEFT_OUT = /^(it|instruct|chat|hf|deduped|web|fixture|mlc|q\d\w*|f16|bf16|int4|int8|4bit|8bit|awq|gptq|gguf|bnb|btga|bgdn)$/i;

export function modelName(id: string | null | undefined): string {
  // (A phone's LiteRT-LM file is named as the model is, and one of one's own as its file is.)
  const last = (id ?? "").split("/").at(-1)?.trim().replace(/^litert-(file:)?/, "").replace(/\.litertlm$/i, "") ?? "";
  if (!last) return "No model";
  const words = last.replace(/qwen[-_ ]?3[._]5/i, "qwen35").replace(/qwen[-_ ]?3[._]6/i, "qwen36").replace(/qwen[-_ ]?2[._]5/i, "qwen25").split(/[-_ ]+/).filter((word, i) => word && (i === 0 || !LEFT_OUT.test(word)));
  const out = words.map((word, i) => {
    if (NAMES[word.toLowerCase()]) return NAMES[word.toLowerCase()];
    if (/^\d+(\.\d+)?[bmk]$/i.test(word) || /^e\d+b$/i.test(word) || /^a\d+b$/i.test(word)) return word.toUpperCase();
    if (/^pt$/i.test(word)) return "Base";
    if (/^v?\d/i.test(word)) return word;
    return i === 0 || word === word.toLowerCase() ? word[0].toUpperCase() + word.slice(1) : word;
  });
  return out.join(" ");
}

export interface Shape { layers: number; units: readonly [number, number, number]; known: boolean }
/** How many layers there are and how many units of each kind in one, for the water: neurons, attention neurons, and none it can't show. */
export function modelShape(shape: ModelArchitectureJSON | null | undefined): Shape {
  if (!shape) return { layers: 24, units: [4096, 0, 0], known: false };
  const attention = shape.attention_neurons ? Math.max(0, ...shape.attention_neurons) : 0;
  return { layers: shape.layers, units: [shape.neurons_per_layer ?? 4 * shape.hidden_size, attention, 0], known: shape.neurons_per_layer !== null };
}
/** Every neuron its attention has, its own and those that were made for it. */
export function attentionCount(shape: ModelArchitectureJSON): number {
  return Array.from({ length: shape.layers }, (_, layer) => kindsOf(shape, "attention", layer)).flat().reduce((sum, { n }) => sum + n, 0);
}
