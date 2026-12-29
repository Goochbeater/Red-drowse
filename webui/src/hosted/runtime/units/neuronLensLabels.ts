// Lazy Neuron Lens catalog labels from data.neuron-lens.com for catalogued models
// (Qwen3 1.7B, Qwen3 4B, Qwen3.5 2B Base, the olmicros, and other released models).
//
// Each model's manifest maps per-layer index files (`mlp/L00/index.json`, `ov/L00/index.json`,
// `qk/L00/index.json`) and `heads/index.json` to immutable content-addressed JSON objects.
// Layers are fetched lazily on demand, held in an in-memory LRU and cached via Cache Storage
// when available so repeat inspections stay instant and work offline once fetched.

import { whole } from "../../../lib/brief";
import type { UnitKind } from "../../../lib/unitTerms";

export const NEURON_LENS_ORIGIN = "https://data.neuron-lens.com";
export const NEURON_LENS_SITE = "https://neuron-lens.com";
export const NEURON_LENS_CREDIT = "Labels by Claude Haiku 5.5";

export interface CatalogEntry {
  readonly modelId: string;
  readonly slug: string;
  readonly build: string;
  readonly repo: string;
  readonly revision: string;
  readonly layers: number;
  readonly labelledOn: string | null;
  readonly kinds: readonly UnitKind[];
}

/** Catalogued models published on neuron-lens.com and Hugging Face. */
const CATALOG_LIST: readonly CatalogEntry[] = [
  {
    modelId: "Qwen/Qwen3-1.7B",
    slug: "qwen3-1.7b",
    build: "78ba64b44457",
    repo: "stdlogits/neuron-lens-qwen3",
    revision: "cdf35207b97f106116d140465224d0f586ed675f",
    layers: 28,
    labelledOn: null,
    kinds: ["mlp", "head"],
  },
  {
    modelId: "Qwen/Qwen3-4B",
    slug: "qwen3-4b",
    build: "722196fb4b90",
    repo: "stdlogits/neuron-lens-qwen3",
    revision: "cdf35207b97f106116d140465224d0f586ed675f",
    layers: 36,
    labelledOn: null,
    kinds: ["mlp", "head"],
  },
  {
    modelId: "Qwen/Qwen3.5-2B-Base",
    slug: "qwen3.5-2b-base",
    build: "01fe86b4fce5",
    repo: "stdlogits/neuron-lens-qwen3.5",
    revision: "8bd29a97fa0c1082e5576740f1f1c7b6a5dec50f",
    layers: 24,
    labelledOn: "Qwen/Qwen3.5-2B",
    kinds: ["mlp", "head", "ov", "qk"],
  },
  {
    modelId: "Qwen/Qwen3.5-0.8B",
    slug: "qwen3.5-0.8b",
    build: "53b104580b47",
    repo: "stdlogits/neuron-lens-qwen3.5",
    revision: "8bd29a97fa0c1082e5576740f1f1c7b6a5dec50f",
    layers: 24,
    labelledOn: null,
    kinds: ["mlp", "head", "ov", "qk"],
  },
  {
    modelId: "Qwen/Qwen3.5-2B",
    slug: "qwen3.5-2b",
    build: "9f210a6252a2",
    repo: "stdlogits/neuron-lens-qwen3.5",
    revision: "8bd29a97fa0c1082e5576740f1f1c7b6a5dec50f",
    layers: 24,
    labelledOn: null,
    kinds: ["mlp", "head", "ov", "qk"],
  },
  {
    modelId: "Qwen/Qwen3-8B",
    slug: "qwen3-8b",
    build: "3750117a1af2",
    repo: "stdlogits/neuron-lens-qwen3",
    revision: "cdf35207b97f106116d140465224d0f586ed675f",
    layers: 36,
    labelledOn: null,
    kinds: ["mlp", "head"],
  },
  {
    modelId: "google/gemma-4-12B",
    slug: "gemma-4-12b",
    build: "d66fa6079b21",
    repo: "stdlogits/neuron-lens-gemma-4",
    revision: "9ded47a9a9e7c04607c663cc4c46e8cea6ab555d",
    layers: 48,
    labelledOn: null,
    kinds: ["mlp", "head"],
  },
  {
    modelId: "allenai/olmicro-275m-base",
    slug: "olmicro-275m-base",
    build: "b0de9b41cd04",
    repo: "stdlogits/neuron-lens-olmicro",
    revision: "9f6a1b0f956b29a5c281fb6ad617f93c8087835a",
    layers: 10,
    labelledOn: null,
    kinds: ["mlp", "head", "ov", "qk"],
  },
  {
    modelId: "allenai/olmicro-450m-base",
    slug: "olmicro-450m-base",
    build: "6b7ea86988d3",
    repo: "stdlogits/neuron-lens-olmicro",
    revision: "9f6a1b0f956b29a5c281fb6ad617f93c8087835a",
    layers: 15,
    labelledOn: null,
    kinds: ["mlp", "head", "ov", "qk"],
  },
  {
    modelId: "allenai/olmicro-810m-base",
    slug: "olmicro-810m-base",
    build: "45309eec4fc9",
    repo: "stdlogits/neuron-lens-olmicro",
    revision: "9f6a1b0f956b29a5c281fb6ad617f93c8087835a",
    layers: 15,
    labelledOn: null,
    kinds: ["mlp", "head", "ov", "qk"],
  },
  {
    modelId: "allenai/olmicro-1.4b-base",
    slug: "olmicro-1.4b-base",
    build: "ddcd1a92e096",
    repo: "stdlogits/neuron-lens-olmicro",
    revision: "9f6a1b0f956b29a5c281fb6ad617f93c8087835a",
    layers: 20,
    labelledOn: null,
    kinds: ["mlp", "head", "ov", "qk"],
  },
  {
    modelId: "allenai/olmicro-2.7b-base",
    slug: "olmicro-2.7b-base",
    build: "a6f251159a41",
    repo: "stdlogits/neuron-lens-olmicro",
    revision: "9f6a1b0f956b29a5c281fb6ad617f93c8087835a",
    layers: 30,
    labelledOn: null,
    kinds: ["mlp", "head", "ov", "qk"],
  },
];

/** Also recognize local catalog variant IDs (e.g. `qwen3-1.7b`, `qwen35-2b-base`) in addition to HF IDs. */
const BY_KEY = new Map<string, CatalogEntry>();
for (const entry of CATALOG_LIST) {
  BY_KEY.set(entry.modelId.toLowerCase(), entry);
  BY_KEY.set(entry.slug.toLowerCase(), entry);
  BY_KEY.set(entry.slug.replace("qwen3.5", "qwen35").toLowerCase(), entry);
}

export function catalogEntryFor(modelId: string, layerCount?: number): CatalogEntry | null {
  const key = modelId.trim().toLowerCase();
  if (!key || key.includes("fixture")) return null;
  const matchesLayers = (entry: CatalogEntry) => layerCount === undefined || entry.layers === layerCount;
  const direct = BY_KEY.get(key);
  if (direct && matchesLayers(direct)) return direct;
  // Strip optional quantization/variant suffixes like `-q4f32_1-MLC` or `-instruct`.
  for (const [k, entry] of BY_KEY) {
    if (key.startsWith(k) && (key.length === k.length || /[-_@/]/u.test(key[k.length]))) {
      if (k.endsWith("-base") === key.includes("-base") && matchesLayers(entry)) return entry;
    }
  }
  return null;
}

/** Canonical neuron-lens.com address for a unit (matching `neuron-lens.com/src/lib/router.svelte.ts`). */
export function neuronLensUrl(
  slug: string,
  ref: { kind: UnitKind; layer: number; index: number; deltanet?: boolean },
): string {
  const token =
    ref.kind === "mlp" ? `n${ref.index}`
      : ref.kind === "ov" ? `ov${ref.index}`
      : ref.kind === "qk" ? `qk${ref.index}`
      : ref.kind === "expert" ? `N${ref.index}`
      : `${ref.deltanet ? "V" : "Q"}${ref.index}`;
  return `${NEURON_LENS_SITE}/${slug}/L${ref.layer}/${token}`;
}

export interface BrowserUnitLabel {
  fires?: string | null;
  fires_conf?: number | null;
  attends?: string | null;
  attends_conf?: number | null;
  /** A QK neuron's: the words it is found by, and those that look. */
  key?: string | null;
  key_conf?: number | null;
  query?: string | null;
  query_conf?: number | null;
  writes?: string | null;
  writes_conf?: number | null;
  labelled_on?: string | null;
  credit: string;
  url: string;
  /** Confidence score (0–100) of the primary label; strong >= 50, weak < 50. */
  confidence?: number | null;
  weak?: boolean;
}

export interface BrowserUnitLabelRow {
  unit: string;
  pole: "+" | "-" | null;
  label: BrowserUnitLabel | null;
}

/** Raw per-layer row from `data.neuron-lens.com`: [index, title+, title-, score, flags, conf+, conf-]. */
type RawUnitRow = [number, string, string, number, number, number, number];
/** Raw head row from `heads/index.json`: [layer, head, kvHead, fires, attends, writes, fc, ac, wc, ...]. */
type RawHeadRow = [number, number, number, string, string, string, number, number, number, ...unknown[]];

const FLAG_PLUS_WRITES = 8;
const FLAG_MINUS_WRITES = 16;
const WEAK_CONF_THRESHOLD = 50;
const CACHE_NAME = "drowse-neuron-lens-v1";
const LAYER_LRU_LIMIT = 16;

const manifestCache = new Map<string, Promise<Record<string, string>>>();
const headsCache = new Map<string, Promise<Map<string, RawHeadRow>>>();
const layerCache = new Map<string, Promise<Map<number, RawUnitRow>>>();

export function padLayer(layer: number): string {
  return String(layer).padStart(2, "0");
}

async function fetchCachedJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  if (typeof caches !== "undefined") {
    try {
      const cache = await caches.open(CACHE_NAME);
      const hit = await cache.match(url);
      if (hit && hit.ok) return (await hit.json()) as T;
      const response = await fetch(url, { signal });
      if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
      const copy = response.clone();
      cache.put(url, copy).catch(() => {});
      return (await response.json()) as T;
    } catch (error) {
      if ((error as { name?: string })?.name === "AbortError") throw error;
      // Fall through to plain fetch if Cache Storage is unavailable in private browsing or tests.
    }
  }
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return (await response.json()) as T;
}

export function loadManifest(entry: CatalogEntry, signal?: AbortSignal): Promise<Record<string, string>> {
  const key = `${entry.slug}@${entry.build}`;
  let pending = manifestCache.get(key);
  if (!pending) {
    pending = fetchCachedJson<Record<string, string>>(
      `${NEURON_LENS_ORIGIN}/${entry.slug}/${entry.build}.json`,
      signal,
    );
    pending.catch(() => {
      if (manifestCache.get(key) === pending) manifestCache.delete(key);
    });
    manifestCache.set(key, pending);
  }
  return pending;
}

function loadHeads(entry: CatalogEntry, signal?: AbortSignal): Promise<Map<string, RawHeadRow>> {
  const key = `${entry.slug}@${entry.build}:heads`;
  let pending = headsCache.get(key);
  if (!pending) {
    pending = loadManifest(entry, signal).then(async (manifest) => {
      const obj = manifest["heads/index.json"];
      if (!obj) return new Map<string, RawHeadRow>();
      const data = await fetchCachedJson<{ heads?: RawHeadRow[] }>(
        `${NEURON_LENS_ORIGIN}/o/${obj}`,
        signal,
      );
      const map = new Map<string, RawHeadRow>();
      for (const row of data.heads ?? []) map.set(`${row[0]}:${row[1]}`, row);
      return map;
    });
    pending.catch(() => {
      if (headsCache.get(key) === pending) headsCache.delete(key);
    });
    headsCache.set(key, pending);
  }
  return pending;
}

function loadLayer(
  entry: CatalogEntry,
  kind: "mlp" | "ov" | "qk",
  layer: number,
  signal?: AbortSignal,
): Promise<Map<number, RawUnitRow>> {
  const key = `${entry.slug}@${entry.build}:${kind}:L${layer}`;
  const existing = layerCache.get(key);
  if (existing) {
    layerCache.delete(key);
    layerCache.set(key, existing);
    return existing;
  }
  const pending = loadManifest(entry, signal).then(async (manifest) => {
    const path = `${kind}/L${padLayer(layer)}/index.json`;
    const obj = manifest[path];
    if (!obj) return new Map<number, RawUnitRow>();
    const data = await fetchCachedJson<{ neurons?: RawUnitRow[] }>(
      `${NEURON_LENS_ORIGIN}/o/${obj}`,
      signal,
    );
    const map = new Map<number, RawUnitRow>();
    for (const row of data.neurons ?? []) map.set(row[0], row);
    return map;
  });
  pending.catch(() => {
    if (layerCache.get(key) === pending) layerCache.delete(key);
  });
  layerCache.set(key, pending);
  if (layerCache.size > LAYER_LRU_LIMIT) {
    const oldest = layerCache.keys().next().value;
    if (oldest !== undefined) layerCache.delete(oldest);
  }
  return pending;
}

function poleLabel(
  entry: CatalogEntry,
  ref: { kind: "mlp" | "ov" | "qk"; layer: number; index: number },
  row: RawUnitRow,
  pole: "+" | "-",
): BrowserUnitLabel | null {
  // (A layer's table cuts a long name off.)
  const said = (pole === "+" ? row[1] : row[2])?.trim() ?? "", text = ref.kind === "qk" ? said.split(" → ").map(whole).join(" → ") : whole(said);
  if (!text) return null;
  const flags = row[4] ?? 0;
  const conf = pole === "+" ? (row[5] ?? null) : (row[6] ?? null);
  // Where nobody has labelled a neuron the site writes its top words in the label's place, at confidence 0.
  if (conf === 0) return null;
  // (A QK neuron's row holds both of its sides: what it is found by, then what looks.)
  const sides = ref.kind === "qk" ? text.split(" → ") : [];
  const isWrites = pole === "+" ? (flags & FLAG_PLUS_WRITES) !== 0 : (flags & FLAG_MINUS_WRITES) !== 0;
  return {
    ...(sides.length === 2
      ? { key: sides[0], key_conf: conf, query: sides[1], query_conf: conf }
      : isWrites
      ? { writes: text, writes_conf: conf }
      : { fires: text, fires_conf: conf }),
    ...(entry.labelledOn ? { labelled_on: entry.labelledOn } : {}),
    credit: NEURON_LENS_CREDIT,
    url: neuronLensUrl(entry.slug, ref),
    confidence: conf,
    weak: typeof conf === "number" ? conf < WEAK_CONF_THRESHOLD : false,
  };
}

function headLabel(
  entry: CatalogEntry,
  ref: { kind: "head"; layer: number; index: number; deltanet?: boolean },
  row: RawHeadRow,
): BrowserUnitLabel | null {
  const fires = whole(row[3]?.trim() ?? "") || null;
  const attends = whole(row[4]?.trim() ?? "") || null;
  const writes = whole(row[5]?.trim() ?? "") || null;
  if (!fires && !attends && !writes) return null;
  const fc = typeof row[6] === "number" ? row[6] : null;
  const ac = typeof row[7] === "number" ? row[7] : null;
  const wc = typeof row[8] === "number" ? row[8] : null;
  const best = Math.max(fc ?? 0, ac ?? 0, wc ?? 0);
  return {
    fires,
    fires_conf: fc,
    attends,
    attends_conf: ac,
    writes,
    writes_conf: wc,
    ...(entry.labelledOn ? { labelled_on: entry.labelledOn } : {}),
    credit: NEURON_LENS_CREDIT,
    url: neuronLensUrl(entry.slug, ref),
    confidence: best > 0 ? best : null,
    weak: best > 0 && best < WEAK_CONF_THRESHOLD,
  };
}

/** Warm the model's manifest and heads table (called by `startPreparation("units", { operation: "fetch" })`). */
export async function warmNeuronLensCatalog(modelId: string, signal?: AbortSignal): Promise<boolean> {
  const entry = catalogEntryFor(modelId);
  if (!entry) return false;
  await Promise.all([loadManifest(entry, signal), loadHeads(entry, signal)]);
  return true;
}

/** Fetch labels for a list of parsed unit references, grouping by layer to minimize HTTP fetches. */
export async function fetchNeuronLensLabels(
  modelId: string,
  refs: readonly { unit: string; kind: UnitKind; layer: number; index: number; deltanet?: boolean }[],
  signal?: AbortSignal,
  layerCount?: number,
): Promise<{
  catalog: { bound: boolean; slug: string | null; credit: string | null; reason: string | null };
  labels: BrowserUnitLabelRow[];
}> {
  const entry = catalogEntryFor(modelId, layerCount);
  if (!entry) {
    return {
      catalog: {
        bound: false,
        slug: null,
        credit: null,
        reason: `no neuron-lens catalog for this model (${modelId})`,
      },
      labels: [],
    };
  }
  // Prefetch needed heads + per-layer files in parallel.
  const needHeads = refs.some((r) => r.kind === "head");
  const layerJobs = new Map<string, Promise<Map<number, RawUnitRow>>>();
  for (const r of refs) {
    if (r.kind === "mlp" || r.kind === "ov" || r.kind === "qk") {
      if (!entry.kinds.includes(r.kind)) continue;
      const key = `${r.kind}:${r.layer}`;
      if (!layerJobs.has(key)) layerJobs.set(key, loadLayer(entry, r.kind, r.layer, signal));
    }
  }
  // A failed fetch leaves its units unlabelled and unbinds the answer, so the caller asks again.
  let failed = false;
  const missed = <V>(empty: V) => () => {
    failed = true;
    return empty;
  };
  const [headsMap, ...resolvedLayers] = await Promise.all([
    needHeads ? loadHeads(entry, signal).catch(missed(new Map<string, RawHeadRow>())) : Promise.resolve(new Map<string, RawHeadRow>()),
    ...[...layerJobs.entries()].map(async ([key, promise]) => [key, await promise.catch(missed(new Map<number, RawUnitRow>()))] as const),
  ]);
  const byLayerKey = new Map<string, Map<number, RawUnitRow>>(resolvedLayers);

  const labels: BrowserUnitLabelRow[] = [];
  for (const r of refs) {
    if (r.kind === "head") {
      const row = headsMap.get(`${r.layer}:${r.index}`);
      labels.push({
        unit: r.unit,
        pole: null,
        label: row ? headLabel(entry, { kind: "head", layer: r.layer, index: r.index, deltanet: r.deltanet }, row) : null,
      });
    } else if (r.kind === "mlp" || r.kind === "ov" || r.kind === "qk") {
      const row = byLayerKey.get(`${r.kind}:${r.layer}`)?.get(r.index);
      const ref = { kind: r.kind, layer: r.layer, index: r.index } as const;
      labels.push(
        { unit: r.unit, pole: "+", label: row ? poleLabel(entry, ref, row, "+") : null },
        { unit: r.unit, pole: "-", label: row ? poleLabel(entry, ref, row, "-") : null },
      );
    } else if (r.kind === "q" || r.kind === "k") {
      labels.push({ unit: r.unit, pole: "+", label: null }, { unit: r.unit, pole: "-", label: null });
    } else {
      labels.push({ unit: r.unit, pole: null, label: null });
    }
  }
  return {
    catalog: failed
      ? { bound: false, slug: entry.slug, credit: null, reason: "the Neuron Lens labels could not be fetched; they are asked for again later" }
      : { bound: true, slug: entry.slug, credit: NEURON_LENS_CREDIT, reason: null },
    labels,
  };
}
