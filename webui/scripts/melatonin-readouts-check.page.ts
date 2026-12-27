// The live lens and SAE readouts of melatonin-model-check --reference, on the model it has loaded:
// core's own reads of Transformers' block outputs (browser-runtime/browser_reference.py) against
// the browser's, in two layers:
//
//   math   the reference's rows through the browser's readout code: the resident R matrices and
//          melatonin's lensReadLayers with its fused aggregate, the S read of each `slens/` probe
//          and its atom's directions, the SAE encoder. The readout alone.
//   e2e    a greedy generation with every family live, through the host loop: each token's
//          envelope against the reference's reads of its own forward (the engines' drift included).
//
// Ids compare rank by rank, two that the reference puts within 1e-6 of each other either way round.
// Probabilities, strengths and activations compare by relative error; z, depths and an atom's
// directions against the scale of what they are part of.

import type { MeasurementsEnvelopeJSON, ProbeInfo, ScalarReadingJSON } from "../src/lib/types";
import { decodeFp32Safetensors } from "../src/hosted/artifacts/safetensors";
import type { BrowserSaeFeature, BrowserSaeWeights } from "../src/hosted/runtime/browserInstrumentPacks";
import { generationMeasurements, type InstrumentFamilyContext } from "../src/hosted/runtime/melatonin/instrumentFamilies";
import { streamMelatoninGeneration, type MelatoninGenerationPlan } from "../src/hosted/runtime/melatonin/melatoninGeneration";
import type { MelatoninRuntime } from "../src/hosted/runtime/melatonin/melatoninRuntime";
import { ResidentReadouts, type ReadoutPacks } from "../src/hosted/runtime/melatonin/residentReadouts";
import { depthMoments, layerDepth, lensReadout, rlensFamily, type LensReadout } from "../src/hosted/runtime/melatonin/rlensReads";
import { saeFamily, saeProbeValue } from "../src/hosted/runtime/melatonin/saeReads";
import { SlensReader, slensReads, slensSource } from "../src/hosted/runtime/melatonin/slensReads";
import { DEFAULT_LENS_BAND } from "../src/hosted/runtime/units/lensReads";
import { fetchBytes, fetchF32, rel, type BrowserReference } from "./melatonin-model-check.page";

type RReads = NonNullable<BrowserReference["r"]>;
type SaeReads = NonNullable<BrowserReference["sae"]>;

const WIDTH = 8;
const TIE = 1e-6;
const relErr = (actual: number, expected: number) => Math.abs(actual - expected) / Math.max(Math.abs(expected), 1e-30);

/** How many of `browser`'s ids are not the reference's at their rank, a tie either way forgiven. */
function misplaced(browser: readonly number[], ids: readonly number[], values: readonly number[]): number {
  const byId = new Map(ids.map((id, rank) => [id, values[rank]]));
  return Math.abs(browser.length - ids.length) + browser.filter((id, rank) => {
    if (id === ids[rank] || rank >= ids.length) return false;
    const value = byId.get(id);
    return value === undefined || Math.abs(value - values[rank]) > TIE * Math.max(1, Math.abs(values[rank]));
  }).length;
}

/** The largest relative error over the ids both sides list. */
function valueErr(browser: readonly (readonly [number, number])[], ids: readonly number[], values: readonly number[]): number {
  const byId = new Map(ids.map((id, rank) => [id, values[rank]]));
  return browser.reduce((worst, [id, value]) => byId.has(id) ? Math.max(worst, relErr(value, byId.get(id)!)) : worst, 0);
}

/** The largest error seen of each kind, and how many things of each family were compared. */
class Tally {
  rows = { r: 0, s: 0, sae: 0 };
  misplaced = 0;
  probability = 0;
  strength = 0;
  depth = 0;
  text = 0;
  z = 0;
  activation = 0;

  worst(kind: "probability" | "strength" | "depth" | "z" | "activation", error: number): void {
    // NaN fails: it is no smaller than the worst so far.
    this[kind] = error <= this[kind] ? this[kind] : Number.isNaN(error) ? Number.POSITIVE_INFINITY : error;
  }
}

function compareR(tally: Tally, expected: RReads["forwards"][number], readout: LensReadout["readout"], text: Record<string, string>): void {
  tally.rows.r += 1;
  expected.layers.forEach((row, index) => {
    const read = readout.layers?.[index];
    if (read?.layer !== row.layer) throw new Error(`the R readout lacks layer ${row.layer}`);
    tally.misplaced += misplaced(read.tokens.map((token) => token.id), row.ids, row.probs);
    tally.worst("probability", valueErr(read.tokens.map((token) => [token.id, Math.exp(token.logprob)]), row.ids, row.probs));
    tally.text += read.tokens.filter((token) => token.id in text && text[token.id] !== token.token).length;
  });
  const ids = expected.aggregate.map((item) => item.id);
  const strengths = expected.aggregate.map((item) => item.strength);
  tally.misplaced += misplaced(readout.aggregate.map((item) => item.id), ids, strengths);
  tally.worst("strength", valueErr(readout.aggregate.map((item) => [item.id, item.strength]), ids, strengths));
  for (const item of readout.aggregate) {
    const reference = expected.aggregate[ids.indexOf(item.id)];
    if (reference === undefined) continue;
    tally.worst("depth", Math.max(Math.abs(item.com - reference.center), Math.abs(item.spread - reference.spread)));
  }
}

function compareProbe(tally: Tally, expected: RReads["forwards"][number]["probes"][number], reading: {
  value: number; center: number; spread: number; perLayer: readonly number[];
}): void {
  tally.worst("strength", relErr(reading.value, expected.strength));
  tally.worst("depth", Math.max(Math.abs(reading.center - expected.center), Math.abs(reading.spread - expected.spread)));
  expected.per_layer.forEach((p, index) => tally.worst("probability", relErr(reading.perLayer[index], p)));
}

function compareSae(tally: Tally, expected: SaeReads["forwards"][number], features: readonly { id: number; activation: number }[], probes: readonly number[]): void {
  tally.rows.sae += 1;
  tally.misplaced += misplaced(features.map((item) => item.id), expected.ids, expected.activations);
  tally.worst("activation", valueErr(features.map((item) => [item.id, item.activation]), expected.ids, expected.activations));
  expected.probes.forEach((value, index) => tally.worst("activation", Math.abs(probes[index] - value) / Math.max(Math.abs(value), 1e-6)));
}

/** Each of `layers`' value of a reading, in order. */
const perLayer = (reading: ScalarReadingJSON | undefined, layers: readonly number[]) =>
  layers.map((layer) => reading?.per_layer[String(layer)] ?? Number.NaN);

export async function readouts(runtime: MelatoninRuntime, reference: BrowserReference, base: string, prompt: Pick<MelatoninGenerationPlan, "input" | "thinking" | "thinkingProfile">) {
  const { r, s, sae } = reference;
  if (r === null && s === null && sae === null) return null;
  const d = reference.hidden_size;
  const nLayers = reference.layers;
  const allLayers = Array.from({ length: nLayers }, (_, layer) => layer);
  const tokenText = (id: number) => runtime.decode([id]);
  const tensors = async (name: string) => decodeFp32Safetensors(new Uint8Array(await fetchBytes(`${base}/${name}`)));
  const matrix = async (family: "R" | "S", layer: number, input: string) =>
    (await tensors(`${family === "R" ? "jlens" : "slens"}-out.${input}.layer-${layer}.safetensors`)).tensor(`layer_${layer}`, [d, d]).data;
  const json = async (name: string) => JSON.parse(new TextDecoder().decode(await fetchBytes(`${base}/${name}`)));

  // The packs, as the registry hands them to the readouts.
  let saeWeights: BrowserSaeWeights | null = null;
  if (sae !== null) {
    const file = await tensors("sae.safetensors");
    const size = file.description.shapes.get("b_enc")![0];
    saeWeights = {
      source: "reference-sae", layer: sae.layer, hiddenSize: d, featureCount: size, activation: sae.activation,
      encoder: file.tensor("W_enc", [d, size]).data, decoder: file.tensor("W_dec", [size, d]).data,
      encoderBias: file.tensor("b_enc", [size]).data, decoderBias: file.tensor("b_dec", [d]).data,
      threshold: sae.activation === "jump_relu" ? file.tensor("threshold", [size]).data : new Float32Array(size),
      subtractDecoderBias: sae.apply_b_dec_to_input,
    };
  }
  const resident = new ResidentReadouts(runtime.model, () => ({
    lensSource: () => r === null ? null : "reference-r",
    lensIdentity: () => "reference",
    lensSiteLayers: () => r?.layers ?? [],
    lensMatrix: (family: "R" | "S", _site: string, layer: number, input: string) => matrix(family, layer, input),
    saeWeights: () => saeWeights,
  } as unknown as ReadoutPacks));
  let reader: SlensReader | null = null;
  if (s !== null) {
    const record = await json("slens-embedding-statistics.json");
    const statistics = await tensors("slens-embedding-statistics.safetensors");
    const neutral = await tensors("neutral-statistics.safetensors");
    const source = slensSource({
      band: DEFAULT_LENS_BAND,
      lens: () => ({ source: "reference-s", identity: "reference", sites: ["out"], layers: () => allLayers, fetch: (_site, layer, input) => matrix("S", layer, input) }),
      async means() { return { out: neutral.tensor("out_mean", [nLayers, d]).data, mid: null }; },
      async embeddingStatistics() {
        return {
          meanE: statistics.tensor("mean_E", [d]).data, sigmaE: statistics.tensor("sigma_E", [d, d]).data,
          mask: new Uint32Array(await fetchBytes(`${base}/slens-embedding-statistics.mask.u32`)),
          embeddingScale: record.embedding_scale, source: record.mask.source, detail: record.mask.detail, maskDigest: record.mask_digest,
        };
      },
    }, runtime.model);
    reader = new SlensReader(source!);
  }
  const feature = (id: number): BrowserSaeFeature => {
    const weights = saeWeights!;
    return {
      key: `sae/${id}`, layer: weights.layer, label: null, maxAct: null, activation: weights.activation,
      threshold: weights.threshold[id], direction: new Float32Array(d),
      encoderDirection: Float32Array.from({ length: d }, (_, i) => weights.encoder[i * weights.featureCount + id]),
      encoderInputBias: weights.subtractDecoderBias ? weights.decoderBias : new Float32Array(d), featureBias: weights.encoderBias[id],
    };
  };
  const saeProbes = (sae?.features ?? []).map((id) => ({ name: `sae/${id}`, feature: feature(id) }));
  const rProbes = r?.probes ?? [];
  const sProbes = s?.probes ?? [];
  const scaleOfZ = s === null ? 1 : Math.max(...s.z.flat(2).map(Math.abs));

  try {
    // Math: the reference's rows through the browser's readouts.
    const math = new Tally();
    const hidden = await fetchF32(`${base}/hidden.bin`);
    const lens = resident.rlens();
    const encoder = resident.saeEncoder();
    for (let forward = 0; forward < reference.forwards; forward += 1) {
      const row = (layer: number) => hidden.subarray((forward * nLayers + layer) * d, (forward * nLayers + layer + 1) * d);
      if (r !== null) {
        const read = await lensReadout(lens!, { layers: r.layers, row, width: WIDTH, probeIds: rProbes.map((probe) => probe.token_id), nLayers, tokenText });
        compareR(math, r.forwards[forward], read.readout, reference.text);
        rProbes.forEach((probe, index) => {
          const p = r.layers.map((layer) => read.probeProbs.get(layer)!.get(probe.token_id)!);
          compareProbe(math, r.forwards[forward].probes[index], {
            value: p.reduce((sum, value) => sum + value, 0) / p.length, perLayer: p,
            ...depthMoments(p, r.layers.map((layer) => layerDepth(layer, nLayers))),
          });
        });
      }
      if (s !== null) {
        const z = await reader!.z(row, allLayers, sProbes.map((probe) => probe.token_id));
        math.rows.s += 1;
        s.z[forward].flat().forEach((value, index) => math.worst("z", Math.abs(z[index] - value) / scaleOfZ));
      }
      if (sae !== null) {
        const top = await encoder!.encodeTopK(row(sae.layer), WIDTH);
        compareSae(math, sae.forwards[forward], Array.from(top.ids, (id, i) => ({ id, activation: top.acts[i] })),
          saeProbes.map((probe) => saeProbeValue(probe.feature, row(sae.layer)).value));
      }
    }
    let atoms = 0;
    if (s !== null) {
      const expected = await fetchF32(`${base}/atoms.bin`);
      for (const [index, probe] of sProbes.entries()) {
        for (const [layer, direction] of await reader!.directions(probe.token_id)) {
          const start = (index * nLayers + layer) * d;
          atoms = Math.max(atoms, rel(direction, expected.subarray(start, start + d)));
        }
      }
    }

    // End to end: the same reply with every family live and the probes attached.
    const attached: ProbeInfo[] = [
      ...rProbes.map(({ word, token_id }) => ({
        family: "lens" as const, namespace: "jlens" as const, name: `jlens/${word}`, layers: r!.layers, intrinsic_dim: 1,
        feature_space: "R", word, token_id,
      })),
      ...saeProbes.map(({ name, feature }) => ({
        family: "sae" as const, name, layers: [feature.layer], intrinsic_dim: 1, feature_space: "sae",
        feature_id: Number(name.slice(4)), label: null, max_act: null,
      })),
    ];
    const compiler = {
      listProbes: () => attached,
      layerCount: () => nLayers,
      instrumentDescriptor: () => ({
        jlens: r === null ? null : { source: "reference-r", layers: r.layers },
        sae: saeWeights === null ? null : { source: saeWeights.source, layer: saeWeights.layer },
      }),
      instrumentRegistry: () => ({ lensSource: () => s === null ? null : "reference-s", saeFeature: (id: string) => feature(Number(id)), saeFeatureMetadata: () => ({}) }),
    } as unknown as InstrumentFamilyContext["compiler"];
    const instruments = { lensLiveEnabled: () => true, lensLiveLayers: () => null, saeLiveEnabled: () => true } as unknown as InstrumentFamilyContext["instruments"];
    const plan: MelatoninGenerationPlan = { ...prompt, sampling: { temperature: 0, max_tokens: reference.tokens.length } };
    const measurements = await generationMeasurements(
      { compiler, instruments, model: runtime.model, plan, readouts: resident, tokenText },
      { skipIds: runtime.contentSkipIds, decode: (id) => runtime.decode([id]) },
      [rlensFamily, () => reader === null ? null : slensReads(new Map(sProbes.map((probe) => [`slens/${probe.word}`, probe.token_id])), reader, { live: true }), saeFamily],
    );
    const plain = await streamMelatoninGeneration(runtime, plan, () => {});
    const rows: { tokenId: number | null; instruments: MeasurementsEnvelopeJSON["instruments"] | undefined }[] = [];
    const measured = await streamMelatoninGeneration(runtime, {
      ...plan, onRawToken: (row) => { rows.push({ tokenId: row.tokenId, instruments: row.measurements?.instruments }); },
    }, () => {}, () => false, measurements);
    const e2e = new Tally();
    const agreeing = rows.findIndex((row, index) => row.tokenId !== reference.tokens[index]);
    // The forward that parts the replies has still read the same text.
    for (const [index, { instruments: read }] of rows.slice(0, agreeing === -1 ? rows.length : agreeing + 1).entries()) {
      if (r !== null) {
        if (read?.lens?.readout === undefined) throw new Error(`token ${index} carries no lens readout`);
        compareR(e2e, r.forwards[index], read.lens.readout, reference.text);
        rProbes.forEach((probe, at) => {
          const reading = read.lens!.readings?.[`jlens/${probe.word}`];
          compareProbe(e2e, r.forwards[index].probes[at], {
            value: reading?.value ?? Number.NaN, center: reading?.depth?.center[0] ?? Number.NaN,
            spread: reading?.depth?.spread[0] ?? Number.NaN, perLayer: perLayer(reading, r.layers),
          });
        });
      }
      if (s !== null) {
        e2e.rows.s += 1;
        sProbes.forEach((probe, at) => {
          perLayer(read?.lens?.readings?.[`slens/${probe.word}`], allLayers).forEach((value, layer) => {
            e2e.worst("z", Math.abs(value - s.z[index][layer][at]) / scaleOfZ);
          });
        });
      }
      if (sae !== null) {
        if (read?.sae?.readout === undefined) throw new Error(`token ${index} carries no SAE readout`);
        compareSae(e2e, sae.forwards[index], read.sae.readout.features, saeProbes.map((probe) => read.sae!.readings?.[probe.name]?.value ?? Number.NaN));
      }
    }
    return {
      math: { ...math, atoms },
      e2e: { ...e2e, agreeing: agreeing === -1 ? rows.length : agreeing, tokens: reference.tokens.length },
      decodeTokPerS: { plain: plain.decodeTokensPerSecond, live: measured.decodeTokensPerSecond },
    };
  } finally {
    resident.free();
  }
}
