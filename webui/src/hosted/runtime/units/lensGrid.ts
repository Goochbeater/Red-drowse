// `instruments.lensGrid` and `headPattern` (contracts.ts): the lens at every layer of a run of a
// node's positions, and one head's attention at all of them, each from one replay forward.
import { f32Tensor, UnsupportedBlockError, type BlockSitesLensLayer, type BrowserBlockSitesBackend, type LensSite } from "../modelBackend";
import type { BlockSpec } from "./blockSpec";
import { layerSpec } from "./blockSpec";
import { kindWeights, LensNotFittedError, LOGIT_LENS, lensLabel, requireLensMatrix, residentMatrices, round6, type LensFamilyName, type UnitsReadContext } from "./lensReads";
import { driveReplay, encodePopulation, type NodeReplayForward } from "./nodeReplay";
import type { ReplayProgram } from "./replayProgram";
import { parseUnit, unitName, UnitRequestError } from "./unitReader";

export const LENS_GRID_POSITIONS = 64;
const DEFAULT_POSITIONS = 32;
const MAX_TOP = 16;
const MAX_WATCH = 8;
export const HEAD_PATTERN_POSITIONS = 2048;
/** Logits one batch of cells may hold: under the 128 MiB every WebGPU device can bind. */
const LOGIT_BYTES = 80e6;

export interface LensGridKnobs {
  readonly family: LensFamilyName;
  readonly site: LensSite;
  readonly start: number | null;
  readonly stop: number | null;
  readonly k: number;
  readonly watch: readonly number[];
}

/** A node's whole forward: `rawIds[rawIndex]` is the token after its last position. */
export interface GridForward extends NodeReplayForward {
  readonly rawIndex: number;
}

function badRequest(message: string): UnitRequestError {
  return new UnitRequestError("RequestError", message);
}

export function checkGridKnobs(knobs: LensGridKnobs, vocabSize: number): void {
  const { family, site, start, stop, k, watch } = knobs;
  if (family !== "R" && family !== "S") throw badRequest(`family must be R or S, got '${String(family)}'`);
  if (site !== "out" && site !== "mid") throw badRequest(`site must be one of out, mid, got '${String(site)}'`);
  if (!(k >= 1 && k <= MAX_TOP)) throw badRequest(`k must be in [1, ${MAX_TOP}]`);
  if (watch.length > MAX_WATCH) throw badRequest(`watch takes at most ${MAX_WATCH} token ids`);
  if (watch.some((id) => !(Number.isSafeInteger(id) && id >= 0 && id < vocabSize))) {
    throw badRequest(`watch ids must be in [0, ${vocabSize})`);
  }
  if (start !== null && start < 0) throw badRequest("start must be at least 0");
  if (stop !== null) {
    if (stop <= (start ?? 0)) throw badRequest("stop must be greater than start");
    if (start !== null && stop - start > LENS_GRID_POSITIONS) throw badRequest(`at most ${LENS_GRID_POSITIONS} positions a call`);
  }
}

/** Positions `[start, stop)` of `forward`: the token read at each, the one that came next and,
 *  where that one is a row of the node, its raw index. */
async function columns(context: UnitsReadContext, forward: GridForward, start: number, stop: number) {
  const ids = [...forward.ids, forward.rawIds[forward.rawIndex]];
  const texts = await context.tokenTexts(ids.slice(start, stop + 1));
  return Array.from({ length: stop - start }, (_, i) => {
    const position = start + i;
    const row = position - (forward.promptLength - 1);
    return {
      position,
      token_id: ids[position],
      token: texts[i],
      next_id: ids[position + 1],
      next: texts[i + 1],
      raw_index: row >= 0 ? row : null,
    };
  });
}

/** The layers a family reads at `site`, each with its lens matrix's label. R is the logit lens
 *  from its target block on (native `lens.logit_layers`): the last `out`, and where the lens's
 *  `out` stops at `n − 3`, `out` at `n − 2` and `mid` at `n − 1`. */
function readLayers(context: UnitsReadContext, family: LensFamilyName, site: LensSite) {
  const lens = family === "R" ? context.r : context.s;
  if (lens === null) throw new LensNotFittedError(context.noLens[family]);
  if (!lens.sites.includes(site)) requireLensMatrix(lens, site, -1);
  const n = context.nLayers;
  const identity = new Set<number>();
  if (family === "R") {
    const out = lens.sites.includes("out") ? lens.layers("out") : [];
    if (site === "out") identity.add(n - 1);
    if (n >= 2 && out.length === n - 2 && Math.max(...out) === n - 3) identity.add(site === "out" ? n - 2 : n - 1);
  }
  const layers = [...new Set([...lens.layers(site), ...identity])].sort((a, b) => a - b);
  return { lens, layers, labels: layers.map((layer) => identity.has(layer) ? LOGIT_LENS : lensLabel(family, site)), identity };
}

export async function lensGrid(
  context: UnitsReadContext,
  backend: BrowserBlockSitesBackend,
  forward: GridForward,
  program: ReplayProgram | null,
  knobs: LensGridKnobs,
  binding: { readonly source: string | null; readonly canThink: boolean },
) {
  const { family, site, watch } = knobs;
  const d = context.hiddenSize;
  const total = forward.ids.length;
  const stop = Math.min(knobs.stop ?? total, total);
  const start = knobs.start ?? Math.max(0, stop - DEFAULT_POSITIONS);
  if (start >= total) throw badRequest(`start must be below the forward's ${total} positions`);
  if (stop - start > LENS_GRID_POSITIONS) throw badRequest(`at most ${LENS_GRID_POSITIONS} positions a call`);
  const { lens, layers, labels, identity } = readLayers(context, family, site);
  const means = family === "S" ? context.means[site] : null;
  if (family === "S" && means === null) throw new Error("a residual read needs the neutral means its S half centres on");
  const embeddings = family === "S" ? await context.embeddings() : null;
  const k = Math.min(knobs.k, embeddings ? embeddings.kept.length : context.vocabSize);

  const replay = await driveReplay(
    backend,
    { program, anatomyPosition: null, activity: null, patternLayers: null, residuals: { site, layers, start, stop } },
    { ...forward, ids: forward.ids.subarray(0, stop) },
    { canThink: binding.canThink },
  );
  const residuals = replay.residuals!.data;

  const n = stop - start;
  const cells = layers.length * n;
  const read = await columns(context, forward, start, stop);
  const target = read.map((column) => family === "R" ? column.next_id : column.token_id);
  const m = 1 + watch.length;
  const ids = new Int32Array(cells * k);
  const values = new Float32Array(cells * k);
  const own = new Float32Array(cells * m);
  const ranks = new Uint32Array(cells * m);
  const batch = Math.max(1, Math.floor(LOGIT_BYTES / (4 * context.vocabSize)));
  for (let first = 0; first < cells; first += batch) {
    const count = Math.min(batch, cells - first);
    const lowest = Math.floor(first / n);
    const touched = layers.slice(lowest, Math.floor((first + count - 1) / n) + 1);
    const fitted = touched.filter((layer) => !identity.has(layer));
    const resident = await residentMatrices(lens, fitted.map((layer) => ({ site, layer, input: "write" as const })));
    const matrices = new Map<number, BlockSitesLensLayer>(fitted.map((layer, i) => [layer, resident[i]]));
    const rows = f32Tensor(residuals.slice(first * d, (first + count) * d), [count, d]);
    const rowIds = new Uint32Array(count * m);
    for (let i = 0; i < count; i += 1) rowIds.set([target[(first + i) % n], ...watch], i * m);
    if (embeddings === null) {
      const lenses = Array.from({ length: count }, (_, i) => matrices.get(layers[Math.floor((first + i) / n)]) ?? null);
      const top = await backend.gridReadout(rows, lenses, rowIds, k);
      ids.set(top.ids.data, first * k);
      values.set(top.probabilities.data, first * k);
      own.set(top.rowProbabilities.data, first * m);
      ranks.set(top.rowRanks, first * m);
    } else {
      // Each layer's run of cells through its own `K` (`u = (h − μ) @ K`), then one ranking.
      const u = new Float32Array(count * d);
      for (let at = 0; at < count;) {
        const layer = layers[Math.floor((first + at) / n)];
        const run = Math.min(n - ((first + at) % n), count - at);
        const centred = rows.data.slice(at * d, (at + run) * d);
        for (let i = 0; i < centred.length; i += 1) centred[i] -= means![layer * d + (i % d)];
        u.set((await backend.lensTransport(f32Tensor(centred, [1, run, d]), [matrices.get(layer)!], false)).data, at * d);
        at += run;
      }
      const top = await backend.footprintTopK(f32Tensor(u, [count, d]), k, embeddings.resident, rowIds);
      ids.set(top.ids.data, first * k);
      values.set(top.z.data, first * k);
      own.set(top.rowZ!.data, first * m);
      ranks.set(top.rowRanks!, first * m);
    }
  }

  const unique = [...new Set(ids)].sort((a, b) => a - b);
  const texts = await context.tokenTexts([...unique, ...watch]);
  const track = (j: number) => ({
    values: Array.from({ length: cells }, (_, cell) => own[cell * m + j]),
    ranks: Array.from({ length: cells }, (_, cell) => ranks[cell * m + j]),
  });
  const weights = kindWeights(context.nLayers, context.band);
  return {
    family,
    site,
    unit: family === "R" ? "probability" as const : "footprint_z" as const,
    source: binding.source,
    layers: layers.map((layer, i) => ({ layer, weight: round6(weights[layer][family === "R" ? 1 : 0]), lens: labels[i] })),
    total,
    prompt_length: forward.promptLength,
    columns: read,
    k,
    ids: Array.from(ids),
    values: Array.from(values),
    target: track(0),
    watch: watch.map((token_id, j) => ({ token_id, token: texts[unique.length + j], ...track(j + 1) })),
    tokens: Object.fromEntries(unique.map((id, i) => [String(id), texts[i]])),
  };
}

export async function headPattern(
  context: UnitsReadContext,
  backend: BrowserBlockSitesBackend,
  spec: BlockSpec,
  unit: string,
  node: () => Promise<{ forward: GridForward; program: ReplayProgram | null; canThink: boolean }>,
) {
  const ref = parseUnit(unit, spec, context.nLayers), ls = layerSpec(spec, ref.layer);
  // (A neuron fitted to a head looks where its head does; a key head's, where the first of the heads that read it does.)
  if (ref.kind !== "head" && !ref.fitted) throw badRequest(`${unitName(ref)} is not a head (L20/Q17)`);
  const head = ref.kind === "head" ? ref.index : Math.floor(ref.index / ls.headDim) * (ref.kind === "k" ? ls.nHeads / ls.nKvHeads : 1);
  if (ls.deltanet) {
    throw new UnsupportedBlockError(
      `${unitName({ ...ref, deltanet: true })} is a Gated DeltaNet head: its layer is linear attention, which mixes through a ` +
      "recurrent state and forms no attention pattern over positions",
      { layer: ref.layer },
    );
  }
  const { forward, program, canThink } = await node();
  const total = forward.ids.length;
  if (total > HEAD_PATTERN_POSITIONS) {
    throw badRequest(`a head's pattern covers at most ${HEAD_PATTERN_POSITIONS} positions; this node's forward has ${total}`);
  }
  const replay = await driveReplay(
    backend,
    { program, anatomyPosition: null, activity: null, patternLayers: null, headPattern: { layer: ref.layer, head } },
    forward,
    { canThink },
  );
  return {
    unit: unitName(ref),
    layer: ref.layer,
    head,
    total,
    prompt_length: forward.promptLength,
    columns: await columns(context, forward, 0, total),
    encoding: "float16-le-base64" as const,
    weights: encodePopulation(replay.headPattern!.data),
  };
}
