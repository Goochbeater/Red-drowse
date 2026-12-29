// Units (MLP neurons, attention heads, OV neurons, QK neurons, experts) as the dashboard
// shows them: their IDs, the reads of a unit view, the activity over a conversation and the atlas's
// arithmetic. Store-free, so the node suites load it directly; lib/stores/units.svelte.ts fetches,
// the views draw. The atlas, the activity and the word search are neurons' and heads'; the other
// kinds are named by ID and read in the unit view.
//
// A unit's reference is the engine's, its neuron-lens.com address (``L31/n4410``, ``L3/ov165``,
// ``L7/qk440``, ``L28/Q12``, ``L21/V19``, ``L5/N12``), and its ID as the views write it is the
// catalog's, the same without its stroke: ``L31n4410``, ``L28Q12``.
import { formatValue, stem } from "@stdlogits/logprob";
import { UNIT_TOKENS, type UnitKind } from "./unitTerms";
import type { FittedReadJSON } from "./attention";
import type {
  ModelArchitectureJSON,
  ActivityPeak,
  OvNeuronPoleJSON,
  OvNeuronReadJSON,
  MlpNeuronPoleJSON,
  MlpNeuronReadJSON,
  QkNeuronPoleJSON,
  QkNeuronReadJSON,
  UnitHalfJSON,
  UnitLabelJSON,
  UnitPlaceJSON,
  UnitScaleJSON,
  UnitTokenJSON,
  UnitReadJSON,
} from "./types";

export type { UnitKind } from "./unitTerms";

/** A read with two poles. */
export type PoledReadJSON = MlpNeuronReadJSON | OvNeuronReadJSON | QkNeuronReadJSON;

export interface UnitRef {
  kind: UnitKind;
  layer: number;
  index: number;
  /** The engine's reference: ``L31/n4410``. */
  id: string;
}

const TOKEN_OF: Record<UnitKind, string> = { mlp: "n", ov: "ov", qk: "qk", q: "q", k: "k", head: "Q", expert: "N" };

/** A unit's reference from what a person types or a route names: its name (``L31/n4410``,
 *  ``L28/Q12``), the views' ID (``L31n4410``, ``L28Q12``), anything between (``l31 n4410``), or a
 *  neuron without its L or its n (``31n4410``, ``L31 4410``). The kind token's case is exact, as the
 *  name's is (``n`` a neuron, ``N`` an expert); the ones before it (``mlp``, ``MLP``) are read, too.
 *  Null when it names no unit. */
export function parseUnit(text: string): UnitRef | null {
  const own = text.trim(), m = /^[Ll]\s*(\d{1,3})\s*\/?\s*(n|ov|qk|q|k|Q|V|N|mlp|MLP)\s*(\d{1,6})$/.exec(own) ?? /^(\d{1,3})(n)(\d{1,6})$/.exec(own) ?? /^[Ll](\d{1,3})( )(\d{1,6})$/.exec(own);
  if (!m) return null;
  const layer = Number(m[1]), index = Number(m[3]), kind = UNIT_TOKENS[m[2]] ?? "mlp";
  return { kind, layer, index, id: `L${layer}/${kind === "head" ? m[2] : TOKEN_OF[kind]}${index}` };
}

/** The ID as the views write it, the catalog's: ``L31n4410``, ``L28Q12``. A reference that does not
 *  parse comes back as is. */
export function unitTitle(id: string): string {
  return parseUnit(id)?.id.replace("/", "") ?? id;
}

/** Whether a neuron was fitted to the model's attention afterwards, and isn't one of its own. (A gate in a layer's attention
 *  makes neurons of what that layer carries, a map between its queries and keys of what a word looks for and is found by.) */
export function isFitted(ref: Pick<UnitRef, "kind" | "layer">, shape: ModelArchitectureJSON | null | undefined): boolean {
  const own = ref.kind === "ov" ? shape?.attention_neurons : ref.kind === "q" ? shape?.query_neurons : ref.kind === "k" ? shape?.key_neurons : null;
  return own !== null && !own?.[ref.layer];
}

/** Whether what a name stands for was trained or fitted beside the model, and so is gold wherever it is shown: a feature of
 *  a sparse autoencoder, or a synthetic neuron. */
export function isMade(name: string, shape: ModelArchitectureJSON | null | undefined): boolean {
  if (name.startsWith("sae/")) return true;
  const unit = parseUnit(name);
  return unit !== null && isFitted(unit, shape);
}

/** Whether a recipe turns something that was made for the model, and nothing of the model's own. */
export function madeIn(recipe: string, shape: ModelArchitectureJSON | null | undefined): boolean {
  const names = recipe.replace(/@when:\S+/g, "").match(/sae\/\d+|L\d+\/?(?:n|ov|qk|q|k|Q|V|N)\d+|[a-z][\w.-]*\/[\w.-]+/g) ?? [];
  return names.length > 0 && names.every((name) => isMade(name, shape));
}

/** What a model of this shape has none of, in a sentence; null where it has the unit, or where its shape doesn't tell.
 *  `fits`: this runtime has neurons that were fitted to the layers without any. */
export function absentUnit(ref: UnitRef, shape: ModelArchitectureJSON | null | undefined, fits = false): string | null {
  if (!shape) return null;
  const count = (n: number) => n.toLocaleString("en-US"), no = `There is no ${unitTitle(ref.id)} in this model.`;
  if (ref.layer >= shape.layers) return `${no} It has ${shape.layers} layers, 0 to ${shape.layers - 1}.`;
  const each = (n: number | null | undefined, noun: string) => (n != null && ref.index >= n ? `${no} A layer has ${count(n)} ${noun}, 0 to ${count(n - 1)}.` : null);
  if (ref.kind === "mlp") return each(shape.neurons_per_layer, "neurons");
  if (ref.kind === "head") return each(shape.heads_per_layer, "attention heads");
  // (How many were fitted to a layer the runtime knows: it says so when one is read.)
  if (fits && isFitted(ref, shape)) return null;
  const matched = ref.kind === "q" ? shape.query_neurons : ref.kind === "k" ? shape.key_neurons : undefined;
  if (matched?.[ref.layer]) return each(matched[ref.layer], ref.kind === "q" ? "query neurons" : "key neurons");
  if (ref.kind === "qk" && shape.query_neurons?.[ref.layer]) return `${no} What a word looks for in layer ${ref.layer} and what it finds are neurons each by itself, like L${ref.layer}q0 and L${ref.layer}k0.`;
  if (ref.kind === "q" || ref.kind === "k") return `This model has no ${ref.kind === "q" ? "query" : "key"} neurons. Its attention is read head by head, like L${ref.layer}Q0.`;
  if (ref.kind === "ov" || ref.kind === "qk") {
    if (!shape.attention_neurons) return `This model has no ${ref.kind.toUpperCase()} neurons. Its attention is read head by head, like L${ref.layer}Q0.`;
    const own = shape.attention_neurons[ref.layer] ?? 0;
    if (ref.kind === "ov" && ref.index >= own) return own ? `${no} Layer ${ref.layer} has ${count(own)} OV neurons, 0 to ${count(own - 1)}.` : `${no} Layer ${ref.layer} has no OV neurons.`;
  }
  return null;
}

// ---------------------------------------------------------------- reads

/** A half's lens as its group's meta names it: ``R:out`` → ``R · out``; ``logit`` and
 *  ``embedding`` as they are. */
export function lensText(half: Pick<UnitHalfJSON, "lens" | "family">): string {
  if (!half.lens) return half.family;
  const [family, site] = half.lens.split(":");
  return site ? `${family} · ${site}` : family;
}

/** A place's two halves in the depth rule's order: the one its depth calls for first (the larger
 *  weight; R on a tie), the other, faded, second. An absent primary yields to a present other. */
export function orderedHalves(place: Pick<UnitPlaceJSON, "r" | "s">): { primary: UnitHalfJSON; other: UnitHalfJSON } {
  let primary = place.s.weight > place.r.weight ? place.s : place.r;
  let other = primary === place.r ? place.s : place.r;
  if (primary.absent && !other.absent) [primary, other] = [other, primary];
  return { primary, other };
}

export interface ReadToken {
  /** The token as the tokenizer writes it (a leading space is a word start). */
  token: string;
  /** Variants merged into it (release, released, Release…). */
  count: number;
  /** Another group names it too. */
  agree: boolean;
  value: number;
}

/** A read's tokens with their variants merged (first spelling kept, counted), in rank order. */
export function mergedTokens(tokens: readonly UnitTokenJSON[]): { token: string; count: number; value: number; key: string }[] {
  const out: { token: string; count: number; value: number; key: string }[] = [];
  const at = new Map<string, number>();
  for (const t of tokens) {
    const key = stem(t.token);
    const i = at.get(key);
    if (i === undefined) {
      at.set(key, out.length);
      out.push({ token: t.token, count: 1, value: t.value, key });
    } else {
      out[i] = { ...out[i], count: out[i].count + 1 };
    }
  }
  return out;
}

/** Groups of tokens with ``agree`` set on a token whose variant key another group also names. */
export function withAgreement(groups: readonly (readonly UnitTokenJSON[])[]): ReadToken[][] {
  const merged = groups.map(mergedTokens);
  const seen = new Map<string, number>();
  for (const group of merged) for (const key of new Set(group.map(t => t.key))) seen.set(key, (seen.get(key) ?? 0) + 1);
  return merged.map(group => group.map(({ token, count, value, key }) => ({ token, count, value, agree: (seen.get(key) ?? 0) > 1 })));
}

/** Whether a neuron is told by the words it was seen with (one that was fitted afterwards, or a QK neuron), not from the
 *  model's weights. */
export function isFittedRead(read: UnitReadJSON | FittedReadJSON): read is FittedReadJSON {
  return "fitted" in read;
}

/** Whether a read has two poles (an MLP, OV or QK neuron). */
export function isPoledRead(read: UnitReadJSON): read is PoledReadJSON {
  return read.kind === "mlp" || read.kind === "ov" || read.kind === "qk";
}

/** A poled unit's pole (``+`` or ``−``) from a read. */
export function poleOf(read: MlpNeuronReadJSON, pole: "+" | "-"): MlpNeuronPoleJSON | null;
export function poleOf(read: OvNeuronReadJSON, pole: "+" | "-"): OvNeuronPoleJSON | null;
export function poleOf(read: QkNeuronReadJSON, pole: "+" | "-"): QkNeuronPoleJSON | null;
export function poleOf(read: PoledReadJSON, pole: "+" | "-"): MlpNeuronPoleJSON | OvNeuronPoleJSON | QkNeuronPoleJSON | null;
export function poleOf(read: PoledReadJSON, pole: "+" | "-"): MlpNeuronPoleJSON | OvNeuronPoleJSON | QkNeuronPoleJSON | null {
  return (read.poles as (MlpNeuronPoleJSON | OvNeuronPoleJSON | QkNeuronPoleJSON)[]).find(p => p.pole === pole) ?? null;
}

/** A read's label: a poled unit's for ``pole``, a head's or an expert's. */
export function readLabel(read: UnitReadJSON, pole: "+" | "-"): UnitLabelJSON | null {
  return isPoledRead(read) ? poleOf(read, pole)?.label ?? null : read.label;
}

/** What a read's view shows as its primary place: a poled unit's write (a QK neuron's key), a
 *  head's copies. Null for an expert, which has no lens read. */
export function primaryPlace(read: UnitReadJSON, pole: "+" | "-"): UnitPlaceJSON | null {
  switch (read.kind) {
    case "mlp": return poleOf(read, pole)?.writes ?? null;
    case "ov": return poleOf(read, pole)?.writes ?? null;
    case "qk": return poleOf(read, pole)?.key ?? null;
    case "head": return read.copies;
    case "expert": return null;
  }
}

/** The label line a unit view shows: what it fires on (or attends to, or a QK neuron's key), else what it writes. */
export function labelText(label: UnitLabelJSON | null | undefined): string | null {
  if (!label) return null;
  const text = label.fires ?? label.attends ?? label.key ?? label.query ?? label.writes ?? null;
  return typeof text === "string" && text.trim() ? text.trim() : null;
}

export interface UnitFacts {
  /** A pole's typical high firing, or a head's typical write norm: the reading scale every one of
   *  its readings divides by (its ``act_top`` under the soft floor, so a pole that never fired on
   *  the neutral text still shows the floor its readings use). */
  typical: number | null;
  /** Where ``typical`` comes from: the Neuron Lens catalog, or the neutral statements. */
  scale: UnitScaleJSON | null;
  /** Share of tokens it fires on (the catalog's rate), 0–1. */
  rate: number | null;
  /** The neuron's write norm. */
  writeNorm: number | null;
  /** A head's copy score through the lens its depth calls for. */
  copy: number | null;
}

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The facts line of a unit view: for a poled unit, the shown pole's. */
export function unitFacts(read: UnitReadJSON, pole: "+" | "-" = "+"): UnitFacts {
  if (isPoledRead(read)) {
    const p = poleOf(read, pole);
    return {
      typical: num(p?.firing.scale?.value),
      scale: p?.firing.scale ?? null,
      rate: num(p?.firing.rate),
      writeNorm: read.kind === "qk" ? null : num(read.scalars.w_norm),
      copy: null,
    };
  }
  if (read.kind === "expert") {
    return { typical: num(read.firing.scale?.value), scale: read.firing.scale ?? null, rate: num(read.firing.rate), writeNorm: null, copy: null };
  }
  const { primary } = orderedHalves(read.copies);
  return {
    typical: num(read.firing.scale?.value),
    scale: read.firing.scale ?? null,
    rate: num(read.firing.rate),
    writeNorm: null,
    copy: num(read.copy_score[primary.family]),
  };
}

/** Where a unit reading's scale comes from, in a view's words: over the Neuron Lens catalog's
 *  typical firing in text, or over the typical firing on the neutral statements (a reading there
 *  is relative to the neutral text, often several times the catalog's). */
export function scaleText(source: "catalog" | "neutral" | null | undefined): string | null {
  if (source === "catalog") return "typical firing in text (Neuron Lens)";
  if (source === "neutral") return "typical firing on the neutral text";
  return null;
}

// ---------------------------------------------------------------- activity

/** A firing over a pole's typical high firing counts from a quarter of it (the catalog's rule:
 *  ``|act| > act_top / 4``), so a trace in ``activation_over_scale`` fires at 0.25. */
export const FIRES_AT = 0.25;

/** How many of a trace's tokens the unit fires on (either pole). */
export function firesOn(trace: readonly (number | null)[], at = FIRES_AT): number {
  let n = 0;
  for (const v of trace) if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) >= at) n += 1;
  return n;
}

/** The token a trace peaks on (largest magnitude), or -1 for an empty or silent trace. */
export function peakIndex(trace: readonly (number | null)[]): number {
  let best = -1;
  let top = 0;
  trace.forEach((v, i) => {
    if (typeof v === "number" && Number.isFinite(v) && Math.abs(v) > top) {
      top = Math.abs(v);
      best = i;
    }
  });
  return best;
}

/** The side of a neuron that fired here: the sign of its trace's peak (``+`` for a silent trace).
 *  The unit view opens on it and the room's summary reads it, so the two show one pole. */
export function peakPole(trace: readonly (number | null)[]): "+" | "-" {
  const at = peakIndex(trace);
  return at >= 0 && (trace[at] ?? 0) < 0 ? "-" : "+";
}

/** A float16 little-endian base64 array (``float16-le-base64``) as numbers. */
export function decodeFloat16(text: string): Float32Array {
  const bytes = Uint8Array.from(atob(text), c => c.charCodeAt(0));
  const out = new Float32Array(bytes.length >> 1);
  for (let i = 0; i < out.length; i++) {
    const h = bytes[2 * i] | (bytes[2 * i + 1] << 8);
    const sign = h & 0x8000 ? -1 : 1;
    const exp = (h >> 10) & 0x1f;
    const frac = h & 0x3ff;
    out[i] = exp === 0
      ? sign * frac * 2 ** -24
      : exp === 0x1f
        ? (frac ? NaN : sign * Infinity)
        : sign * (1 + frac / 1024) * 2 ** (exp - 15);
  }
  return out;
}

/** The atlas's ten shades (alpha), faintest first: a unit's shade is its decile. */
export const SHADES = [0.1, 0.16, 0.24, 0.32, 0.42, 0.52, 0.62, 0.74, 0.86, 1] as const;

/** Where the shades of a whole population change: half of it stays in the faintest and the brightest is one in five
 *  hundred, so that what stands out is what is strong. */
const STRONG = [0.5, 0.68, 0.8, 0.88, 0.93, 0.96, 0.98, 0.992, 0.998];

/** The nine cut points of ``values``' magnitudes (from a strided sample of at most ``sample`` values, so a model's
 *  whole population costs one sort of the sample). */
export function strongCuts(values: ArrayLike<number>, sample = 20000): number[] {
  const n = values.length;
  if (n === 0) return new Array(9).fill(Infinity);
  const step = Math.max(1, Math.floor(n / sample));
  const picked: number[] = [];
  for (let i = 0; i < n; i += step) {
    const v = Math.abs(values[i]);
    if (Number.isFinite(v)) picked.push(v);
  }
  picked.sort((a, b) => a - b);
  if (picked.length === 0) return new Array(9).fill(Infinity);
  return STRONG.map((share) => picked[Math.min(picked.length - 1, Math.floor(share * picked.length))]);
}

/** A magnitude's shade (0–9) against ``strongCuts``. */
export function shadeOf(value: number, cuts: readonly number[]): number {
  const a = Math.abs(value);
  if (!Number.isFinite(a)) return 9;
  let k = 0;
  while (k < 9 && a >= cuts[k]) k += 1;
  return k;
}

export interface AtlasBar {
  id: string;
  index: number;
  value: number;
  /** 0–9 by rank among every bar shown. */
  shade: number;
}

/** The strongest units of each layer (``perLayer`` at most), each column sorted by magnitude and
 *  every bar given one of ten shades by its rank among all the bars shown. */
export function strongestColumns(
  peaks: readonly Pick<ActivityPeak, "unit" | "layer" | "index" | "peak">[],
  layers: number,
  perLayer = 40,
): AtlasBar[][] {
  const cols: { id: string; index: number; value: number }[][] = Array.from({ length: layers }, () => []);
  for (const p of peaks) {
    if (p.layer < 0 || p.layer >= layers) continue;
    cols[p.layer].push({ id: p.unit, index: p.index, value: p.peak });
  }
  for (const col of cols) {
    col.sort((a, b) => Math.abs(b.value) - Math.abs(a.value));
    col.splice(perLayer);
  }
  const all = cols.flatMap((col, L) => col.map((bar, i) => ({ L, i, a: Math.abs(bar.value) })));
  all.sort((a, b) => a.a - b.a);
  const shade = cols.map(col => col.map(() => 0));
  all.forEach(({ L, i }, r) => { shade[L][i] = Math.min(9, Math.floor((r / all.length) * 10)); });
  return cols.map((col, L) => col.map((bar, i) => ({ ...bar, shade: shade[L][i] })));
}

/** One column's units, every one of them, laid out ``g`` a row in the bars' share of the column
 *  (``fw`` × ``fh`` px), each cell as square as the column allows. */
export function fieldGeometry(fw: number, fh: number, count: number): { g: number; cw: number; ch: number; rows: number } {
  if (fw <= 0 || fh <= 0 || count <= 0) return { g: 1, cw: 0, ch: 0, rows: 0 };
  const side = Math.sqrt((fw * fh) / count);
  const g = Math.max(1, Math.floor(fw / side));
  const rows = Math.ceil(count / g);
  return { g, cw: fw / g, ch: fh / rows, rows };
}

/** All's field in a plot ``width`` × ``height`` px over ``count`` columns: each column's cells fill
 *  its middle ``share`` (wider when the columns are narrow, all of it where there is only one), 8 px in from the top and the bottom.
 *  The atlas paints, pins and hit-tests through this one layout. */
export interface FieldLayout { colW: number; share: number; top: number; fh: number }

export function fieldLayout(width: number, height: number, count: number, narrow: boolean): FieldLayout {
  return { colW: count > 0 ? width / count : 0, share: count === 1 ? Math.max(0.5, 1 - 16 / width) : narrow ? 0.86 : 0.8, top: 8, fh: height - 16 };
}

/** Where neuron ``index`` of a ``total``-neuron layer sits in the field, in px from the plot's corner. */
export function fieldCell(layout: FieldLayout, layer: number, index: number, total: number): { x: number; y: number; w: number; h: number } {
  const { g, cw, ch } = fieldGeometry(layout.colW * layout.share, layout.fh, total);
  const cx = index % g;
  return { x: (layer + (1 - layout.share) / 2) * layout.colW + cx * cw, y: layout.top + Math.floor(index / g) * ch, w: cw, h: ch };
}

/** The neuron under a point of the field (px from the plot's corner), given each layer's neuron
 *  count; null between the cells' block and the column's edge, or past its last cell. */
export function fieldCellAt(layout: FieldLayout, x: number, y: number, totals: readonly number[]): { layer: number; index: number } | null {
  if (layout.colW <= 0 || x < 0) return null;
  const layer = Math.floor(x / layout.colW);
  const total = totals[layer] ?? 0;
  if (total <= 0) return null;
  const { g, cw, ch } = fieldGeometry(layout.colW * layout.share, layout.fh, total);
  if (cw <= 0 || ch <= 0) return null;
  const cx = Math.floor((x - (layer + (1 - layout.share) / 2) * layout.colW) / cw);
  const cy = Math.floor((y - layout.top) / ch);
  if (cx < 0 || cx >= g || cy < 0) return null;
  const index = cy * g + cx;
  return index < total ? { layer, index } : null;
}

/** A unit's engine reference from its kind, layer and index: ``L31/n4410``; a head on a Gated
 *  DeltaNet layer (``deltanet``) is a V head, ``L21/V19``. */
export function unitRef(kind: UnitKind, layer: number, index: number, deltanet = false): string {
  return `L${layer}/${kind === "head" && deltanet ? "V" : TOKEN_OF[kind]}${index}`;
}

/** A unit's value as the views write it, with a true minus. */
export function signedValue(v: number): string {
  const t = formatValue(Math.abs(v));
  return v < 0 ? `−${t}` : t;
}

/** Where the atlas's one keyboard stop sits: a column's own button (``row`` -1, its layer) or one
 *  of its bars (``row`` its rank). Up and down move along a column, from its button to its bars;
 *  left and right go to the next column at the same rank (or its last bar, or its button when it
 *  has none); Home and End to the first and the last column. Null for a key the atlas leaves. */
export function atlasStep(lengths: readonly number[], at: { layer: number; row: number }, key: string): { layer: number; row: number } | null {
  const n = lengths.length;
  if (n === 0) return null;
  const L = Math.max(0, Math.min(n - 1, at.layer));
  const rowIn = (layer: number, row: number) => Math.max(-1, Math.min(row, lengths[layer] - 1));
  switch (key) {
    case "ArrowUp": return { layer: L, row: rowIn(L, at.row - 1) };
    case "ArrowDown": return { layer: L, row: rowIn(L, at.row + 1) };
    case "ArrowLeft": return { layer: Math.max(0, L - 1), row: rowIn(Math.max(0, L - 1), at.row) };
    case "ArrowRight": return { layer: Math.min(n - 1, L + 1), row: rowIn(Math.min(n - 1, L + 1), at.row) };
    case "Home": return { layer: 0, row: rowIn(0, at.row) };
    case "End": return { layer: n - 1, row: rowIn(n - 1, at.row) };
    default: return null;
  }
}

// ---------------------------------------------------------------- the search

export type UnitQuery =
  | { mode: "active" }
  | { mode: "id"; ref: UnitRef | null; text: string }
  | { mode: "word"; word: string };

/** What the room's search names: nothing (the most active units), a unit's ID, or a word (the units
 *  that write it). The word goes bare: both runtimes look for it at the start of a word first
 *  (``·stars``) and refuse one that brings its own space. */
export function parseQuery(raw: string): UnitQuery {
  const text = raw.trim();
  if (!text) return { mode: "active" };
  const ref = parseUnit(text);
  if (ref) return { mode: "id", ref, text };
  if (/^[Ll]\s*\d+\s*\/?\s*[A-Za-z]{0,3}\s*\d*$/.test(text)) return { mode: "id", ref: null, text };
  return { mode: "word", word: text.replace(/^·\s*/, "") };
}
