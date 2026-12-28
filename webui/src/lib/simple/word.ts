// What a reading of one word comes to: the words that could have stood there, what each layer would have said, which units
// pushed for it, where a head looked. Only sums over what was read (`WordData` asks for it), so a recorded word can be told
// the same way where there is no model.
import type { AnatomyLayer, AnatomyPattern, AnatomyUnit, TokenAnatomy, TokenScore } from "../types";

export type Kind = "mlp" | "ov" | "head";
export type Unit = Omit<AnatomyUnit, "kind"> & { kind: Kind; /** It was made for the model, and isn't one of its own. */ fitted?: boolean };
export type Layer = AnatomyLayer & { mixer?: "attention" | "deltanet"; gated_mixer?: boolean; ov?: Unit[] };
export type Anatomy = Omit<TokenAnatomy, "layers" | "units"> & { layers: Layer[]; units: Unit[] };

export interface Option { id: number | null; text: string; p: number; chosen: boolean }
/** What each layer's own best guess was, and how likely the word that was written is there. */
export interface Rung { layer: number; depth: number; /** The final word's share here. */ p: number; top: { text: string; p: number; id?: number }[]; /** What the layer has taken in, by the S-lens. */ read: { text: string; z: number }[]; /** How far this layer is the R-lens's to read, from 0 to 1. */ trust: number }

export function rungs(anatomy: Anatomy, tokenId: number): Rung[] {
  return anatomy.layers.map(({ layer, depth, reads_as: { r, s } }) => {
    const top = r.absent === null ? r.tokens.map(({ token, value, token_id }) => ({ text: token, p: value, id: token_id })) : [];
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
  // (The same word with and without a space before it is one word to a reader: the likelier stands for both, and the one that was written before any.)
  const seen = new Set([list.find(({ chosen }) => chosen)!.text.trim()]);
  list = list.filter(({ text, chosen }) => { const word = text.trim(); if (chosen || !word) return true; if (seen.has(word)) return false; seen.add(word); return true; });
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

export interface Push { unit: string; kind: Kind; layer: number; index: number; by: number; pole: "+" | "-" | null; fitted: boolean }
/** The units that pushed hardest for the word or against it. */
export function pushes(anatomy: Anatomy, most: number, kinds: readonly Kind[] = ["mlp", "ov", "head"]): Push[] {
  const units = new Map(anatomy.units.map((unit) => [unit.unit, unit]));
  for (const layer of anatomy.layers) for (const unit of layer.ov ?? []) if (!units.has(unit.unit)) units.set(unit.unit, unit);
  // (Where a layer's attention has neurons, its heads are the same writes added up: one or the other is told.)
  const apart = new Set(anatomy.layers.filter(({ ov }) => ov?.length).map(({ layer }) => layer));
  return [...units.values()].filter(({ kind, layer }) => kinds.includes(kind) && !(kind === "head" && apart.has(layer))).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).slice(0, most).map(({ unit, kind, layer, index, contribution, activation, fitted }) => {
    const row = anatomy.layers.find((one) => one.layer === layer), own = (kind === "mlp" ? row?.neurons : kind === "ov" ? row?.ov : row?.heads)?.find((one) => one.unit === unit);
    const value = activation ?? own?.activation ?? null;
    return { unit, kind, layer, index, by: contribution, fitted: fitted === true, pole: kind === "head" ? null : (value ?? contribution) >= 0 ? "+" : "-" };
  });
}

export interface Look { row: number; text: string; weight: number; /** A synthetic neuron was at work there. */ gold?: boolean }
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
