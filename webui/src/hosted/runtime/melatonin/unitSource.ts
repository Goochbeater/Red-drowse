// Unit atoms (`L8/n344`, `L20/Q17`) and `slens/` atoms for steering on melatonin: the compiler's
// unit program source, read off the core pack's neutral unit statistics, the S-lens pack and the
// model melatonin holds.
//
// melatonin has no unit sites (the block-sites surface), but a steering expression's unit terms
// need only what native composes them from: the unit's neutral mean and reading scale (the core
// pack's `neuron_mean`/`neuron_scale`/`head_mean`/`head_scale`), its dimensions (read off those
// tensors' shapes), and for a neuron push its write `s · γ_out ⊙ W_down[:, n]` (native
// `neuron_write`: centred under LayerNorm, times the MLP output norm's gain where one sits before
// the residual add, as Gemma 3's post-feedforward norm). The layer scalar `s` is 1 on every
// family the catalog serves. An `slens/<word>` atom (or probe) is `{L: K_L ẽ_v}` over the S lens's
// `out` layers (native `register_input_direction`, `slensReads.ts`), its token resolved as native
// `resolve_token(word, family="S")` and refused when the S mask drops it; its probe digest binds
// the S lens, the centring out means at its layers and the mask (`slensIdentity`).

import type { MelatoninModel } from "@stdlogits/melatonin";
import type { SteeringExpression } from "../steeringExpression";
import { UnsupportedBlockError } from "../modelBackend";
import { namesMlpNeuron, parseUnit } from "../units/unitReader";
import { readingScales } from "../units/scales";
import { centreDigest } from "../units/probeDigest";
import type { BrowserUnitProgramSource, UnitDims } from "../units/unitProgram";
import type { UnitsPackSource } from "../units/unitsService";
import { requireSLens, SlensReader, slensSource } from "./slensReads";

/** The slice of a loaded melatonin model the unit source reads. */
export type UnitWeightsPort = Pick<MelatoninModel, "info" | "neuronWeights" | "normSites" | "normWeights"> &
  Partial<Pick<MelatoninModel, "embedRows" | "ovWeights" | "sites">>;

const LAYER_NORM_FAMILIES = new Set(["gpt2", "gpt_neox"]);

export interface MelatoninUnitSourceOptions {
  /** The session's model id (an S refusal names it). */
  modelId?: string;
  /** Native `resolve_token(word, family="S")` (`sTokenResolver` over the model's tokenizer); without
   *  it `slens/` atoms refuse. */
  resolveToken?: (word: string) => Promise<number>;
}

export async function melatoninUnitSource(
  model: UnitWeightsPort,
  packs: Pick<UnitsPackSource, "statistics"> & Partial<Pick<UnitsPackSource, "band" | "lens" | "means" | "embeddingStatistics">>,
  options: MelatoninUnitSourceOptions = {},
): Promise<BrowserUnitProgramSource> {
  const layerCount = model.info.num_layers;
  const { statistics, absent } = await packs.statistics();
  const dims = statistics === null ? null : unitDims(statistics, layerCount, model);
  const refusal = statistics === null
    ? absent ?? "the core pack carries no neutral unit statistics"
    : dims === null ? "the core pack's neutral unit statistics do not fit this model's layers" : null;
  const writes = new Map<string, Float32Array>();
  const ovWrites = new Map<string, Float32Array>();
  const sites = new Set(model.normSites());
  const centred = LAYER_NORM_FAMILIES.has(model.info.model_type);
  const write = async (layer: number, index: number): Promise<Float32Array> => {
    const weights = await model.neuronWeights(layer, [index]);
    const column = Float32Array.from(weights.down.subarray(0, weights.dModel));
    if (centred) {
      const mean = column.reduce((sum, value) => sum + value, 0) / column.length;
      for (let d = 0; d < column.length; d += 1) column[d] -= mean;
    }
    const site = `blocks.${layer}.mlp.post_norm`;
    if (sites.has(site)) {
      const gain = (await model.normWeights(site)).weight;
      for (let d = 0; d < column.length; d += 1) column[d] *= gain[d];
    }
    return column;
  };
  const writeOv = async (layer: number, index: number): Promise<Float32Array> => {
    if (!model.ovWeights) {
      throw new UnsupportedBlockError("OV neuron writes require a melatonin build with ovWeights");
    }
    const weights = await model.ovWeights(layer, [index]);
    const column = Float32Array.from(weights.o.subarray(0, weights.dModel));
    if (centred) {
      const mean = column.reduce((sum, value) => sum + value, 0) / column.length;
      for (let d = 0; d < column.length; d += 1) column[d] -= mean;
    }
    const site = `blocks.${layer}.attn.post_norm`;
    if (sites.has(site)) {
      const gain = (await model.normWeights(site)).weight;
      for (let d = 0; d < column.length; d += 1) column[d] *= gain[d];
    }
    return column;
  };
  // `slens/` atoms: the S reader is built on first use (the S pack's matrices and statistics are
  // fetched then), each word's atom once.
  const modelId = options.modelId ?? "this model";
  let reader: SlensReader | null = null;
  const sReader = (): SlensReader => {
    if (reader !== null) return reader;
    const { band, lens, means, embeddingStatistics } = packs;
    if (band === undefined || lens === undefined || means === undefined || embeddingStatistics === undefined || model.embedRows === undefined) {
      throw new UnsupportedBlockError("slens/ atoms need the S-lens pack and the model's embedding rows, which this session does not read");
    }
    const embedRows = model.embedRows.bind(model);
    const pack = { band, lens, means, embeddingStatistics };
    requireSLens(pack, modelId);
    reader = new SlensReader(slensSource(pack, { info: model.info, embedRows, normSites: () => model.normSites(), normWeights: (site) => model.normWeights(site) })!);
    return reader;
  };
  const atoms = new Map<string, { tokenId: number; directions: ReadonlyMap<number, Float32Array> }>();
  let identity: { lens: string; mask: string; means: Float32Array } | null = null;
  const prepareSlens = async (word: string) => {
    const s = sReader();
    if (!atoms.has(word)) {
      if (options.resolveToken === undefined) throw new UnsupportedBlockError("slens/ atoms need the model's tokenizer");
      const tokenId = await options.resolveToken(word);
      await s.requireKept(word, tokenId);
      atoms.set(word, { tokenId, directions: await s.directions(tokenId) });
    }
    if (identity === null) {
      const [means, statistics] = await Promise.all([s.source.outMeans(), s.source.statistics()]);
      identity = { lens: s.source.identity, mask: statistics.maskDigest, means };
    }
  };
  return {
    spec: refusal === null ? dims : null,
    refusal,
    layerCount,
    statistics: refusal === null ? statistics : null,
    scales: refusal === null && statistics !== null && dims !== null ? readingScales(statistics, dims, layerCount) : null,
    neuronWrite: (layer, index) => writes.get(`${layer}:${index}`) ?? null,
    ovWrite: (layer, index) => ovWrites.get(`${layer}:${index}`) ?? null,
    slensAtom: (word) => atoms.get(word) ?? null,
    slensIdentity: (layers) => identity === null
      ? null
      : { lens: identity.lens, centre: centreDigest(identity.means, model.info.hidden_size, layers), mask: identity.mask },
    async prepare(parsed: SteeringExpression) {
      for (const term of parsed.terms) {
        for (const atom of [term.selector.base, term.selector.onto]) {
          if (atom === null) continue;
          if (atom.namespace === "slens") {
            await prepareSlens(atom.concept);
            continue;
          }
          if (!namesMlpNeuron(atom) || term.ablation || dims === null || refusal !== null) continue;
          const ref = parseUnit(`${atom.namespace}/${atom.concept}`, dims, layerCount);
          // (What is fitted to the attention needs the model's unit sites, and the units service's source over them.)
          if (ref.fitted) continue;
          const key = `${ref.layer}:${ref.index}`;
          if (ref.kind === "ov") {
            if (!ovWrites.has(key)) ovWrites.set(key, await writeOv(ref.layer, ref.index));
          } else {
            if (!writes.has(key)) writes.set(key, await write(ref.layer, ref.index));
          }
        }
      }
    },
    async prepareProbe(selector: string) {
      const trimmed = selector.trim();
      if (trimmed.startsWith("slens/")) await prepareSlens(trimmed.slice("slens/".length));
    },
  };
}

/** `[L·F]` neuron and `[Σ H_l]`/`[Σ H_l·hd_l]` head statistics → `UnitDims` (preserving hybrid
 *  per-layer specs when `model.sites()` exposes heterogeneous or gated layers), or null when they
 *  do not fit the model's layers. */
function unitDims(
  statistics: { neuronMean: ArrayLike<number>; headScale: ArrayLike<number>; headMean: ArrayLike<number> },
  layerCount: number,
  model?: Pick<UnitWeightsPort, "sites">,
): UnitDims | null {
  const dFF = statistics.neuronMean.length / layerCount;
  if (!Number.isSafeInteger(dFF) || dFF <= 0) return null;
  if (typeof model?.sites === "function") {
    const sites = new Map(model.sites().map((site) => [site.name, site]));
    const width = (shape: readonly number[] | undefined) => (shape ?? []).reduce((a, b) => a * b, 1);
    const perLayer = [];
    let totalHeads = 0;
    let totalZ = 0;
    let valid = true;
    for (let l = 0; l < layerCount; l += 1) {
      const z = sites.get(`blocks.${l}.attn.z`);
      if (!z) { valid = false; break; }
      const isDeltaNet = sites.has(`blocks.${l}.attn.conv_out`) || sites.has(`blocks.${l}.attn.query_key`);
      const zPre = sites.get(`blocks.${l}.attn.z_pre_gate`);
      const vSite = sites.get(`blocks.${l}.attn.v`);
      const oSite = sites.get(`blocks.${l}.attn.o`);
      const kSite = sites.get(`blocks.${l}.attn.k_rot`) ?? sites.get(`blocks.${l}.attn.k`);
      const headDim =
        (zPre?.unit_width ?? 0) > 1 ? zPre!.unit_width!
        : (vSite?.unit_width ?? 0) > 1 ? vSite!.unit_width!
        : (oSite?.unit_width ?? 0) > 1 ? oSite!.unit_width!
        : (z.unit_width ?? 0);
      const zWidth = width(z.shape);
      if (headDim < 1 || zWidth % headDim !== 0) { valid = false; break; }
      const nHeads = zWidth / headDim;
      const nKvHeads = kSite && width(kSite.shape) % headDim === 0 ? width(kSite.shape) / headDim : nHeads;
      const mixerGated = isDeltaNet || sites.has(`blocks.${l}.attn.gate`);
      perLayer.push({
        mixerKind: isDeltaNet ? ("deltanet" as const) : ("attention" as const),
        deltanet: isDeltaNet,
        mixerGated,
        dFF,
        nHeads,
        nKvHeads,
        headDim,
        keyDim: headDim,
      });
      totalHeads += nHeads;
      totalZ += zWidth;
    }
    if (valid && totalHeads === statistics.headScale.length && totalZ === statistics.headMean.length) {
      const first = perLayer[0];
      const hasGatedMixer = perLayer.some((l) => l.mixerGated);
      const heterogeneous = hasGatedMixer || perLayer.some((l) => l.deltanet !== first.deltanet || l.nHeads !== first.nHeads || l.headDim !== first.headDim);
      return {
        dFF,
        nHeads: first.nHeads,
        nKvHeads: first.nKvHeads,
        headDim: first.headDim,
        ...(heterogeneous ? { layers: perLayer, hasGatedMixer } : {}),
      };
    }
  }
  const nHeads = statistics.headScale.length / layerCount;
  const headDim = nHeads > 0 ? statistics.headMean.length / (layerCount * nHeads) : 0;
  return [dFF, nHeads, headDim].every((value) => Number.isSafeInteger(value) && value > 0)
    ? { dFF, nHeads, headDim }
    : null;
}
