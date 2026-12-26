// A reply that Qwen3 1.7B really wrote in this browser, with everything Drowse read about it: the odds of every word, what
// each layer would have said, the units that pushed for it, and what the model went on to write from the other words it
// might have chosen. It is what there is to look at before a model is on the device. (data/README.md says how it was made.)
import raw from "../data/sea.json";
import type { TokenScore } from "@stdlogits/drowse/webui/lib/types";
import type { Option, Rung } from "@stdlogits/drowse/webui/lib/simple/word";

export interface Push { unit: string; layer: number; index: number; kind: "mlp" | "head"; by: number; label: string | null; pole: "+" | "-" | null }
/** A way the reply can go: its words and, from `from` on, what the model wrote after another word than the first time. */
export interface Way { id: string; from: number; tokens: TokenScore[] }

const { words, layers } = raw, pairs = (flat: readonly number[]) => Array.from({ length: flat.length / 2 }, (_, i) => ({ id: flat[2 * i], p: flat[2 * i + 1] / 1e4 }));
const token = (id: number, odds: readonly number[], rawIndex: number): TokenScore => {
  const all = pairs(odds).map(({ id: own, p }) => ({ id: own, text: words[own], logprob: Math.log(Math.max(1e-5, p)) }));
  return { text: words[id], thinking: false, tokenId: id, logprob: all.find((one) => one.id === id)?.logprob ?? Math.log(1e-4), rawIndex, topAlts: null, odds: all } as TokenScore;
};

export const model = "Qwen3 1.7B", asked = raw.asked, depth = layers.length;
/** How the recorded model is built: its layers, and the neurons in each. */
export const shape = { layers: depth, units: [6144, 0, 0] as [number, number, number] };
export const first: Way = { id: "first", from: 0, tokens: raw.reply.map((id, i) => token(id, raw.odds[i], i)) };
const others = new Map(raw.ways.map((way) => [`${way.at}:${way.to}`, { id: `${way.at}:${way.to}`, from: way.at, tokens: [...first.tokens.slice(0, way.at), ...way.words.map((id, i) => token(id, way.odds[i], way.at + i))] } satisfies Way]));
/** What it wrote from another word at a place, where that was recorded. */
export const wayOf = (at: number, option: Option): Way | null => (option.id === null ? null : others.get(`${at}:${option.id}`) ?? null);

/** What each layer would have said in the place of a word of the first reply. */
export const rungsOf = (at: number): Rung[] => layers.map((row, layer) => ({ layer, depth: layer / (depth - 1), trust: row.trust, p: row.own[at] / 1e4, top: row.trust > 0 ? pairs(row.top[at]).map(({ id, p }) => ({ text: words[id], p })) : [], read: ("read" in row && row.read ? row.read[at] : []).map((id) => ({ text: words[id], z: 10 })) }));

/** The units that pushed hardest for a word of the first reply. */
export const pushesOf = (at: number): Push[] => raw.push[at].map(([unit, by, label, pole]) => {
  const [, layer, kind, index] = /^L(\d+)([nQ])(\d+)$/.exec(unit as string)!;
  return { unit: unit as string, layer: Number(layer), index: Number(index), kind: kind === "n" ? "mlp" : "head", by: by as number, label: label as string | null, pole: pole as Push["pole"] };
});
