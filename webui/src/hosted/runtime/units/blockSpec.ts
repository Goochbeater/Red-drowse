// A model's block description for the unit reads and the block-sites surface (B1 §8.2), and the
// small arithmetic the surface's layouts share. Engine-neutral: the engine that serves block
// sites builds a `BlockSpec` from the model it loaded.

import type { Rotary } from "./attentionBasis";

export type BlockActivation = "silu" | "gelu_tanh" | "gelu";

export type MixerKind = "attention" | "deltanet";

/** Per-layer mixer and MLP geometry for uniform or hybrid stacks (e.g. Qwen3.5 3:1 DeltaNet + gated attention). */
export interface LayerSpec {
  readonly mixerKind: MixerKind;
  readonly deltanet: boolean;
  readonly mixerGated: boolean;
  readonly dFF: number;
  readonly nHeads: number;
  readonly nKvHeads: number;
  readonly headDim: number;
  readonly keyDim: number;
  /** Its queries meet its keys through a bilinear map of the model's own (Sprout), so each query and
   *  each key channel is a neuron. */
  readonly mapped?: boolean;
}

/** How many channels a layer's queries or keys have. (Of a Gated DeltaNet layer both are its key heads'.) */
export function matchWidth(ls: Pick<LayerSpec, "deltanet" | "nHeads" | "nKvHeads" | "headDim" | "keyDim">, kind: "qk" | "q" | "k"): number {
  return ls.deltanet ? ls.nKvHeads * ls.keyDim : (kind === "k" ? ls.nKvHeads : ls.nHeads) * ls.headDim;
}

/** One model's blocks as the unit reads, anatomy and activity read them (softmax attention or
 *  Gated DeltaNet and a dense MLP, under RMSNorms or LayerNorms, sequential or parallel).
 *  `null` means "none". */
export interface BlockSpec {
  readonly dFF: number;
  readonly nHeads: number;
  readonly nKvHeads: number;
  readonly headDim: number;
  /** Per-layer mixer specs when layers differ or have gated output channels (OV neurons). */
  readonly layers?: readonly LayerSpec[];
  /** True when at least one layer has channel-wise output gating (OV attention neurons). */
  readonly hasGatedMixer?: boolean;
  /** Gemma's sandwich norms around the attention and MLP writes (`N_ao`, `N_mo`). */
  readonly sandwich: boolean;
  /** The residual's norms are LayerNorms (GPT-2, GPT-NeoX), which subtract their input's mean:
   *  a write's mean reaches no reader, so writes, read rows and cotangents are read centred
   *  over `d` (native `LayerAnatomy.centred`). */
  readonly centred: boolean;
  /** GPT-NeoX's parallel residual: attention and the MLP both read the block's input, and `mid`
   *  is that input plus the attention write (computed, not tapped). */
  readonly parallel: boolean;
  /** A gated MLP (`act(gate·x)·(up·x)`, two poles) or an ungated one (`act(fc·x)`, GPT-2's and
   *  GPT-NeoX's: one pole, whose second read row is zero). */
  readonly gated: boolean;
  /** RMSNorm weight offset: 1 for Gemma's `1 + w`, 0 for Qwen3's `w` (and LayerNorms). */
  readonly normOffset: 0 | 1;
  readonly activation: BlockActivation;
  /** Input embedding scale `s_E` (Gemma `√d`, Qwen3 1). */
  readonly embedScale: number;
  /** An RMSNorm between the scaled embedding and block 0 (Olmicro): token `v` adds
   *  `γ_e ⊙ s_E·E[v] / rms(s_E·E[v])` to the residual. */
  readonly embedNorm?: boolean;
  /** Block attention residuals (Sprout): each sublayer reads a router's mixture of the embedding
   *  and of what every `cellLayers` layers wrote, the running cell among them. A block's `out` and
   *  `mid` are that cell's. */
  readonly routed?: { readonly cellLayers: number };
  /** The blocks' norm ε (RMSNorm or LayerNorm). */
  readonly rmsEps: number;
  readonly qkNorm: boolean;
  /** Attention score scale (Gemma `query_pre_attn_scalar^-0.5`, Qwen3 `head_dim^-0.5`). */
  readonly attnScaling: number;
  readonly attnLogitSoftcap: number | null;
  readonly finalLogitSoftcap: number | null;
  /** RoPE θ of the global layers. */
  readonly ropeTheta: number;
  /** RoPE θ of the local (sliding) layers, or null when every layer uses `ropeTheta`. */
  readonly ropeLocalTheta: number | null;
  /** 1 / the global layers' rope scaling factor (1 when unscaled). */
  readonly ropeGlobalScale: number;
  /** How much of a head's width turns with the position: all of it (1, or absent), a quarter in GPT-NeoX and
   *  Qwen3.5, none in GPT-2. */
  readonly ropePartial?: number;
  /** Gemma rotates q/k in the graph; Qwen3 rotates them as its KV cache stores them. */
  readonly ropeInGraph: boolean;
  /** Local layers attend to `i − W < j ≤ i`. */
  readonly slidingWindow: number | null;
  /** Layer `L` is global when `(L + 1) % pattern == 0`, local otherwise. */
  readonly slidingPattern: number | null;
}

/** The most sources a router mixes: the embedding and four cells. */
export const ROUTED_SOURCES = 5;

/** Rows whose producing position is below this are excluded from unit ablation and activity
 *  (the sink at 0; unproduced rows below 0). B1 §2.3, §3.1. */
export const UNIT_POSITIONS_FROM = 1;

/** Resolve one layer's geometry from a flat or hybrid `BlockSpec`. */
export function layerSpec(
  spec: Pick<BlockSpec, "dFF" | "nHeads"> & Partial<Pick<BlockSpec, "nKvHeads" | "headDim" | "layers" | "hasGatedMixer">>,
  layer: number,
): LayerSpec {
  const perLayer = spec.layers?.[layer];
  if (perLayer !== undefined) return perLayer;
  const headDim = spec.headDim ?? 0;
  return {
    mixerKind: "attention",
    deltanet: false,
    mixerGated: spec.hasGatedMixer === true,
    dFF: spec.dFF,
    nHeads: spec.nHeads,
    nKvHeads: spec.nKvHeads ?? spec.nHeads,
    headDim,
    keyDim: headDim,
  };
}

/** Maximum head count across layers (`spec.nHeads` for uniform stacks). */
export function maxHeadCount(
  spec: Pick<BlockSpec, "nHeads"> & Partial<Pick<BlockSpec, "layers">>,
): number {
  return spec.layers && spec.layers.length > 0
    ? Math.max(...spec.layers.map((ls) => ls.nHeads))
    : spec.nHeads;
}

/** Flat offset into `[Σ_l H_l]` per-head arrays (`headScale`, `headTop`, `head`) at `layer`. */
export function headLayerOffset(
  spec: Pick<BlockSpec, "nHeads"> & Partial<Pick<BlockSpec, "layers">>,
  layer: number,
): number {
  if (!spec.layers) return layer * spec.nHeads;
  let offset = 0;
  for (let l = 0; l < layer; l += 1) offset += spec.layers[l].nHeads;
  return offset;
}

/** Flat offset into `[Σ_l H_l·hd_l]` per-channel arrays (`headMean`) at `layer`. */
export function headMeanLayerOffset(
  spec: Pick<BlockSpec, "nHeads"> & Partial<Pick<BlockSpec, "headDim" | "layers">>,
  layer: number,
): number {
  if (!spec.layers) return layer * spec.nHeads * (spec.headDim ?? 0);
  let offset = 0;
  for (let l = 0; l < layer; l += 1) {
    const ls = spec.layers[l];
    offset += ls.nHeads * ls.headDim;
  }
  return offset;
}

/** Flat offset into `[Σ_l 2·H_l·hd_l]` per-OV-pole scale arrays (`attnScale`, `attnTop`, `attn`) at `layer`. */
export function attnScaleLayerOffset(
  spec: Pick<BlockSpec, "nHeads"> & Partial<Pick<BlockSpec, "headDim" | "layers">>,
  layer: number,
): number {
  if (!spec.layers) return layer * 2 * spec.nHeads * (spec.headDim ?? 0);
  let offset = 0;
  for (let l = 0; l < layer; l += 1) {
    const ls = spec.layers[l];
    offset += 2 * ls.nHeads * ls.headDim;
  }
  return offset;
}

/** Whether model layer `layer` is a local (sliding-window) layer under `spec`. */
export function isLocalAttentionLayer(spec: BlockSpec, layer: number): boolean {
  return spec.slidingPattern !== null && (layer + 1) % spec.slidingPattern !== 0;
}

/** How a softmax layer turns its queries and keys: the frequencies of its first `2 * freqs.length` coordinates. */
export function rotaryOf(spec: BlockSpec, layer: number): Rotary {
  const local = isLocalAttentionLayer(spec, layer), width = 2 * Math.floor(Math.trunc(layerSpec(spec, layer).headDim * (spec.ropePartial ?? 1)) / 2);
  const theta = local && spec.ropeLocalTheta !== null ? spec.ropeLocalTheta : spec.ropeTheta, scale = local ? 1 : spec.ropeGlobalScale;
  return { freqs: Float64Array.from({ length: width / 2 }, (_, i) => scale / theta ** ((2 * i) / width)) };
}

/** What a softmax layer's scores are scaled by. */
export const scoreScale = (spec: BlockSpec, layer: number): number => spec.layers ? layerSpec(spec, layer).headDim ** -0.5 : spec.attnScaling;

/** `∏ factors`, refusing a non-integer factor or a product past safe integer arithmetic. */
export function checkedProduct(label: string, ...factors: number[]): number {
  let value = 1;
  for (const factor of factors) {
    if (!Number.isSafeInteger(factor) || factor < 0) throw new RangeError(`${label} has an invalid factor`);
    value *= factor;
    if (!Number.isSafeInteger(value)) throw new RangeError(`${label} exceeds safe integer arithmetic`);
  }
  return value;
}

/** Floats per layer of the replay's anatomy taps: `block_in | mid | out_pre | out | attn_o |
 *  mlp_o | act | z` = `6·d + d_ff + max(H·hd)` (B1 §2.3). */
export function anatomyStride(hiddenSize: number, spec: BlockSpec): number {
  if (!Number.isSafeInteger(hiddenSize) || hiddenSize < 1) throw new RangeError("anatomy hidden size must be a positive integer");
  const zWidth = spec.layers && spec.layers.length > 0
    ? Math.max(...spec.layers.map((ls) => checkedProduct("anatomy head site", ls.nHeads, ls.headDim)))
    : checkedProduct("anatomy head site", spec.nHeads, spec.headDim);
  const stride = checkedProduct("anatomy residual fields", spec.routed ? 9 : 6, hiddenSize) + spec.dFF + zWidth + (spec.routed ? 3 * ROUTED_SOURCES : 0);
  if (!Number.isSafeInteger(stride)) throw new RangeError("anatomy stride exceeds safe integer arithmetic");
  return stride;
}
