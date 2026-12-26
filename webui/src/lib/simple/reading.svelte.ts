// What a reading shows about one word, taken from what the runtime measured: the words that could have stood there, what
// each layer would have said, which units pushed for it, and where its attention went. The last word's reading stays up
// until the next one's has come, so stepping along a line never shows an empty page.
import { cachedTokenAnatomy, cachedTokenReadout } from "../runtime/tokenReadoutCache";
import { runtimeClient } from "../runtime/client";
import { unitReadsAvailable } from "../runtime/contracts";
import { apiInstruments } from "../runtime/services";
import { userFacingError } from "../runtime/userFacingError";
import { UnitLabels } from "../../drawers/token/labels.svelte";
import { decodeFloat16 } from "../units";
import { layerDepth } from "../charts/depth";
import type { AnatomyLayer, AnatomyPattern, AnatomyUnit, TokenAnatomy, TokenScore } from "../types";

export type Kind = "mlp" | "ov" | "head";
export type Unit = Omit<AnatomyUnit, "kind"> & { kind: Kind };
export type Layer = AnatomyLayer & { mixer?: "attention" | "deltanet"; gated_mixer?: boolean; ov?: Unit[] };
export type Anatomy = Omit<TokenAnatomy, "layers" | "units"> & { layers: Layer[]; units: Unit[] };

export interface Option { id: number | null; text: string; p: number; chosen: boolean }
/** What each layer's own best guess was, and how likely the word that was written is there. */
export interface Rung { layer: number; depth: number; /** The final word's share here. */ p: number; top: { text: string; p: number }[]; /** What the layer has taken in, by the S-lens. */ read: { text: string; z: number }[]; /** How far this layer is the R-lens's to read, from 0 to 1. */ trust: number }

export class WordData {
  anatomy: Anatomy | null = $state.raw(null);
  rungs: Rung[] = $state.raw([]);
  /** The layers couldn't be read at all, and why. */
  error: string | null = $state(null);
  loading = $state(false);
  /** Which word `anatomy` is of: `node:raw index`. */
  of: string | null = $state(null);
  labels = new UnitLabels();
  /** How strongly each unit fired on the word, by layer: neurons then attention neurons. */
  fired: { of: string; layers: { neurons: Float32Array; ov: Float32Array | null }[] } | null = $state.raw(null);
  readonly units = unitReadsAvailable(runtimeClient);
  #serial = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #last = 0;

  /** Read a word, unless that is what is up. A quick run of steps reads only where it stops. */
  want(node: string, rawIndex: number, raw: boolean, tokenId: number | null): void {
    const key = `${node}:${rawIndex}`;
    if (this.of === key && !this.error) { this.#cancel(); this.loading = false; return; }
    this.#cancel();
    const serial = ++this.#serial, now = performance.now(), quick = now - this.#last < 260;
    this.#last = now;
    this.loading = true;
    this.#timer = setTimeout(() => { this.#timer = null; void this.#read(serial, key, node, rawIndex, raw, tokenId); }, quick ? 140 : 0);
  }

  async #read(serial: number, key: string, node: string, rawIndex: number, raw: boolean, tokenId: number | null): Promise<void> {
    this.error = null;
    try {
      if (this.units) {
        const anatomy = ((await cachedTokenAnatomy(node, rawIndex, { k: 8, units: 16, patterns: 8, steered: true, raw })).measurements.anatomy ?? null) as Anatomy | null;
        if (serial !== this.#serial) return;
        if (!anatomy) throw new Error("no reading");
        this.anatomy = anatomy;
        this.rungs = rungs(anatomy, tokenId ?? anatomy.token.token_id);
        this.labels.want([...anatomy.units, ...anatomy.layers.flatMap((layer) => layer.ov ?? [])]);
      } else {
        const rows = (await cachedTokenReadout("lens", node, rawIndex, { topK: 8, steered: true, raw, layers: "all" })).measurements.instruments.lens?.readout?.layers ?? [];
        if (serial !== this.#serial) return;
        const deepest = Math.max(1, ...rows.map(({ layer }) => layer));
        this.rungs = rows.map(({ layer, tokens }) => ({ layer, depth: layerDepth(layer, deepest) ?? 0, trust: 1, read: [], p: Math.exp(tokens.find(({ id }) => id === tokenId)?.logprob ?? -Infinity), top: tokens.map(({ token, logprob }) => ({ text: token, p: Math.exp(logprob) })) }));
      }
      this.of = key;
    } catch (error) {
      if (serial !== this.#serial) return;
      this.error = userFacingError(error, "This word can't be read right now.");
    }
    if (serial === this.#serial) this.loading = false;
  }

  /** How strongly every unit fired on this word: what the river is lit by. */
  async light(node: string, rawIndex: number): Promise<void> {
    const key = `${node}:${rawIndex}`;
    if (this.fired?.of === key || !apiInstruments.unitActivity) return;
    try {
      const { population } = await apiInstruments.unitActivity(node, { top: 1, rawIndex });
      if (!population || this.of !== key) return;
      this.fired = { of: key, layers: population.layers.map((layer) => ({ neurons: decodeFloat16(layer.neurons), ov: "ov" in layer && typeof layer.ov === "string" ? decodeFloat16(layer.ov) : null })) };
    } catch { /* (The river is only not lit.) */ }
  }

  #cancel(): void { if (this.#timer !== null) clearTimeout(this.#timer); this.#timer = null; }
  stop(): void { this.#serial += 1; this.#cancel(); }
}

function rungs(anatomy: Anatomy, tokenId: number): Rung[] {
  return anatomy.layers.map(({ layer, depth, reads_as: { r, s } }) => {
    const top = r.absent === null ? r.tokens.map(({ token, value }) => ({ text: token, p: value })) : [];
    return { layer, depth, top, p: r.absent === null ? r.tokens.find(({ token_id }) => token_id === tokenId)?.value ?? 0 : 0, read: s.absent === null ? s.tokens.map(({ token, value }) => ({ text: token, z: value })) : [], trust: r.absent === null ? r.weight : 0 };
  });
}

/** The words that could have stood there, likeliest first, with what is left over. `whole`: they are the model's own odds, before sampling settings cut anything off. */
export function options(token: TokenScore, anatomy: Anatomy | null, most = 7): { list: Option[]; rest: number; whole: boolean } {
  const odds = token.odds ?? null, kept = token.topAlts ?? null;
  const same = (id: number | null | undefined, text: string) => (token.tokenId != null && id != null ? id === token.tokenId : text === token.text);
  let list: Option[] = [], whole = true;
  if (odds?.length) list = odds.map(({ id, text, logprob }) => ({ id: id ?? null, text, p: Math.exp(logprob), chosen: same(id, text) }));
  else {
    const last = anatomy?.layers.at(-1)?.reads_as.r;
    if (last && last.absent === null && last.tokens.length > 1) list = last.tokens.map(({ token_id, token: text, value }) => ({ id: token_id, text, p: value, chosen: same(token_id, text) }));
    else { whole = false; list = (kept ?? []).map(({ id, text, logprob }) => ({ id: id ?? null, text, p: Math.exp(logprob), chosen: same(id, text) })); }
  }
  if (!list.some(({ chosen }) => chosen)) list.push({ id: token.tokenId ?? null, text: token.text, p: token.logprob != null ? Math.exp(token.logprob) : 0, chosen: true });
  list.sort((a, b) => b.p - a.p);
  const chosen = list.findIndex((option) => option.chosen), shown = list.slice(0, most);
  if (chosen >= most) shown[most - 1] = list[chosen];
  return { list: shown, whole, rest: whole ? Math.max(0, 1 - shown.reduce((sum, { p }) => sum + p, 0)) : 0 };
}

/** Layers next to each other whose best guess is the same word are one stretch. */
export interface Stretch { from: number; to: number; text: string; p: number; final: boolean; sure: boolean }
export function stretches(rows: readonly Rung[], word: string): { early: number; read: string[]; list: Stretch[]; settled: number | null } {
  // The R-lens says nothing about the first layers (its share of the reading is none): what the model has taken in is told in its place.
  let early = 0;
  while (early < rows.length && rows[early].trust < 0.5) early += 1;
  const seen = new Map<string, number>();
  for (const { read } of rows.slice(0, early)) for (const { text, z } of read.slice(0, 3)) if (z > 3) { const key = text.trim().toLowerCase(); if (key.length > 1) seen.set(key, (seen.get(key) ?? 0) + z); }
  const list: Stretch[] = [];
  for (const { layer, top } of rows.slice(early)) {
    const best = top[0];
    if (!best) continue;
    const last = list.at(-1), sure = best.p >= 0.15;
    // (Guesses nobody would bet on are one stretch, whatever they were.)
    if (last && last.to === layer - 1 && (last.text === best.text || (!last.sure && !sure))) { last.to = layer; last.p = Math.max(last.p, best.p); if (!last.sure && !last.text.includes(best.text)) last.text = last.text.split("\u0000").length < 3 ? `${last.text}\u0000${best.text}` : last.text; }
    else list.push({ from: layer, to: layer, text: best.text, p: best.p, final: best.text === word, sure });
  }
  let settled: number | null = null;
  for (let i = rows.length - 1; i >= early && rows[i].top[0]?.text === word; i -= 1) settled = rows[i].layer;
  return { early, read: [...seen].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([text]) => text), list, settled };
}

export interface Push { unit: string; kind: Kind; layer: number; index: number; by: number; pole: "+" | "-" | null }
/** The units that pushed hardest for the word or against it. */
export function pushes(anatomy: Anatomy, most: number, kinds: readonly Kind[] = ["mlp", "ov", "head"]): Push[] {
  const units = new Map(anatomy.units.map((unit) => [unit.unit, unit]));
  for (const layer of anatomy.layers) for (const unit of layer.ov ?? []) if (!units.has(unit.unit)) units.set(unit.unit, unit);
  // (A gated layer's channels are its neurons; its heads are the same writes added up, so one or the other is told.)
  const gated = [...units.values()].some(({ kind }) => kind === "ov");
  return [...units.values()].filter(({ kind }) => kinds.includes(kind) && !(gated && kind === "head")).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).slice(0, most).map(({ unit, kind, layer, index, contribution, activation }) => {
    const row = anatomy.layers.find((one) => one.layer === layer), own = (kind === "mlp" ? row?.neurons : kind === "ov" ? row?.ov : row?.heads)?.find((one) => one.unit === unit);
    const value = activation ?? own?.activation ?? null;
    return { unit, kind, layer, index, by: contribution, pole: kind === "head" ? null : (value ?? contribution) >= 0 ? "+" : "-" };
  });
}

export interface Look { row: number; text: string; weight: number }
/** Where a head looked from the word, strongest first. The first word of all takes what a head has no use for: it is told apart. */
export function looks(pattern: AnatomyPattern, context: readonly string[], most: number): { sink: number; list: Look[] } {
  const rows = pattern.weights.map((weight, row) => ({ row, weight, text: context[row] ?? "" }));
  return { sink: rows[0]?.weight ?? 0, list: rows.slice(1).filter(({ weight }) => weight >= 0.02).sort((a, b) => b.weight - a.weight).slice(0, most) };
}

/** A share in as many places as it deserves. */
export function percent(p: number): string {
  if (p >= 0.9995) return "100%";
  if (p >= 0.0995) return `${Math.round(p * 100)}%`;
  if (p >= 0.001) return `${(p * 100).toFixed(1)}%`;
  return p > 0 ? "<0.1%" : "0%";
}
