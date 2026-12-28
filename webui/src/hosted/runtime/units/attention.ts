// Which earlier words a word looked at, and through which neurons (`instruments.tokenAttention`).
//
// A head's write at the word's position is a sum over the words before it, `z = sum_s p_s v_s`, so its push on the
// word's logit (through the R lens, or straight at the last layer where a model has none) splits exactly over them:
// `p_s (b . v_s)`. Those pushes, added over every head, say which earlier words mattered; the strongest of them one by
// one say why, each by the query's channels that looked, the key's that were found and the output's that carried the value on:
//
// - A softmax head has no channels of its own, so they are fitted ones (`attentionBasis.ts`). Its score of a word is
//   `scale (R_t q) . (R_s k)`, and with `q = nu + sum_i Q_i a_i` and `k = mu + sum_j K_j b_j` it splits into where the
//   two words stand (nu . mu), what either says to anyone (Q_i . mu, nu . K_j) and what they are to each other
//   (Q_i . K_j). Scores are told against the mean over the words the head could look at, since a softmax takes no notice
//   of what they share. What a neuron did is told by doing the softmax again without it.
// - A gate after the head makes the output's channels neurons (Qwen3.5), read as they are.
// - A linear layer (Gated DeltaNet) has a memory in place of a softmax: `S_s = e^{g_s} S_{s-1} + k_s u_s'` with
//   `u_s = beta_s (v_s - e^{g_s} S_{s-1}' k_s)`, read as `o = S_t' q`. Unrolled from the word back,
//   `alpha_s = beta_s (w . k_s)`, `w <- e^{g_s} (w - alpha_s k_s)` from `w = q`, it too is `o = sum_s alpha_s v_s`; key
//   channel c only ever meets query channel c, and those are neurons as they are (QK).
// - Behind a bilinear map (Sprout) a query meets a key as `q' B k`, and every channel of either is a neuron of the
//   model's own: `q_i (B k)_i` is what query neuron i saw in the key, `(B' q)_j k_j` what key neuron j had to show.
import {
  anatomyTapLayout,
  f32Tensor,
  i32Tensor,
  type BlockSitesReplayResult,
  type BlockSitesSiteRead,
  type BrowserBlockSitesBackend,
} from "../modelBackend";
import { lensCotangents, type AnatomyForward } from "./anatomy";
import { basisOf, carrying, channelFacts, dot, filterOf, firing, matchFacts, patternOf, turned, type AttentionLayer, type AttentionSide, type MatchLayer } from "./attentionBasis";
import { isLocalAttentionLayer, layerSpec, maxHeadCount, rotaryOf, scoreScale, type BlockSpec, type LayerSpec } from "./blockSpec";
import { round6, type UnitsReadContext } from "./lensReads";
import { topIndices } from "./linalg";
import { driveReplay, type NodeReplayForward } from "./nodeReplay";
import type { ReplayProgram } from "./replayProgram";
import { UnitRequestError } from "./unitReader";

export interface TokenAttentionOptions {
  /** Earlier words told of. */
  readonly words: number;
  /** Looks at each of them, the strongest first. */
  readonly looks: number;
}

export function checkAttentionOptions({ words, looks }: TokenAttentionOptions): void {
  if (!(Number.isSafeInteger(words) && words >= 1 && words <= 64)) throw new UnitRequestError("RequestError", "words must be in [1, 64]");
  if (!(Number.isSafeInteger(looks) && looks >= 1 && looks <= 16)) throw new UnitRequestError("RequestError", "looks must be in [1, 16]");
}

/** The fitted layers of the loaded model (none without the pack). */
export interface AttentionFits {
  readonly source: string | null;
  layers(): readonly number[];
  layer(layer: number): Promise<AttentionLayer | null>;
  /** The layers whose queries and keys have neurons of the model's own, and what those were seen with. */
  matches(): readonly number[];
  match(layer: number): Promise<MatchLayer | null>;
}

/** What the words of a reply were compared by and passed on, a layer at a time: the next word of it is read without them. */
export interface HeldKeys {
  of: {
    readonly key: string;
    readonly program: ReplayProgram | null;
    readonly rows: number;
    readonly layers: Map<number, LayerKeys>;
  } | null;
}

export interface LayerKeys {
  readonly k: Float32Array;
  readonly v: Float32Array;
  readonly beta: Float32Array | null;
  readonly decay: Float32Array | null;
}

/** Neurons told of each side of a look. */
const TOLD = 3;

/** How far a weight worked out again here may be from the one the model gave. */
const AGREE = 0.02;

/** What is held of one reply. Past it only the layers that pushed most are read. */
export const heldBytes = (scarce: boolean): number => (scarce ? 48 : 192) * 1024 * 1024;

/** A neuron of a look, at the pole it fired with. */
export interface Part {
  readonly unit: string;
  readonly kind: "q" | "k" | "ov" | "qk";
  readonly layer: number;
  readonly index: number;
  readonly pole: "+" | "-";
  /** One of the model's own, or one fitted to it. */
  readonly fitted: boolean;
  /** How hard it fired: in spreads over ordinary text (fitted), or its own value. */
  readonly value: number;
  /** Its part of the score, against the other words (q, k, qk), or of what was brought (ov). */
  readonly share: number;
  /** The weight the word would have had without it. */
  readonly without: number | null;
  /** Token ids of where it fires hardest and of the words at the other end, and how far to believe them. */
  readonly facts: ReturnType<typeof channelFacts> | null;
}

const softmax = (scores: Float64Array, from: number): Float64Array => {
  let max = -Infinity, total = 0;
  for (let s = from; s < scores.length; s += 1) max = Math.max(max, scores[s]);
  const out = new Float64Array(scores.length);
  for (let s = from; s < scores.length; s += 1) total += out[s] = Math.exp(scores[s] - max);
  for (let s = from; s < scores.length; s += 1) out[s] /= total;
  return out;
};
const meanFrom = (values: ArrayLike<number>, from: number): number => {
  let sum = 0;
  for (let s = from; s < values.length; s += 1) sum += values[s];
  return sum / Math.max(1, values.length - from);
};
const strongest = (values: ArrayLike<number>, n: number): number[] => topIndices(values.length, n, (i) => values[i]);
const poleOf = (value: number): "+" | "-" => value >= 0 ? "+" : "-";

/** What a word asked with at a layer: `q` its query neurons, `toward` the query as it meets the keys (the same, or `q`
 *  through each head's map `B`, `[d, d]` row by row). */
export interface Query {
  readonly q: Float32Array;
  readonly toward: Float32Array;
  readonly map: ((head: number) => Promise<Float32Array>) | null;
}

/** The query of `layer`, from the sites `attentionReads` asked for. */
export function queryOf(spec: BlockSpec, backend: BrowserBlockSitesBackend, layer: number, own: (layer: number, name: "q" | "q_map") => Float32Array): Query {
  const { mapped } = layerSpec(spec, layer), q = own(layer, "q");
  return mapped ? { q, toward: own(layer, "q_map"), map: (head) => backend.queryKeyMap(layer, head) } : { q, toward: q, map: null };
}

/** How a linear layer's value head read the words before: `o = sum_s alpha_s v_s`. `q` its key head's query, at `at`.
 *  `each`: a word's `alpha` channel by channel, of the word at `row`. */
export function recall(
  q: Float32Array, at: number, k: Float32Array, stride: number, offset: number, width: number,
  beta: Float32Array, decay: Float32Array, heads: number, head: number, position: number,
  each: { readonly row: number; readonly into: Float64Array } | null = null,
): Float64Array {
  const w = new Float64Array(width), out = new Float64Array(position + 1);
  for (let c = 0; c < width; c += 1) w[c] = q[at + c];
  for (let s = position; s >= 0; s -= 1) {
    const row = s * stride + offset, strength = beta[s * heads + head];
    let sum = 0;
    for (let c = 0; c < width; c += 1) sum += w[c] * k[row + c];
    const alpha = strength * sum, kept = Math.exp(decay[s * heads + head]);
    out[s] = alpha;
    if (each?.row === s) for (let c = 0; c < width; c += 1) each.into[c] = strength * w[c] * k[row + c];
    for (let c = 0; c < width; c += 1) w[c] = kept * (w[c] - alpha * k[row + c]);
  }
  return out;
}

/** Along what a query, as it stands at `position`, is worth its `alpha` at `row` (`recall`): that one's gradient. */
function toRow(k: Float32Array, stride: number, offset: number, width: number, beta: Float32Array, decay: Float32Array, heads: number, head: number, position: number, row: number): Float64Array {
  const g = Float64Array.from({ length: width }, (_, c) => beta[row * heads + head] * k[row * stride + offset + c]);
  for (let s = row + 1; s <= position; s += 1) {
    const at = s * stride + offset, strength = beta[s * heads + head] * dot(g, k, at), kept = Math.exp(decay[s * heads + head]);
    for (let c = 0; c < width; c += 1) g[c] = kept * (g[c] - strength * k[at + c]);
  }
  return g;
}

/** What each of a query's neurons is worth where the query, behind its map, is worth `along`: `q_i (B along)_i`. */
function byNeuron(q: Float32Array, at: number, map: Float32Array, along: ArrayLike<number>): Float64Array {
  const d = along.length;
  return Float64Array.from({ length: d }, (_, i) => { let sum = 0; for (let j = 0; j < d; j += 1) sum += map[i * d + j] * along[j]; return q[at + i] * sum; });
}

/** A softmax look taken apart: the scores of every word it could have looked at, and what each part of them comes to. */
interface Match {
  readonly scores: Float64Array;
  readonly from: number;
  /** The neurons without which it would have looked there least, the first the most so. */
  readonly asked: Part[];
  readonly found: Part[];
  /** Where the words stand, what this one asks of any, what that one tells to any, and what they are to each other. */
  readonly made: { readonly place: number; readonly asked: number; readonly found: number; readonly match: number };
}

/** `q[qa ...]` the word's query at `position` and `k` every key, before they are turned. */
export function matchOf(
  spec: BlockSpec, fit: AttentionLayer, head: number, q: Float32Array, k: Float32Array, position: number, source: number,
): Match {
  const { layer, headDim: d, keyHeads: G } = fit, group = Math.floor(head / (fit.heads / G)), rotary = rotaryOf(spec, layer), scale = scoreScale(spec, layer);
  const from = isLocalAttentionLayer(spec, layer) && spec.slidingWindow !== null ? Math.max(0, position - spec.slidingWindow + 1) : 0;
  const n = position + 1, qa = head * d, query = q.subarray(qa, qa + d), cap = spec.attnLogitSoftcap;
  const nu = fit.q.mu.subarray(head * d, (head + 1) * d), mu = fit.k.mu.subarray(group * d, (group + 1) * d);
  // Every key as the word sees it: turned to its own place and back by the word's, so that the query needn't be.
  const seen = new Float64Array(n * d), blank = new Float64Array(n * d);
  for (let s = from; s < n; s += 1) {
    seen.set(turned(k, (s * G + group) * d, d, s - position, rotary), s * d);
    blank.set(turned(mu, 0, d, s - position, rotary), s * d);
  }
  const raw = new Float64Array(n), place = new Float64Array(n), asks = new Float64Array(n), tells = new Float64Array(n);
  for (let s = from; s < n; s += 1) {
    raw[s] = scale * dot(query, seen, s * d);
    place[s] = scale * dot(nu, blank, s * d);
    asks[s] = scale * dot(query, blank, s * d) - place[s];
    tells[s] = scale * dot(nu, seen, s * d) - place[s];
  }
  const scores = cap === null ? raw : raw.map((score) => Math.tanh(score / cap) * cap);
  const over = (values: Float64Array): number => values[source] - meanFrom(values, from);
  const total = over(raw), bound = Math.max(1e-6, Math.abs(total)), share = (value: number) => value / bound;
  const again = (less: (s: number) => number): number => {
    const left = new Float64Array(n);
    for (let s = from; s < n; s += 1) { const score = raw[s] - less(s); left[s] = cap === null ? score : Math.tanh(score / cap) * cap; }
    return softmax(left, from)[source];
  };

  const Q = firing(fit.q, head, query), K = firing(fit.k, group, k, (source * G + group) * d);
  const qBasis = basisOf(fit.q, head), kBasis = basisOf(fit.k, group);
  // What each query channel gave this word over the others, and each key channel of it gave.
  const mean = new Float64Array(d);
  for (let s = from; s < n; s += 1) for (let i = 0; i < d; i += 1) mean[i] += seen[s * d + i] / (n - from);
  const byQuery = qBasis.carrying(mean.map((value, i) => seen[source * d + i] - value)).map((value, i) => value * scale * Q[i]);
  const byKey = kBasis.carrying(turned(query, 0, d, position - source, rotary)).map((value, j) => value * scale * K[j]);
  // A key's channel is taken out of this word alone, so what it did goes by its share. A query's is taken out of the look at
  // every word, so among those with a share in this one it is the change that ranks them.
  const without = (i: number): number => { const way = qBasis.pattern(i); return again((s) => Q[i] * scale * dot(way, seen, s * d)); };
  const asked = strongest(byQuery, 4 * TOLD).map((i) => ({ i, left: without(i) })).sort((x, y) => x.left - y.left).slice(0, TOLD);
  const part = (side: AttentionSide, kind: "q" | "k", index: number, value: number, by: number, without: number): Part => ({
    unit: `L${layer}/${kind}${index}`, kind, layer, index, pole: poleOf(value), fitted: true, value, share: share(by), without, facts: channelFacts(side, index, poleOf(value)),
  });
  return {
    scores, from,
    asked: asked.map(({ i, left }) => part(fit.q, "q", head * d + i, Q[i], byQuery[i], left)),
    found: strongest(byKey, TOLD).map((j) => part(fit.k, "k", group * d + j, K[j], byKey[j], again((s) => s === source ? byKey[j] : 0))),
    made: { place: share(over(place)), asked: share(over(asks)), found: share(over(tells)), match: share(total - over(place) - over(asks) - over(tells)) },
  };
}

/** The sites of a layer's attention that a word's reading needs: what it asked with, and what its gate was worked out from. */
export function attentionReads(spec: BlockSpec, layers: number, position: number): BlockSitesSiteRead[] {
  const at = (layer: number, name: BlockSitesSiteRead["name"]): BlockSitesSiteRead => ({ layer, name, start: position, stop: position + 1 });
  return Array.from({ length: layers }, (_, layer) => layer).flatMap((layer) => {
    const { deltanet, mixerGated, mapped } = layerSpec(spec, layer);
    return [at(layer, "q"), ...(mapped ? [at(layer, "q_map")] : []), ...(deltanet ? [at(layer, "o")] : mixerGated ? [at(layer, "gate")] : [])];
  });
}

/** What a gated layer multiplies each of its heads' channels by on its way out (`z` what it handed on); null without a gate. */
export function gainOf(ls: LayerSpec, z: Float32Array, own: (name: "o" | "gate") => Float32Array): Float32Array | null {
  if (!ls.mixerGated) return null;
  return ls.deltanet ? own("o").map((o, c) => Math.abs(o) > 1e-12 ? z[c] / o : 0) : own("gate").map((gate) => 1 / (1 + Math.exp(-gate)));
}

/** What a recipe took out of a head's output on its way, by `layer:head`: what the words before brought it (`came`), what was
 *  handed on instead (`went`), and `take`, which leaves in what the head's channels are worth (told before its gate `by`) only what did arrive. */
export async function withheld(
  spec: BlockSpec, fits: AttentionFits, recipe: string | null, keys: ReadonlyMap<number, LayerKeys>, weights: ReadonlyMap<string, Float64Array>, gain: ReadonlyMap<number, Float32Array>, z: (layer: number) => Float32Array, rows: number,
): Promise<Map<string, { layer: number; head: number; came: Float64Array; went: Float32Array; by: Float32Array | null; take: (along: Float32Array) => void }>> {
  const out = new Map<string, { layer: number; head: number; came: Float64Array; went: Float32Array; by: Float32Array | null; take: (along: Float32Array) => void }>();
  for (const { layer, kind, index, amount } of takenOut(recipe)) {
    if (!keys.has(layer)) continue;
    const ls = layerSpec(spec, layer), hd = ls.headDim, KV = ls.deltanet ? ls.nHeads : ls.nKvHeads, head = kind === "head" ? index : Math.floor(index / hd), from = head * hd, name = `${layer}:${head}`;
    const p = weights.get(name)!, { v } = keys.get(layer)!, by = gain.get(layer)?.subarray(from, from + hd) ?? null, fit = by ? null : await fits.layer(layer), went = z(layer).slice(from, from + hd), came = new Float64Array(hd);
    for (let row = 0; row < rows; row += 1) for (let c = 0, y = (row * KV + Math.floor(head / (ls.nHeads / KV))) * hd; c < hd; c += 1) came[c] += p[row] * v[y + c] * (by ? by[c] : 1);
    let less: (along: Float32Array) => void;
    // (A term can wait for its moment. Where nothing is missing, nothing was taken.)
    if (kind === "head" || by) {
      const near = 1e-3 * came.reduce((most, x) => Math.max(most, Math.abs(x)), 0), own = kind === "head" ? Array.from(came, (_, c) => c) : [index - from];
      if (own.every((c) => Math.abs(went[c] - came[c]) <= near)) continue;
      less = (along) => { for (const c of own) along[c] *= 1 - amount; };
    } else if (fit?.o) {
      const { o } = fit, reads = filterOf(o, index), mean = dot(reads, o.mu, from), had = dot(reads, came) - mean, has = dot(reads, went) - mean;
      if (2 * Math.abs(has - had) < amount * Math.abs(had)) continue;
      const adds = patternOf(o, index);
      less = (along) => { const worth = dot(along, adds); for (let c = 0; c < hd; c += 1) along[c] -= amount * worth * reads[c]; };
    } else continue;
    const before = out.get(name)?.take;
    out.set(name, { layer, head, came, went, by, take: before ? (along) => { before(along); less(along); } : less });
  }
  return out;
}

/** How much every head of `keys`' layers looked at each word up to `position`, by `layer:head`: a softmax head's weights as the
 *  engine gave them (`patterns`), a linear one's memory unrolled. `own`: what the layer had at `position`. */
export async function headWeights(
  spec: BlockSpec, backend: BrowserBlockSitesBackend, patterns: BlockSitesReplayResult["patterns"], keys: ReadonlyMap<number, LayerKeys>, own: (layer: number, name: "q" | "q_map") => Float32Array, position: number,
): Promise<Map<string, Float64Array>> {
  const weights = new Map<string, Float64Array>(), n = position + 1;
  const heads = [...keys.keys()].filter((layer) => !layerSpec(spec, layer).deltanet).sort((a, b) => a - b).flatMap((layer) => Array.from({ length: layerSpec(spec, layer).nHeads }, (_, head) => ({ layer, head })));
  if (heads.length) {
    const rows = (await backend.attentionRows(patterns!, heads)).data;
    heads.forEach(({ layer, head }, i) => weights.set(`${layer}:${head}`, Float64Array.from(rows.subarray(i * n, (i + 1) * n))));
  }
  for (const [layer, { k, beta, decay }] of keys) {
    const ls = layerSpec(spec, layer);
    if (!ls.deltanet) continue;
    const q = own(layer, ls.mapped ? "q_map" : "q"), rep = ls.nHeads / ls.nKvHeads;
    for (let head = 0; head < ls.nHeads; head += 1) {
      const of = Math.floor(head / rep) * ls.keyDim;
      weights.set(`${layer}:${head}`, recall(q, of, k, ls.nKvHeads * ls.keyDim, of, ls.keyDim, beta!, decay!, ls.nHeads, head, position));
    }
  }
  return weights;
}

/** By which neurons the word at `position` found the one at `row`: the query's that looked, the key's that were found, a linear
 *  layer's own that are both. `weight` is that row's of `p`, or its part of all of them where they aren't shares. None where nothing is fitted. */
export async function matchedBy(
  spec: BlockSpec, fits: AttentionFits, { k, beta, decay }: LayerKeys, { q, toward, map }: Query, p: Float64Array, { layer, head, position, row }: { layer: number; head: number; position: number; row: number },
): Promise<{ weight: number; asked: Part[]; found: Part[]; made: Match["made"] | null }> {
  const ls = layerSpec(spec, layer);
  if (map !== null) {
    const rep = ls.nHeads / ls.nKvHeads, group = Math.floor(head / rep), hd = ls.keyDim, of = group * hd, stride = ls.nKvHeads * hd, at = ls.deltanet ? of : head * hd, B = await map(head), much = p[row] || 1;
    const met = await fits.match(layer);
    const own = (kind: "q" | "k", index: number, value: number, by: number, without: number): Part => ({ unit: `L${layer}/${kind}${index}`, kind, layer, index, pole: poleOf(value), fitted: false, value, share: by, without, facts: met && matchFacts(met, kind, index, poleOf(value)) });
    /** The query without its neuron `i`, as it meets the keys. */
    const lacking = (i: number): Float32Array => { const less = toward.slice(); for (let j = 0; j < hd; j += 1) less[at + j] -= q[at + i] * B[i * hd + j]; return less; };
    if (ls.deltanet) {
      const part = (alpha: Float64Array): number => Math.abs(alpha[row]) / (alpha.reduce((total, x) => total + Math.abs(x), 0) || 1), look = (query: Float32Array): number => part(recall(query, of, k, stride, of, hd, beta!, decay!, ls.nHeads, head, position));
      const byKey = new Float64Array(hd), byQuery = byNeuron(q, at, B, toRow(k, stride, of, hd, beta!, decay!, ls.nHeads, head, position, row));
      recall(toward, of, k, stride, of, hd, beta!, decay!, ls.nHeads, head, position, { row, into: byKey });
      const asked = strongest(byQuery.map((x) => x * Math.sign(much)), TOLD).map((i) => own("q", of + i, q[of + i] * hd, byQuery[i] / much, look(lacking(i))));
      const found = strongest(byKey.map((x) => x * Math.sign(much)), TOLD).map((j) => {
        const cell = row * stride + of + j, held = k[cell];
        k[cell] = 0;
        try { return own("k", of + j, held * Math.sqrt(hd), byKey[j] / much, look(toward)); } finally { k[cell] = held; }
      });
      return { weight: part(p), asked, found, made: null };
    }
    const n = position + 1, scale = scoreScale(spec, layer), mean = new Float64Array(hd), scores = new Float64Array(n);
    for (let s = 0; s < n; s += 1) { const key = s * stride + of; for (let j = 0; j < hd; j += 1) { mean[j] += k[key + j] / n; scores[s] += scale * toward[at + j] * k[key + j]; } }
    if (Math.abs(softmax(scores, 0)[row] - p[row]) >= AGREE) return { weight: p[row], asked: [], found: [], made: null };
    // Each neuron's part of the score over the other words', as with fitted ones (`matchOf`).
    const over = mean.map((x, j) => k[row * stride + of + j] - x), byQuery = byNeuron(q, at, B, over).map((x) => x * scale), byKey = over.map((x, j) => x * scale * toward[at + j]), bound = Math.max(1e-6, Math.abs(byKey.reduce((sum, x) => sum + x, 0)));
    const again = (less: (s: number) => number): number => softmax(scores.map((score, s) => score - less(s)), 0)[row];
    const without = (i: number): number => again((s) => { let sum = 0; for (let j = 0, key = s * stride + of; j < hd; j += 1) sum += B[i * hd + j] * k[key + j]; return scale * q[at + i] * sum; });
    const asked = strongest(byQuery, 4 * TOLD).map((i) => ({ i, left: without(i) })).sort((x, y) => x.left - y.left).slice(0, TOLD);
    return {
      weight: p[row], made: null,
      asked: asked.map(({ i, left }) => own("q", at + i, q[at + i], byQuery[i] / bound, left)),
      found: strongest(byKey, TOLD).map((j) => own("k", of + j, k[row * stride + of + j], byKey[j] / bound, again((s) => s === row ? scale * toward[at + j] * k[row * stride + of + j] : 0))),
    };
  }
  if (ls.deltanet) {
    // Its own neurons: channel c of the key head was written with one side and read with the other.
    const met = await fits.match(layer), rep = ls.nHeads / ls.nKvHeads, group = Math.floor(head / rep), of = group * ls.keyDim, stride = ls.nKvHeads * ls.keyDim;
    const each = new Float64Array(ls.keyDim), asked: Part[] = [], found: Part[] = [];
    recall(q, of, k, stride, of, ls.keyDim, beta!, decay!, ls.nHeads, head, position, { row, into: each });
    const part = (alpha: Float64Array): number => Math.abs(alpha[row]) / (alpha.reduce((total, x) => total + Math.abs(x), 0) || 1);
    for (const c of strongest(each.map((term) => term * Math.sign(p[row])), TOLD)) {
      const index = of + c, less = Float32Array.from(q); less[index] = 0;
      const without = part(recall(less, of, k, stride, of, ls.keyDim, beta!, decay!, ls.nHeads, head, position)), share = each[c] / (p[row] || 1);
      const side = (from: "q" | "k", x: number): Part => ({ unit: `L${layer}/qk${index}`, kind: "qk", layer, index, pole: poleOf(x), fitted: false, value: x, share, without, facts: met && matchFacts(met, from, index, poleOf(x)) });
      // (The engine's queries are of the length one over the root of how many channels there are, its keys of the length one.)
      asked.push(side("q", q[index] * ls.keyDim)); found.push(side("k", k[row * stride + index] * Math.sqrt(ls.keyDim)));
    }
    return { weight: part(p), asked, found, made: null };
  }
  const fit = await fits.layer(layer), match = fit && matchOf(spec, fit, head, q, k, position, row);
  // (What doesn't come to the weight the model gave isn't what the model did.)
  return match && Math.abs(softmax(match.scores, match.from)[row] - p[row]) < AGREE ? { weight: p[row], asked: match.asked, found: match.found, made: match.made } : { weight: p[row], asked: [], found: [], made: null };
}

/** The heads and the output neurons a recipe takes out, and by how much, as the core writes a recipe. */
export function takenOut(recipe: string | null): { layer: number; kind: "head" | "ov"; index: number; amount: number }[] {
  return [...(recipe ?? "").matchAll(/(?:(\d*\.?\d+)\s*)?!L(\d+)\/(ov|Q)(\d+)/gu)].map(([, amount, layer, kind, index]) => ({ layer: Number(layer), kind: kind === "Q" ? "head" : "ov", index: Number(index), amount: amount === undefined ? 1 : Number(amount) }));
}

/** The word's attention, told by the words before it. `whole` is the reply the word is in, as far as it is written, and
 *  `recipe` the steering `program` was made of. */
export async function tokenAttention(
  context: UnitsReadContext,
  model: { readonly spec: BlockSpec; readonly backend: BrowserBlockSitesBackend; readonly fits: AttentionFits; readonly held: HeldKeys; readonly scarce: boolean },
  forward: AnatomyForward,
  program: ReplayProgram | null,
  recipe: string | null,
  whole: () => Promise<{ readonly forward: NodeReplayForward; readonly program: ReplayProgram | null }>,
  options: TokenAttentionOptions,
  replayOptions: { canThink?: boolean; signal?: AbortSignal } = {},
): Promise<Record<string, unknown>> {
  checkAttentionOptions(options);
  const { spec, backend, fits, held } = model, { nLayers: L, hiddenSize: d } = context;
  const position = forward.ids.length - 1, tokenId = forward.rawIds[forward.rawIndex], n = position + 1;
  const layers = Array.from({ length: L }, (_, layer) => layer), soft = layers.filter((layer) => !layerSpec(spec, layer).deltanet), reads = attentionReads(spec, L, position);
  const replay = await driveReplay(backend, { program, anatomyPosition: position, activity: null, patternLayers: soft.length ? soft : null, sites: reads }, forward, replayOptions);
  try {
    const own = (layer: number, name: string): Float32Array => replay.sites![reads.findIndex((read) => read.layer === layer && read.name === name)].data;
    const taps = replay.anatomyTaps!.data, layout = anatomyTapLayout(d, spec);
    const tap = (layer: number, offset: number, width: number) => taps.subarray(layer * layout.stride + offset, layer * layout.stride + offset + width);

    // ---- what each head's output is worth to the word: `b[layer]`, along every channel it hands on
    const finalOut = Float32Array.from(tap(L - 1, layout.seen, d));
    const u = (await backend.unembedCotangent(f32Tensor(finalOut, [1, d]), Int32Array.of(tokenId))).data;
    const { mid } = await lensCotangents(context, backend, u);
    const through = mid.size > 0 ? "lens" : "direct";
    const read = layers.filter((layer) => through === "direct" || mid.has(layer));
    const widest = Math.max(...layers.map((layer) => { const ls = layerSpec(spec, layer); return ls.nHeads * ls.headDim; }));
    const g = new Float32Array(read.length * d), written = new Float32Array(read.length * d);
    read.forEach((layer, i) => { g.set(mid.get(layer) ?? u, i * d); written.set(tap(layer, layout.attnO, d), i * d); });
    const worth = (await backend.ovContributions!(f32Tensor(g, [read.length, d]), f32Tensor(new Float32Array(read.length * widest).fill(1), [read.length, widest]), f32Tensor(written, [read.length, d]), Int32Array.from(read))).data;
    /** `b` along what the head read, before a gate (`gain`: what each channel is multiplied by on its way out). */
    const b = new Map<number, Float32Array>(), gain = new Map<number, Float32Array>(), pushed = new Map<number, number>();
    read.forEach((layer, i) => {
      const ls = layerSpec(spec, layer), width = ls.nHeads * ls.headDim, z = tap(layer, layout.z, width), row = worth.slice(i * widest, i * widest + width);
      let sum = 0;
      for (let h = 0; h < ls.nHeads; h += 1) { let head = 0; for (let c = h * ls.headDim; c < (h + 1) * ls.headDim; c += 1) head += row[c] * z[c]; sum += Math.abs(head); }
      pushed.set(layer, sum);
      const by = gainOf(ls, z, (name) => own(layer, name));
      if (by) { gain.set(layer, by); for (let c = 0; c < width; c += 1) row[c] *= by[c]; }
      b.set(layer, row);
    });

    // ---- the words before: their keys and values, of the layers that pushed most where not all of them can be held
    const keys = await heldKeys(backend, spec, held, whole, position, read.toSorted((x, y) => pushed.get(y)! - pushed.get(x)!), heldBytes(model.scarce), replayOptions);
    const weights = await headWeights(spec, backend, replay.patterns, keys, own, position);

    // ---- what the recipe took out of a head's output on its way: the words before did bring it, but it never arrived. What
    // was put in its place comes from no word, so every one has its part of that.
    const put = new Map<string, number>();
    for (const [name, { layer, head, came, went, by, take }] of await withheld(spec, fits, recipe, keys, weights, gain, (layer) => tap(layer, layout.z, layerSpec(spec, layer).nHeads * layerSpec(spec, layer).headDim), n)) {
      const { headDim: hd } = layerSpec(spec, layer), along = b.get(layer)!.subarray(head * hd, (head + 1) * hd), worth = (x: ArrayLike<number>): number => along.reduce((sum, y, c) => sum + (by ? (by[c] ? y / by[c] : 0) : y) * x[c], 0);
      const arrived = worth(went);
      take(along);
      put.set(name, arrived - worth(came));
    }

    const pushes = new Float64Array(n), looks: { layer: number; head: number; row: number; push: number }[] = [];
    for (const [layer, { v }] of keys) {
      const ls = layerSpec(spec, layer), hd = ls.headDim, KV = ls.deltanet ? ls.nHeads : ls.nKvHeads, along = b.get(layer)!;
      for (let head = 0; head < ls.nHeads; head += 1) {
        const p = weights.get(`${layer}:${head}`)!, group = Math.floor(head / (ls.nHeads / KV));
        for (let row = 0; row < n; row += 1) {
          if (p[row] === 0) continue;
          let sum = put.get(`${layer}:${head}`) ?? 0;
          for (let c = 0, x = head * hd, y = (row * KV + group) * hd; c < hd; c += 1) sum += along[x + c] * v[y + c];
          const push = p[row] * sum;
          pushes[row] += push;
          looks.push({ layer, head, row, push });
        }
      }
    }

    // ---- the words that did most, and the looks that made them. (The first word takes what a head has no use for: it is
    // told apart.)
    const shown = topIndices(n - 1, options.words, (i) => Math.abs(pushes[i + 1])).map((i) => i + 1).filter((row) => pushes[row] !== 0);
    const byRow = new Map<number, typeof looks>(shown.map((row) => [row, []]));
    for (const look of looks) byRow.get(look.row)?.push(look);
    const parts: Part[] = [];
    const keep = (part: Part): Part => { parts.push(part); return part; };
    const words = [];
    for (const row of shown) {
      const sign = Math.sign(pushes[row]), chosen = byRow.get(row)!.filter(({ push }) => push * sign > 0).sort((x, y) => Math.abs(y.push) - Math.abs(x.push));
      const told = [];
      for (const { layer, head, push } of chosen.slice(0, options.looks)) {
        const ls = layerSpec(spec, layer), hd = ls.headDim, { v } = keys.get(layer)!, p = weights.get(`${layer}:${head}`)!, along = b.get(layer)!.subarray(head * hd, (head + 1) * hd);
        const fit = ls.deltanet ? null : await fits.layer(layer), KV = ls.deltanet ? ls.nHeads : ls.nKvHeads, value = v.subarray((row * KV + Math.floor(head / (ls.nHeads / KV))) * hd);
        const { weight, made, ...met } = await matchedBy(spec, fits, keys.get(layer)!, queryOf(spec, backend, layer, own), p, { layer, head, position, row }), asked = met.asked.map(keep), found = met.found.map(keep);
        // What it handed on from there: the output's channels, each as far as it pushed.
        const same = (p[row] * (put.get(`${layer}:${head}`) ?? 0)) / push;
        let brought: Part[] = [], common = same;
        if (ls.mixerGated) {
          const each = Float64Array.from({ length: hd }, (_, c) => (along[c] * p[row] * value[c]) / push);
          brought = strongest(each, TOLD).filter((c) => each[c] > 0.02).map((c) => { const x = p[row] * value[c] * gain.get(layer)![head * hd + c]; return keep({ unit: `L${layer}/ov${head * hd + c}`, kind: "ov", layer, index: head * hd + c, pole: poleOf(x), fitted: false, value: x, share: each[c], without: null, facts: null }); });
        } else if (fit?.o) {
          const O = firing(fit.o, head, value), y = carrying(fit.o, head, along), each = Float64Array.from(O, (x, c) => (p[row] * x * y[c]) / push);
          common = same + (p[row] * dot(along, fit.o.mu, head * hd)) / push;
          brought = strongest(each, TOLD).filter((c) => each[c] > 0.02).map((c) => keep({ unit: `L${layer}/ov${head * hd + c}`, kind: "ov", layer, index: head * hd + c, pole: poleOf(O[c]), fitted: true, value: O[c], share: each[c], without: null, facts: channelFacts(fit.o!, head * hd + c, poleOf(O[c])) }));
        }
        told.push({ layer, head, mixer: ls.mixerKind, weight, push, asked, found, made, brought, common });
      }
      words.push({ row, push: pushes[row], more: chosen.length - told.length, looks: told });
    }

    // ---- in words
    const ids = [...new Set(parts.flatMap(({ facts }) => facts ? [...facts.fires, ...facts.ends] : []))];
    const [texts, spoken, [token], logit] = await Promise.all([
      context.tokenTexts(Array.from(forward.ids)), ids.length ? context.tokenTexts(ids) : Promise.resolve([]), context.tokenTexts([tokenId]),
      backend.vocabTokenLogits(f32Tensor(finalOut, [1, d]), i32Tensor(Int32Array.of(tokenId), [1, 1])),
    ]);
    const say = new Map(ids.map((id, i) => [id, spoken[i]]));
    const told = (part: Part) => ({
      ...part, value: round6(part.value), share: round6(part.share), without: part.without === null ? null : round6(part.without),
      facts: part.facts && { fires: part.facts.fires.map((id) => say.get(id)!), ends: part.facts.ends.map((id) => say.get(id)!), focus: round6(part.facts.focus), aim: round6(part.facts.aim), fires_alike: round6(part.facts.firesAlike), ends_alike: round6(part.facts.endsAlike), steady: round6(part.facts.steady), tails: round6(part.facts.tails), top: round6(part.facts.top), often: round6(part.facts.often) },
    });
    return {
      token: { raw_index: forward.rawIndex, token_id: tokenId, token, position, prompt_length: forward.promptLength, probability: round6(Math.exp(logit.logits.data[0] - logit.logSumExp.data[0])) },
      through, layers: L, heads: maxHeadCount(spec), read: keys.size, fitted: fits.layers().length > 0, source: fits.source,
      total: round6(pushes.reduce((sum, push) => sum + push, 0)), gross: round6(pushes.reduce((sum, push, row) => row === 0 ? 0 : sum + Math.abs(push), 0)), start: round6(pushes[0]),
      words: words.map((word) => ({ ...word, push: round6(word.push), looks: word.looks.map((look) => ({
        ...look, weight: round6(look.weight), push: round6(look.push), asked: look.asked.map(told), found: look.found.map(told), brought: look.brought.map(told), common: round6(look.common),
        made: look.made && Object.fromEntries(Object.entries(look.made).map(([name, share]) => [name, round6(share)])),
      })) })),
      context: texts,
    };
  } finally {
    if (replay.patterns !== null) await backend.release(replay.patterns);
  }
}

/** The keys and values of the words up to `position`, read once for the whole reply. `wanted` has the layers that matter
 *  most first: as many as `room` holds are read, the others left out. */
export async function heldKeys(
  backend: BrowserBlockSitesBackend,
  spec: BlockSpec,
  held: HeldKeys,
  whole: () => Promise<{ readonly forward: NodeReplayForward; readonly program: ReplayProgram | null }>,
  position: number,
  wanted: readonly number[],
  room: number,
  replayOptions: { canThink?: boolean; signal?: AbortSignal },
): Promise<Map<number, LayerKeys>> {
  const { forward, program } = await whole(), rows = forward.ids.length;
  const key = JSON.stringify([Array.from(forward.ids), forward.promptLength, forward.positionSpans ?? null]);
  if (held.of === null || held.of.key !== key || held.of.program !== program || held.of.rows <= position) held.of = { key, program, rows, layers: new Map() };
  const { layers } = held.of;
  const size = (layer: number): number => {
    const ls = layerSpec(spec, layer);
    return 4 * rows * (ls.deltanet ? ls.nKvHeads * ls.keyDim + ls.nHeads * (ls.headDim + 2) : 2 * ls.nKvHeads * ls.headDim);
  };
  const chosen: number[] = [];
  let sum = 0;
  for (const layer of wanted) { sum += size(layer); if (chosen.length > 0 && sum > room) break; chosen.push(layer); }
  const missing = chosen.filter((layer) => !layers.has(layer));
  if (missing.length > 0) {
    for (const layer of layers.keys()) if (!chosen.includes(layer)) layers.delete(layer);
    const reads = missing.flatMap((layer): BlockSitesSiteRead[] => (layerSpec(spec, layer).deltanet ? ["k", "v", "beta", "decay"] as const : ["k", "v"] as const).map((name) => ({ layer, name, start: 0, stop: rows })));
    const replay = await driveReplay(backend, { program, anatomyPosition: null, activity: null, patternLayers: null, sites: reads }, forward, replayOptions);
    const of = (layer: number, name: string): Float32Array | null => { const i = reads.findIndex((read) => read.layer === layer && read.name === name); return i < 0 ? null : replay.sites![i].data; };
    for (const layer of missing) layers.set(layer, { k: of(layer, "k")!, v: of(layer, "v")!, beta: of(layer, "beta"), decay: of(layer, "decay") });
  }
  return new Map(chosen.map((layer) => [layer, layers.get(layer)!]));
}
