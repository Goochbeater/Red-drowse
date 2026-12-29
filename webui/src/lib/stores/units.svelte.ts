// Units (MLP neurons and attention heads): what the unit view and the Units room read. A unit's
// static read (its writes and what it fires on, from its weights), its activity over a
// conversation (one replay of a loom node: the top units, a unit's trace, one token's whole
// population), the units that write a word, and the model's neuron-lens catalog binding.
//
// Every read is keyed and kept (a small LRU per kind) and deduplicated while in flight. Views read
// with the plain getters (``unitRead``, ``nodeActivity``, ``unitsForWord``) inside ``$derived`` and
// ask with the matching ``request*`` from an ``$effect``; nothing is asked while a generation runs
// (the model is busy), so a view asks again once it ends. A runtime without unit reads
// (``unitReadsAvailable``) has none of this, and the views that need it hide.
import { untrack } from "svelte";
import { SvelteMap } from "svelte/reactivity";
import { runtimeClient } from "../runtime/client";
import type { RuntimeProgressEvent, UnitCatalogEntryJSON } from "../runtime/contracts";
import { replayCapabilities, unitReadsAvailable } from "../runtime/contracts";
import { readingError, UNITS_UNAVAILABLE, unreadable, userFacingError, wordSearchError } from "../runtime/userFacingError";
import type {
  TokenScore,
  UnitReadJSON,
  UnitActivityJSON,
  UnitCatalogJSON,
  UnitTopJSON,
} from "../types";
import { chatLog, genStatus } from "./chat.svelte";
import { sessionState } from "./session.svelte";
import { attachProbe, detachProbe, probeRack } from "./probes.svelte";
import { patchSteerEntry, steerRack } from "./steering.svelte";
import { pushToast } from "./toasts.svelte";
import type { AttentionActivity, AttentionKind, FittedReadJSON, WholePeaks } from "../attention";
import { isFitted, isFittedRead, isPoledRead, labelText, parseUnit } from "../units";
import { depthTint, depthTint2 } from "../charts/depth";
import { patternOf, type HeadPattern } from "../headPattern";
import { type UnitKind, type UnitTerm, UNIT_ABLATE_ALPHA, UNIT_NOUNS, UNIT_PUSH_ALPHA } from "../unitTerms";

export type UnitRead = UnitReadJSON | FittedReadJSON;

export interface Loaded<T> {
  status: "loading" | "ready" | "error";
  value: T | null;
  error: string | null;
  /** It can't be read here, whoever asks again. */
  never?: boolean;
  /** How much of the files it waits for has come, in bytes. */
  fetched?: { done: number; total: number } | null;
}

/** Whether this runtime reads units (the unit view, the Units room). */
export function unitsAvailable(): boolean {
  return unitReadsAvailable(runtimeClient);
}

/** Whether this runtime replays a node for unit activity ("On this conversation", the atlas). */
export function unitActivityAvailable(): boolean {
  return typeof runtimeClient.instruments.unitActivity === "function";
}

/** Whether this runtime has neurons that were fitted to attention without any of its own. */
export function fitsAttention(): boolean {
  return replayCapabilities(runtimeClient.instruments).tokenAttention;
}

/** ``unread``: this model's units turned out to be unreadable (it has no statistics for them). */
export const unitsState: { catalog: UnitCatalogJSON | null; catalogRead: boolean; fetching: boolean; unread: boolean } = $state({
  catalog: null,
  catalogRead: false,
  fetching: false,
  unread: false,
});

const LIMIT = 48;
const reads = new SvelteMap<string, Loaded<UnitRead>>();
const activity = new SvelteMap<string, Loaded<UnitActivityJSON & { attention?: AttentionActivity; peaks?: WholePeaks }>>();
const tops = new SvelteMap<string, Loaded<UnitTopJSON>>();
const patterns = new SvelteMap<string, Loaded<HeadPattern>>();
const entries = new SvelteMap<string, UnitCatalogEntryJSON | null>();
/** Labels learned from reads and top hits, by unit and pole (a head's under ``+``). */
const labels = new SvelteMap<string, string>();
const labelKey = (id: string, pole: "+" | "-") => `${id}|${pole}`;

/** What a failed read says about the model. */
export function noteUnread(error: unknown): void {
  if (UNITS_UNAVAILABLE.test(error instanceof Error ? error.message : String(error))) unitsState.unread = true;
}

/** Forget every read (another model's units are other units). */
export function forgetUnits(): void {
  reads.clear();
  activity.clear();
  tops.clear();
  patterns.clear();
  entries.clear();
  labels.clear();
  asked.clear();
  unitsState.catalog = null;
  unitsState.catalogRead = false;
  unitsState.unread = false;
}

let model: string | null | undefined;

/** One keyed load into ``map``, unless the entry is there (loading, ready, or failed: a failure
 *  waits for ``retry``) or a generation holds the model. A new model forgets the old one's reads. */
function load<T>(map: SvelteMap<string, Loaded<T>>, key: string, run: (onProgress: (event: RuntimeProgressEvent) => void) => Promise<T>, onReady?: (value: T) => void, said = readingError): void {
  const current = sessionState.info?.model_id ?? null;
  if (model !== undefined && model !== current) forgetUnits();
  model = current;
  if (map.has(key) || genStatus.active) return;
  map.set(key, { status: "loading", value: null, error: null });
  while (map.size > LIMIT) {
    const first = map.keys().next().value;
    if (first === undefined || first === key) break;
    map.delete(first);
  }
  run((event) => {
    const { phase, completed, total } = event.data as { phase?: string; completed?: number; total?: number };
    if (phase === "fetching" && total && map.get(key)?.status === "loading") map.set(key, { status: "loading", value: null, error: null, fetched: { done: completed ?? 0, total } });
  }).then(
    (value) => {
      map.set(key, { status: "ready", value, error: null });
      onReady?.(value);
    },
    (error) => {
      noteUnread(error);
      map.set(key, { status: "error", value: null, error: said(error, "This could not be read. Try again."), never: unreadable(error) !== null });
    },
  );
}

/** Forget a failed read, so the view's next ask goes to the server again. */
export function retryUnits(): void {
  for (const map of [reads, activity, tops, patterns] as SvelteMap<string, Loaded<unknown>>[]) {
    for (const [key, entry] of [...map.entries()]) if (entry.status === "error") map.delete(key);
  }
}

// ---------------------------------------------------------------- static reads

function readKey(id: string, hideHubs: boolean): string {
  return `${id}|${hideHubs ? "z" : "raw"}`;
}

/** A unit's read from its weights, as far as it has come (``hideHubs``: ranked by the
 *  layer-contrastive z, the hub tokens out). */
export function unitRead(id: string, hideHubs: boolean): Loaded<UnitRead> | null {
  return reads.get(readKey(id, hideHubs)) ?? null;
}

export function requestUnitRead(id: string, hideHubs: boolean): void {
  const read = runtimeClient.instruments.unitRead;
  if (!read) return;
  load(reads, readKey(id, hideHubs), (onProgress) => read(id, { k: 10, hideHubs }, undefined, onProgress), (value) => {
    if (isFittedRead(value)) return;
    if (!isPoledRead(value)) {
      const label = labelText(value.label);
      if (label) labels.set(labelKey(id, "+"), label);
      return;
    }
    for (const p of value.poles) {
      const label = labelText(p.label);
      if (label) labels.set(labelKey(id, p.pole === "-" ? "-" : "+"), label);
    }
  });
}

/** The units whose label has been asked for by itself. */
const asked = new Set<string>();
let asking: string[] = [];
/** How many units one request may name. */
const LABELS_A_REQUEST = 128;
const labelling = $state({ requests: 0 });
/** Labels are on their way, so a unit without one may still get it. */
export const labelsComing = (): boolean => labelling.requests > 0;

/** Ask the catalog for a unit's label: what is asked for at once goes together. */
function askLabel(id: string): void {
  if (asked.has(id) || !parseUnit(id) || !runtimeClient.instruments.unitLabels) return;
  asked.add(id);
  if (asking.push(id) > 1) return;
  queueMicrotask(() => {
    const ids = asking, own = sessionState.info?.model_id;
    asking = [];
    for (let at = 0; at < ids.length; at += LABELS_A_REQUEST) {
      labelling.requests += 1;
      runtimeClient.instruments.unitLabels!(ids.slice(at, at + LABELS_A_REQUEST)).then(({ labels: rows }) => {
        if (sessionState.info?.model_id !== own) return;
        for (const { unit, pole, label } of rows) {
          const text = labelText(label);
          if (text) labels.set(labelKey(unit, pole === "-" ? "-" : "+"), text);
        }
      }).catch(() => { /* A row without its label says what kind of unit it is. */ }).finally(() => { labelling.requests -= 1; });
    }
  });
}

/** The catalog label of a unit's ``pole`` (a neuron's; a head has one), once a read or a hit carried
 *  it, or the catalog answered for it. A neuron's ID wears its + pole's; a row or summary on the side
 *  that fired asks for that side. */
export function unitLabelFor(id: string, pole: "+" | "-" = "+"): string | null {
  const known = labels.get(labelKey(id, pole));
  if (known === undefined) askLabel(id);
  return known ?? null;
}

/** The mark a unit is known by (lib/ui/UnitMark), and what it is in a word: its layer's color, or gold where it was made
 *  for this model. */
export function unitMark(id: string): { kind: UnitKind; tint: string; fitted: boolean; noun: string } | null {
  const ref = parseUnit(id), shape = sessionState.info?.architecture;
  if (!ref) return null;
  const fitted = isFitted(ref, shape), depth = ref.layer / Math.max(1, (shape?.layers ?? ref.layer + 1) - 1);
  return { kind: ref.kind, tint: (fitted ? depthTint2 : depthTint)(depth) ?? "var(--tint)", fitted, noun: `${fitted ? "synthetic " : ""}${UNIT_NOUNS[ref.kind]}` };
}

/** The catalog label of the pole a racked unit term pushes (a head's, and an ablation's, under
 *  ``+``), once one is known: what the recipe's chip and the term editor show beside the unit. */
export function unitTermLabel(id: string, entry: { ablate: boolean; alpha: number }): string | null {
  return unitLabelFor(id, !entry.ablate && entry.alpha < 0 ? "-" : "+");
}

// ---------------------------------------------------------------- activity

export interface ActivityRequest {
  units?: readonly string[];
  rawIndex?: number | null;
  top?: number;
  /** The attention neurons at work as well (`fitsAttention`). */
  attention?: AttentionKind;
  /** Every neuron's strongest value, too (with `attention`, every channel's). */
  whole?: boolean;
}

function activityKey(nodeId: string, req: ActivityRequest): string {
  return `${nodeId}|${req.top ?? 32}|${[...(req.units ?? [])].sort().join(",")}|${req.rawIndex ?? ""}${req.attention ? `|${req.attention}` : ""}${req.whole ? "|whole" : ""}`;
}

/** A loom node's unit activity, as far as it has come: its top units, the traces of ``units`` and,
 *  with ``rawIndex``, that token's population. */
export function nodeActivity(nodeId: string, req: ActivityRequest = {}): Loaded<UnitActivityJSON & { attention?: AttentionActivity; peaks?: WholePeaks }> | null {
  return activity.get(activityKey(nodeId, req)) ?? null;
}

export function requestNodeActivity(nodeId: string, req: ActivityRequest = {}): void {
  const replay = runtimeClient.instruments.unitActivity;
  if (!replay) return;
  load(activity, activityKey(nodeId, req), () => replay(nodeId, {
    top: req.top ?? 32,
    units: req.units && req.units.length > 0 ? [...req.units] : undefined,
    rawIndex: req.rawIndex ?? undefined,
    ...(req.attention ? { attention: req.attention } : {}),
    ...(req.whole ? { whole: true } : {}),
  }));
}

/** Whether this runtime reads a head's whole pattern. */
export function headPatternAvailable(): boolean {
  return typeof runtimeClient.instruments.headPattern === "function";
}

/** A Q head's attention from every position of a node to every position before it. */
export function headPattern(nodeId: string, unit: string): Loaded<HeadPattern> | null {
  return patterns.get(`${nodeId}|${unit}`) ?? null;
}

export function requestHeadPattern(nodeId: string, unit: string): void {
  const read = runtimeClient.instruments.headPattern;
  if (read) load(patterns, `${nodeId}|${unit}`, async () => patternOf(await read(nodeId, unit)));
}

/** A unit's whole entry in the model's neuron-lens catalog, once asked for and there. (It is a read of the catalog, not of
 *  the model, so it waits for nothing; one that fails is left out and asked again with the next view.) */
export function unitEntry(id: string): UnitCatalogEntryJSON | null {
  return entries.get(id) ?? null;
}

export function requestUnitEntry(id: string): void {
  const read = runtimeClient.instruments.unitCatalogEntry;
  // (Not something the view that asks waits on: a failure would have it ask again at once, and on and on.)
  if (!read || untrack(() => entries.has(id))) return;
  entries.set(id, null);
  read(id).then((entry) => { if (entry) entries.set(id, entry); }, () => { entries.delete(id); });
}

export interface Reply {
  nodeId: string;
  tokens: TokenScore[];
}

/** The latest generated reply that has a loom node and tokens: what "this conversation" reads. */
export function latestReply(): Reply | null {
  for (let i = chatLog.turns.length - 1; i >= 0; i -= 1) {
    const turn = chatLog.turns[i];
    if (turn.generated && turn.nodeId && turn.tokens?.length) return { nodeId: turn.nodeId, tokens: turn.tokens };
  }
  return null;
}

// ---------------------------------------------------------------- the units that write a word

function topKey(word: string, by: "writes" | "fires", k: number): string {
  return `${by}|${k}|${word}`;
}

/** The neuron poles that write (or fire on) a single-token word, best first, as far as it has come. */
export function unitsForWord(word: string, by: "writes" | "fires" = "writes", k = 48): Loaded<UnitTopJSON> | null {
  return tops.get(topKey(word, by, k)) ?? null;
}

export function requestUnitsForWord(word: string, by: "writes" | "fires" = "writes", k = 48): void {
  const top = runtimeClient.instruments.unitTop;
  if (!top || !word) return;
  load(tops, topKey(word, by, k), () => top(word, { by, k }), (value) => {
    for (const hit of value.hits) {
      const label = labelText(hit.label);
      if (label) labels.set(labelKey(hit.unit, hit.pole === "-" ? "-" : "+"), label);
    }
  }, wordSearchError);
}

// ---------------------------------------------------------------- the catalog

/** The model's neuron-lens catalog binding (disk only on the server). */
export async function loadCatalog(): Promise<void> {
  const read = runtimeClient.instruments.unitCatalog;
  if (!read) return;
  try {
    unitsState.catalog = await read();
  } catch {
    unitsState.catalog = null;
  } finally {
    unitsState.catalogRead = true;
  }
}

/** Fetch a catalogued model's labels (the units ``fetch`` preparation), then read the binding and
 *  the units again. */
export async function fetchCatalog(): Promise<void> {
  if (unitsState.fetching) return;
  unitsState.fetching = true;
  try {
    let status = await runtimeClient.instruments.startPreparation("units", { operation: "fetch" });
    while (status.state === "queued" || status.state === "running") {
      await new Promise(resolve => setTimeout(resolve, 1000));
      status = await runtimeClient.instruments.preparationStatus("units");
    }
    if (status.error) throw new Error(status.error);
    forgetUnits();
    await loadCatalog();
  } catch (error) {
    pushToast(userFacingError(error, "The labels could not be fetched. Try again."), { kind: "error" });
  } finally {
    unitsState.fetching = false;
  }
}

// ---------------------------------------------------------------- the recipe and the rack

/** The unit's one term in the recipe, if it has one. */
export function unitTerm(id: string): UnitTerm | null {
  const entry = steerRack.entries.get(id);
  if (entry?.mode !== "unit" || steerRack.readOnlyRecipe !== null) return null;
  if (entry.ablate) return "silence";
  return entry.alpha < 0 ? "minus" : "plus";
}

/** Switch a racked unit term between push and ablation (the term card's two buttons). Each takes
 *  its own strength: an ablation α 1, the unit held at its neutral mean (a push's α kept would
 *  blend away from the mean instead, and a negative one amplify), a push the default strength. A
 *  head has no push. */
export function setUnitOperation(id: string, ablate: boolean): void {
  const entry = steerRack.entries.get(id);
  if (entry?.mode !== "unit" || entry.ablate === ablate) return;
  // patchSteerEntry holds the one rule (lib/unitTerms.ts): a head's push changes nothing.
  patchSteerEntry(id, { ablate, alpha: ablate ? UNIT_ABLATE_ALPHA : UNIT_PUSH_ALPHA }, ["unit"]);
}

/** Whether the unit is an attached probe (its reading rides every generation). */
export function unitProbed(id: string): boolean {
  return probeRack.active.includes(id);
}

const probing = new SvelteMap<string, boolean>();

export function unitProbeBusy(id: string): boolean {
  return probing.get(id) ?? false;
}

/** Attach the unit as a probe, or detach it. */
export async function toggleUnitProbe(id: string): Promise<void> {
  if (probing.get(id)) return;
  const attached = unitProbed(id);
  probing.set(id, true);
  try {
    if (attached) await detachProbe(id);
    else await attachProbe(id);
  } catch (error) {
    pushToast(userFacingError(error, `${id} could not be ${attached ? "detached" : "attached"}. Try again.`), { kind: "error" });
  } finally {
    probing.delete(id);
  }
}
