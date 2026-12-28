// A fitted attention neuron as a unit (`attentionBasis.ts` has the bases): what it reads of its head's vector, what it
// adds to it, where in the layer that is, and what it was measured to do. A layer's OV neuron is a fitted one where no gate
// makes the output's channels neurons, a query or key neuron where no map of the model's own stands between the two.
//
// `read . x - mean` is how hard it fires on the head's vector `x`, in spreads over ordinary text, and `write` what a spread
// of it adds: `x - (read . x - mean) write` is the vector without it, whatever else the head holds.
import type { BlockSitesSiteRead, BrowserBlockSitesBackend } from "../modelBackend";
import type { AttentionFits } from "./attention";
import { carrying, channelFacts, filterOf, firing, patternOf, type AttentionLayer, type ChannelFacts, type MatchLayer } from "./attentionBasis";
import type { LayerSpec } from "./blockSpec";
import { driveReplay, type NodeReplayForward } from "./nodeReplay";
import type { ReplayProgram } from "./replayProgram";
import type { FittedUnitRef, MatchUnitRef } from "./unitReader";

export type FittedKind = FittedUnitRef["kind"];

/** Where each kind's head vectors are: the queries and keys before their position turns them, the heads' outputs. */
export const FITTED_SITES = { q: "attn.q", k: "attn.k", ov: "attn.z" } as const;

export interface FittedUnit {
  readonly kind: FittedKind;
  readonly layer: number;
  readonly index: number;
  /** Its head: for a key, the key head, which several of the layer's heads can read. */
  readonly head: number;
  readonly heads: readonly number[];
  readonly headDim: number;
  /** Where the head's vector begins in the layer's, and how wide that is. */
  readonly start: number;
  readonly width: number;
  readonly read: Float32Array;
  readonly mean: number;
  readonly write: Float32Array;
  readonly facts: Readonly<Record<"+" | "-", ChannelFacts>>;
}

export function fittedUnit(fit: AttentionLayer, kind: FittedKind, index: number): FittedUnit | null {
  const side = kind === "ov" ? fit.o : fit[kind];
  if (side === null || index >= side.heads * side.headDim) return null;
  const { headDim } = side, head = Math.floor(index / headDim), start = head * headDim, read = filterOf(side, index), shared = fit.heads / side.heads;
  let mean = 0;
  for (let i = 0; i < headDim; i += 1) mean += read[i] * side.mu[start + i];
  return {
    kind, layer: fit.layer, index, head, heads: Array.from({ length: shared }, (_, i) => head * shared + i), headDim, start, width: side.heads * headDim,
    read, mean, write: patternOf(side, index), facts: { "+": channelFacts(side, index, "+"), "-": channelFacts(side, index, "-") },
  };
}

/** `ref`'s neuron, its layer's file fetched if it isn't at hand. */
export async function requireFitted(fits: AttentionFits | undefined, ref: FittedUnitRef, name: string): Promise<FittedUnit> {
  const fit = fits?.layers().includes(ref.layer) ? await fits.layer(ref.layer) : null, unit = fit && fittedUnit(fit, ref.kind, ref.index);
  if (unit) return unit;
  throw Object.assign(new Error(`${name} is a neuron fitted to this model's attention, and those aren't on this device yet. They come when you open the model again while online.`), {
    code: "ATTENTION_PACK_UNAVAILABLE", status: 409, recoverable: true,
  });
}

/** What the engine's queries or keys come to when a neuron of theirs fires as hard as it ever did, on either pole. (A Gated
 *  DeltaNet layer's queries are of the length one over the root of how many channels a head has, its keys of the length one;
 *  those of a softmax layer behind its map have one as their mean square.) One that never went that way is told against what
 *  every channel would have if all were alike. */
export function matchScale(match: MatchLayer | null, side: "q" | "k", { deltanet, keyDim }: Pick<LayerSpec, "deltanet" | "keyDim">): (channel: number) => [number, number] {
  const alike = !deltanet ? 1 : side === "q" ? 1 / keyDim : 1 / Math.sqrt(keyDim);
  return (channel) => [0, match?.[side].channels ?? 0].map((from) => alike * Math.max(1, match?.[side].top[from + channel] ?? 1)) as [number, number];
}

/** What a spread of an OV neuron writes to the residual stream: `W_O` of its pattern. */
export async function writeOf(backend: BrowserBlockSitesBackend, unit: FittedUnit): Promise<Float32Array> {
  const { data, shape: [, d, hd] } = await backend.unitWeightRows("head_write", [{ kind: "head", layer: unit.layer, index: unit.head }]);
  return Float32Array.from({ length: d }, (_, i) => {
    let sum = 0;
    for (let j = 0; j < hd; j += 1) sum += data[i * hd + j] * unit.write[j];
    return sum;
  });
}

/** How hard it fires, against its strongest firings on ordinary text at that pole (as every unit's activity is told). */
export function against(unit: FittedUnit, value: number): number {
  return value / Math.max(1, unit.facts[value >= 0 ? "+" : "-"].top);
}

/** An attention neuron whose value on a word can be read off one of its layer's sites: `value` of the site's vector there,
 *  which begins at `at`. */
export interface SiteUnit {
  readonly layer: number;
  readonly name: Extract<BlockSitesSiteRead["name"], "q" | "k" | "z">;
  /** It is the word's own (a key: what later words find it by), not what was there as the word was being written. */
  readonly own?: boolean;
  value(data: Float32Array, at: number): number;
}

export const tracedBy = (unit: FittedUnit): SiteUnit => ({
  layer: unit.layer, name: ({ q: "q", k: "k", ov: "z" } as const)[unit.kind], own: unit.kind === "k",
  value(data, at) {
    let sum = -unit.mean;
    for (let i = 0; i < unit.headDim; i += 1) sum += unit.read[i] * data[at + unit.start + i];
    return against(unit, sum);
  },
});

/** A neuron of the model's own queries or keys: a QK neuron where a word asks with it. */
export async function askedWith(fits: AttentionFits | undefined, ref: MatchUnitRef, layer: LayerSpec): Promise<SiteUnit> {
  const name = ref.kind === "k" ? "k" : "q", [plus, minus] = matchScale(await fits?.match(ref.layer) ?? null, name, layer)(ref.index);
  return { layer: ref.layer, name, own: name === "k", value: (data, at) => { const value = data[at + ref.index]; return value / (value >= 0 ? plus : minus); } };
}

/** What each of `units` was on every token of a reply, `[tokens]` each: a query neuron on the words that look, a key neuron
 *  on those that can be found, an output neuron on those something was carried to. */
export async function siteTraces(
  backend: BrowserBlockSitesBackend,
  units: readonly SiteUnit[],
  forward: NodeReplayForward,
  program: ReplayProgram | null,
  options: { canThink?: boolean; signal?: AbortSignal } = {},
): Promise<Float32Array[]> {
  const stop = forward.ids.length, keyOf = ({ layer, name }: SiteUnit) => `${layer}:${name}`;
  const wanted = [...new Map(units.map((unit) => [keyOf(unit), { layer: unit.layer, name: unit.name, start: 0, stop }]))];
  const { sites } = await driveReplay(backend, { program, anatomyPosition: null, activity: null, patternLayers: null, sites: wanted.map(([, read]) => read) }, forward, options);
  return units.map((unit) => {
    const { data } = sites![wanted.findIndex(([key]) => key === keyOf(unit))], width = data.length / stop, out = new Float32Array(forward.rawIds.length);
    for (const { firstRow, stopRow, at } of forward.spans) for (let row = firstRow; row < stopRow; row += 1) {
      const position = at + row - firstRow + (unit.own ? 1 : 0);
      if (position < stop) out[row] = unit.value(data, position * width);
    }
    return out;
  });
}

/** What each of a layer's fitted output neurons did for a token: how hard it fired on the heads' outputs `z`, and that times
 *  what a spread of it is worth along `b`, both `[heads * headDim]`. */
export function outputPushes({ heads, headDim, o }: AttentionLayer, z: Float32Array, b: Float32Array): { fired: Float32Array; pushed: Float32Array } | null {
  if (o === null) return null;
  const fired = new Float32Array(heads * headDim), pushed = new Float32Array(heads * headDim);
  for (let head = 0; head < heads; head += 1) {
    const at = head * headDim, f = firing(o, head, z, at), y = carrying(o, head, b, at);
    fired.set(f, at);
    for (let c = 0; c < headDim; c += 1) pushed[at + c] = f[c] * y[c];
  }
  return { fired, pushed };
}
