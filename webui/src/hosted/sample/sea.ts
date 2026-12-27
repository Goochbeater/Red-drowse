// A reply that Qwen3 1.7B really wrote in this browser, with everything Drowse read about it: the odds of every word, what
// each layer would have said, the neurons that pushed for it, the earlier words it drew on, and what the model went on to
// write from the other words it might have chosen. It is what there is to look at before a model is on the device. (data/README.md says how it was made.)
import raw from "../data/sea.json";
import type { AttentionFacts, AttentionLook, AttentionPart, TokenAttention } from "@stdlogits/drowse/webui/lib/attention";
import { poleWords, spoken } from "@stdlogits/drowse/webui/lib/simple/looks";
import type { TokenScore } from "@stdlogits/drowse/webui/lib/types";
import type { Option, Rung } from "@stdlogits/drowse/webui/lib/simple/word";

/** (An attention neuron of this model is one that was fitted to it.) */
export interface Push { unit: string; layer: number; index: number; kind: "mlp" | "ov"; by: number; label: string | null; pole: "+" | "-" }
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

/** What is known of a fitted neuron on one of its sides, where that gives it a name: the words it is told by. */
const known = raw.neurons as unknown as Record<string, [tokens: number[], hold: number, alike: number] | undefined>;
function factsOf(id: string, kind: "q" | "k" | "ov"): AttentionFacts | null {
  const own = known[id];
  if (!own) return null;
  const [ids, hold, alike] = own, tokens = ids.map((one) => words[one]), fires = kind === "k";
  return { fires: fires ? tokens : [], ends: fires ? [] : tokens, focus: fires ? hold : 0, aim: fires ? 0 : hold, fires_alike: fires ? alike : 0, ends_alike: fires ? 0 : alike, steady: 1, tails: 0, top: 0, often: 0 };
}

/** The neurons that pushed hardest for a word of the first reply. */
export const pushesOf = (at: number): Push[] => raw.push[at].map(([unit, by, label, pole]) => {
  const [, layer, kind, index] = /^L(\d+)(n|ov)(\d+)$/.exec(unit as string)!, facts = kind === "ov" ? factsOf(`${unit}${pole}`, "ov") : null;
  const about = facts && poleWords("ov", { ...facts, pole: "+", fires: [], ends: facts.ends.map((token) => ({ token_id: 0, token })), writes: null });
  return { unit: unit as string, layer: Number(layer), index: Number(index), kind: kind === "n" ? "mlp" : "ov", by: by as number, label: about ? `Carries ${about.join(", ")}` : (label as string | null), pole: pole as Push["pole"] };
});

const prompt = raw.before.map((id) => words[id]), written = raw.reply.map((id) => words[id]);
/** Which rows of what the model had before it at a word somebody had said, and what stood in all of them. */
export const contextOf = (at: number): { context: string[]; said: boolean[]; before: number } => { const context = [...prompt, ...written.slice(0, at)]; return { context, said: spoken(context, prompt.length, [asked]), before: prompt.length }; };

type Side = [id: string, much: number] | null;
type Looked = [layer: number, head: number, row: number, weight: number, push: number, place: number, asked: Side, found: Side, brought: Side];
function part(side: Side, kind: AttentionPart["kind"]): AttentionPart[] {
  if (!side) return [];
  const [id, much] = side, [, layer, , index, pole] = /^L(\d+)(q|k|ov)(\d+)([+-])$/.exec(id)!;
  return [{ unit: `L${layer}/${kind}${index}`, kind, layer: Number(layer), index: Number(index), pole: pole as "+" | "-", fitted: true, value: 0, share: kind === "ov" ? much : 0, without: kind === "ov" || much < 0 ? null : much, facts: factsOf(id, kind as "q" | "k" | "ov") }];
}
/** The earlier words that a word of the first reply drew on, and the neurons that found them. */
export function drewOn(at: number): TokenAttention {
  const { gross, words: rows } = raw.drew[at], look = ([layer, head, , weight, push, place, sought, found, brought]: Looked): AttentionLook => ({ layer, head, mixer: "attention", weight, push, asked: part(sought, "q"), found: part(found, "k"), made: { place, asked: 0, found: 0, match: 0 }, brought: part(brought, "ov"), common: 0 });
  return {
    token: { raw_index: at, token_id: raw.reply[at], token: written[at], position: prompt.length + at, prompt_length: prompt.length, probability: 0 }, through: "lens", layers: depth, heads: 16, read: depth, fitted: true, source: null, total: 0, gross, start: 0, steering: null,
    words: (rows as unknown as [number, number, Looked[]][]).map(([row, push, looks]) => ({ row, push, more: 0, looks: looks.map(look) })), context: contextOf(at).context,
  };
}
