// Token anatomy (native `drowse/loom/node_replay.py::NodeReplayer.token_anatomy`, `_anatomy`,
// `_contributions`) on the block-sites backend: one replay with the anatomy taps at the token's
// producing position, the four lens reads per layer, the direct contributions of every neuron
// and head through the R lens, and the top heads' attention from a pattern pass (B1 §2.3, §4.1,
// §6; C0's note: under full-depth packs the chosen heads are known only after contributions).
import {
  anatomyTapLayout,
  f32Tensor,
  i32Tensor,
  writeShare,
  type BrowserBlockSitesBackend,
  type StateReader,
} from "../modelBackend";
import { attnScaleLayerOffset, headLayerOffset, layerSpec, maxHeadCount, type BlockSpec } from "./blockSpec";
import { LENS_CHUNK, readVectors, residentMatrices, round6, type UnitsReadContext, type VectorReadRequest } from "./lensReads";
import { topIndices } from "./linalg";
import { driveReplay, type NodeReplayForward } from "./nodeReplay";
import type { ReplayProgram } from "./replayProgram";
import type { UnitScales } from "./scales";
import type { AttentionFits } from "./attention";
import { outputPushes } from "./fittedUnits";
import { UnitRequestError, unitName } from "./unitReader";

const SCALE_FLOOR = 1e-6;

export interface TokenAnatomyOptions {
  readonly k: number;
  readonly units: number;
  readonly patterns: number;
}

/** Native's knob checks (400s, verbatim). */
export function checkAnatomyOptions(options: TokenAnatomyOptions): void {
  if (!(Number.isSafeInteger(options.k) && options.k >= 1 && options.k <= 256)) throw new UnitRequestError("RequestError", "k must be in [1, 256]");
  if (!(Number.isSafeInteger(options.units) && options.units >= 1 && options.units <= 64)) throw new UnitRequestError("RequestError", "units must be in [1, 64]");
  if (!(Number.isSafeInteger(options.patterns) && options.patterns >= 0 && options.patterns <= 16)) throw new UnitRequestError("RequestError", "patterns must be in [0, 16]");
}

export interface AnatomyForward extends NodeReplayForward {
  /** The anchored row (its producing position is the forward's last column). */
  readonly rawIndex: number;
}

/** Top `n` indices of `values` by `|value|` desc, index asc. */
function topAbs(values: ArrayLike<number>, n: number): number[] {
  return topIndices(values.length, n, (i) => Math.abs(values[i]));
}

function unitRow(
  kind: "mlp" | "head" | "ov",
  layer: number,
  index: number,
  contribution: number,
  activation: number | null,
  over: number | null,
  deltanet?: boolean,
) {
  return {
    unit: unitName({ kind, layer, index, ...(deltanet ? { deltanet: true } : {}) }),
    kind,
    layer,
    index,
    contribution: round6(contribution),
    activation: activation === null ? null : round6(activation),
    activation_over_scale: over === null ? null : round6(over),
  };
}

/** What a layer's writes are read along: the token's unembedding `u`, carried back through the R lens to every layer it
 *  holds, at the layer's output (`out`) and after its attention (`mid`). Empty without an R lens. */
export async function lensCotangents(
  context: UnitsReadContext,
  backend: BrowserBlockSitesBackend,
  u: Float32Array,
): Promise<Readonly<Record<"out" | "mid", Map<number, Float32Array>>>> {
  const { r: lens, nLayers: n, hiddenSize: d } = context;
  if (lens === null) return { out: new Map(), mid: new Map() };
  const carried = async (site: "out" | "mid"): Promise<Map<number, Float32Array>> => {
    const out = new Map<number, Float32Array>();
    if (!lens.sites.includes(site)) return out;
    const layers = [...lens.layers(site)].sort((a, b) => a - b);
    if (layers.length === 0) return out;
    const together = lens.stays ? Infinity : LENS_CHUNK;
    for (let start = 0; start < layers.length; start += together) {
      const chunk = layers.slice(start, start + together);
      const matrices = await residentMatrices(lens, chunk.map((layer) => ({ site, layer })));
      const rows = new Float32Array(chunk.length * d);
      chunk.forEach((_, i) => rows.set(u, i * d));
      const g = await backend.lensTransport(f32Tensor(rows, [chunk.length, 1, d]), matrices, false);
      chunk.forEach((layer, i) => out.set(layer, g.data.slice(i * d, (i + 1) * d)));
    }
    return out;
  };
  const [out, mid] = await Promise.all([carried("out"), carried("mid")]);
  if (out.size) out.set(n - 1, Float32Array.from(u));
  // Penultimate R-lens rule (native `lens.logit_layers`): if `out` stops at `n - 3` (targets block `n - 2`),
  // both `out` at `n - 2, n - 1` and `mid` at `n - 1` transport by identity (`u`).
  const maxOutLayer = out.size ? Math.max(...lens.layers("out")) : -1;
  if (n >= 2 && maxOutLayer === n - 3 && lens.layers("out").length === n - 2) {
    out.set(n - 2, Float32Array.from(u));
    if (mid.size) mid.set(n - 1, Float32Array.from(u));
  }
  return { out, mid };
}

/** The `scope="replay"` envelope's `anatomy` record for one token, and the block outputs it read
 *  (`out` `[L, d]` at the anatomy position, after the steering), which the envelope's lens
 *  probes are scored over (native `score_probes({L: taps.out[L]})`). */
export async function tokenAnatomy(
  context: UnitsReadContext,
  model: { readonly spec: BlockSpec; readonly scales: UnitScales | null; readonly backend: BrowserBlockSitesBackend; /** The neurons fitted to the attention of layers that have none of their own. */ readonly fits?: AttentionFits },
  forward: AnatomyForward,
  program: ReplayProgram | null,
  options: TokenAnatomyOptions,
  binding: { readonly sources: Readonly<Record<"R" | "S", string | null>>; readonly steering: string | null },
  replayOptions: { canThink?: boolean; signal?: AbortSignal } = {},
): Promise<{ anatomy: Record<string, unknown>; out: Float32Array }> {
  checkAnatomyOptions(options);
  const { spec, scales, backend } = model;
  const n = context.nLayers;
  const d = context.hiddenSize;
  const F = spec.dFF;
  const maxZWidth = spec.layers && spec.layers.length > 0
    ? Math.max(...spec.layers.map((ls) => ls.nHeads * ls.headDim))
    : spec.nHeads * spec.headDim;
  const maxH = maxHeadCount(spec);
  const position = forward.ids.length - 1;
  const tokenId = forward.rawIds[forward.rawIndex];
  const lens = context.r;
  const readableMid = lens !== null && lens.sites.includes("mid") && lens.layers("mid").length > 0;
  const maxPatternLayers = backend.capabilities()?.limits.maxPatternLayers ?? 0;
  const softmaxLayers = Array.from({ length: n }, (_, layer) => layer).filter((layer) => !layerSpec(spec, layer).deltanet);
  // Piggyback single-position attention pattern capture onto Pass 1 whenever all softmax layers
  // fit in `maxPatternLayers` (GPT-2, Pythia, Qwen3.5's 6 softmax layers) or when `R:mid` is absent
  // (where the evenly spaced layers are already known up front), avoiding an entire second forward!
  let pass1PatternLayers: number[] | null = null;
  if (options.patterns > 0 && maxPatternLayers > 0 && softmaxLayers.length > 0) {
    if (softmaxLayers.length <= maxPatternLayers) {
      pass1PatternLayers = softmaxLayers;
    } else if (!readableMid) {
      const cap = Math.min(options.patterns, maxPatternLayers, softmaxLayers.length);
      pass1PatternLayers = [...new Set(
        Array.from({ length: cap }, (_, i) => softmaxLayers[Math.round((i * (softmaxLayers.length - 1)) / Math.max(1, cap - 1))]),
      )];
    }
  }
  const replay = await driveReplay(
    backend,
    { program, anatomyPosition: position, activity: null, patternLayers: pass1PatternLayers },
    forward,
    replayOptions,
  );
  const pass1Patterns = replay.patterns;
  try {
  const taps = replay.anatomyTaps!.data;
  const layout = anatomyTapLayout(d, spec);
  const tap = (layer: number, offset: number, width: number) => taps.slice(layer * layout.stride + offset, layer * layout.stride + offset + width);
  /** Contributions of a layer's own writes, by how much of them the state the lens reads was given. */
  const given = (c: Float32Array, layer: number, reader: StateReader) => {
    const share = writeShare(taps, d, spec, layer, reader)(layer);
    return share === 1 ? c : c.map((value) => share * value);
  };
  const delta = (layer: number, a: number, b: number) => {
    const x = tap(layer, a, d);
    const y = tap(layer, b, d);
    return x.map((value, i) => value - y[i]);
  };

  // ---- the four reads per layer (skip all-zero steering rows when a layer is unsteered)
  const requests: VectorReadRequest[] = [];
  const steeringSlot: (number | null)[] = [];
  const layerBaseSlot: number[] = [];
  for (let layer = 0; layer < n; layer += 1) {
    const steering = delta(layer, layout.out, layout.outPre);
    const hasSteering = steering.some((value) => Math.abs(value) > 0);
    layerBaseSlot.push(requests.length);
    requests.push({ rows: tap(layer, layout.seen, d), layer, site: "out", of: "residual" });
    requests.push({ rows: delta(layer, layout.mid, layout.blockIn), layer, site: "mid", of: "direction" });
    requests.push({ rows: delta(layer, layout.outPre, layout.mid), layer, site: "out", of: "direction" });
    if (hasSteering) {
      steeringSlot.push(requests.length);
      requests.push({ rows: steering, layer, site: "out", of: "direction" });
    } else {
      steeringSlot.push(null);
    }
  }
  const finalOut = tap(n - 1, layout.seen, d);
  const tokenLogit = await backend.vocabTokenLogits(f32Tensor(finalOut, [1, d]), i32Tensor(Int32Array.of(tokenId), [1, 1]));
  const probability = Math.exp(tokenLogit.logits.data[0] - tokenLogit.logSumExp.data[0]);

  // ---- contributions through the R lens
  let absent: string | null = null;
  const neuronC = new Map<number, Float32Array>();
  const headC = new Map<number, Float32Array>();
  const ovC = new Map<number, Float32Array>();
  /** How hard the fitted output neurons fired, of the layers whose `ovC` is theirs, and their strongest firings by pole. */
  const fitted = new Map<number, { fired: Float32Array; top: Float32Array }>();
  let headNorms: Float32Array = new Float32Array(0);
  const contributions = async (): Promise<void> => {
    if (lens === null) {
      absent = context.lensPublished?.R === false
        ? `${context.noLens.R}, and the units that pushed the token are read through an R lens`
        : "no R-family lens is selected: the units that pushed the token are read through it (fetch or fit one)";
    } else {
      const u = (await backend.unembedCotangent(f32Tensor(finalOut, [1, d]), Int32Array.of(tokenId))).data;
      const { out: gOut, mid: gMid } = await lensCotangents(context, backend, u);
      const outLayers = [...gOut.keys()].sort((a, b) => a - b);
      const midLayers = [...gMid.keys()].sort((a, b) => a - b);
      const neuronPart = async () => {
        if (!outLayers.length) return;
        const g = new Float32Array(outLayers.length * d);
        const act = new Float32Array(outLayers.length * F);
        const mlpO = new Float32Array(outLayers.length * d);
        outLayers.forEach((layer, i) => {
          g.set(gOut.get(layer)!, i * d);
          act.set(tap(layer, layout.act, F), i * F);
          mlpO.set(tap(layer, layout.mlpO, d), i * d);
        });
        const c = await backend.neuronContributions(f32Tensor(g, [outLayers.length, d]), f32Tensor(act, [outLayers.length, F]), f32Tensor(mlpO, [outLayers.length, d]), Int32Array.from(outLayers));
        outLayers.forEach((layer, i) => neuronC.set(layer, given(c.data.slice(i * F, (i + 1) * F), layer, "seen")));
      };
      const headPart = async () => {
        if (!midLayers.length) return;
        const g = new Float32Array(midLayers.length * d);
        const z = new Float32Array(midLayers.length * maxZWidth);
        const attnO = new Float32Array(midLayers.length * d);
        midLayers.forEach((layer, i) => {
          const ls = layerSpec(spec, layer);
          g.set(gMid.get(layer)!, i * d);
          z.set(tap(layer, layout.z, ls.nHeads * ls.headDim), i * maxZWidth);
          attnO.set(tap(layer, layout.attnO, d), i * d);
        });
        const zs = f32Tensor(z, [midLayers.length, maxZWidth]);
        const writes = f32Tensor(attnO, [midLayers.length, d]);
        const [c, norms] = await Promise.all([
          backend.headContributions(f32Tensor(g, [midLayers.length, d]), zs, writes, Int32Array.from(midLayers)),
          backend.headWriteNorms(zs, writes, Int32Array.from(midLayers)),
        ]);
        headNorms = norms.data;
        midLayers.forEach((layer, i) => {
          const ls = layerSpec(spec, layer);
          headC.set(layer, given(c.data.slice(i * maxH, i * maxH + ls.nHeads), layer, "mlpIn"));
        });
        const fits = model.fits, known = new Set(fits?.layers() ?? []);
        if (backend.ovContributions) {
          // A gated layer's channels are its output neurons, told by what they held; a fitted layer's neurons are made of
          // channels, told by what each of those is worth.
          const gatedIdx = midLayers.map((layer, i) => ({ layer, i, own: layerSpec(spec, layer).mixerGated })).filter(({ layer, own }) => own || known.has(layer));
          if (gatedIdx.length) {
            const gGated = new Float32Array(gatedIdx.length * d);
            const zGated = new Float32Array(gatedIdx.length * maxZWidth);
            const aGated = new Float32Array(gatedIdx.length * d);
            gatedIdx.forEach(({ i, own }, k) => {
              gGated.set(g.subarray(i * d, (i + 1) * d), k * d);
              if (own) zGated.set(z.subarray(i * maxZWidth, (i + 1) * maxZWidth), k * maxZWidth);
              else zGated.fill(1, k * maxZWidth, (k + 1) * maxZWidth);
              aGated.set(attnO.subarray(i * d, (i + 1) * d), k * d);
            });
            const [ov, layers] = await Promise.all([
              backend.ovContributions(
                f32Tensor(gGated, [gatedIdx.length, d]),
                f32Tensor(zGated, [gatedIdx.length, maxZWidth]),
                f32Tensor(aGated, [gatedIdx.length, d]),
                Int32Array.from(gatedIdx.map((entry) => entry.layer)),
              ),
              // (A layer file that can't be had leaves its layer to its heads.)
              Promise.all(gatedIdx.map(({ layer, own }) => own ? null : fits!.layer(layer).catch(() => null))),
            ]);
            gatedIdx.forEach(({ layer, i, own }, k) => {
              const ls = layerSpec(spec, layer), row = given(ov.data.slice(k * maxZWidth, k * maxZWidth + ls.nHeads * ls.headDim), layer, "mlpIn");
              if (own) { ovC.set(layer, row); return; }
              const fit = layers[k], pushes = fit && outputPushes(fit, z.subarray(i * maxZWidth, (i + 1) * maxZWidth), row);
              if (pushes) { ovC.set(layer, pushes.pushed); fitted.set(layer, { fired: pushes.fired, top: fit!.o!.top }); }
            });
          }
        }
      };
      await Promise.all([neuronPart(), headPart()]);
      if (neuronC.size === 0 && headC.size === 0) absent = "the R lens holds no layer at either site";
    }
  };
  // Neither half needs the other. Where matrices make room for each other they take turns: both go
  // through the R lens.
  const [reads] = lens?.stays
    ? await Promise.all([readVectors(context, requests, options.k), contributions()])
    : [await readVectors(context, requests, options.k), await contributions()];

  // ---- per-layer units
  const neurons = new Map<number, ReturnType<typeof unitRow>[]>();
  const heads = new Map<number, ReturnType<typeof unitRow>[]>();
  const ovUnits = new Map<number, (ReturnType<typeof unitRow> & { fitted?: true })[]>();
  for (const [layer, c] of neuronC) {
    const act = tap(layer, layout.act, F);
    neurons.set(layer, topAbs(c, options.units).map((i) => {
      let over: number | null = null;
      if (scales) {
        const pole = act[i] >= 0 ? scales.neuron[(layer * 2) * F + i] : scales.neuron[(layer * 2 + 1) * F + i];
        over = act[i] / Math.max(pole, SCALE_FLOOR);
      }
      return unitRow("mlp", layer, i, c[i], act[i], over);
    }));
  }
  [...headC].forEach(([layer, c], l) => {
    const ls = layerSpec(spec, layer);
    const hOff = headLayerOffset(spec, layer);
    heads.set(layer, topAbs(c, options.units).map((i) => {
      const norm = headNorms[l * maxH + i];
      const over = scales && hOff + i < scales.head.length ? norm / Math.max(scales.head[hOff + i], SCALE_FLOOR) : null;
      return unitRow("head", layer, i, c[i], norm, over, ls.deltanet);
    }));
  });
  for (const [layer, c] of ovC) {
    const ls = layerSpec(spec, layer);
    const width = ls.nHeads * ls.headDim;
    const own = fitted.get(layer);
    if (own !== undefined) {
      const { fired, top } = own;
      ovUnits.set(layer, topAbs(c, options.units).map((i) => ({ ...unitRow("ov", layer, i, c[i], fired[i], fired[i] / Math.max(1, top[fired[i] >= 0 ? i : width + i])), fitted: true })));
      continue;
    }
    const z = tap(layer, layout.z, width);
    const aOff = attnScaleLayerOffset(spec, layer);
    ovUnits.set(layer, topAbs(c, options.units).map((i) => {
      let over: number | null = null;
      if (scales?.attn && aOff + width + i < scales.attn.length) {
        const pole = z[i] >= 0 ? scales.attn[aOff + i] : scales.attn[aOff + width + i];
        over = z[i] / Math.max(pole, SCALE_FLOOR);
      }
      return unitRow("ov", layer, i, c[i], z[i], over);
    }));
  }

  // ---- across layers: every neuron, then every head, by |c| (matching native; OV channels stay on layers[l].ov to avoid double-counting heads)
  // A unit among the top of all is among its layer's own, so those are the only candidates.
  const flat: { kind: "mlp" | "head"; layer: number; index: number; value: number; deltanet?: boolean }[] = [];
  const ascending = (layers: Iterable<number>) => [...layers].sort((a, b) => a - b);
  for (const layer of ascending(neuronC.keys())) {
    const c = neuronC.get(layer)!;
    for (const { index } of neurons.get(layer)!.toSorted((a, b) => a.index - b.index)) flat.push({ kind: "mlp", layer, index, value: c[index] });
  }
  const headBase = flat.length;
  for (const layer of ascending(headC.keys())) {
    const ls = layerSpec(spec, layer);
    headC.get(layer)!.forEach((value, index) => flat.push({ kind: "head", layer, index, value, deltanet: ls.deltanet }));
  }
  const top = topAbs(flat.map((entry) => entry.value), options.units).map((i) =>
    unitRow(flat[i].kind, flat[i].layer, flat[i].index, flat[i].value, null, null, flat[i].deltanet));

  // ---- patterns: the top attention heads' patterns (reusing Pass 1 capture when all chosen layers are already captured)
  let patterns: Record<string, unknown>[] | null = null;
  let contextTokens: string[] | null = null;
  if (options.patterns > 0) {
    let chosen: { layer: number; index: number; value: number | null }[] = [];
    if (readableMid && headC.size > 0) {
      const attnHeads = flat.slice(headBase).filter((entry) => !entry.deltanet);
      const picked = topAbs(attnHeads.map((entry) => entry.value), options.patterns);
      chosen = picked.map((i) => ({ layer: attnHeads[i].layer, index: attnHeads[i].index, value: attnHeads[i].value }));
    } else if (maxPatternLayers > 0 && softmaxLayers.length > 0) {
      const pickedLayers = pass1PatternLayers ?? softmaxLayers.slice(0, Math.min(options.patterns, maxPatternLayers));
      for (const layer of pickedLayers) {
        const ls = layerSpec(spec, layer);
        const perLayerHeads = Math.max(1, Math.min(ls.nHeads, Math.ceil(options.patterns / pickedLayers.length)));
        for (let h = 0; h < perLayerHeads && chosen.length < options.patterns; h += 1) {
          chosen.push({ layer, index: h, value: null });
        }
      }
    }
    if (chosen.length > 0) {
      const chosenHeads = chosen.map((entry) => ({ layer: entry.layer, head: entry.index }));
      const capturedSet = new Set(pass1PatternLayers ?? []);
      let rows: Float32Array[];
      if (pass1Patterns !== null && chosenHeads.every((h) => capturedSet.has(h.layer))) {
        const read = await backend.attentionRows(pass1Patterns, chosenHeads);
        rows = chosenHeads.map((_entry, j) => read.data.slice(j * (position + 1), (j + 1) * (position + 1)));
      } else {
        rows = await patternRows(backend, program, forward, chosenHeads, replayOptions);
      }
      patterns = chosen.map((entry, i) => ({
        unit: unitName({ kind: "head", layer: entry.layer, index: entry.index }),
        layer: entry.layer,
        head: entry.index,
        contribution: entry.value === null ? null : round6(entry.value),
        weights: Array.from(rows[i], round6),
      }));
      contextTokens = await context.tokenTexts(Array.from(forward.ids));
    }
  }

  const layers = Array.from({ length: n }, (_, layer) => {
    const base = layerBaseSlot[layer];
    const readsAs = reads[base][0];
    const attention = reads[base + 1][0];
    const mlp = reads[base + 2][0];
    const sSlot = steeringSlot[layer];
    const steering = sSlot === null ? null : reads[sSlot][0];
    const ls = layerSpec(spec, layer);
    return {
      layer,
      depth: readsAs.depth,
      mixer: ls.mixerKind,
      gated_mixer: ls.mixerGated,
      reads_as: readsAs,
      attention,
      mlp,
      steering,
      neurons: neurons.get(layer) ?? [],
      heads: heads.get(layer) ?? [],
      ...(ovUnits.has(layer) ? { ov: ovUnits.get(layer)! } : {}),
    };
  });
  const out = new Float32Array(n * d);
  for (let layer = 0; layer < n; layer += 1) out.set(tap(layer, layout.out, d), layer * d);
  const anatomy = {
    token: {
      raw_index: forward.rawIndex,
      token_id: tokenId,
      token: (await context.tokenTexts([tokenId]))[0],
      position,
      prompt_length: forward.promptLength,
      probability: round6(probability),
    },
    binding: { sources: { ...binding.sources }, steering: binding.steering },
    layers,
    units: top,
    units_absent: absent,
    units_scale: scales === null ? null : scales.source,
    patterns,
    context: contextTokens,
  };
  return { anatomy, out };
  } finally {
    if (pass1Patterns !== null) await backend.release(pass1Patterns);
  }
}

/** A reading of a made-up reply, on a sequence of its own, for what the first real one would
 *  otherwise wait on: the heads' write grams, the shaders and the first use of the weights and
 *  matrices. */
export async function warmAnatomy(
  context: UnitsReadContext,
  model: { readonly spec: BlockSpec; readonly scales: UnitScales | null; readonly backend: BrowserBlockSitesBackend },
): Promise<void> {
  const { backend } = model;
  const ids = new Int32Array(8);
  await tokenAnatomy(
    context,
    { ...model, backend: { ...backend, openReplay: (request) => backend.openReplay({ ...request, prefix: undefined }) } },
    { ids, promptLength: 1, rawIds: ids, spans: [], rawIndex: 0 },
    null,
    { k: 8, units: 8, patterns: 8 },
    { sources: { R: null, S: null }, steering: null },
  );
}

/** The pattern pass: one replay capturing keys at the chosen heads' layers, then their attention
 *  rows. The surface's `maxPatternLayers` (16 on every engine) holds native's bound of 16
 *  patterns in one pass. */
async function patternRows(
  backend: BrowserBlockSitesBackend,
  program: ReplayProgram | null,
  forward: AnatomyForward,
  heads: readonly { layer: number; head: number }[],
  replayOptions: { canThink?: boolean; signal?: AbortSignal },
): Promise<Float32Array[]> {
  const capacity = backend.capabilities()?.limits.maxPatternLayers ?? 0;
  if (capacity < 1) throw new Error("this model's engine captures no attention patterns");
  const position = forward.ids.length - 1;
  const layers = [...new Set(heads.map((entry) => entry.layer))].sort((a, b) => a - b);
  if (layers.length > capacity) {
    throw new Error(`the chosen heads span ${layers.length} layers; one pattern pass holds ${capacity}`);
  }
  const replay = await driveReplay(backend, { program, anatomyPosition: position, activity: null, patternLayers: layers }, forward, replayOptions);
  const capture = replay.patterns!;
  try {
    const rows = await backend.attentionRows(capture, heads);
    return heads.map((_entry, j) => rows.data.slice(j * (position + 1), (j + 1) * (position + 1)));
  } finally {
    await backend.release(capture);
  }
}
