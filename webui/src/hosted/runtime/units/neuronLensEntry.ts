// One unit's whole entry in its model's Neuron Lens catalog: both sides' labels, how often and how hard it fires in real
// text, and its top firings there. The one-line labels come a layer at a time (neuronLensLabels.ts); an entry is read by
// two byte ranges: the unit's record says where its entry lies in a pack, and the entry is a few kilobytes of deflated JSON
// (a head's lies in its layer's file).

import type { UnitCatalogEntryJSON } from "@stdlogits/drowse/webui/lib/runtime/contracts";
import type { UnitKind } from "@stdlogits/drowse/webui/lib/unitTerms";
import { NEURON_LENS_CREDIT, NEURON_LENS_ORIGIN, catalogEntryFor, loadManifest, neuronLensUrl, padLayer, type CatalogEntry } from "./neuronLensLabels";

export interface CatalogUnitRef { unit: string; kind: UnitKind; layer: number; index: number; deltanet?: boolean }

interface RawLabel { fires?: string; fc?: number; attends?: string; ac?: number; key?: string; kc?: number; query?: string; qc?: number; writes?: string; wc?: number }
interface RawAct { top?: number; max?: number; rate?: number; slices?: readonly number[] }
interface RawSide { label?: RawLabel; act?: RawAct; contexts?: readonly (string | readonly string[])[] }
interface CatalogIndex { neuronsPerLayer: number; wire: number; ov?: { wire: number }; qk?: { wire: number } }

const SLICES = ["web", "chinese", "code", "chat"] as const;
const KEPT = 64;
const indexes = new Map<string, Promise<CatalogIndex>>();
const entries = new Map<string, Promise<UnitCatalogEntryJSON | null>>();

const object = (name: string) => `${NEURON_LENS_ORIGIN}/o/${name}`;

async function json<T>(url: string, signal?: AbortSignal): Promise<T> {
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  return await response.json() as T;
}

/** `length` bytes from `offset` (a server that ignores the range sends the whole file, which is then cut). */
async function range(url: string, offset: number, length: number, signal?: AbortSignal): Promise<ArrayBuffer> {
  const response = await fetch(url, { signal, headers: { Range: `bytes=${offset}-${offset + length - 1}` } });
  if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();
  return response.status === 206 ? bytes : bytes.slice(offset, offset + length);
}

async function catalogIndex(entry: CatalogEntry, manifest: Record<string, string>, signal?: AbortSignal): Promise<CatalogIndex> {
  const key = `${entry.slug}@${entry.build}`;
  let pending = indexes.get(key);
  if (!pending) {
    pending = json<CatalogIndex>(object(manifest["index.json"]), signal);
    pending.catch(() => { if (indexes.get(key) === pending) indexes.delete(key); });
    indexes.set(key, pending);
  }
  return pending;
}

/** A neuron's sides (+ then −) as its pack stores them, or null where the catalog holds no entry for it. */
async function neuronSides(entry: CatalogEntry, ref: CatalogUnitRef, signal?: AbortSignal): Promise<RawSide[] | null> {
  const manifest = await loadManifest(entry, signal), index = await catalogIndex(entry, manifest, signal), kind = ref.kind as "mlp" | "ov" | "qk";
  const folder = `${kind}/L${padLayer(ref.layer)}`, wire = kind === "mlp" ? index.wire : index[kind]?.wire, graph = manifest[`${folder}/graph.bin`];
  if (!wire || !graph) return null;
  const record = await range(object(graph), ref.index * wire, wire, signal);
  if (record.byteLength < 12) return null;
  const view = new DataView(record), pack = view.getUint8(2), offset = view.getUint32(4, true), length = view.getUint32(8, true), file = manifest[`${folder}/units-${String(pack).padStart(2, "0")}.bin`];
  if (!length || !file) return null;
  const packed = await range(object(file), offset, length, signal);
  const text = await new Response(new Blob([packed]).stream().pipeThrough(new DecompressionStream("deflate"))).text();
  return (JSON.parse(text) as { poles: RawSide[] }).poles;
}

async function headSides(entry: CatalogEntry, ref: CatalogUnitRef, signal?: AbortSignal): Promise<RawSide[] | null> {
  const manifest = await loadManifest(entry, signal), file = manifest[`heads/L${padLayer(ref.layer)}.json`];
  if (!file) return null;
  const head = (await json<{ heads: (RawSide & { h: number })[] }>(object(file), signal)).heads.find(({ h }) => h === ref.index);
  return head ? [head] : null;
}

const said = (text: string | undefined): string | null => text?.trim() || null;
const sure = (share: number | undefined): number | null => (typeof share === "number" ? Math.round(share * 100) : null);
const number = (value: number | undefined): number | null => (typeof value === "number" && Number.isFinite(value) ? value : null);

function labelOf(entry: CatalogEntry, raw: RawLabel | undefined, url: string): UnitCatalogEntryJSON["poles"][number]["label"] {
  if (!raw) return null;
  const parts = { fires: [raw.fires, raw.fc], attends: [raw.attends, raw.ac], key: [raw.key, raw.kc], query: [raw.query, raw.qc], writes: [raw.writes, raw.wc] } as const, out: Record<string, string | number | null> = {};
  for (const [name, [text, share]] of Object.entries(parts)) if (said(text) !== null && share !== 0) { out[name] = said(text); out[`${name}_conf`] = sure(share); }
  return Object.keys(out).length ? { ...out, ...(entry.labelledOn ? { labelled_on: entry.labelledOn } : {}), credit: NEURON_LENS_CREDIT, url } : null;
}

/** What the catalog holds of one unit, or null where the model has no catalog or the unit no entry in it. */
export function fetchUnitCatalogEntry(modelId: string, ref: CatalogUnitRef, signal?: AbortSignal, layerCount?: number): Promise<UnitCatalogEntryJSON | null> {
  const entry = catalogEntryFor(modelId, layerCount);
  if (!entry || !entry.kinds.includes(ref.kind) || ref.kind === "expert") return Promise.resolve(null);
  const key = `${entry.slug}@${entry.build}:${ref.unit}`, held = entries.get(key);
  if (held) return held;
  const pending = (ref.kind === "head" ? headSides(entry, ref, signal) : neuronSides(entry, ref, signal)).then((sides) => {
    if (!sides) return null;
    const url = neuronLensUrl(entry.slug, ref);
    return {
      unit: ref.unit, url, credit: NEURON_LENS_CREDIT,
      poles: sides.map((side, i) => ({
        pole: ref.kind === "head" ? null : i === 0 ? "+" as const : "-" as const,
        label: labelOf(entry, side.label, url),
        rate: number(side.act?.rate), top: number(side.act?.top), max: number(side.act?.max),
        slices: Object.fromEntries(SLICES.flatMap((name, s) => { const share = number(side.act?.slices?.[s]); return share === null ? [] : [[name, share]]; })),
        contexts: (side.contexts ?? []).map((line) => (typeof line === "string" ? line : line[0])).filter((line) => typeof line === "string"),
      })),
    };
  });
  pending.catch(() => { if (entries.get(key) === pending) entries.delete(key); });
  entries.set(key, pending);
  if (entries.size > KEPT) entries.delete(entries.keys().next().value!);
  return pending;
}
