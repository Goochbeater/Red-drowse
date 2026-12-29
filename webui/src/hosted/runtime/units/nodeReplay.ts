// Node replay on the block-sites backend: the forwards that replay a node as
// generation's triggers ran it, and the unit activity assembled from the replay's on-device
// reduction (B1 §2.3).
import type { LayerSelector } from "../steeringExpression";
import {
  activityStateLayout,
  f32Tensor,
  type BlockSitesActivityRequest,
  type BlockSitesActivitySpan,
  type BlockSitesForwardReadback,
  type BlockSitesReplayRequest,
  type BlockSitesReplayResult,
  type BlockSitesUnitRef,
  type BrowserBlockSitesBackend,
} from "../modelBackend";
import { layerSpec, maxHeadCount, type BlockSpec } from "./blockSpec";
import { round6 } from "./lensReads";
import { topIndices } from "./linalg";
import { alwaysFires, followsThinkingPhase, gatedOnDecode, type ReplayProgram } from "./replayProgram";
import { activityScaleTable, type UnitScales } from "./scales";
import { UnitRequestError, unitName, type OwnUnitRef, type UnitRef } from "./unitReader";

export const UNIT_ACTIVITY_UNIT = "activation_over_scale";
export const POPULATION_ENCODING = "float16-le-base64";
export const MAX_ACTIVITY_TOP = 1024;

/** The producing forward of a node's rows (native `ReplayForward`): `ids` is the prompt render
 *  then the raw record before the anchored row; `spans` are native's `spans()`, `(firstRow,
 *  stopRow, at)` with row `r` produced at column `at + r − firstRow` (negative: unproduced). */
export interface NodeReplayForward {
  readonly ids: Int32Array;
  readonly promptLength: number;
  readonly rawIds: Int32Array;
  readonly spans: readonly { readonly firstRow: number; readonly stopRow: number; readonly at: number }[];
  /** The node's recorded steering positions (browser position targeting, B1 §3.1): absolute
   *  `[start, end)` spans, sorted and disjoint, outside which no steering term fires. Null or
   *  absent: everywhere. */
  readonly positionSpans?: readonly (readonly [number, number])[] | null;
}

/** One replay forward: positions `[start, stop)` under one control evaluation. */
export interface ReplaySegmentPlan {
  readonly start: number;
  readonly stop: number;
  readonly prefill: boolean;
  /** A prefill whose last position is the prompt's last, which produced generated token 0: a
   *  generated-scope control steers that row. */
  readonly endsPrompt: boolean;
  readonly genStep: number;
  /** Stepwise segments evaluate their gates from the previous forward's readback. */
  readonly gated: boolean;
  /** Inside the node's steering positions (always true without them): outside, nothing fires
   *  (an all-zero frame), as generation runs those positions. */
  readonly inSpan: boolean;
}

function steeringCompositionError(message: string): Error {
  return Object.assign(new Error(message), { code: "SteeringCompositionError", status: 422, recoverable: true });
}

/** A stepped replay's gates read what the previous forward scored, as native's gate run scores
 *  every gate of the open steering. A gate the engine could not score refuses with native's 422
 *  rather than staying shut. */
function requireGateScores(program: ReplayProgram, scores: Readonly<Record<string, number>> | null): void {
  const missing = new Set<string>();
  for (const control of program.controls) {
    if (!gatedOnDecode(control)) continue;
    const key = control.gate!.probe;
    if (!Number.isFinite(scores?.[key] ?? Number.NaN)) missing.add(key);
  }
  if (missing.size === 0) return;
  throw steeringCompositionError(
    `the replayed steering has probe-gated terms (@when:…) on ${[...missing].join(", ")}, which this replay cannot score; a replay cannot reproduce where they fired. Replay without them (apply_steering=false drops the node's own steering).`,
  );
}

/** Native `replay_segments` over a browser program: one forward when every control is
 *  always-on, else the prefill and decode runs split where any control's firing changes; a
 *  probe-gated program steps one decode position per forward. Thinking-phase windows refuse
 *  (`canThink`) once the replay reaches the prompt's last position, as native does. A browser
 *  replay is always a generated node's, so its prompt is a generation's: the prefill reaching
 *  `promptLength` ends it (native `ends_prompt`). */
export function replaySegments(
  program: ReplayProgram | null,
  promptLength: number,
  length: number,
  canThink = false,
  positionSpans: readonly (readonly [number, number])[] | null = null,
): ReplaySegmentPlan[] {
  const segments = triggerSegments(program, promptLength, length, canThink);
  return program === null || positionSpans === null ? segments : splitAtSpans(segments, positionSpans);
}

/** Split each segment where it crosses a steering-position span boundary (generation's prefill
 *  chunk loop splits there too), marking the pieces inside a span. A trigger segment's controls
 *  hold across its pieces; a decode piece's `genStep` follows its first position. */
function splitAtSpans(
  segments: readonly ReplaySegmentPlan[],
  spans: readonly (readonly [number, number])[],
): ReplaySegmentPlan[] {
  const out: ReplaySegmentPlan[] = [];
  for (const segment of segments) {
    const cuts = new Set([segment.start, segment.stop]);
    for (const [start, end] of spans) {
      if (start > segment.start && start < segment.stop) cuts.add(start);
      if (end > segment.start && end < segment.stop) cuts.add(end);
    }
    const points = [...cuts].sort((a, b) => a - b);
    for (let i = 0; i + 1 < points.length; i += 1) {
      const [start, stop] = [points[i], points[i + 1]];
      out.push({
        ...segment,
        start,
        stop,
        endsPrompt: segment.endsPrompt && stop === segment.stop,
        genStep: segment.prefill ? segment.genStep : segment.genStep + (start - segment.start),
        inSpan: spans.some(([first, end]) => start >= first && start < end),
      });
    }
  }
  return out;
}

function triggerSegments(
  program: ReplayProgram | null,
  promptLength: number,
  length: number,
  canThink: boolean,
): ReplaySegmentPlan[] {
  const windowed = program === null ? [] : program.controls.filter((control) => !alwaysFires(control));
  if (windowed.length === 0) {
    return [{ start: 0, stop: length, prefill: false, endsPrompt: false, genStep: 0, gated: false, inSpan: true }];
  }
  const decoded = length > promptLength;
  const ends = length >= promptLength;
  const gated = decoded && windowed.some(gatedOnDecode);
  const phased = ends && canThink && windowed.some(followsThinkingPhase);
  if (phased) {
    throw steeringCompositionError(
      "the replayed steering has thinking-phase terms (@after, @thinking), which fire on the decode loop's thinking state; the node does not record where they fired, so a replay cannot reproduce them. Replay without them (apply_steering=false drops the node's own steering).",
    );
  }
  const prefillStop = Math.min(promptLength, length);
  const out: ReplaySegmentPlan[] = [];
  if (prefillStop > 0) out.push({ start: 0, stop: prefillStop, prefill: true, endsPrompt: ends, genStep: 0, gated, inSpan: true });
  if (gated) {
    for (let position = prefillStop; position < length; position += 1) {
      out.push({
        start: position,
        stop: position + 1,
        prefill: false,
        endsPrompt: false,
        genStep: position - promptLength + 1,
        gated: true,
        inSpan: true,
      });
    }
    return out;
  }
  const fires = (step: number) => program!.frame(false, false, step, null).join();
  let start = prefillStop;
  while (start < length) {
    const step = start - promptLength + 1;
    const state = fires(step);
    let stop = start + 1;
    while (stop < length && fires(stop - promptLength + 1) === state) stop += 1;
    out.push({ start, stop, prefill: false, endsPrompt: false, genStep: step, gated: false, inSpan: true });
    start = stop;
  }
  return out;
}

/** Drive a replay's segments through the backend (`drive_segments`), each segment's frame
 *  evaluated as the decode loop would have (gates from the previous forward's scores). */
export async function driveReplay(
  backend: BrowserBlockSitesBackend,
  request: BlockSitesReplayRequest,
  forward: NodeReplayForward,
  options: { canThink?: boolean; signal?: AbortSignal } = {},
): Promise<BlockSitesReplayResult> {
  const program = request.program;
  const segments = replaySegments(program, forward.promptLength, forward.ids.length, options.canThink, forward.positionSpans ?? null);
  const silent = new Uint8Array(program?.controls.length ?? 0);
  // The engine sizes the replay (and its pattern keys) to the positions it will feed, and
  // refuses to finish one fed fewer. Steering at chosen positions leaves nothing to share: the same
  // tokens may have run without it.
  const shareable = program === null || !forward.positionSpans;
  const replay = await backend.openReplay({
    ...request,
    tokenCount: request.tokenCount ?? forward.ids.length,
    ...(shareable ? { prefix: forward.ids.slice(0, segments[0].stop) } : {}),
  }, options.signal);
  try {
    let readback: BlockSitesForwardReadback | null = null;
    for (const segment of segments) {
      let scores: Map<string, number> | null = null;
      if (segment.gated && readback !== null && program !== null) {
        requireGateScores(program, readback.gateScores);
        scores = new Map(Object.entries(readback.gateScores!));
      }
      const frame = program === null
        ? silent
        : segment.inSpan
          ? program.frame(segment.prefill, false, segment.genStep, scores, segment.endsPrompt, segment.stop - segment.start)
          : silent;
      readback = await replay.forward({ tokenIds: forward.ids.slice(Math.max(segment.start, replay.start ?? 0), segment.stop), frame });
    }
    return await replay.finish();
  } catch (error) {
    await replay.cancel();
    throw error;
  }
}

/** Tokens `readOn` feeds at once: a request that comes meanwhile waits for no more than those. */
const READ_ON_TOKENS = 64;

/** Feed the next tokens of `forward` past those the engine's sequence holds, so that a word further
 *  into the reply starts from there. False when nothing more would come of it: the reply is read, its
 *  steering changes along the way, or the engine keeps nothing between replays. */
export async function readOn(
  backend: BrowserBlockSitesBackend,
  forward: NodeReplayForward,
  program: ReplayProgram | null,
): Promise<boolean> {
  const { ids } = forward;
  if (program !== null && (forward.positionSpans || !program.controls.every(alwaysFires))) return false;
  const replay = await backend.openReplay({
    program, anatomyPosition: null, activity: null, patternLayers: null, tokenCount: ids.length, prefix: ids,
  });
  try {
    if (!replay.start) return false;
    const stop = Math.min(ids.length, replay.start + READ_ON_TOKENS);
    const frame = program?.frame(false, false, 0, null, false, stop) ?? new Uint8Array(0);
    await replay.forward({ tokenIds: ids.slice(replay.start, stop), frame });
    return stop < ids.length;
  } finally {
    await replay.cancel();
  }
}

// ------------------------------------------------------------------ activity ---

export interface UnitActivityOptions {
  readonly top: number;
  readonly units: readonly OwnUnitRef[];
  /** The token row whose population to return, or null. */
  readonly rawIndex: number | null;
  /** The population's layers, resolved (`resolveModelLayers`: sorted, distinct); every layer
   *  when null. */
  readonly layers: readonly number[] | null;
  /** Every neuron's strongest value over the node as well, layer by layer. */
  readonly whole?: boolean;
}

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);

/** IEEE binary16 bits of an fp32 value, clamped to ±65504, round to nearest even. */
export function float16Bits(value: number): number {
  f32[0] = Math.max(-65504, Math.min(65504, Math.fround(value)));
  const x = u32[0];
  const sign = (x >>> 16) & 0x8000;
  const exp = (x >>> 23) & 0xff;
  let mant = x & 0x7fffff;
  if (exp === 0xff) return sign | 0x7c00 | (mant ? 0x200 : 0);
  let e = exp - 127 + 15;
  if (e >= 0x1f) return sign | 0x7c00;
  if (e <= 0) {
    if (e < -10) return sign;
    mant |= 0x800000;
    const shift = 14 - e;
    const half = 1 << (shift - 1);
    let m = mant >>> shift;
    const rest = mant & ((1 << shift) - 1);
    if (rest > half || (rest === half && (m & 1))) m += 1;
    return sign | m;
  }
  let m = mant >>> 13;
  const rest = mant & 0x1fff;
  if (rest > 0x1000 || (rest === 0x1000 && (m & 1))) {
    m += 1;
    if (m === 0x400) {
      m = 0;
      e += 1;
      if (e >= 0x1f) return sign | 0x7c00;
    }
  }
  return sign | (e << 10) | m;
}

export function encodePopulation(values: ArrayLike<number>): string {
  const bytes = new Uint8Array(2 * values.length);
  for (let i = 0; i < values.length; i += 1) {
    const bits = float16Bits(values[i]);
    bytes[2 * i] = bits & 0xff;
    bytes[2 * i + 1] = bits >>> 8;
  }
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

/** Native `unit_activity`'s argument checks (400s, verbatim); `layers` is the selector as the
 *  route parsed it (resolved against the model afterwards, `resolveModelLayers`). */
export function checkActivityOptions(options: Omit<UnitActivityOptions, "layers" | "units"> & { readonly units: readonly UnitRef[]; readonly layers: LayerSelector }): void {
  if (!(Number.isSafeInteger(options.top) && options.top >= 1 && options.top <= MAX_ACTIVITY_TOP)) {
    throw new UnitRequestError("RequestError", "top must be in [1, 1024]");
  }
  if (options.layers !== null && options.rawIndex === null) {
    throw new UnitRequestError("RequestError", "layers selects a population, which needs raw_index");
  }
  const names = options.units.map(unitName);
  if (new Set(names).size !== names.length) throw new UnitRequestError("RequestError", "units names a unit twice");
}

/** The last node's reduction. Its peaks and traces are the same whichever row's population is asked
 *  for, so the next word replays only the position its own is read at. */
export interface HeldActivity {
  of: {
    readonly key: string;
    readonly program: ReplayProgram | null;
    readonly state: Float32Array;
    readonly traces: Float32Array;
  } | null;
}

/** `NodeReplayer._activity` on the backend: replay the node's producing forward with the
 *  activity reduction, then rank each kind by peak `|value|` (value desc, flat index asc), drop
 *  units that never ranked (rank −1), and pack traces and the population. */
export async function unitActivity(
  backend: BrowserBlockSitesBackend,
  model: { readonly nLayers: number; readonly spec: BlockSpec },
  scales: UnitScales,
  forward: NodeReplayForward,
  program: ReplayProgram | null,
  options: UnitActivityOptions,
  tokenTexts: (tokenIds: readonly number[]) => Promise<string[]>,
  replayOptions: { canThink?: boolean; signal?: AbortSignal } = {},
  held: HeldActivity = { of: null },
): Promise<Record<string, unknown>> {
  checkActivityOptions(options);
  // The reducers trace neurons and heads. An attention neuron asked for would come back as zeros, which reads as "never
  // fired": those are traced from their sites (`fittedUnits.ts`, `siteTraces`).
  const untraced = options.units.find(({ kind }) => kind === "ov");
  if (untraced) throw new Error(`${unitName(untraced)} isn't traced by the activity reducers`);
  const { nLayers, spec } = model;
  const F = spec.dFF;
  const maxH = maxHeadCount(spec);
  const count = forward.rawIds.length;
  const spans: BlockSitesActivitySpan[] = forward.spans.map((span) => ({
    firstRow: span.firstRow,
    rows: span.stopRow - span.firstRow,
    firstPosition: span.at,
  }));
  const atSink = new Array<boolean>(count).fill(false);
  for (const span of forward.spans) {
    for (let row = span.firstRow; row < span.stopRow; row += 1) atSink[row] = span.at + row - span.firstRow < 1;
  }
  const traces: BlockSitesUnitRef[] = options.units.map((unit) => ({ kind: unit.kind, layer: unit.layer, index: unit.index }));
  const reduce = async (request: Omit<BlockSitesActivityRequest, "scales">, ids: Int32Array) => {
    const scaleTable = await backend.uploadUnitScales(f32Tensor(activityScaleTable(scales, spec, nLayers), [nLayers, 2 * F + maxH]));
    try {
      const result = await driveReplay(backend, {
        program,
        anatomyPosition: null,
        activity: { ...request, scales: scaleTable },
        patternLayers: null,
      }, { ...forward, ids }, replayOptions);
      return result.activity!;
    } finally {
      await backend.release(scaleTable);
    }
  };
  const key = JSON.stringify([
    Array.from(forward.ids), forward.promptLength, forward.positionSpans ?? null, spans, count, traces, replayOptions.canThink ?? false,
  ]);
  let values: Float32Array | null = null;
  if (held.of?.key !== key || held.of.program !== program) {
    held.of = null;
    const whole = await reduce({ spans, rowCount: count, traces, populationRow: options.rawIndex }, forward.ids);
    held.of = { key, program, state: whole.state.data, traces: whole.traces.data };
    values = whole.population?.data ?? null;
  } else if (options.rawIndex !== null) {
    const row = options.rawIndex;
    const span = forward.spans.find((entry) => row >= entry.firstRow && row < entry.stopRow);
    const position = span === undefined ? -1 : span.at + row - span.firstRow;
    values = position < 0
      ? new Float32Array(nLayers * (F + maxH))
      : (await reduce(
          { spans: [{ firstRow: 0, rows: 1, firstPosition: position }], rowCount: 1, traces: [], populationRow: 0 },
          forward.ids.slice(0, position + 1),
        )).population!.data;
  }
  const { state, traces: traced } = held.of;
  const layout = activityStateLayout(spec);
  const ranked = (kind: "mlp" | "head") => {
    const [width, value, row, rank] = kind === "mlp"
      ? [F, layout.neuronValue, layout.neuronRow, layout.neuronRank]
      : [maxH, layout.headValue, layout.headRow, layout.headRank];
    const at = (flat: number, offset: number) => state[Math.floor(flat / width) * layout.stride + offset + (flat % width)];
    return topIndices(nLayers * width, options.top, (flat) => at(flat, rank))
      .filter((flat) => at(flat, rank) >= 0)
      .map((flat) => {
        const layer = Math.floor(flat / width);
        const ref = { kind, layer, index: flat % width };
        return {
          unit: unitName(layerSpec(spec, layer).deltanet && kind === "head" ? { ...ref, deltanet: true } : ref),
          ...ref,
          peak: round6(at(flat, value)),
          raw_index: at(flat, row),
          label: null,
        };
      });
  };
  const top = [...ranked("mlp"), ...ranked("head")];
  const tracesOut: Record<string, number[]> = {};
  options.units.forEach((unit, slot) => {
    tracesOut[unitName(unit)] = Array.from(traced.subarray(slot * count, (slot + 1) * count), round6);
  });
  let population: Record<string, unknown> | null = null;
  if (options.rawIndex !== null) {
    const layers = options.layers ?? Array.from({ length: nLayers }, (_, layer) => layer);
    population = {
      raw_index: options.rawIndex,
      encoding: POPULATION_ENCODING,
      layers: layers.map((layer) => {
        const ls = layerSpec(spec, layer);
        return {
          layer,
          neurons: encodePopulation(values!.subarray(layer * (F + maxH), layer * (F + maxH) + ls.dFF)),
          heads: encodePopulation(values!.subarray(layer * (F + maxH) + F, layer * (F + maxH) + F + ls.nHeads)),
          n_neurons: ls.dFF,
          n_heads: ls.nHeads,
        };
      }),
    };
  }
  const peaks = options.whole !== true ? null : {
    encoding: POPULATION_ENCODING,
    layers: Array.from({ length: nLayers }, (_, layer) => {
      const from = layer * layout.stride + layout.neuronValue;
      return { layer, kind: "mlp", fitted: false, values: encodePopulation(state.subarray(from, from + layerSpec(spec, layer).dFF)) };
    }),
  };
  const texts = await tokenTexts(Array.from(forward.rawIds));
  const sink = atSink.indexOf(true);
  // The node's id and steering are the caller's (the service adds the loom node's).
  return {
    unit: UNIT_ACTIVITY_UNIT,
    scale: { source: scales.source, detail: scales.detail },
    tokens: Array.from(forward.rawIds, (id, i) => ({ raw_index: i, token_id: id, token: texts[i] })),
    sink_raw_index: sink >= 0 ? sink : null,
    top,
    traces: tracesOut,
    population,
    ...(peaks ? { peaks } : {}),
  };
}
