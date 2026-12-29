// The attention neurons at work in a reply: of one kind (what words look for, what they are found by, what is carried to
// them), the strongest of every layer, at one token or each at its peak over the whole of it. Where a gate makes the output's
// channels neurons those are read, where a map stands between queries and keys theirs, and in another Gated DeltaNet layer its
// QK neurons, which are both what looks and what is found; everywhere else the ones fitted to the heads. Their values are over
// each one's strongest firing on ordinary text, as its trace is told (`fittedUnits.ts`), or for the model's own queries and
// keys, where nothing is known of that, over what every channel would have if all were alike; a gate's own are over its
// typical one, as every unit's.
import type { AttentionFits } from "./attention";
import { channelFacts, firingRows, matchFacts, type ChannelFacts } from "./attentionBasis";
import { layerSpec, matchWidth, UNIT_POSITIONS_FROM, type BlockSpec } from "./blockSpec";
import { round6, type UnitsReadContext } from "./lensReads";
import type { BrowserBlockSitesBackend } from "../modelBackend";
import { driveReplay, encodePopulation, POPULATION_ENCODING, type NodeReplayForward } from "./nodeReplay";
import type { ReplayProgram } from "./replayProgram";
import type { UnitScales } from "./scales";
import { matchScale } from "./fittedUnits";
import { unitTapScale } from "./unitProgram";
import { UnitRequestError } from "./unitReader";

export const ATTENTION_KINDS = ["q", "k", "ov"] as const;
export type AttentionKind = (typeof ATTENTION_KINDS)[number];
/** How many of a layer are told. */
const EACH = 40;
/** Bytes of head vectors one replay brings back, here and where memory is scarce. */
const ROOM = { wide: 24 << 20, scarce: 6 << 20 };
const SITES = { q: "q", k: "k", ov: "z" } as const;

export function checkAttentionKind(value: unknown): AttentionKind | null {
  if (value === undefined || value === null) return null;
  if ((ATTENTION_KINDS as readonly unknown[]).includes(value)) return value as AttentionKind;
  throw new UnitRequestError("RequestError", "attention must be q, k or ov");
}

interface Peak { readonly kind: AttentionKind | "qk"; readonly layer: number; readonly index: number; readonly fitted: boolean; readonly peak: number; readonly row: number; readonly facts: ChannelFacts | null }
/** Each channel's value farthest from none over the rows: `values` is `[rows, channels]`. */
function strongest(values: Float32Array, rows: number, channels: number, spread: (channel: number, value: number) => number): { peak: Float32Array; at: Int32Array } {
  const peak = new Float32Array(channels), at = new Int32Array(channels);
  for (let r = 0; r < rows; r += 1) for (let c = 0; c < channels; c += 1) {
    const value = spread(c, values[r * channels + c]);
    if (Math.abs(value) > Math.abs(peak[c])) { peak[c] = value; at[c] = r; }
  }
  return { peak, at };
}

export async function attentionActivity(
  context: Pick<UnitsReadContext, "nLayers" | "tokenTexts">,
  { spec, scales, backend, fits, scarce = false }: { readonly spec: BlockSpec; readonly scales: UnitScales; readonly backend: BrowserBlockSitesBackend; readonly fits: AttentionFits; readonly scarce?: boolean },
  forward: NodeReplayForward,
  program: ReplayProgram | null,
  kind: AttentionKind,
  rawIndex: number | null,
  options: { readonly canThink?: boolean; /** Every channel's strongest value as well, layer by layer. */ readonly whole?: boolean } = {},
): Promise<Record<string, unknown>> {
  // Where each token is read: what it looks for and what is carried to it as it was being written, what it is found by on itself.
  const rows: { row: number; position: number }[] = [];
  for (const { firstRow, stopRow, at } of forward.spans) for (let row = firstRow; row < stopRow; row += 1) {
    const position = at + row - firstRow + (kind === "k" ? 1 : 0);
    if ((rawIndex === null || row === rawIndex) && position >= UNIT_POSITIONS_FROM && position < forward.ids.length) rows.push({ row, position });
  }
  const held = new Set(fits.layers()), met = new Set(fits.matches()), layers: { layer: number; kind: Peak["kind"]; fitted: boolean; heads: number; headDim: number }[] = [];
  for (let layer = 0; layer < context.nLayers; layer += 1) {
    const own = layerSpec(spec, layer);
    if (kind === "ov" && own.mixerGated) layers.push({ layer, kind, fitted: false, heads: own.nHeads, headDim: own.headDim });
    else if (kind !== "ov" && own.mapped) layers.push({ layer, kind, fitted: false, heads: matchWidth(own, kind) / own.keyDim, headDim: own.keyDim });
    else if (kind !== "ov" && own.deltanet && met.has(layer)) layers.push({ layer, kind: "qk", fitted: false, heads: own.nKvHeads, headDim: own.keyDim });
    else if (held.has(layer)) layers.push({ layer, kind, fitted: true, heads: kind === "k" ? own.nKvHeads : own.nHeads, headDim: own.headDim });
  }
  const channels = Math.max(0, ...layers.map(({ heads, headDim }) => heads * headDim)), found: Peak[] = [], peaks: { layer: number; kind: Peak["kind"]; fitted: boolean; values: string }[] = [];
  if (rows.length > 0) {
    const start = Math.min(...rows.map(({ position }) => position)), stop = Math.max(...rows.map(({ position }) => position)) + 1, room = scarce ? ROOM.scarce : ROOM.wide;
    for (let next = 0; next < layers.length;) {
      const some = [layers[next]];
      let bytes = (stop - start) * layers[next].heads * layers[next].headDim * 4;
      for (next += 1; next < layers.length; next += 1) {
        const more = (stop - start) * layers[next].heads * layers[next].headDim * 4;
        if (bytes + more > room) break;
        bytes += more; some.push(layers[next]);
      }
      const { sites } = await driveReplay(backend, { program, anatomyPosition: null, activity: null, patternLayers: null, sites: some.map(({ layer }) => ({ layer, name: SITES[kind], start, stop })) }, forward, options);
      for (const [i, { layer, kind: made, fitted, heads, headDim }] of some.entries()) {
        const { data } = sites![i], width = heads * headDim, all: Peak[] = [], every = options.whole ? new Float32Array(width) : null;
        const keep = (own: Float32Array, base: number, each: number, spread: (channel: number, value: number) => number, facts: (channel: number, pole: "+" | "-") => ChannelFacts | null) => {
          const { peak, at } = strongest(own, rows.length, each, spread);
          every?.set(peak, base);
          for (let c = 0; c < each; c += 1) if (peak[c] !== 0) all.push({ kind: made, layer, index: base + c, fitted, peak: peak[c], row: rows[at[c]].row, get facts() { return facts(base + c, peak[c] >= 0 ? "+" : "-"); } });
        };
        if (fitted) {
          const fit = await fits.layer(layer), side = kind === "ov" ? fit?.o : fit?.[kind];
          if (!side) continue;
          for (let head = 0; head < side.heads; head += 1) {
            const x = new Float32Array(rows.length * headDim), base = head * headDim;
            rows.forEach(({ position }, r) => { const from = (position - start) * width + base; x.set(data.subarray(from, from + headDim), r * headDim); });
            keep(firingRows(side, head, x, rows.length), base, headDim, (c, value) => value / Math.max(1, side.top[base + c + (value >= 0 ? 0 : side.heads * headDim)]), (channel, pole) => channelFacts(side, channel, pole));
          }
        } else {
          const matched = made !== "ov", match = matched ? await fits.match(layer) : null, by = matchScale(match, kind === "q" ? "q" : "k", layerSpec(spec, layer));
          const own = new Float32Array(rows.length * width), each = Array.from({ length: width }, (_, index) => matched ? by(index) : unitTapScale(scales, spec, { kind: "ov", layer, index }).value as [number, number]);
          rows.forEach(({ position }, r) => own.set(data.subarray((position - start) * width, (position - start + 1) * width), r * width));
          keep(own, 0, width, (c, value) => value / each[c][value >= 0 ? 0 : 1], (channel, pole) => match && matchFacts(match, kind === "q" ? "q" : "k", channel, pole));
        }
        if (every) peaks.push({ layer, kind: made, fitted, values: encodePopulation(every) });
        all.sort((a, b) => Math.abs(b.peak) - Math.abs(a.peak) || a.index - b.index);
        found.push(...all.slice(0, EACH).map((one) => ({ ...one })));
      }
    }
  }
  const ids = [...new Set(found.flatMap(({ facts }) => facts ? [...facts.fires, ...facts.ends] : []))], texts = ids.length ? await context.tokenTexts(ids) : [], say = new Map(ids.map((id, i) => [id, texts[i]]));
  const count = (of: typeof layers) => of.reduce((sum, { heads, headDim }) => sum + heads * headDim, 0);
  return {
    kind, each: EACH, channels, layers: layers.length, total: count(layers), synthetic: count(layers.filter(({ fitted }) => fitted)), read: rows.length,
    ...(options.whole ? { peaks: { encoding: POPULATION_ENCODING, layers: peaks } } : {}),
    over: layers.some(({ layer, kind: made, fitted }) => !fitted && made !== "ov" && !met.has(layer)) ? "alike" : layers.some(({ kind: made, fitted }) => !fitted && made === "ov") ? "typical" : "strongest",
    top: found.sort((a, b) => Math.abs(b.peak) - Math.abs(a.peak) || a.layer - b.layer || a.index - b.index).map(({ kind: made, layer, index, fitted, peak, row, facts }) => ({
      unit: `L${layer}/${made}${index}`, kind: made, layer, index, fitted, peak: round6(peak), raw_index: row,
      facts: facts && { fires: facts.fires.map((id) => say.get(id)!), ends: facts.ends.map((id) => say.get(id)!), focus: round6(facts.focus), aim: round6(facts.aim), fires_alike: round6(facts.firesAlike), ends_alike: round6(facts.endsAlike), steady: round6(facts.steady), tails: round6(facts.tails), top: round6(facts.top), often: round6(facts.often) },
    })),
  };
}
