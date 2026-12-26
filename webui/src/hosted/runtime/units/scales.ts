// Unit statistics and reading scales (native `drowse/units/stats.py`): the neutral
// statistics B6's core pack carries, and the soft floored scale every unit reading divides by.
import {
  attnScaleLayerOffset,
  headLayerOffset,
  layerSpec,
  maxHeadCount,
  type BlockSpec,
} from "./blockSpec";

/** One model's neutral unit statistics (`UnitStats`, fp32), plus the neutral `out` and `mid`
 *  means (the S centring at each site, `[L, d]`). */
export interface UnitStatistics {
  readonly documents: number;
  /** `[L, dFF]`. */
  readonly neuronMean: Float32Array;
  /** `[L, 2, dFF]`: row 0 the `+` pole's `act_top`, row 1 the `−` pole's. */
  readonly neuronScale: Float32Array;
  /** `[L, H, hd]` (or concatenated per-layer widths for hybrid stacks). */
  readonly headMean: Float32Array;
  /** `[L, H]` (or concatenated per-layer head counts). */
  readonly headScale: Float32Array;
  /** Optional `[Σ_l 2·H_l·hd_l]` OV neuron scales on gated attention / DeltaNet layers. */
  readonly attnScale?: Float32Array | null;
}

export const SCALE_FLOOR_SHARE = 0.25;

/** The reading scales (`UnitScales`): source, detail and per layer the `act_top` tables and
 *  the soft scales a reading divides by (`neuron [L, 2, dFF]`, `head [Σ_l H_l]`, optional `attn`). */
export interface UnitScales {
  readonly source: "neutral" | "catalog";
  readonly detail: string;
  readonly neuronTop: Float32Array;
  readonly headTop: Float32Array;
  readonly neuron: Float32Array;
  readonly head: Float32Array;
  readonly attnTop?: Float32Array | null;
  readonly attn?: Float32Array | null;
  readonly typical: {
    readonly neuron: Float32Array;
    readonly head: Float32Array;
    readonly attn?: Float32Array | null;
    readonly modelNeuron: number;
    readonly modelHead: number;
    readonly modelAttn?: number;
  };
}

/** torch's `median()` of the positive entries: the lower middle for an even count; 0 when none
 *  is positive. */
export function typicalScale(values: ArrayLike<number>): number {
  const positive: number[] = [];
  for (let i = 0; i < values.length; i += 1) if (values[i] > 0) positive.push(values[i]);
  if (positive.length === 0) return 0;
  positive.sort((a, b) => a - b);
  return positive[Math.floor((positive.length - 1) / 2)];
}

/** `sqrt(s² + (c·m)²)` in fp32. */
export function softScale(scale: number, base: number): number {
  const floor = Math.fround(SCALE_FLOOR_SHARE * base);
  return Math.fround(Math.sqrt(Math.fround(Math.fround(scale * scale) + Math.fround(floor * floor))));
}

/** Native `reading_scales` over the neutral statistics: each layer's floor base is the larger of
 *  its typical scale and the model's. Handles both uniform and ragged hybrid layer stacks. */
export function readingScales(
  stats: UnitStatistics,
  spec: Pick<BlockSpec, "dFF" | "nHeads"> & Partial<Pick<BlockSpec, "headDim" | "layers">>,
  layers: number,
  source: UnitScales["source"] = "neutral",
  detail = `${stats.documents} neutral statements`,
): UnitScales {
  const F = spec.dFF;
  const modelNeuron = source === "neutral" ? typicalScale(stats.neuronScale) : 0;
  const modelHead = source === "neutral" ? typicalScale(stats.headScale) : 0;
  const neuron = new Float32Array(stats.neuronScale.length);
  const head = new Float32Array(stats.headScale.length);
  const typicalNeuron = new Float32Array(layers);
  const typicalHead = new Float32Array(layers);
  const hasAttn = stats.attnScale != null && stats.attnScale.length > 0;
  const modelAttn = hasAttn && source === "neutral" ? typicalScale(stats.attnScale!) : 0;
  const attn = hasAttn ? new Float32Array(stats.attnScale!.length) : null;
  const typicalAttn = hasAttn ? new Float32Array(layers) : null;

  for (let layer = 0; layer < layers; layer += 1) {
    const ls = layerSpec(spec, layer);
    const n = stats.neuronScale.subarray(layer * 2 * F, (layer + 1) * 2 * F);
    const hOff = headLayerOffset(spec, layer);
    const h = stats.headScale.subarray(hOff, hOff + ls.nHeads);
    typicalNeuron[layer] = typicalScale(n);
    typicalHead[layer] = typicalScale(h);
    const nBase = Math.max(typicalNeuron[layer], modelNeuron);
    const hBase = Math.max(typicalHead[layer], modelHead);
    for (let i = 0; i < 2 * F; i += 1) neuron[layer * 2 * F + i] = softScale(n[i], nBase);
    for (let i = 0; i < ls.nHeads; i += 1) head[hOff + i] = softScale(h[i], hBase);
    if (hasAttn && attn !== null && typicalAttn !== null) {
      const aOff = attnScaleLayerOffset(spec, layer);
      const aLen = 2 * ls.nHeads * ls.headDim;
      if (aOff + aLen <= stats.attnScale!.length) {
        const a = stats.attnScale!.subarray(aOff, aOff + aLen);
        typicalAttn[layer] = typicalScale(a);
        const aBase = Math.max(typicalAttn[layer], modelAttn);
        for (let i = 0; i < aLen; i += 1) attn[aOff + i] = softScale(a[i], aBase);
      }
    }
  }
  return {
    source,
    detail,
    neuronTop: stats.neuronScale,
    headTop: stats.headScale,
    neuron,
    head,
    ...(hasAttn ? { attnTop: stats.attnScale!, attn } : {}),
    typical: {
      neuron: typicalNeuron,
      head: typicalHead,
      modelNeuron,
      modelHead,
      ...(hasAttn ? { attn: typicalAttn, modelAttn } : {}),
    },
  };
}

/** The activity kernel's scale table `[L, 2·dFF + maxH]` (`unitScalesLayout`: `S+ | S− | S_head`),
 *  floored at 1e-6 (native `clamp_min`). */
export function activityScaleTable(
  scales: UnitScales,
  spec: Pick<BlockSpec, "dFF" | "nHeads"> & Partial<Pick<BlockSpec, "layers">>,
  layers: number,
): Float32Array {
  const F = spec.dFF;
  const maxH = maxHeadCount(spec);
  const stride = 2 * F + maxH;
  const out = new Float32Array(layers * stride);
  for (let layer = 0; layer < layers; layer += 1) {
    const ls = layerSpec(spec, layer);
    const hOff = headLayerOffset(spec, layer);
    for (let i = 0; i < 2 * F; i += 1) out[layer * stride + i] = Math.max(scales.neuron[layer * 2 * F + i], 1e-6);
    for (let h = 0; h < ls.nHeads; h += 1) out[layer * stride + 2 * F + h] = Math.max(scales.head[hOff + h], 1e-6);
  }
  return out;
}
