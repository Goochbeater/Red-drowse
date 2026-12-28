// What led up to a box of the lens (`instruments.circuit`): the word a layer's state would say at one place, taken apart
// into the neurons, the attention neurons and the words behind it, and those into what they were made of in turn.
//
// A box reads a word's logit as `u . J h`: its unembedding, against what the layer holds as its lens carries that on. What
// raises every word alike makes none of them likelier, so `u` is told against the mean over the vocabulary. What a layer
// holds is the token's embedding and everything the layers up to it added, so how far a word stands above an average one is
// exactly the sum of what each of them gave along `g = J' u`. A neuron gave what it wrote; attention what it brought, word
// by word and channel by channel (attention.ts).
//
// What a neuron fired with is split the same way over what stood there before it. `act(a . x) (b . x)` is taken as half its
// gate's and half its value's, each of which is linear in what it read, and so is an attention neuron's value in what
// stood at the word it read from. The scale of a norm, how far a gate was open, where a head looked and how a router mixed
// the earlier layers are held as they were.
//
// A node's flow is what of the logit goes through it, over every way that was followed. The box is taken apart first, then
// the nodes with the most flow, a step at a time.
import { anatomyTapLayout, f32Tensor, i32Tensor, writeShare, type BrowserBlockSitesBackend, type LensSite, type StateReader } from "../modelBackend";
import { attentionReads, gainOf, headWeights, heldBytes, heldKeys, matchedBy, queryOf, withheld, type AttentionFits, type HeldKeys, type LayerKeys, type Part } from "./attention";
import { carrying, channelFacts, dot, filterOf, firing, type AttentionLayer, type ChannelFacts } from "./attentionBasis";
import { layerSpec, type BlockSpec } from "./blockSpec";
import type { GridForward } from "./lensGrid";
import { holds, requireLensMatrix, residentMatrices, round6, LensNotFittedError, type UnitsReadContext } from "./lensReads";
import { topIndices } from "./linalg";
import { driveReplay, type NodeReplayForward } from "./nodeReplay";
import type { ReplayProgram } from "./replayProgram";
import type { UnitScales } from "./scales";
import { UnitRequestError, unitName } from "./unitReader";

export interface CircuitKnobs {
  readonly position: number;
  /** Null: the last layer, which writes the word itself. */
  readonly layer: number | null;
  readonly site: LensSite;
  /** Null: the likeliest word of the box. */
  readonly tokenId: number | null;
  /** Steps back from the box. */
  readonly steps: number;
  /** Units told of, at most. */
  readonly units: number;
  /** Earlier words whose own neurons are looked at too. */
  readonly words: number;
  /** Whether it is told by which neurons a word was found. */
  readonly matches: boolean;
}

export function checkCircuitKnobs({ position, steps, units, words }: CircuitKnobs): void {
  if (!(Number.isSafeInteger(position) && position >= 0)) throw new UnitRequestError("RequestError", "position must be a non-negative integer");
  if (!(Number.isSafeInteger(steps) && steps >= 1 && steps <= 6)) throw new UnitRequestError("RequestError", "steps must be in [1, 6]");
  if (!(Number.isSafeInteger(units) && units >= 1 && units <= 128)) throw new UnitRequestError("RequestError", "units must be in [1, 128]");
  if (!(Number.isSafeInteger(words) && words >= 0 && words <= 16)) throw new UnitRequestError("RequestError", "words must be in [0, 16]");
}

/** What anything gives the words on average (`mean`), as the state `row` reads them. Kept with a model once it was worked out. */
export interface CommonWords { of: { readonly row: Float32Array; readonly mean: Float32Array } | null }
/** The mean is taken over so many words, spread over the vocabulary. */
const MANY = 1024;
const MANY_SCARCE = 256;

/** What the model held at one position. */
interface Place {
  readonly position: number;
  readonly tap: (layer: number, field: Field, width?: number) => Float32Array;
  readonly own: (layer: number, name: string) => Float32Array;
  readonly share: (layer: number, reader: StateReader) => Share;
  /** By `layer:head`: how much it looked at every word before. */
  readonly weights: ReadonlyMap<string, Float64Array>;
  /** What a gated layer multiplied each of its channels by. */
  readonly gain: ReadonlyMap<number, Float32Array>;
  readonly less: ReadonlyMap<string, { take: (along: Float32Array) => void }>;
}
type Field = "blockIn" | "mid" | "outPre" | "out" | "attnO" | "mlpO" | "act" | "z" | "attnIn" | "mlpIn" | "seen";
/** How much of what a layer wrote is in what was read (-1: of the word itself). */
type Share = (layer: number) => number;

/** A neuron, or one look of an attention neuron: each reads one place. */
interface Node {
  readonly kind: "mlp" | "ov" | "head";
  readonly layer: number;
  readonly index: number;
  /** Where it wrote. */
  readonly position: number;
  /** An attention neuron's: the word it read, by which head, and how much of the head's attention that had. */
  readonly look: { readonly from: number; readonly head: number; readonly weight: number } | null;
  readonly value: number;
  readonly fit: AttentionLayer | null;
  step: number;
  flow: number;
  /** What it gave the box itself. */
  direct: number;
  opened: boolean;
}

/** Something to be taken apart: what it read, as the direction along which a write is worth its share of it. */
interface Way {
  readonly of: Node | null;
  readonly place: Place;
  readonly v: Float32Array;
  readonly share: Share;
  /** It read what attention wrote in the layers below this one, and neurons in the layers below that. */
  readonly attention: number;
  readonly neurons: number;
}

interface Link { readonly from: Node; readonly to: Node | null; readonly share: number }

/** Fainter looks than this aren't told one by one. */
const FAINT = 1e-4;
/** Bytes one batch of contributions may hold. */
const BATCH = 64 * 1024 * 1024;
const BATCH_SCARCE = 12 * 1024 * 1024;

/** In the order they were computed: whatever a node read stands before it. */
const order = ({ kind, layer }: Node): number => 2 * layer + (kind === "mlp" ? 1 : 0);
const strongest = (values: ArrayLike<number>, n: number): number[] => topIndices(values.length, n, (i) => Math.abs(values[i]));

export async function circuit(
  context: UnitsReadContext,
  model: { readonly spec: BlockSpec; readonly backend: BrowserBlockSitesBackend; readonly fits: AttentionFits; readonly held: HeldKeys; readonly common: CommonWords; readonly scales: UnitScales | null; readonly scarce: boolean },
  forward: GridForward,
  program: ReplayProgram | null,
  recipe: string | null,
  whole: () => Promise<{ readonly forward: NodeReplayForward; readonly program: ReplayProgram | null }>,
  knobs: CircuitKnobs,
  replayOptions: { canThink?: boolean; signal?: AbortSignal } = {},
): Promise<Record<string, unknown>> {
  checkCircuitKnobs(knobs);
  const { spec, backend, fits, scales } = model, { nLayers: L, hiddenSize: d } = context, F = spec.dFF, { position: at, site } = knobs, last = knobs.layer ?? L - 1;
  if (at >= forward.ids.length) throw new UnitRequestError("RequestError", `position must be below the forward's ${forward.ids.length}`);
  if (!(Number.isSafeInteger(last) && last >= 0 && last < L)) throw new UnitRequestError("RequestError", `layer must be in [0, ${L - 1}]`);
  const layers = Array.from({ length: L }, (_, layer) => layer), soft = layers.filter((layer) => !layerSpec(spec, layer).deltanet);
  // (Where one norm takes its input's mean away or a layer adds a constant, what a unit read isn't only what others wrote.)
  const splits = spec.gated && !spec.centred && !spec.parallel;

  // ---- what the words before were compared by and passed on, and what the model held at a place
  const keys = await heldKeys(backend, spec, model.held, whole, forward.ids.length - 1, layers.slice(0, last + 1).reverse(), heldBytes(model.scarce), replayOptions);
  const places = new Map<number, Place>();
  async function open(position: number): Promise<Place> {
    const known = places.get(position);
    if (known) return known;
    const reads = attentionReads(spec, L, position), replay = await driveReplay(backend, { program, anatomyPosition: position, activity: null, patternLayers: soft.length ? soft : null, sites: reads }, { ...forward, ids: forward.ids.slice(0, position + 1) }, replayOptions);
    try {
      const taps = replay.anatomyTaps!.data, layout = anatomyTapLayout(d, spec);
      const tap = (layer: number, field: Field, width = d): Float32Array => taps.subarray(layer * layout.stride + layout[field], layer * layout.stride + layout[field] + width);
      const own = (layer: number, name: string): Float32Array => replay.sites![reads.findIndex((read) => read.layer === layer && read.name === name)].data;
      const share = (layer: number, reader: StateReader): Share => writeShare(taps, d, spec, layer, reader);
      const weights = await headWeights(spec, backend, replay.patterns, keys, own, position), gain = new Map<number, Float32Array>(), z = (layer: number) => tap(layer, "z", layerSpec(spec, layer).nHeads * layerSpec(spec, layer).headDim);
      for (const layer of keys.keys()) { const by = gainOf(layerSpec(spec, layer), z(layer), (name) => own(layer, name)); if (by) gain.set(layer, by); }
      const place = { position, tap, own, share, weights, gain, less: await withheld(spec, fits, recipe, keys, weights, gain, z, position + 1) };
      places.set(position, place);
      return place;
    } finally {
      if (replay.patterns !== null) await backend.release(replay.patterns);
    }
  }

  // ---- the box: what it reads as, and along what
  const here = await open(at), reader: StateReader = site === "mid" ? "mlpIn" : "seen", held = here.tap(last, reader);
  const { row, along } = await carried(context, held, last, site);
  const tokenId = knobs.tokenId ?? (await backend.vocabReadoutTopK(f32Tensor(row, [1, d]), 1)).ids.data[0];
  const [u, told] = await Promise.all([
    unlike(backend, row, tokenId, context.vocabSize, model.common, model.scarce ? MANY_SCARCE : MANY),
    backend.vocabTokenLogits(f32Tensor(row, [1, d]), i32Tensor(Int32Array.of(tokenId), [1, 1])),
  ]);
  const g = await along(u), box: Way = { of: null, place: here, v: g, share: here.share(last, reader), attention: last + 1, neurons: site === "mid" ? last : last + 1 };

  // ---- one step after another
  const nodes = new Map<string, Node>(), links: Link[] = [], wide = Math.max(2, Math.ceil(knobs.units / 2));
  /** What the first word alone gave the box: a head with nothing to look for looks there. */
  let start = 0;
  const cache = new Map<string, Float32Array>(), kept = <T extends Float32Array>(key: string, make: () => T): T => { let value = cache.get(key) as T | undefined; if (!value) cache.set(key, value = make()); return value; };

  /** What a way's read was made of: links to the units that gave most of it. */
  async function apart(ways: readonly Way[], step: number): Promise<void> {
    const rows = ways.flatMap((way) => Array.from({ length: way.neurons }, (_, layer) => ({ way, layer }))), room = Math.max(1, Math.floor((model.scarce ? BATCH_SCARCE : BATCH) / (4 * F)));
    const found = new Map<Way, { layer: number; index: number; share: number }[]>(ways.map((way) => [way, []]));
    for (let from = 0; from < rows.length; from += room) {
      const batch = rows.slice(from, from + room), n = batch.length, along = new Float32Array(n * d), act = new Float32Array(n * F), wrote = new Float32Array(n * d);
      batch.forEach(({ way, layer }, i) => { along.set(way.v, i * d); act.set(way.place.tap(layer, "act", F), i * F); wrote.set(way.place.tap(layer, "mlpO"), i * d); });
      const { data } = await backend.neuronContributions(f32Tensor(along, [n, d]), f32Tensor(act, [n, F]), f32Tensor(wrote, [n, d]), Int32Array.from(batch, ({ layer }) => layer));
      batch.forEach(({ way, layer }, i) => { const own = data.subarray(i * F, (i + 1) * F), of = way.share(layer); for (const index of strongest(own, wide)) found.get(way)!.push({ layer, index, share: of * own[index] }); });
    }
    for (const [way, all] of found) for (const { layer, index, share } of all.sort((a, b) => Math.abs(b.share) - Math.abs(a.share)).slice(0, 2 * wide)) {
      if (share !== 0) link(way, { kind: "mlp", layer, index, position: way.place.position, look: null, value: way.place.tap(layer, "act", F)[index], fit: null }, share, step);
    }
    await looks(ways, step);
  }

  async function looks(ways: readonly Way[], step: number): Promise<void> {
    const rows = ways.flatMap((way) => [...keys.keys()].filter((layer) => layer < way.attention).map((layer) => ({ way, layer }))), n = rows.length;
    if (n === 0) return;
    const widest = Math.max(...layers.map((layer) => { const ls = layerSpec(spec, layer); return ls.nHeads * ls.headDim; })), along = new Float32Array(n * d), wrote = new Float32Array(n * d);
    rows.forEach(({ way, layer }, i) => { along.set(way.v, i * d); wrote.set(way.place.tap(layer, "attnO"), i * d); });
    const worth = (await backend.ovContributions!(f32Tensor(along, [n, d]), f32Tensor(new Float32Array(n * widest).fill(1), [n, widest]), f32Tensor(wrote, [n, d]), Int32Array.from(rows, ({ layer }) => layer))).data;
    const found = new Map<Way, { layer: number; head: number; from: number; push: number; b: Float32Array }[]>(ways.map((way) => [way, []]));
    rows.forEach(({ way, layer }, i) => {
      const ls = layerSpec(spec, layer), hd = ls.headDim, KV = ls.deltanet ? ls.nHeads : ls.nKvHeads, { v } = keys.get(layer)!, by = way.place.gain.get(layer), of = way.share(layer), all = found.get(way)!;
      for (let head = 0; head < ls.nHeads; head += 1) {
        const name = `${layer}:${head}`, p = way.place.weights.get(name)!, b = worth.slice(i * widest + head * hd, i * widest + (head + 1) * hd), group = Math.floor(head / (ls.nHeads / KV));
        if (by || of !== 1) for (let c = 0; c < hd; c += 1) b[c] *= of * (by ? by[head * hd + c] : 1);
        way.place.less.get(name)?.take(b);
        for (let from = 0; from < p.length; from += 1) {
          if (from > 0 && Math.abs(p[from]) < FAINT) continue;
          const push = p[from] * dot(b, v, (from * KV + group) * hd);
          if (from === 0) { if (way.of === null) start += push; } else all.push({ layer, head, from, push, b });
        }
      }
    });
    for (const [way, all] of found) for (const { layer, head, from, push, b } of all.sort((x, y) => Math.abs(y.push) - Math.abs(x.push)).slice(0, way.of ? wide : 2 * wide)) {
      const ls = layerSpec(spec, layer), hd = ls.headDim, KV = ls.deltanet ? ls.nHeads : ls.nKvHeads, v = keys.get(layer)!.v, at = (from * KV + Math.floor(head / (ls.nHeads / KV))) * hd, weight = way.place.weights.get(`${layer}:${head}`)![from], look = { from, head, weight };
      const fit = ls.mixerGated ? null : await fits.layer(layer), by = way.place.gain.get(layer), position = way.place.position;
      if (!by && !fit?.o) { link(way, { kind: "head", layer, index: head, position, look, value: weight, fit: null }, push, step); continue; }
      const fired = by ? v.subarray(at, at + hd) : kept(`${layer}:${head}:${from}`, () => firing(fit!.o!, head, v, at)), y = by ? b : carrying(fit!.o!, head, b);
      const each = Float32Array.from(fired, (x, c) => weight * x * y[c]);
      for (const c of strongest(each, 3)) {
        if (Math.abs(each[c]) < 0.1 * Math.abs(push)) continue;
        link(way, { kind: "ov", layer, index: head * hd + c, position, look, value: by ? weight * fired[c] * by[head * hd + c] : fired[c], fit }, each[c], step);
      }
    }
  }

  function link(way: Way, one: Omit<Node, "step" | "flow" | "direct" | "opened">, share: number, step: number): void {
    const key = `${one.layer}:${one.kind}${one.index}@${one.position}${one.look ? `<${one.look.from}` : ""}`;
    let node = nodes.get(key);
    if (!node) nodes.set(key, node = { ...one, step, flow: 0, direct: 0, opened: false });
    if (way.of === null) node.direct += share;
    links.push({ from: node, to: way.of, share });
  }

  /** The flow through every node: what of it each of those it fed gave on. */
  function flows(): void {
    for (const node of nodes.values()) node.flow = 0;
    const fed = new Map<Node, Link[]>();
    for (const one of links) { const own = fed.get(one.from); if (own) own.push(one); else fed.set(one.from, [one]); }
    for (const node of [...nodes.values()].sort((a, b) => order(b) - order(a))) for (const { to, share } of fed.get(node)!) node.flow += (to?.flow ?? 1) * share;
  }

  /** What a node read, as a way to take apart; null where that can't be told. */
  async function wayOf(node: Node): Promise<Way | null> {
    const { layer, index, look } = node;
    if (node.kind === "mlp") {
      const place = await open(node.position), state = place.tap(layer, "mlpIn"), { data } = await backend.unitWeightRows("neuron_read", [{ kind: "mlp", layer, index }]), v = new Float32Array(d);
      for (const from of [0, d]) {
        const way = data.subarray(from, from + d), much = dot(way, state);
        if (Math.abs(much) > 1e-9) for (let i = 0; i < d; i += 1) v[i] += way[i] / (2 * much);
      }
      return { of: node, place, v, share: place.share(layer, "mlpIn"), attention: layer + 1, neurons: layer };
    }
    const ls = layerSpec(spec, layer);
    if (ls.deltanet || !look || look.from === 0) return null;
    const hd = ls.headDim, group = Math.floor(look.head / (ls.nHeads / ls.nKvHeads)), value = keys.get(layer)!.v.subarray((look.from * ls.nKvHeads + group) * hd, (look.from * ls.nKvHeads + group + 1) * hd);
    let way: Float32Array, much: number, fired: number;
    if (ls.mixerGated) {
      way = (await backend.unitWeightRows("ov_read", [{ kind: "ov", layer, index }])).data.slice(0, d);
      fired = much = value[index % hd];
    } else {
      const { data } = await backend.unitWeightRows("head_read", [{ kind: "head", layer, index: look.head }]), reads = filterOf(node.fit!.o!, index);
      way = new Float32Array(d);
      for (let r = 0; r < hd; r += 1) for (let i = 0, from = (2 * hd + r) * d; i < d; i += 1) way[i] += reads[r] * data[from + i];
      much = dot(reads, value); fired = node.value;
    }
    const place = await open(look.from), scale = much / dot(way, place.tap(layer, "attnIn"));
    return Number.isFinite(scale) && fired !== 0 ? { of: node, place, v: way.map((x) => (x * scale) / fired), share: place.share(layer, "attnIn"), attention: layer, neurons: layer } : null;
  }

  await apart([box], 1);
  flows();
  let words = knobs.words;
  for (let step = 2; step <= knobs.steps; step += 1) {
    const next: Way[] = [];
    for (const node of [...nodes.values()].filter(({ opened, kind }) => splits && !opened && kind !== "head").sort((a, b) => Math.abs(b.flow) - Math.abs(a.flow))) {
      if (next.length === wide) break;
      const from = node.look?.from ?? node.position;
      if (!places.has(from)) { if (words === 0 || layerSpec(spec, node.layer).deltanet) continue; words -= 1; }
      const way = await wayOf(node);
      node.opened = true;
      if (way) next.push(way);
    }
    if (!next.length) break;
    await apart(next, step);
    flows();
  }

  // ---- told: the units with the most flow, the looks of one attention neuron together
  const units = new Map<string, Node[]>();
  for (const node of nodes.values()) { const key = `${node.layer}:${node.kind}${node.index}@${node.position}`, own = units.get(key); if (own) own.push(node); else units.set(key, [node]); }
  const flowOf = (all: readonly Node[]): number => all.reduce((sum, { flow }) => sum + flow, 0);
  const chosen = [...units.values()].filter((all) => flowOf(all) !== 0).sort((a, b) => Math.abs(flowOf(b)) - Math.abs(flowOf(a))).slice(0, knobs.units), shown = new Map(chosen.flatMap((all, i) => all.map((node) => [node, i])));
  const between = new Map<string, { from: number; to: number; flow: number }>();
  for (const { from, to, share } of links) {
    const a = shown.get(from), b = to === null ? -1 : shown.get(to), flow = (to?.flow ?? 1) * share;
    if (a === undefined || b === undefined) continue;
    const key = `${a}:${b}`, own = between.get(key);
    if (own) own.flow += flow; else between.set(key, { from: a, to: b, flow });
  }
  const parts: Part[] = [], list = [];
  for (const all of chosen) {
    const [node] = all, { kind, layer, index, fit } = node, ls = layerSpec(spec, layer), most = all.toSorted((a, b) => Math.abs(b.flow) - Math.abs(a.flow)), { value } = most[0], pole = kind === "head" ? null : value >= 0 ? "+" as const : "-" as const;
    const seen: { position: number; head: number; weight: number; flow: number; asked: readonly Part[]; found: readonly Part[] }[] = [];
    for (const { look, flow } of most.slice(0, 4)) {
      if (!look) break;
      const place = places.get(node.position)!, met = knobs.matches && seen.length === 0 ? await matchedBy(spec, fits, keys.get(layer)!, queryOf(spec, backend, layer, place.own), place.weights.get(`${layer}:${look.head}`)!, { layer, head: look.head, position: node.position, row: look.from }) : null;
      if (met) parts.push(...met.asked.slice(0, 1), ...met.found.slice(0, 1));
      seen.push({ position: look.from, head: look.head, weight: round6(met?.weight ?? look.weight), flow: round6(flow), asked: met?.asked.slice(0, 1) ?? [], found: met?.found.slice(0, 1) ?? [] });
    }
    const facts: ChannelFacts | null = kind === "ov" && fit?.o ? channelFacts(fit.o, index, pole!) : null, scale = kind === "mlp" && scales ? scales.neuron[(2 * layer + (value >= 0 ? 0 : 1)) * F + index] : null;
    list.push({ unit: unitName({ kind, layer, index, ...(ls.deltanet && kind === "head" ? { deltanet: true } : {}) }), kind, layer, index, position: node.position, pole, fitted: fit !== null, value: round6(value), over: scale ? round6(value / Math.max(scale, 1e-6)) : facts ? round6(value / Math.max(1, facts.top)) : null, flow: round6(flowOf(all)), direct: round6(all.reduce((sum, { direct }) => sum + direct, 0)), step: Math.min(...all.map(({ step }) => step)), opened: all.some(({ opened }) => opened), looks: seen, facts });
  }

  // ---- all of it, whatever was told one by one
  const wrote = (a: Field, b: Field, below: number): number => { let sum = 0; for (let layer = 0; layer < below; layer += 1) sum += box.share(layer) * (dot(g, here.tap(layer, a)) - dot(g, here.tap(layer, b))); return sum; };
  const above = dot(g, held), word = box.share(-1) * dot(g, here.tap(0, "attnIn")), neurons = wrote("outPre", "mid", box.neurons), attention = wrote("mid", "blockIn", box.attention), steering = wrote("out", "outPre", site === "mid" ? last : last + 1);
  const ids = [...new Set([...parts.flatMap(({ facts }) => facts ? [...facts.fires, ...facts.ends] : []), ...list.flatMap(({ facts }) => facts ? [...facts.fires, ...facts.ends] : [])])], texts = await context.tokenTexts([tokenId, ...ids]), say = new Map(ids.map((id, i) => [id, texts[i + 1]]));
  const spoken = (facts: ChannelFacts | null) => facts && { fires: facts.fires.map((id) => say.get(id)!), ends: facts.ends.map((id) => say.get(id)!), focus: round6(facts.focus), aim: round6(facts.aim), fires_alike: round6(facts.firesAlike), ends_alike: round6(facts.endsAlike), steady: round6(facts.steady), tails: round6(facts.tails), top: round6(facts.top), often: round6(facts.often) };
  const spelled = (part: Part) => ({ ...part, value: round6(part.value), share: round6(part.share), without: part.without === null ? null : round6(part.without), facts: spoken(part.facts) });
  return {
    box: { position: at, layer: last, site, token_id: tokenId, token: texts[0], logit: round6(told.logits.data[0]), above: round6(above), probability: round6(Math.exp(told.logits.data[0] - told.logSumExp.data[0])), last: site === "out" && last === L - 1 },
    parts: { word: round6(word), neurons: round6(neurons), attention: round6(attention - start), start: round6(start), steering: round6(steering), rest: round6(above - word - neurons - attention - steering) },
    nodes: list.map((node) => ({ ...node, facts: spoken(node.facts), looks: node.looks.map((look) => ({ ...look, asked: look.asked.map(spelled), found: look.found.map(spelled) })) })),
    links: [...between.values()].sort((a, b) => Math.abs(b.flow) - Math.abs(a.flow)).slice(0, 4 * knobs.units).map((one) => ({ ...one, flow: round6(one.flow) })),
    opened: [...nodes.values()].filter(({ opened }) => opened).length, seen: nodes.size, splits, layers: L, read: keys.size, fitted: fits.layers().length > 0, source: fits.source, prompt_length: forward.promptLength,
  };
}

/** A word's unembedding as the state `row` reads it, less an average word's. */
async function unlike(backend: BrowserBlockSitesBackend, row: Float32Array, id: number, vocab: number, common: CommonWords, many: number): Promise<Float32Array> {
  const d = row.length, n = Math.min(many, vocab);
  if (common.of === null) {
    const rows = new Float32Array(n * d), mean = new Float32Array(d);
    for (let i = 0; i < n; i += 1) rows.set(row, i * d);
    const { data } = await backend.unembedCotangent(f32Tensor(rows, [n, d]), Int32Array.from({ length: n }, (_, i) => Math.floor((i * vocab) / n)));
    for (let i = 0; i < n * d; i += 1) mean[i % d] += data[i] / n;
    common.of = { row: Float32Array.from(row), mean };
  }
  // (Two states read the words along the same lines, each at its norm's own scale.)
  const known = common.of, both = new Float32Array(2 * d);
  both.set(row); both.set(known.row, d);
  const { data } = await backend.unembedCotangent(f32Tensor(both, [2, d]), Int32Array.of(id, id)), now = data.subarray(0, d), then = data.subarray(d), much = dot(now, then) / dot(then, then);
  return Float32Array.from(now, (x, i) => x - much * known.mean[i]);
}

/** What a layer holds as its lens carries it on (`row`), and a direction there brought back to the layer (`along`). */
async function carried(context: UnitsReadContext, held: Float32Array, layer: number, site: LensSite): Promise<{ row: Float32Array; along: (u: Float32Array) => Promise<Float32Array> }> {
  const { r: lens, nLayers: n, hiddenSize: d, backend } = context, fitted = lens?.sites.includes("out") ? lens.layers("out") : [];
  // (The last layer writes the words itself, and so does the one before where the lens was fitted to that.)
  const before = n >= 2 && fitted.length === n - 2 && Math.max(...fitted) === n - 3;
  if ((site === "out" && layer === n - 1) || (before && (site === "out" ? layer === n - 2 : layer === n - 1))) return { row: Float32Array.from(held), along: async (u) => Float32Array.from(u) };
  if (lens === null) throw new LensNotFittedError(context.noLens.R);
  if (!holds(lens, site, layer)) requireLensMatrix(lens, site, layer);
  const through = async (x: Float32Array, back: boolean): Promise<Float32Array> => Float32Array.from((await backend.lensTransport(f32Tensor(Float32Array.from(x), [1, 1, d]), await residentMatrices(lens, [{ site, layer, input: "write" }]), !back)).data);
  return { row: await through(held, false), along: (u) => through(u, true) };
}
