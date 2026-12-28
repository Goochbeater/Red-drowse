import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { selectHostedJlensLayers } from "./hosted-instrument-layers.mjs";
import { nativeLensModel, publishedLensModel } from "./hosted-native-models.mjs";

const repositoryRoot = resolve(import.meta.dirname, "../..");
const SHA256 = /^[0-9a-f]{64}$/;
const COMMIT = /^[0-9a-f]{40}$/;
const RELEASE_CORPUS_SCHEMA = "https://polythetic.ai/schemas/release-corpus-v2.json";
const RELEASE_CORPUS_ALGORITHM = "drowse-release-corpus-v1";
const MINIMUM_SAE_TOKENS = 50_000;
const MINIMUM_SAE_SEQUENCE = 128;
const NATIVE_LENS_CORPUS = JSON.parse(await readFile(
  resolve(repositoryRoot, "browser-runtime/release-corpus/native-lens-corpus.json"),
  "utf8",
));
const PUBLISHED_LENS_CORPUS = JSON.parse(await readFile(
  resolve(repositoryRoot, "browser-runtime/release-corpus/published-lens-corpus.json"),
  "utf8",
));
const ATTENTION_CORPUS = JSON.parse(await readFile(
  resolve(repositoryRoot, "browser-runtime/release-corpus/attention-corpus.json"),
  "utf8",
));

/** Instrument kinds whose publication and catalog admission run this policy (`--release`): the
 *  lenses and units drowse fits natively, the lenses Standard Logits publishes, a provider R lens
 *  for a model neither has one for, and the attention neurons fitted for every model
 *  (browser-runtime/attention). */
export const RELEASE_POLICY_KINDS = Object.freeze(["jlens", "slens", "units", "attention"]);

export async function validateReleaseInstrumentPack({
  directory,
  kind,
  instrumentManifest,
  vocabularyManifest = null,
  runtimeLock,
  modelLock,
  nativeLensCorpus = NATIVE_LENS_CORPUS,
  publishedLensCorpus = PUBLISHED_LENS_CORPUS,
  attentionCorpus = ATTENTION_CORPUS,
}) {
  if (kind === "attention") {
    const corpus = validateAttentionCorpus(attentionCorpus);
    await validateCorpusAttribution(directory, kind, [
      corpus.attributionApproval.attribution,
      ...attentionCorpus.datasets.flatMap(({ url, revision, license }) => [url, revision, license]),
    ]);
    return validateAttention(instrumentManifest, modelLock, corpus);
  }
  // A model drowse fits natively ships its own R and S lenses and units; a provider R lens is
  // only for the models it cannot fit (GPT-2, Pythia), and units only for those it can. A model
  // whose lenses are published by Standard Logits ships those.
  const published = publishedLensModel(modelLock) && kind !== "units";
  if (kind === "jlens" && providerInstrument(kind, instrumentManifest) && (nativeLensModel(modelLock) || published)) {
    throw new Error(`${modelLock.id}'s release R lens is ${published ? "the one Standard Logits publishes" : "drowse's native fit"}, not a provider lens`);
  }
  if ((kind === "slens" || kind === "units") && !nativeLensModel(modelLock) && !published) {
    throw new Error(`${modelLock.id} has no native ${kind === "slens" ? "S lens" : "units"} (drowse cannot fit it)`);
  }
  if (providerInstrument(kind, instrumentManifest)) {
    return validateProviderInstrument(
      kind,
      instrumentManifest,
      vocabularyManifest,
      modelLock,
    );
  }
  // R and S lenses and the units statistics are drowse's own artifacts, fitted natively on the
  // browser weights over the pinned lens corpus (release-corpus/native-lens-corpus.json); the
  // published lenses name theirs (release-corpus/published-lens-corpus.json).
  // Their release closure is the pinned corpus and its approved attribution review.
  if (kind === "jlens" || kind === "slens" || kind === "units") {
    const record = published ? publishedLensCorpus : nativeLensCorpus;
    const corpus = validateLensCorpus(record, published ? "published lens corpus" : "native lens corpus");
    await validateCorpusAttribution(directory, kind, [
      record.attributionApproval.attribution,
      record.dataset.url,
      record.dataset.license,
      record.corpusSpec,
    ]);
    return kind === "units"
      ? validateNativeUnits(instrumentManifest, modelLock, corpus)
      : validateLens(kind, instrumentManifest, vocabularyManifest, modelLock, corpus, published ? "published" : "native");
  }
  const root = resolve(directory, "packs", kind);
  const [
    releaseBytes,
    sourceBytes,
    licenseEvidenceBytes,
    generatorBytes,
  ] = await Promise.all([
    readRequired(resolve(root, "release-corpus.json"), "release corpus manifest"),
    readRequired(resolve(root, "release-corpus-source.json"), "release corpus source manifest"),
    readRequired(resolve(root, "release-license-evidence"), "release license evidence"),
    readFile(resolve(repositoryRoot, "webui/scripts/prepare_hosted_release_corpus.py")),
  ]);
  const release = parseJson(releaseBytes, "release corpus manifest");
  const source = parseJson(sourceBytes, "release corpus source manifest");
  validateReleaseCorpus({
    release,
    source,
    sourceBytes,
    generatorBytes,
    licenseEvidenceBytes,
  });
  if (kind === "sae") {
    return validateSae(instrumentManifest, release, modelLock);
  }
  throw new Error(`release policy does not support instrument kind ${String(kind)}`);
}

function providerInstrument(kind, manifest) {
  return kind === "sae"
    ? typeof manifest?.corpus_spec === "string" && manifest.corpus_spec.startsWith("provider:")
    : kind === "jlens" && manifest?.estimator_policy?.method === "provider_jacobian_lens";
}

// A drowse lens v7 manifest keeps its layers per residual site; hosted packs
// carry only the output site.
function lensLayers(manifest) {
  return manifest?.format_version === 7 && manifest?.sites?.out
    ? manifest.sites.out.layers
    : undefined;
}

function validateProviderInstrument(kind, manifest, vocabulary, modelLock) {
  if (kind === "sae") {
    if (
      manifest.d_model !== modelLock.hiddenSize ||
      !modelLock.layerMap.includes(manifest.layer) ||
      !positiveInteger(manifest.d_sae) ||
      manifest.activation !== "jump_relu"
    ) throw new Error("provider SAE does not match the runtime shape");
    return {
      source: "provider",
      layer: manifest.layer,
      features: manifest.d_sae,
      activation: manifest.activation,
    };
  }
  const expectedLayers = selectHostedJlensLayers(
    modelLock.layerMap,
    modelLock.hiddenSize,
  );
  if (
    manifest.d_model !== modelLock.hiddenSize ||
    manifest.model_layer_count !== modelLock.layerMap.length ||
    canonical(lensLayers(manifest)) !== canonical(expectedLayers) ||
    !positiveInteger(manifest.n_prompts) ||
    !positiveInteger(manifest.seq_len) ||
    !vocabulary || !Array.isArray(vocabulary.words) || vocabulary.words.length === 0
  ) throw new Error("the provider R lens does not match the runtime shape");
  return {
    source: "provider",
    prompts: manifest.n_prompts,
    sequenceLength: manifest.seq_len,
    layers: expectedLayers.length,
    words: vocabulary.words.length,
  };
}

/** The SAE builder's corpus closure: the approved release corpus manifest, its source manifest
 *  and license evidence, and the exact SAE corpus bytes. */
export async function validateReleaseCorpusInputs({
  releaseManifestPath,
  sourceManifestPath,
  licenseEvidencePath,
  corpusBytes,
}) {
  const [
    releaseBytes,
    sourceBytes,
    licenseEvidenceBytes,
    generatorBytes,
  ] = await Promise.all([
    readFile(releaseManifestPath),
    readFile(sourceManifestPath),
    readFile(licenseEvidencePath),
    readFile(resolve(repositoryRoot, "webui/scripts/prepare_hosted_release_corpus.py")),
  ]);
  const release = parseJson(releaseBytes, "release corpus manifest");
  const source = parseJson(sourceBytes, "release corpus source manifest");
  validateReleaseCorpus({
    release,
    source,
    sourceBytes,
    generatorBytes,
    licenseEvidenceBytes,
  });
  const output = release.outputs.sae;
  if (corpusBytes.byteLength !== output.bytes || sha256(corpusBytes) !== output.sha256) {
    throw new Error("release sae corpus bytes differ from the approved manifest");
  }
  return { releaseBytes, sourceBytes, licenseEvidenceBytes };
}

/** The SAE release corpus (prepare_hosted_release_corpus.py, schema 2): an approved, immutably
 *  identified source, its license review and evidence, and the generator that wrote it. */
function validateReleaseCorpus({
  release,
  source,
  sourceBytes,
  generatorBytes,
  licenseEvidenceBytes,
}) {
  exactKeys(release, [
    "$schema", "schemaVersion", "algorithm", "generatorSha256",
    "sourceManifestSha256", "source", "license", "selection", "outputs",
  ], "release corpus manifest");
  if (
    release.$schema !== RELEASE_CORPUS_SCHEMA ||
    release.schemaVersion !== 2 ||
    release.algorithm !== RELEASE_CORPUS_ALGORITHM
  ) throw new Error("release corpus manifest identity is invalid");
  digest(release.generatorSha256, "release corpus generator digest");
  digest(release.sourceManifestSha256, "release corpus source-manifest digest");
  if (release.generatorSha256 !== sha256(generatorBytes)) {
    throw new Error("release corpus was not produced by the checked-in generator");
  }
  if (release.sourceManifestSha256 !== sha256(sourceBytes)) {
    throw new Error("release corpus source-manifest digest differs");
  }

  exactKeys(source, [
    "$schema", "schemaVersion", "status", "blockers", "source", "license", "selection",
  ], "release corpus source manifest");
  if (
    source.schemaVersion !== 2 || source.status !== "approved" ||
    !Array.isArray(source.blockers) || source.blockers.length !== 0
  ) throw new Error("release corpus source is not approved");
  exactKeys(source.source, [
    "repository", "revision", "configuration", "split", "path", "url", "format",
    "textField", "sha256", "bytes", "rows",
  ], "release corpus source");
  if (!COMMIT.test(source.source?.revision ?? "") || !SHA256.test(source.source?.sha256 ?? "")) {
    throw new Error("release corpus source is not immutably identified");
  }
  if (
    !/^https:\/\//.test(source.source.url) ||
    !source.source.url.includes(source.source.revision) ||
    !positiveInteger(source.source.bytes) ||
    !positiveInteger(source.source.rows)
  ) throw new Error("release corpus source URL or extent is invalid");
  if (source.source?.split?.toLowerCase() === "test") {
    throw new Error("release corpus source cannot use a held-out test split");
  }
  exactKeys(source.license, [
    "declaredIdentifiers", "evidence", "attribution", "redistributionNotice",
    "reviewStatus", "reviewedBy", "reviewedAt",
  ], "release corpus license");
  exactKeys(source.license.evidence, ["url", "sha256", "bytes"], "release license evidence");
  if (
    source.license?.reviewStatus !== "approved" ||
    !nonempty(source.license.reviewedBy) ||
    !Number.isFinite(Date.parse(source.license.reviewedAt))
  ) throw new Error("release corpus license review is incomplete");
  if (
    !/^https:\/\//.test(source.license.evidence.url) ||
    !source.license.evidence.url.includes(source.source.revision) ||
    source.license?.evidence?.bytes !== licenseEvidenceBytes.byteLength ||
    source.license?.evidence?.sha256 !== sha256(licenseEvidenceBytes)
  ) throw new Error("release corpus license evidence differs from the approved closure");
  if (
    canonical(source.source) !== canonical(release.source) ||
    canonical(source.license) !== canonical(release.license) ||
    canonical(source.selection) !== canonical(release.selection)
  ) throw new Error("release corpus provenance differs from its approved source manifest");

  exactKeys(release.outputs, ["sae"], "release corpus outputs");
  exactKeys(release.outputs.sae, ["path", "sha256", "bytes", "documents", "characters"], "release corpus sae output");
  digest(release.outputs.sae.sha256, "release corpus sae digest");
  if (
    release.selection?.algorithm !== RELEASE_CORPUS_ALGORITHM ||
    !positiveInteger(release.selection.saeDocuments)
  ) throw new Error("release corpus selection does not meet instrument minimums");
  if (
    release.outputs.sae.path !== "sae-corpus.json" ||
    release.outputs.sae.documents !== release.selection.saeDocuments
  ) throw new Error("release corpus outputs do not close the approved selection");
}

function validateSae(manifest, release, modelLock) {
  if (
    manifest?.corpus_sha256 !== release.outputs.sae.sha256 ||
    manifest?.d_model !== modelLock.hiddenSize
  ) throw new Error("release SAE does not bind the approved corpus and runtime shape");
  const minimumFeatures = Math.min(modelLock.hiddenSize * 4, 8192);
  if (
    !positiveInteger(manifest.tokens_trained) || manifest.tokens_trained < MINIMUM_SAE_TOKENS ||
    !positiveInteger(manifest.seq_len) || manifest.seq_len < MINIMUM_SAE_SEQUENCE ||
    !positiveInteger(manifest.d_sae) || manifest.d_sae < minimumFeatures
  ) {
    throw new Error(
      `release SAE requires at least ${MINIMUM_SAE_TOKENS} trained tokens, ` +
      `${MINIMUM_SAE_SEQUENCE}-token sequences, and ${minimumFeatures} features`,
    );
  }
  return {
    corpusSha256: release.outputs.sae.sha256,
    sourceRevision: release.source.revision,
    tokensTrained: manifest.tokens_trained,
    sequenceLength: manifest.seq_len,
    features: manifest.d_sae,
  };
}


/** Every published native lens, units and attention pack carries the approved corpus attribution beside
 *  its record (`packs/<kind>/ATTRIBUTION.md`, written by build_hosted_packs.py or attention/pack.py): the
 *  review's text, each dataset's URL and its license, so the notice travels with the pack to Hugging Face. */
async function validateCorpusAttribution(directory, kind, lines) {
  const text = (await readRequired(
    resolve(directory, "packs", kind, "ATTRIBUTION.md"),
    `${kind} pack corpus attribution`,
  )).toString("utf8");
  for (const required of lines) {
    if (!text.includes(required)) {
      throw new Error(`the ${kind} pack's ATTRIBUTION.md does not carry the approved corpus attribution`);
    }
  }
}

/** The pinned corpus lenses are fitted on: an immutable dataset revision named by the
 *  corpus spec, its declared license, and an approved attribution review. No corpus text ships,
 *  but the packs are fitted on it, so a release waits for the review, as a release corpus did. */
function validateLensCorpus(record, label) {
  exactKeys(record, ["schemaVersion", "purpose", "corpusSpec", "dataset", "minimums", "attributionApproval"],
    label);
  const dataset = record.dataset ?? {};
  exactKeys(dataset, ["repository", "config", "revision", "license", "url"], `${label} dataset`);
  if (
    record.schemaVersion !== 1 || !COMMIT.test(dataset.revision ?? "") ||
    typeof record.corpusSpec !== "string" ||
    !record.corpusSpec.startsWith(`hf:${dataset.repository}/${dataset.config}@${dataset.revision};`) ||
    !nonempty(dataset.license) || !/^https:\/\//.test(dataset.url ?? "") ||
    !positiveInteger(record.minimums?.prompts) || !positiveInteger(record.minimums?.sequenceLength)
  ) throw new Error(`the ${label} is not immutably identified`);
  return {
    corpusSpec: record.corpusSpec,
    minimums: record.minimums,
    attributionApproval: approvedReview(record.attributionApproval, label),
  };
}

/** A person's approval of what a corpus' attribution says. */
function approvedReview(approval, label) {
  if (approval === null || typeof approval !== "object") {
    throw new Error(`the ${label}'s attribution review is not approved (attributionApproval is null)`);
  }
  exactKeys(approval, ["reviewStatus", "reviewedBy", "reviewedAt", "attribution"], `${label} attribution review`);
  if (
    approval.reviewStatus !== "approved" || !nonempty(approval.reviewedBy) ||
    !Number.isFinite(Date.parse(approval.reviewedAt)) || !nonempty(approval.attribution)
  ) throw new Error(`the ${label}'s attribution review is incomplete`);
  return approval;
}

/** The pinned text the attention neurons are fitted and named on: four datasets at immutable revisions. */
function validateAttentionCorpus(record) {
  exactKeys(record, ["schemaVersion", "purpose", "datasets", "minimums", "attributionApproval"], "attention corpus");
  for (const dataset of Array.isArray(record.datasets) ? record.datasets : []) {
    exactKeys(dataset, ["name", "repository", "config", "split", "revision", "first", "rows", "share", "license", "url"],
      "attention corpus dataset");
  }
  if (
    record.schemaVersion !== 1 || !Array.isArray(record.datasets) || record.datasets.length === 0 ||
    record.datasets.some(({ repository, revision, license, url }) =>
      !COMMIT.test(revision ?? "") || !nonempty(license) || url !== `https://huggingface.co/datasets/${repository}`) ||
    !positiveInteger(record.minimums?.documents) || !positiveInteger(record.minimums?.tokens)
  ) throw new Error("the attention corpus is not immutably identified");
  return { minimums: record.minimums, attributionApproval: approvedReview(record.attributionApproval, "attention corpus") };
}

/** A full-depth lens (PLAN.md): every layer of the family at both sites (R:out stops one
 *  short of the last block, whose read is the logit lens), split-half recorded at each, fitted
 *  over the pinned corpus. */
function validateLens(kind, manifest, vocabulary, modelLock, corpus, source) {
  const family = kind === "jlens" ? "R" : "S";
  const layers = modelLock.layerMap.map((_, index) => index);
  const expected = { out: family === "R" ? layers.slice(0, -1) : layers, mid: layers };
  const sites = manifest?.sites ?? {};
  if (
    manifest?.format_version !== 7 || manifest.kind !== family || manifest.dtype !== "float32" ||
    manifest.checkpoint !== false || manifest.corpus_spec !== corpus.corpusSpec ||
    manifest.corpus_hash_kind !== "token_ids_v1" ||
    manifest.d_model !== modelLock.hiddenSize || manifest.model_layer_count !== modelLock.layerMap.length ||
    manifest.estimator_policy?.direction !== (family === "R" ? "output" : "input") ||
    canonical(Object.keys(sites).sort()) !== canonical(["mid", "out"]) ||
    Object.entries(expected).some(([site, wanted]) =>
      canonical(sites[site]?.layers) !== canonical(wanted) ||
      canonical(Object.keys(sites[site]?.split_half ?? {}).map(Number).sort((a, b) => a - b)) !== canonical(wanted))
  ) {
    throw new Error(`the release ${family} lens is not a full-depth ${source} lens over the pinned lens corpus`);
  }
  const minimums = corpus.minimums;
  if (
    !positiveInteger(manifest.n_prompts) || manifest.n_prompts < minimums.prompts ||
    !positiveInteger(manifest.usable_prompt_count) || manifest.usable_prompt_count < minimums.prompts ||
    !positiveInteger(manifest.seq_len) || manifest.seq_len < minimums.sequenceLength
  ) {
    throw new Error(
      `a release ${family} lens requires at least ${minimums.prompts} documents of ${minimums.sequenceLength} tokens`,
    );
  }
  if (family === "R" && (!vocabulary || !Array.isArray(vocabulary.words) || vocabulary.words.length === 0)) {
    throw new Error("the release R lens has no browser vocabulary");
  }
  return {
    source,
    family,
    corpusSpec: manifest.corpus_spec,
    attributionApproval: corpus.attributionApproval,
    prompts: manifest.usable_prompt_count,
    sequenceLength: manifest.seq_len,
    layers: { out: expected.out.length, mid: expected.mid.length },
    ...(family === "R" ? { words: vocabulary.words.length } : {}),
  };
}

/** A units pack covers every layer and binds the lenses, statistics and neutral pass it averages. */
function validateNativeUnits(record, modelLock, corpus) {
  const binding = record?.binding ?? {};
  if (
    record?.format !== "drowse-units-pack-v1" || record.model_layer_count !== modelLock.layerMap.length ||
    record.d_model !== modelLock.hiddenSize ||
    Object.keys(record.layers ?? {}).length !== modelLock.layerMap.length ||
    [
      binding.r_lens_identity, binding.s_lens_identity, binding.embedding_statistics_sha256,
      binding.neutral?.sha256, binding.neutral?.rows_sha256,
    ]
      .some((digest) => typeof digest !== "string" || !SHA256.test(digest))
  ) {
    throw new Error("the release units pack does not cover every layer or bind its lenses and neutral pass");
  }
  return {
    source: "native", layers: modelLock.layerMap.length, nullRank: record.null?.rank,
    attributionApproval: corpus.attributionApproval,
  };
}

/** An attention pack covers every layer: fitted neurons where attention has none of its own, and
 *  what its own were seen with where it has (a Gated DeltaNet layer's QK neurons). */
function validateAttention(record, modelLock, corpus) {
  const fitted = Object.keys(record?.layers ?? {});
  const own = Object.keys(record?.matches ?? {});
  if (
    record?.format !== "drowse-attention-v1" || record.model_layer_count !== modelLock.layerMap.length ||
    record.d_model !== modelLock.hiddenSize ||
    canonical([...fitted, ...own].map(Number).sort((a, b) => a - b)) !== canonical(modelLock.layerMap.map((_, index) => index))
  ) throw new Error("the release attention pack does not cover every layer");
  const { documents, tokens } = record.text ?? {};
  if (!(documents >= corpus.minimums.documents) || !(tokens >= corpus.minimums.tokens)) {
    throw new Error(
      `a release attention pack is fitted on at least ${corpus.minimums.documents} passages of ${corpus.minimums.tokens} tokens`,
    );
  }
  return {
    source: "fitted", layers: { fitted: fitted.length, own: own.length }, documents, tokens,
    attributionApproval: corpus.attributionApproval,
  };
}

function parseJson(bytes, label) {
  try {
    return JSON.parse(bytes.toString("utf8"));
  } catch {
    throw new Error(`${label} is not valid UTF-8 JSON`);
  }
}

async function readRequired(path, label) {
  try {
    return await readFile(path);
  } catch (error) {
    if (error?.code === "ENOENT") throw new Error(`${label} is missing from the instrument pack`);
    throw error;
  }
}

function exactKeys(value, expected, label) {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    throw new Error(`${label} must be an object`);
  }
  const actual = Object.keys(value).sort();
  const wanted = [...expected].sort();
  if (actual.length !== wanted.length || actual.some((key, index) => key !== wanted[index])) {
    throw new Error(`${label} has unknown or missing fields`);
  }
}

function digest(value, label) {
  if (typeof value !== "string" || !SHA256.test(value)) throw new Error(`${label} is invalid`);
}

function positiveInteger(value) {
  return Number.isSafeInteger(value) && value > 0;
}

function nonempty(value) {
  return typeof value === "string" && value.length > 0;
}

function sha256(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function canonical(value) {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`;
  return `{${Object.entries(value)
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
    .join(",")}}`;
}

export const releaseInstrumentMinimums = Object.freeze({
  saeTokens: MINIMUM_SAE_TOKENS,
  saeSequence: MINIMUM_SAE_SEQUENCE,
});
