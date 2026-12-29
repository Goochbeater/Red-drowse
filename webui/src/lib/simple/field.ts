// Every neuron of a model as a field: a column for each layer, from the first to the last, and in it a cell for each neuron
// in the order of their numbers. Or one layer by itself, its cells so large that each can be pressed. Attention's neurons
// have fields of their own: what is carried to a word stands over what it looks for, and that over what it is found by.
import { decodeFloat16, isFitted } from "../units";
import type { WholePeaks } from "../attention";
import type { ModelArchitectureJSON } from "../types";
import type { UnitKind } from "../unitTerms";

/** Which neurons a field shows: those of the MLPs, or those of the attention. */
export type Side = "mlp" | "attention";
export interface Box { left: number; top: number; right: number; bottom: number }
/** A layer's neurons of one kind, and where their cells lie: `cols` in a line, each `cw` by `ch` px. */
export interface Block { kind: UnitKind; layer: number; n: number; gold: boolean; x: number; y: number; w: number; h: number; cols: number; cw: number; ch: number }
export interface Kinds { kind: UnitKind; n: number; gold: boolean }

/** The kinds of neurons a layer has on one side, from top to bottom. */
export function kindsOf(shape: ModelArchitectureJSON, side: Side, layer: number): Kinds[] {
  if (side === "mlp") return [{ kind: "mlp", n: shape.neurons_per_layer ?? 0, gold: false }];
  const all = shape.attention_channels?.[layer] ?? { ov: shape.attention_neurons?.[layer], q: shape.query_neurons?.[layer], k: shape.key_neurons?.[layer] };
  return (["ov", "q", "qk", "k"] as const).flatMap((kind) => (all[kind] ? [{ kind, n: all[kind]!, gold: isFitted({ kind, layer }, shape) }] : []));
}
export const hasAttention = (shape: ModelArchitectureJSON | null | undefined): boolean => shape != null && Array.from({ length: shape.layers }, (_, layer) => layer).some((layer) => kindsOf(shape, "attention", layer).length > 0);

function block(kinds: Kinds, layer: number, { left, top, right, bottom }: Box, square = false): Block {
  const w = right - left, h = bottom - top, side = Math.sqrt((w * h) / Math.max(1, kinds.n));
  let cols = Math.max(1, Math.min(kinds.n, Math.round(w / side))), rows = Math.ceil(kinds.n / cols);
  // (Where a cell is to be pressed it is as wide as it is high, and what is left over stays free below.)
  if (square) while (cols < kinds.n && (w / cols) * rows > h) { cols += 1; rows = Math.ceil(kinds.n / cols); }
  const cw = w / cols, ch = square ? cw : h / rows;
  return { ...kinds, layer, x: left, y: top, w, h: square ? rows * ch : h, cols, cw, ch };
}

/** Every layer, side by side. Between two bands lie `between` px, where the lower one's caption stands. */
export function wholeField(shape: ModelArchitectureJSON, side: Side, box: Box, between = 40): Block[] {
  const step = (box.right - box.left) / shape.layers, gap = Math.min(9, step * 0.2), out: Block[] = [], tall = box.bottom - box.top;
  // (The kinds keep their heights from layer to layer, so that each lies in a band of its own across the model.)
  const most = (of: (own: Kinds[]) => number) => Math.max(0, ...Array.from({ length: shape.layers }, (_, layer) => of(kindsOf(shape, side, layer))));
  const count = (own: Kinds[], ...kinds: UnitKind[]) => own.filter(({ kind }) => kinds.includes(kind)).reduce((sum, { n }) => sum + n, 0);
  const carried = side === "mlp" ? 0 : most((own) => count(own, "ov")), matched = side === "mlp" ? 0 : most((own) => count(own, "q", "k", "qk"));
  const room = tall - (carried && matched ? between : 0), upper = carried + matched ? (room * carried) / (carried + matched) : 0;
  for (let layer = 0; layer < shape.layers; layer += 1) {
    const own = kindsOf(shape, side, layer), left = box.left + layer * step + gap / 2, right = left + step - gap;
    if (side === "mlp") { if (own[0].n) out.push(block(own[0], layer, { left, right, top: box.top, bottom: box.bottom })); continue; }
    const ov = own.find(({ kind }) => kind === "ov"), rest = own.filter(({ kind }) => kind !== "ov");
    if (ov) out.push(block(ov, layer, { left, right, top: box.top, bottom: box.top + upper }));
    const from = box.top + upper + (carried && matched ? between : 0), high = box.bottom - from - (rest.length > 1 ? between : 0), all = rest.reduce((sum, { n }) => sum + n, 0);
    let at = from;
    for (const one of rest) { const h = (high * one.n) / Math.max(1, all); out.push(block(one, layer, { left, right, top: at, bottom: at + h })); at += h + between; }
  }
  return out;
}

/** One layer by itself. */
export function layerField(shape: ModelArchitectureJSON, side: Side, layer: number, box: Box, between = 44): Block[] {
  const own = kindsOf(shape, side, layer), all = own.reduce((sum, { n }) => sum + n, 0), room = box.bottom - box.top - between * Math.max(0, own.length - 1), out: Block[] = [];
  if (!all) return out;
  // (All of them have cells of one size.)
  const cell = Math.sqrt(((box.right - box.left) * room) / all);
  let cols = Math.max(1, Math.floor((box.right - box.left) / cell));
  while (own.reduce((sum, { n }) => sum + Math.ceil(n / cols), 0) * ((box.right - box.left) / cols) > room) cols += 1;
  const cw = (box.right - box.left) / cols;
  let at = box.top;
  for (const one of own) { const h = Math.ceil(one.n / cols) * cw; out.push({ ...one, layer, x: box.left, y: at, w: box.right - box.left, h, cols, cw, ch: cw }); at += h + between; }
  return out;
}

/** The middle of a neuron's cell. */
export const cellOf = ({ x, y, cols, cw, ch }: Block, index: number): { x: number; y: number } => ({ x: x + ((index % cols) + 0.5) * cw, y: y + (Math.floor(index / cols) + 0.5) * ch });
export const blockOf = (blocks: readonly Block[], layer: number, kind: UnitKind): Block | null => blocks.find((one) => one.layer === layer && one.kind === kind) ?? null;

/** The neuron whose cell is at a place, or the nearest one up to `room` px away. */
export function cellAt(blocks: readonly Block[], x: number, y: number, room = 12): { block: Block; index: number } | null {
  let best: { block: Block; index: number } | null = null, near = room;
  for (const block of blocks) {
    const dx = Math.max(block.x - x, 0, x - block.x - block.w), dy = Math.max(block.y - y, 0, y - block.y - block.h), far = Math.hypot(dx, dy);
    if (far > near || (best && far === near)) continue;
    const col = Math.max(0, Math.min(block.cols - 1, Math.floor((x - block.x) / block.cw))), row = Math.max(0, Math.min(Math.ceil(block.n / block.cols) - 1, Math.floor((y - block.y) / block.ch)));
    best = { block, index: Math.min(block.n - 1, row * block.cols + col) };
    near = far;
  }
  return best;
}

/** The next cell in a direction, or null at the edge. */
export function beside({ cols, n }: Block, index: number, by: "left" | "right" | "up" | "down"): number | null {
  const to = by === "left" ? index - 1 : by === "right" ? index + 1 : by === "up" ? index - cols : index + cols;
  return to < 0 || to >= n ? null : to;
}

export type Peaks = Map<string, Float32Array>;
export const peakKey = (layer: number, kind: UnitKind): string => `${layer}${kind}`;
export function readPeaks(whole: WholePeaks | undefined, into: Peaks = new Map()): Peaks {
  for (const { layer, kind, values } of whole?.layers ?? []) if (!into.has(peakKey(layer, kind))) into.set(peakKey(layer, kind), decodeFloat16(values));
  return into;
}
/** What a kind's values are held against: three quarters of them count as quiet, and all but a few in ten thousand are under the loudest. (What is told of one kind is not measured as what is told of another.) */
export interface Bounds { quiet: number; loudest: number }
export function boundsOf(peaks: Peaks): Map<UnitKind, Bounds> {
  const out = new Map<UnitKind, Bounds>(), kinds = new Map<UnitKind, Float32Array[]>();
  for (const [key, values] of peaks) { const kind = key.replace(/^\d+/, "") as UnitKind; kinds.set(kind, [...(kinds.get(kind) ?? []), values]); }
  for (const [kind, lists] of kinds) {
    const all = lists.reduce((sum, { length }) => sum + length, 0), step = Math.max(1, Math.floor(all / 60_000)), some: number[] = [];
    for (const values of lists) for (let i = 0; i < values.length; i += step) some.push(Math.abs(values[i]));
    some.sort((a, b) => a - b);
    const at = (share: number) => some[Math.min(some.length - 1, Math.floor(some.length * share))] ?? 0, quiet = at(0.75);
    out.set(kind, { quiet, loudest: Math.max(quiet + 1e-6, at(0.9995)) });
  }
  return out;
}
/** How bright a neuron is that fired so strongly, from 0 to 1. */
export const brightness = (value: number, { quiet, loudest }: Bounds = { quiet: 0, loudest: 1 }): number => Math.min(1, Math.max(0, (Math.abs(value) - quiet) / (loudest - quiet))) ** 0.7;

export const unitAt = (layer: number, kind: UnitKind, index: number): string => `L${layer}/${kind === "mlp" ? "n" : kind}${index}`;
export interface Loud { unit: string; kind: UnitKind; layer: number; index: number; value: number; /** Beside the loudest of its kind. */ share: number }
/** The neurons of some blocks that fired hardest, no more than `each` of one block. */
export function loud(peaks: Peaks, blocks: readonly Pick<Block, "layer" | "kind" | "n">[], bounds: ReadonlyMap<UnitKind, Bounds>, most: number, each = Infinity): Loud[] {
  const out: Loud[] = [];
  for (const { layer, kind, n } of blocks) {
    const values = peaks.get(peakKey(layer, kind));
    if (!values) continue;
    const top: number[] = [], keep = Math.min(each, most);
    for (let i = 0; i < Math.min(n, values.length); i += 1) {
      const v = Math.abs(values[i]);
      if (!v || (top.length === keep && v <= Math.abs(values[top[top.length - 1]]))) continue;
      let at = top.length;
      while (at > 0 && Math.abs(values[top[at - 1]]) < v) at -= 1;
      top.splice(at, 0, i);
      if (top.length > keep) top.pop();
    }
    for (const index of top) out.push({ unit: unitAt(layer, kind, index), kind, layer, index, value: values[index], share: Math.abs(values[index]) / (bounds.get(kind)?.loudest ?? 1) });
  }
  return out.sort((a, b) => b.share - a.share).slice(0, most);
}

/** What the map doesn't put up by itself: a neuron for sex, insults or harm keeps its light there and is told by its name to whoever presses it. */
const COARSE = /\b(?:sex\w*|porn\w*|erotic\w*|genital\w*|nud(?:e|ity)|incest\w*|rap(?:e|ed|ist)\b|masturbat\w*|fetish\w*|obscen\w*|profan\w*|vulgar\w*|swear words?|curse words?|slurs?|racist|suicid\w*|self-harm)/iu;
export const unasked = (name: string): boolean => COARSE.test(name);
