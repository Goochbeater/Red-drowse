// Unit activity (native `NodeReplayer._activity`) on drowse-core's replay reducers
// (crates/drowse-core/DESIGN.md §2.5, "Replay reducers"): the B1 request becomes an
// `ActivityPlan`, whose wire (`buildActivityWire`, or `Program.toActivityWire` under steering)
// runs the reductions as melatonin `CustomWgsl` hooks into one session state slot, and the slot
// read back after the replay becomes the B1 result the host ranks (`unitActivity`).
//
// The slot holds, in order: per layer each neuron's `peak_val [dFF]` then `peak_row_p1 [dFF]`;
// per layer each head's `peak_val [H]` then `peak_row_p1 [H]`; the traces `[n_traces, rowCount]`;
// with a population row, per layer `neurons [dFF]` then `heads [H]`; then the reducers' head
// scratch. `peak_row_p1 = 0` is a unit no produced row reached.
import type { ActivityPlan } from "@stdlogits/drowse-core";
import type { DrowseCore } from "../drowseCore";
import { activityStateLayout, unitScalesLayout, type BlockSitesActivityRequest } from "../modelBackend";
import { layerSpec, maxHeadCount, type BlockSpec } from "../units/blockSpec";

/** The drowse-core kernels the block-sites surface runs: head write grams and unsteered
 *  activity wires (a steered one comes from the program, `toActivityWire`). */
export type ReplayKernels = Pick<DrowseCore, "packHeadGram" | "buildActivityWire">;

export interface ActivityPlanInput {
  readonly spec: BlockSpec;
  readonly layerCount: number;
  readonly request: BlockSitesActivityRequest;
  /** `[L, 2·dFF + maxH]` (`unitScalesLayout`). */
  readonly scales: Float32Array;
  /** Every head's write gram: flat `[L, H, hd, hd]` or ragged per-layer arrays `[H_l, hd_l, hd_l]`. */
  readonly grams: Float32Array | readonly Float32Array[];
  /** Each layer's post-attention (sandwich) norm ε, or null without one. */
  readonly attnOutNormEps: readonly (number | null)[];
}

/** The reducers' plan for one replay: every layer, every population layer. */
export function activityPlan(input: ActivityPlanInput): ActivityPlan {
  const { spec, request } = input;
  const scales = unitScalesLayout(spec);
  let flatGramOffset = 0;
  return {
    layers: Array.from({ length: input.layerCount }, (_, layer) => {
      const base = layer * scales.stride;
      const ls = layerSpec(spec, layer);
      const gramLen = ls.nHeads * ls.headDim * ls.headDim;
      let headGrams: Float32Array;
      if (Array.isArray(input.grams)) {
        headGrams = input.grams[layer];
      } else {
        headGrams = (input.grams as Float32Array).subarray(flatGramOffset, flatGramOffset + gramLen);
        flatGramOffset += gramLen;
      }
      return {
        dFf: ls.dFF,
        nHeads: ls.nHeads,
        headDim: ls.headDim,
        attnOutNormEps: input.attnOutNormEps[layer] ?? null,
        neuronScalePlus: input.scales.subarray(base + scales.positive, base + scales.positive + ls.dFF),
        neuronScaleMinus: input.scales.subarray(base + scales.negative, base + scales.negative + ls.dFF),
        headScale: input.scales.subarray(base + scales.head, base + scales.head + ls.nHeads),
        headGrams,
        deltanet: ls.deltanet,
      };
    }),
    rowCount: request.rowCount,
    spans: request.spans.map((span) => ({ firstRow: span.firstRow, rows: span.rows, firstPosition: span.firstPosition })),
    traces: request.traces
      .filter((unit): unit is { readonly kind: "mlp" | "head"; readonly layer: number; readonly index: number } => unit.kind === "mlp" || unit.kind === "head")
      .map((unit) => ({ kind: unit.kind, layer: unit.layer, index: unit.index })),
    populationRow: request.populationRow,
  };
}

/** The B1 activity result from the reducers' state slot: the peaks as `activityStateLayout`
 *  (value, row, rank `|value|`; a unit never reached reads value 0, row −1, rank −1), the traces
 *  `[n_traces, rowCount]` and the population `[L, dFF + maxH]` (null without a population row). */
export function activityResult(
  state: Float32Array,
  spec: BlockSpec,
  layerCount: number,
  request: BlockSitesActivityRequest,
): { state: Float32Array; traces: Float32Array; population: Float32Array | null } {
  const F = spec.dFF;
  const maxH = maxHeadCount(spec);
  const L = layerCount;
  const neuronPeakOffs = new Int32Array(L);
  const headPeakOffs = new Int32Array(L);
  let cursor = 0;
  for (let layer = 0; layer < L; layer += 1) {
    neuronPeakOffs[layer] = cursor;
    cursor += 2 * layerSpec(spec, layer).dFF;
  }
  for (let layer = 0; layer < L; layer += 1) {
    headPeakOffs[layer] = cursor;
    cursor += 2 * layerSpec(spec, layer).nHeads;
  }
  const tracesBase = cursor;
  const planTraceSlots: number[] = [];
  request.traces.forEach((unit, idx) => {
    if (unit.kind === "mlp" || unit.kind === "head") planTraceSlots.push(idx);
  });
  const planTracesLength = planTraceSlots.length * request.rowCount;
  cursor += planTracesLength;
  const populationBase = cursor;
  if (request.populationRow !== null) {
    for (let layer = 0; layer < L; layer += 1) {
      const ls = layerSpec(spec, layer);
      cursor += ls.dFF + ls.nHeads;
    }
  }
  const needed = cursor;
  if (state.length < needed) {
    throw new Error(`the replay reducers' state holds ${state.length} values; the plan needs ${needed}`);
  }
  const layout = activityStateLayout(spec);
  const out = new Float32Array(L * layout.stride);
  for (let layer = 0; layer < L; layer += 1) {
    const base = layer * layout.stride;
    out.fill(-1, base + layout.neuronRow, base + layout.headValue);
    out.fill(-1, base + layout.headRow, base + layout.stride);
  }
  const peaks = (from: number, width: number, to: number, valueAt: number, rowAt: number, rankAt: number) => {
    for (let unit = 0; unit < width; unit += 1) {
      const value = state[from + unit];
      const rowP1 = state[from + width + unit];
      const seen = rowP1 > 0;
      out[to + valueAt + unit] = seen ? value : 0;
      out[to + rowAt + unit] = seen ? rowP1 - 1 : -1;
      out[to + rankAt + unit] = seen ? Math.abs(value) : -1;
    }
  };
  for (let layer = 0; layer < L; layer += 1) {
    const ls = layerSpec(spec, layer);
    const to = layer * layout.stride;
    peaks(neuronPeakOffs[layer], ls.dFF, to, layout.neuronValue, layout.neuronRow, layout.neuronRank);
    peaks(headPeakOffs[layer], ls.nHeads, to, layout.headValue, layout.headRow, layout.headRank);
  }
  let traces: Float32Array;
  if (planTraceSlots.length === request.traces.length) {
    traces = state.slice(tracesBase, tracesBase + planTracesLength);
  } else {
    traces = new Float32Array(request.traces.length * request.rowCount);
    planTraceSlots.forEach((origIdx, planIdx) => {
      traces.set(
        state.subarray(tracesBase + planIdx * request.rowCount, tracesBase + (planIdx + 1) * request.rowCount),
        origIdx * request.rowCount,
      );
    });
  }
  let population: Float32Array | null = null;
  if (request.populationRow !== null) {
    if (!spec.layers) {
      population = state.slice(populationBase, needed);
    } else {
      population = new Float32Array(L * (F + maxH));
      let popCursor = populationBase;
      for (let layer = 0; layer < L; layer += 1) {
        const ls = layerSpec(spec, layer);
        population.set(state.subarray(popCursor, popCursor + ls.dFF), layer * (F + maxH));
        popCursor += ls.dFF;
        population.set(state.subarray(popCursor, popCursor + ls.nHeads), layer * (F + maxH) + F);
        popCursor += ls.nHeads;
      }
    }
  }
  return { state: out, traces, population };
}
