// The model as a stream, and the neuron at a place of it: how far along is its layer, how far across is itself.
import { across, clamp, type RiverBox } from "../river/courses";
import { FIRES_AT, isFittedRead, mergedTokens, orderedHalves, poleOf } from "../units";
import type { FittedReadJSON } from "../attention";
import type { UnitKind } from "../unitTerms";
import { ALIKE, known } from "./looks";
import type { UnitLabels } from "../../drawers/token/labels.svelte";
import type { UnitPlaceJSON, UnitReadJSON } from "../types";

/** The river's mark for each kind of unit (lib/river/engine.ts). */
export const MARK: Record<UnitKind, 0 | 1 | 2 | 3 | 4 | 5> = { mlp: 0, ov: 1, qk: 2, head: 3, q: 4, k: 5, expert: 0 };
const GOLDEN = 0.6180339887;
/** Where a neuron lies across the stream, from -1 to 1. */
export const lies = (index: number): number => 2 * ((index * GOLDEN) % 1) - 1;

/** The stream in a part of the page, `half` as high as it is to either side of its middle. */
export const bed = (box: RiverBox, half: number, trim = 0): Float32Array => across(box, half, trim);
/** A value of a course (x, y, half height) at a place along it. */
export function along(at: Float32Array, s: number, n: number): number {
  const many = at.length / 4, f = clamp(s, 0, 1) * (many - 1), i = Math.min(many - 2, Math.floor(f));
  return at[4 * i + n] + (at[4 * i + 4 + n] - at[4 * i + n]) * (f - i);
}

/** Where a neuron stands on the page, with its stream laid along `at`. */
export function stands(at: Float32Array, layers: number, layer: number, index: number): { x: number; y: number } {
  const s = (layer + 0.5) / layers;
  return { x: along(at, s, 0), y: along(at, s, 1) + lies(index) * along(at, s, 2) * 0.9 };
}

/** Whether a place is on the stream, or `room` px from it. */
export function within(at: Float32Array, x: number, y: number, room: number): boolean {
  const s = at_(at, x);
  return Math.abs(y - along(at, s, 1)) < along(at, s, 2) * 1.5 + room;
}
/** How far along the stream a place across the page is. */
function at_(at: Float32Array, x: number): number {
  let low = 0, high = 1;
  for (let k = 0; k < 18; k += 1) { const mid = (low + high) / 2; if (along(at, mid, 0) < x) low = mid; else high = mid; }
  return low;
}

/** The neurons near a place of the stream, nearest first. */
export function near(at: Float32Array, layers: number, each: number, x: number, y: number, most = 40): { layer: number; list: number[] } {
  const layer = clamp(Math.floor(at_(at, x) * layers), 0, layers - 1), s = (layer + 0.5) / layers, share = clamp((y - along(at, s, 1)) / Math.max(1, along(at, s, 2) * 0.9), -1, 1);
  // (They lie evenly, so about twice as many as are wanted are in this much room.)
  const room = Math.max(0.01, (2 * most) / each), found: { i: number; far: number }[] = [];
  for (let i = 0; i < each; i += 1) { const far = Math.abs(lies(i) - share); if (far < room) found.push({ i, far }); }
  return { layer, list: found.sort((a, b) => a.far - b.far).slice(0, most).map(({ i }) => i) };
}

/** Of some neurons, the one whose label is the surest; the nearest, where none has one. */
export function telling(labels: UnitLabels, layer: number, list: readonly number[]): number {
  let best = list[0], sure = 0;
  for (const index of list) {
    const row = labels.rawRow(`L${layer}/n${index}`, "mlp", "+"), conf = row?.weak ? 0 : Number(row?.fires_conf ?? 0);
    if (conf > sure + 0.02) { best = index; sure = conf; }
  }
  return best;
}

export interface Told { title: string; words: string[]; absent: string | null; /** Its words have little in common. */ loose?: boolean }
const wordsOf = (place: UnitPlaceJSON, most: number): { words: string[]; absent: string | null } => {
  const { primary } = orderedHalves(place);
  return { words: primary.absent ? [] : mergedTokens(primary.tokens).map(({ token }) => token.trim() || token).filter((text, i, all) => all.indexOf(text) === i).slice(0, most), absent: primary.absent };
};
/** What a unit is about, from its weights, in plain words: for a neuron, on one of its sides. One that was fitted is told
 *  by the words it was seen with. */
export function about(read: UnitReadJSON | FittedReadJSON, pole: "+" | "-", most = 8): Told[] {
  const told = (title: string, place: UnitPlaceJSON): Told => ({ title, ...wordsOf(place, most) });
  if (isFittedRead(read)) {
    const side = read.poles.find((own) => own.pole === pole);
    if (!side) return [];
    const met = (title: string, list: "fires" | "ends"): Told => ({ title, words: known(side[list].map(({ token }) => token), most), absent: null, loose: side[`${list}_alike`] < ALIKE });
    return read.kind === "q" || read.kind === "qk" ? [met("Looks for", "ends"), met("Looks from", "fires")] : read.kind === "k" ? [met("Marks", "fires"), met("Read by", "ends")]
      : [met("Carries", "ends"), met("Carries it to", "fires"), ...(side.writes ? [told("Words it writes", side.writes)] : [])];
  }
  switch (read.kind) {
    case "mlp": { const side = poleOf(read, pole); return side ? [told("Words it fires on", side.fires_on), told("Words it writes", side.writes)] : []; }
    case "ov": { const side = poleOf(read, pole); return side ? [told("Carries", side.value), told("Opens on", read.gate), told("Words it writes", side.writes)] : []; }
    case "qk": { const side = poleOf(read, pole); return side ? [told("Looks for", side.key), told("Looks from", side.query)] : []; }
    case "head": return [told("Copies", read.copies), told("Holds back", read.suppresses), told("Looks from", read.inputs.query), told("Looks for", read.inputs.key)];
    case "expert": return [];
  }
}

/** What `about` will tell of one of a kind, by name: known before its weights are read, so that room is kept for it. */
export function headings(kind: UnitKind, fitted: boolean): string[] {
  if (kind === "q" || kind === "qk") return ["Looks for", "Looks from"];
  if (kind === "k") return ["Marks", "Read by"];
  if (kind === "ov") return ["Carries", fitted ? "Carries it to" : "Opens on", "Words it writes"];
  return kind === "mlp" ? ["Words it fires on", "Words it writes"] : kind === "head" ? ["Copies", "Holds back", "Looks from", "Looks for"] : [];
}

export interface Fired { /** The token of the reply where it was strongest. */ at: number; value: number; from: number; to: number }
/** Where in a reply a unit fired hardest on one of its sides (either, for a head), a few places apart from each other. */
export function firings(trace: readonly (number | null)[], side: 1 | -1 | 0, most = 3): Fired[] {
  const value = (i: number) => { const v = trace[i] ?? 0; return side === 0 ? Math.abs(v) : v * side; };
  const out: Fired[] = [];
  for (const at of trace.map((_, i) => i).sort((a, b) => value(b) - value(a))) {
    if (out.length === most || value(at) < FIRES_AT) break;
    if (out.every((one) => Math.abs(one.at - at) > 7)) out.push({ at, value: value(at), from: Math.max(0, at - 5), to: Math.min(trace.length, at + 5) });
  }
  return out;
}

/** A label begins as a sentence does, unless what it begins with is a sign or a name of its own. */
export const capital = (text: string): string => (/^[a-z][a-z' -]/.test(text) ? text[0].toUpperCase() + text.slice(1) : text);
