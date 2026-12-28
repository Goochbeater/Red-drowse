// The four-lens read: one R half (probabilities
// through `J`, the logit lens at the last block's `out`) and one S half (footprint z through
// `K`, residuals centred on the neutral mean at their site) per row, each with the depth
// rule's weight and its lens or the reason it is absent. Device work goes through the
// block-sites backend; the host assembles the records as native's `to_dict` writes them.
import {
  f32Tensor,
  type BlockSitesEmbeddingStatistics,
  type BlockSitesLensLayer,
  type BlockSitesResident,
  type BrowserBlockSitesBackend,
  type LensInput,
  type LensSite,
} from "../modelBackend";

export type LensFamilyName = "R" | "S";
export type ReadOf = "residual" | "direction";

// ------------------------------------------------------------------- depth rule ---

/** The S→R crossover band (native `LensBand`, default 0.15–0.35 of depth). */
export interface LensBand {
  readonly lo: number;
  readonly hi: number;
}

export const DEFAULT_LENS_BAND: LensBand = Object.freeze({ lo: 0.15, hi: 0.35 });

export function sWeight(band: LensBand, depth: number): number {
  if (depth <= band.lo) return 1;
  if (depth >= band.hi) return 0;
  return (band.hi - depth) / (band.hi - band.lo);
}

export function layerDepth(layer: number, nLayers: number): number {
  return nLayers <= 1 ? 0 : layer / (nLayers - 1);
}

/** `(w_S, w_R)` for every layer. */
export function kindWeights(nLayers: number, band: LensBand = DEFAULT_LENS_BAND): [number, number][] {
  return Array.from({ length: nLayers }, (_, layer) => {
    const ws = sWeight(band, layerDepth(layer, nLayers));
    return [ws, 1 - ws];
  });
}

/** `w_S` at `layers`, normalized to sum 1 (all zeros when none has S weight). */
export function sWeights(layers: readonly number[], nLayers: number, band: LensBand = DEFAULT_LENS_BAND): number[] {
  const table = kindWeights(nLayers, band);
  const raw = layers.map((layer) => table[layer][0]);
  const total = raw.reduce((a, b) => a + b, 0);
  return total > 0 ? raw.map((w) => w / total) : raw.map(() => 0);
}

/** Python's `round(x, 6)` for record fields, to within 2e-6 (never compared by string). */
export function round6(x: number): number {
  return Math.round(x * 1e6) / 1e6;
}

/** Python's `str(list)` of ints, as native's messages spell a layer list. */
export function pyList(values: readonly number[]): string {
  return `[${values.join(", ")}]`;
}

// ------------------------------------------------------------------ the lenses ---

/** One selected lens (R or S) as the host sees it: what it holds, and its matrices made
 *  resident on first use (full-depth packs, fetched per layer). */
export interface UnitsLens {
  readonly family: LensFamilyName;
  /** The sites the lens holds. */
  readonly sites: readonly LensSite[];
  /** The fitted layers at `site`, ascending. */
  layers(site: LensSite): readonly number[];
  /** The matrix at `(site, layer)` for `input`, on the device. */
  matrix(site: LensSite, layer: number, input: LensInput): Promise<BlockSitesLensLayer>;
  /** Whether a matrix stays on the device once it is there, so one transport may take all of them.
   *  Elsewhere one may be let go to make room for the next, and a transport takes `LENS_CHUNK`. */
  readonly stays?: boolean;
}

/** Matrices fetched and uploaded at once (bounds their host copies). */
export const LENS_CHUNK = 8;

/** `lens`'s matrices at `keys`, made resident `LENS_CHUNK` at a time. */
export async function residentMatrices(
  lens: UnitsLens,
  keys: readonly { readonly site: LensSite; readonly layer: number; readonly input: LensInput }[],
): Promise<BlockSitesLensLayer[]> {
  const out: BlockSitesLensLayer[] = [];
  for (let start = 0; start < keys.length; start += LENS_CHUNK) {
    out.push(...await Promise.all(keys.slice(start, start + LENS_CHUNK).map(({ site, layer, input }) => lens.matrix(site, layer, input))));
  }
  return out;
}

/** Native `LensNotFittedError` (404). */
export class LensNotFittedError extends Error {
  readonly code = "LensNotFittedError";
  readonly status = 404;
  readonly recoverable = true;

  constructor(message: string) {
    super(message);
    this.name = "LensNotFittedError";
  }
}

export function lensLabel(family: LensFamilyName, site: LensSite): string {
  return `${family}:${site}`;
}

/** `JacobianLens.matrix`'s refusals, verbatim. */
export function requireLensMatrix(lens: UnitsLens, site: LensSite, layer: number): void {
  if (!lens.sites.includes(site)) {
    const held = lens.sites.join(", ") || "none";
    throw new LensNotFittedError(
      `this ${lens.family} lens has no '${site}' site (it holds: ${held}); fit or fetch a ${lens.family} lens that carries ${site}`,
    );
  }
  const fitted = lens.layers(site);
  if (!fitted.includes(layer)) {
    throw new LensNotFittedError(
      `layer ${layer} not in fitted ${lens.family}:${site} lens layers ${pyList(fitted.slice(0, 3))}..${pyList(fitted.slice(-3))}`,
    );
  }
}

export function holds(lens: UnitsLens | null, site: LensSite, layer: number): lens is UnitsLens {
  return lens !== null && lens.sites.includes(site) && lens.layers(site).includes(layer);
}

export const LOGIT_LENS = "logit";

/** Everything a units read needs from the loaded model, its packs and its tokenizer. */
export interface UnitsReadContext {
  readonly backend: BrowserBlockSitesBackend;
  readonly modelId: string;
  readonly nLayers: number;
  readonly hiddenSize: number;
  readonly vocabSize: number;
  readonly band: LensBand;
  readonly r: UnitsLens | null;
  readonly s: UnitsLens | null;
  /** The absent texts when no lens of a family is selected (native's instrument wording). */
  readonly noLens: { readonly R: string; readonly S: string };
  /** False for a family whose pack the model's catalog entry does not ship (absent: both are). */
  readonly lensPublished?: { readonly R: boolean; readonly S: boolean };
  /** The S embedding statistics, resident (loads with the S lens). */
  embeddings(): Promise<UnitsEmbeddings>;
  /** The neutral means a residual's S half centres on: `out` and `mid`, `[L, d]`. */
  readonly means: { readonly out: Float32Array | null; readonly mid: Float32Array | null };
  /** Each id's own text (native `tokenizer.decode([id])`), in order. */
  tokenTexts(tokenIds: readonly number[]): Promise<string[]>;
}

export interface UnitsEmbeddings {
  readonly resident: BlockSitesResident<"embedding_statistics">;
  readonly statistics: BlockSitesEmbeddingStatistics;
  /** Kept ids, ascending. */
  readonly kept: Int32Array;
  readonly keep: Uint8Array;
  readonly mask: { readonly source: string; readonly detail: string; readonly kept: number };
}

/** The R transport at `(layer, site)` (native `output_transport`): `null` matrix and the
 *  `logit` label at the last block's `out`, else the lens's matrix. Throws as native. */
export async function outputTransport(
  context: UnitsReadContext,
  lens: UnitsLens,
  layer: number,
  site: LensSite,
  input: LensInput,
): Promise<{ matrix: BlockSitesLensLayer | null; label: string }> {
  if (site === "out" && layer === context.nLayers - 1) {
    requireLensSite(lens, "out");
    return { matrix: null, label: LOGIT_LENS };
  }
  requireLensMatrix(lens, site, layer);
  return { matrix: await lens.matrix(site, layer, input), label: lensLabel(lens.family, site) };
}

function requireLensSite(lens: UnitsLens, site: LensSite): void {
  if (!lens.sites.includes(site)) requireLensMatrix(lens, site, -1);
}

// ------------------------------------------------------------------- the reads ---

export interface TokenScoreJSON {
  token_id: number;
  token: string;
  value: number;
}

export interface FamilyReadJSON {
  family: LensFamilyName;
  weight: number;
  unit: "probability" | "footprint_z";
  lens: string | null;
  centred: boolean;
  tokens: TokenScoreJSON[];
  absent: string | null;
}

export interface LensReadJSON {
  layer: number;
  site: LensSite;
  depth: number;
  of: ReadOf;
  r: FamilyReadJSON;
  s: FamilyReadJSON;
}

export interface VectorReadRequest {
  /** `[n, d]` rows. */
  readonly rows: Float32Array;
  readonly layer: number;
  readonly site: LensSite;
  readonly of: ReadOf;
  /** Whether the rows are vectors (`write`) or covectors (`read`). */
  readonly input: LensInput;
}

/** Rows `[n, d]` times a resident lens matrix: `x @ Mᵀ` (`transpose`) or `x @ M`. */
export async function transport(
  context: UnitsReadContext,
  rows: Float32Array,
  matrix: BlockSitesLensLayer,
  transpose: boolean,
): Promise<Float32Array> {
  const n = rows.length / context.hiddenSize;
  const out = await context.backend.lensTransport(f32Tensor(rows, [1, n, context.hiddenSize]), [matrix], transpose);
  return out.data;
}

/** S top-k `(z, ids)` of rows `[n, d]` (already centred) through `K` (`u = x @ K`). */
export async function readS(
  context: UnitsReadContext,
  rows: Float32Array,
  matrix: BlockSitesLensLayer,
  k: number,
): Promise<{ values: Float32Array; ids: Int32Array; width: number }> {
  const u = await transport(context, rows, matrix, false);
  const n = u.length / context.hiddenSize;
  const embeddings = await context.embeddings();
  const top = await context.backend.footprintTopK(f32Tensor(u, [n, context.hiddenSize]), Math.min(k, embeddings.kept.length), embeddings.resident);
  return { values: top.z.data, ids: top.ids.data, width: top.ids.shape[1] };
}

/** Native `plan_reads` → `PendingReads.finish`: per request, one `LensReadJSON` per row. Each
 *  family's live rows run as one batch: one transport through their lenses (a row per block, so
 *  every row keeps its own matrix), one vocabulary readout and one token decode. */
export async function readVectors(
  context: UnitsReadContext,
  requests: readonly VectorReadRequest[],
  k: number,
): Promise<LensReadJSON[][]> {
  const weights = kindWeights(context.nLayers, context.band);
  const d = context.hiddenSize;
  for (const request of requests) {
    if (!(request.layer >= 0 && request.layer < context.nLayers)) {
      throw new RangeError(`layer ${request.layer} is outside the model's ${context.nLayers} layers`);
    }
  }

  // ---- plan: each request's R and S halves without fetching matrices yet so we can batch-fetch
  // and chunk GPU lens transports (keeping resident lens VRAM bounded while maximizing parallel I/O).
  interface PlannedHalf {
    readonly family: LensFamilyName;
    readonly weight: number;
    readonly unit: FamilyReadJSON["unit"];
    readonly centred: boolean;
    readonly label: string | null;
    readonly absent: string | null;
    readonly rows: Float32Array | null;
    readonly matrixKey: string | null;
    readonly site: LensSite;
    readonly layer: number;
    readonly input: LensInput;
  }
  const planHalf = (request: VectorReadRequest, family: LensFamilyName): PlannedHalf => {
    const [ws, wr] = weights[request.layer];
    const lens = family === "R" ? context.r : context.s;
    const base = family === "R"
      ? { family, weight: wr, unit: "probability" as const, centred: false, site: request.site, layer: request.layer, input: request.input }
      : { family, weight: ws, unit: "footprint_z" as const, centred: request.of === "residual", site: request.site, layer: request.layer, input: request.input };
    const absent = (label: string | null, why: string): PlannedHalf => ({
      ...base, centred: false, label, absent: why, rows: null, matrixKey: null,
    });
    if (lens === null) return absent(null, context.noLens[family]);
    let label = lensLabel(family, request.site);
    let needsMatrix = true;
    try {
      if (family === "R" && request.site === "out" && request.layer === context.nLayers - 1) {
        requireLensSite(lens, "out");
        label = LOGIT_LENS;
        needsMatrix = false;
      } else {
        requireLensMatrix(lens, request.site, request.layer);
      }
    } catch (error) {
      if (error instanceof LensNotFittedError) return absent(label, error.message);
      throw error;
    }
    let rows = request.rows;
    if (family === "S" && request.of === "residual") {
      const means = context.means[request.site];
      if (means === null) throw new Error("a residual read needs the neutral means its S half centres on");
      rows = Float32Array.from(rows, (value, i) => value - means[request.layer * d + (i % d)]);
    }
    return {
      ...base,
      label,
      absent: null,
      rows,
      matrixKey: needsMatrix ? `${request.site}:${request.input}:${request.layer}` : null,
    };
  };
  const halves: Record<LensFamilyName, PlannedHalf[]> = { R: [], S: [] };
  for (const request of requests) {
    halves.R.push(planHalf(request, "R"));
    halves.S.push(planHalf(request, "S"));
  }

  // ---- run: transport each family's live rows (all rows sharing a matrix together, so each matrix
  // is read once from VRAM) in one call, or in bounded chunks where matrices make room for each
  // other, then run one vocabulary/footprint top-k over all rows.
  const batch = async (
    family: LensFamilyName,
    top: (x: Float32Array, n: number) => Promise<{ values: Float32Array; ids: Int32Array; width: number }>,
  ): Promise<{ values: Float32Array; ids: Int32Array; width: number; first: number[] } | null> => {
    if (halves[family].every((half) => half.absent !== null)) return null;
    const lens = family === "R" ? context.r : context.s;
    const first: number[] = [];
    let n = 0;
    for (const half of halves[family]) {
      first.push(n);
      if (half.absent === null) n += half.rows!.length / d;
    }
    const x = new Float32Array(n * d);
    const byMatrix = new Map<string, { site: LensSite; layer: number; input: LensInput; items: { at: number; rows: Float32Array }[] }>();
    halves[family].forEach((half, i) => {
      if (half.absent !== null) return;
      if (half.matrixKey === null) {
        x.set(half.rows!, first[i] * d);
        return;
      }
      let entry = byMatrix.get(half.matrixKey);
      if (!entry) {
        entry = { site: half.site, layer: half.layer, input: half.input, items: [] };
        byMatrix.set(half.matrixKey, entry);
      }
      entry.items.push({ at: first[i], rows: half.rows! });
    });
    const uniqueMatrices = [...byMatrix.values()];
    const together = lens!.stays ? Infinity : LENS_CHUNK;
    for (let start = 0; start < uniqueMatrices.length; start += together) {
      const chunk = uniqueMatrices.slice(start, start + together);
      const matrices = await residentMatrices(lens!, chunk);
      const loaded = chunk.map((entry, i) => ({
        matrix: matrices[i],
        items: entry.items,
        rowCount: entry.items.reduce((sum, item) => sum + item.rows.length / d, 0),
      }));
      // Bucket by rowCount so matrices with the same row count share one `lensTransport([c, m, d])`
      // call without duplicating matrices across rows.
      const byRowCount = new Map<number, typeof loaded>();
      for (const entry of loaded) {
        let bucket = byRowCount.get(entry.rowCount);
        if (!bucket) {
          bucket = [];
          byRowCount.set(entry.rowCount, bucket);
        }
        bucket.push(entry);
      }
      for (const [m, bucket] of byRowCount) {
        const input = new Float32Array(bucket.length * m * d);
        let row = 0;
        for (const entry of bucket) {
          for (const item of entry.items) {
            input.set(item.rows, row * d);
            row += item.rows.length / d;
          }
        }
        const out = (await context.backend.lensTransport(
          f32Tensor(input, [bucket.length, m, d]),
          bucket.map((entry) => entry.matrix),
          family === "R",
        )).data;
        row = 0;
        for (const entry of bucket) {
          for (const item of entry.items) {
            x.set(out.subarray(row * d, row * d + item.rows.length), item.at * d);
            row += item.rows.length / d;
          }
        }
      }
    }
    if (n === 0) return { values: new Float32Array(0), ids: new Int32Array(0), width: 0, first };
    return { ...(await top(x, n)), first };
  };
  // The families hold their own matrices, so their halves overlap: one waits on the device while
  // the other prepares.
  const [rRead, sRead] = await Promise.all([batch("R", async (x, n) => {
    const width = Math.min(k, context.vocabSize);
    const top = await context.backend.vocabReadoutTopK(f32Tensor(x, [n, d]), width);
    const values = new Float32Array(n * width);
    for (let r = 0; r < n; r += 1) {
      for (let j = 0; j < width; j += 1) values[r * width + j] = Math.exp(top.logits.data[r * width + j] - top.logSumExp.data[r]);
    }
    return { values, ids: top.ids.data, width };
  }), batch("S", async (x, n) => {
    const embeddings = await context.embeddings();
    const top = await context.backend.footprintTopK(f32Tensor(x, [n, d]), Math.min(k, embeddings.kept.length), embeddings.resident);
    return { values: top.z.data, ids: top.ids.data, width: top.ids.shape[1] };
  })]);

  // ---- one decode for every token either family ranked
  const reads = [rRead, sRead].filter((read) => read !== null);
  const texts = await context.tokenTexts(reads.flatMap((read) => Array.from(read.ids)));
  const textOf = new Map<object, number>();
  let offset = 0;
  for (const read of reads) {
    textOf.set(read, offset);
    offset += read.ids.length;
  }
  const records = (family: LensFamilyName, read: typeof rRead, index: number, n: number): FamilyReadJSON[] => {
    const half = halves[family][index];
    return Array.from({ length: n }, (_, row) => {
      if (half.absent !== null) {
        return { family, weight: round6(half.weight), unit: half.unit, lens: half.label, centred: false, tokens: [], absent: half.absent };
      }
      const base = (read!.first[index] + row) * read!.width;
      const textBase = textOf.get(read!)!;
      return {
        family,
        weight: round6(half.weight),
        unit: half.unit,
        lens: half.label,
        centred: half.centred,
        tokens: Array.from({ length: read!.width }, (_, j) => ({
          token_id: read!.ids[base + j],
          token: texts[textBase + base + j],
          value: round6(read!.values[base + j]),
        })),
        absent: null,
      };
    });
  };
  return requests.map((request, index) => {
    const n = request.rows.length / d;
    const r = records("R", rRead, index, n);
    const s = records("S", sRead, index, n);
    const depth = round6(layerDepth(request.layer, context.nLayers));
    return Array.from({ length: n }, (_, row) => ({ layer: request.layer, site: request.site, depth, of: request.of, r: r[row], s: s[row] }));
  });
}
