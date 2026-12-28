// Full-depth lens and units packs (PLAN.md): which files install with a pack, which are fetched on
// first read, how a fetched layer joins its install, and how the registry reads a layer it does
// not hold yet.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  optimizeDeps: { noDiscovery: true, include: [] },
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});

const sha = (bytes) => createHash("sha256").update(bytes).digest("hex");

function safetensors(tensors, metadata) {
  const header = metadata === undefined ? {} : { __metadata__: metadata };
  let offset = 0;
  const parts = [];
  for (const [name, { shape, data }] of Object.entries(tensors)) {
    const half = data instanceof Uint16Array;
    const bytes = new Uint8Array(half ? data.buffer : new Float32Array(data).buffer);
    header[name] = { dtype: half ? "F16" : "F32", shape, data_offsets: [offset, offset + bytes.length] };
    offset += bytes.length;
    parts.push(bytes);
  }
  let json = JSON.stringify(header);
  while ((json.length + 8) % 8 !== 0) json += " ";
  const prefix = new Uint8Array(8);
  new DataView(prefix.buffer).setUint32(0, json.length, true);
  return new Uint8Array(Buffer.concat([prefix, Buffer.from(json), ...parts.map((part) => Buffer.from(part))]));
}

/** A v8 shard's tensors: `values` (whole numbers) in fp16 over a power of two per column. */
function halved(name, d, values) {
  const scale = Array.from({ length: d }, (_, column) => 2 ** (3 * column - 4));
  return {
    [name]: { shape: [d, d], data: Uint16Array.from(values, (value, index) => float16Bits(value / scale[index % d])) },
    column_scale: { shape: [d], data: scale },
  };
}

let float16Bits;
try {
  ({ float16Bits } = await server.ssrLoadModule("/src/hosted/runtime/units/nodeReplay.ts"));
  const {
    lensReadoutLayers,
    packFileResidency,
    packInstallCovers,
    packInstallFiles,
    packLayerShard,
  } = await server.ssrLoadModule("/src/hosted/runtime/optionalPackCompatibility.ts");
  const { BrowserInstrumentRegistry } = await server.ssrLoadModule(
    "/src/hosted/runtime/browserInstrumentPacks.ts",
  );

  // The live readout's layers: today's rule, evenly spaced over the blocks before the last.
  assert.deepEqual(lensReadoutLayers([...Array(18).keys()], 640), [0, 2, 5, 7, 9, 11, 14, 16]);
  assert.deepEqual(lensReadoutLayers([...Array(5).keys()], 64), [0, 1, 2, 3]);
  assert.deepEqual(lensReadoutLayers([...Array(36).keys()], 2560), [0, 5, 10, 15, 19, 24, 29, 34]);
  assert.throws(() => lensReadoutLayers([0], 64), /block before the last/u);

  const identity = { runtimeIdentity: { model: { layerMap: [0, 1, 2, 3, 4], hiddenSize: 4 } } };
  const jlens = { kind: "jlens" };
  assert.deepEqual(packLayerShard(jlens, "packs/jlens/mid.layer-3.safetensors"), { kind: "lens", site: "mid", layer: 3 });
  assert.equal(packLayerShard(jlens, "packs/jlens/layers.safetensors"), null);
  assert.equal(packLayerShard(jlens, "packs/slens/out.layer-3.safetensors"), null, "a shard sits in its kind's directory");
  assert.equal(packLayerShard(jlens, "packs/jlens/out.layer-03.safetensors"), null);
  assert.deepEqual(
    packLayerShard({ kind: "units" }, "packs/units/contrast.layer-12.safetensors"),
    { kind: "units", part: "contrast", layer: 12 },
  );
  assert.equal(packLayerShard({ kind: "sae" }, "packs/sae/out.layer-1.safetensors"), null);
  // R:out at the readout layers installs; every other layer and every S and units layer waits.
  assert.equal(packFileResidency(jlens, identity, "packs/jlens/out.layer-0.safetensors"), "install");
  assert.equal(packFileResidency(jlens, identity, "packs/jlens/mid.layer-0.safetensors"), "on_demand");
  assert.equal(packFileResidency({ kind: "slens" }, identity, "packs/slens/out.layer-0.safetensors"), "on_demand");
  assert.equal(packFileResidency({ kind: "slens" }, identity, "packs/slens/embedding-statistics.safetensors"), "install");
  assert.equal(packFileResidency({ kind: "units" }, identity, "packs/units/reads.layer-0.safetensors"), "on_demand");

  // A tiny full-depth R pack: d = 4, five blocks; out L0..3, mid L0..4.
  const d = 4;
  const layerMap = [0, 1, 2, 3, 4];
  const files = new Map();
  const site = (name, layers) => {
    const entry = { layers, tensor_files: {}, tensor_sha256: {} };
    for (const layer of layers) {
      const bytes = safetensors({
        [`layer_${layer}`]: { shape: [d, d], data: Array.from({ length: d * d }, (_, i) => layer * 100 + i + (name === "mid" ? 50 : 0)) },
      });
      const path = `packs/jlens/${name}.layer-${layer}.safetensors`;
      files.set(path, bytes);
      entry.tensor_files[String(layer)] = `${name}.layer-${layer}.safetensors`;
      entry.tensor_sha256[String(layer)] = sha(bytes);
    }
    return entry;
  };
  const variant = {
    id: "fixture-q0f32",
    modelIdentitySha256: "e".repeat(64),
    runtimeIdentitySha256: "b".repeat(64),
    runtimeIdentity: { model: { layerMap, hiddenSize: d, sourceRevision: "f".repeat(40) }, engine: { engine: "melatonin" } },
  };
  const manifest = {
    format_version: 7, kind: "R", sites: { out: site("out", [0, 1, 2, 3]), mid: site("mid", layerMap) },
    estimator_policy: {}, n_prompts: 64, d_model: d, dtype: "float32", corpus_spec: "fixture",
    corpus_sha256: "0".repeat(64), seq_len: 128, dim_batch: 256, corpus_hash_kind: "token_ids_v1",
    raw_corpus_sha256: null, raw_prompt_count: null, usable_prompt_count: 64, model_layer_count: 5,
    model_fingerprint: variant.modelIdentitySha256, model_source_fingerprint: variant.runtimeIdentity.model.sourceRevision,
    checkpoint: false, consumed_prefix_sha256: null,
  };
  files.set("packs/jlens/manifest.json", new TextEncoder().encode(JSON.stringify(manifest)));
  const vocabulary = safetensors({ unembedding: { shape: [1, d], data: [1, 0, 0, 0] } });
  files.set("packs/jlens/browser-vocabulary.safetensors", vocabulary);
  files.set("packs/jlens/browser-vocabulary.json", new TextEncoder().encode(JSON.stringify({
    format: "drowse-jlens-vocabulary-v2", hidden_size: d, tensor_file: "browser-vocabulary.safetensors",
    tensor_sha256: sha(vocabulary), words: [{ word: "yes", row: 0, token_id: 7 }],
  })));
  const catalogFiles = [...files].map(([path, bytes]) => ({
    path, role: "instrument", url: `https://huggingface.co/x/y/resolve/${"a".repeat(40)}/${path}`,
    revision: "a".repeat(40), bytes: bytes.byteLength, sha256: sha(bytes),
  }));
  const pack = {
    id: "fixture-jlens", kind: "jlens", displayName: "fixture R lens",
    modelIdentitySha256: variant.modelIdentitySha256, files: catalogFiles,
  };
  const installs = packInstallFiles(pack, variant).map((file) => file.path).sort();
  assert.deepEqual(installs, [
    "packs/jlens/browser-vocabulary.json", "packs/jlens/browser-vocabulary.safetensors",
    "packs/jlens/manifest.json", "packs/jlens/out.layer-0.safetensors", "packs/jlens/out.layer-1.safetensors",
    "packs/jlens/out.layer-2.safetensors", "packs/jlens/out.layer-3.safetensors",
  ]);
  const installHashes = packInstallFiles(pack, variant).map((file) => file.sha256);
  assert.equal(packInstallCovers(pack, variant, installHashes), true);
  assert.equal(packInstallCovers(pack, variant, installHashes.slice(1)), false, "an install holds every install file");
  assert.equal(packInstallCovers(pack, variant, [...installHashes, catalogFiles.at(-1).sha256]), true);
  assert.equal(packInstallCovers(pack, variant, [...installHashes, "9".repeat(64)]), false);

  const artifact = (file) => ({ manifest: file, file: new File([files.get(file.path)], file.path) });
  const fetched = [];
  const load = (fetchFile) => BrowserInstrumentRegistry.load({
    model: { id: "fixture" },
    variant,
    requiredCorePack: { files: [] },
    contextTokens: 2048,
    adapter: {},
    artifacts: [],
    optionalPacks: [{
      pack,
      artifacts: packInstallFiles(pack, variant).map(artifact),
      ...(fetchFile === undefined ? {} : { fetchFile }),
    }],
    activationSpool: {},
    signal: new AbortController().signal,
    onDeviceLost() {},
  });
  let registry = await load(async (file, signal) => {
    signal.throwIfAborted();
    fetched.push(file.path);
    return new File([files.get(file.path)], file.path);
  });
  const signal = new AbortController().signal;
  assert.deepEqual(registry.descriptor().jlens.layers, [0, 1, 2, 3], "the readout's layers stay resident");
  assert.deepEqual(registry.lensSiteLayers("R", "mid"), layerMap);
  assert.equal(registry.lensSplit("R"), false);
  const out2 = await registry.lensMatrix("R", "out", 2, "write", signal);
  assert.equal(await registry.lensMatrix("R", "out", 2, "read", signal), out2, "v7's one matrix serves both inputs");
  assert.equal(out2[0], 200);
  assert.deepEqual(fetched, [], "a readout layer is never fetched");
  const [mid4, again] = await Promise.all([
    registry.lensMatrix("R", "mid", 4, "write", signal),
    registry.lensMatrix("R", "mid", 4, "read", signal),
  ]);
  assert.equal(mid4[1], 451);
  assert.equal(again, mid4);
  assert.deepEqual(fetched, ["packs/jlens/mid.layer-4.safetensors"], "one fetch per layer, then the cache");
  assert.equal(await registry.lensMatrix("R", "out", 4, "write", signal), null, "R:out holds no last block: an absent half");
  await assert.rejects(registry.lensMatrix("S", "out", 0, "write", signal), { code: "SLENS_PACK_UNAVAILABLE" });
  const [source] = registry.jlensSources();
  assert.deepEqual(Object.keys(source.summary.coverage.sites), ["out", "mid"]);
  assert.deepEqual(source.summary.coverage.sites.mid.layers, layerMap);

  // Readers share a layer's fetch: one giving up leaves it to the other; the last giving up
  // aborts the fetch itself.
  let release;
  let fetchSignal;
  const gated = await load(async (file, fetchAbort) => {
    fetchSignal = fetchAbort;
    await new Promise((resolve) => { release = resolve; });
    fetchAbort.throwIfAborted();
    return new File([files.get(file.path)], file.path);
  });
  const quitter = new AbortController();
  const first = gated.lensMatrix("R", "mid", 2, "write", quitter.signal);
  const second = gated.lensMatrix("R", "mid", 2, "read", signal);
  await new Promise((resolve) => setTimeout(resolve, 10));
  quitter.abort(new Error("reader left"));
  await assert.rejects(first, /reader left/u);
  assert.equal(fetchSignal.aborted, false, "another reader still waits");
  release();
  assert.equal((await second)[0], 250);
  const lone = new AbortController();
  const abandoned = gated.lensMatrix("R", "mid", 3, "write", lone.signal);
  await new Promise((resolve) => setTimeout(resolve, 10));
  lone.abort(new Error("gone"));
  await assert.rejects(abandoned, /gone/u);
  assert.equal(fetchSignal.aborted, true, "the last reader leaving aborts the fetch");
  // A reader arriving while the aborted fetch is still settling starts its own.
  const abortedRelease = release;
  const comeback = gated.lensMatrix("R", "mid", 3, "write", signal);
  await new Promise((resolve) => setTimeout(resolve, 10));
  assert.equal(fetchSignal.aborted, false, "the next reader does not join the aborted fetch");
  abortedRelease();
  release();
  assert.equal((await comeback)[0], 350);

  const offline = await load(undefined);
  await assert.rejects(offline.lensMatrix("R", "mid", 0, "write", signal), { code: "INSTRUMENT_PACK_LAYER_UNAVAILABLE" });

  // A fetched file that is not the catalog's refuses.
  const lying = await load(async (file) => new File([new Uint8Array(file.bytes + 1)], file.path));
  await assert.rejects(lying.lensMatrix("R", "mid", 1, "write", signal), { code: "INSTRUMENT_PACK_ARTIFACT_MISMATCH" });
  console.log("ok - hosted pack residency: install set, on-demand layers, fetch once, refusals");

  // Lens format v8: a matrix per input at each place, each shard naming its place and bundle.
  {
    const bundleMeta = {
      format: "stdlogits.lens.v1", rules: "relp", rules_hash: "r1", kind: "RS", target_layer: null, skip_first: 16,
      doc_weighting: "positions", n_docs: 64, split_half: {}, d_model: d, n_layers: 5,
      extra: { corpus: { spec: "fixture", sha256: "0".repeat(64), documents: 64, sequence_length: 128 } },
    };
    const bundleSha = "7".repeat(64);
    // Every (family, site, input, layer) has its own first entry.
    const first = (family, name, input, layer) =>
      (family === "S" ? 1000 : 0) + (name === "mid" ? 500 : 0) + (input === "read" ? 100 : 0) + layer * 10 + 1;
    const matrix = (family, name, input, layer) =>
      Array.from({ length: d * d }, (_, i) => first(family, name, input, layer) + i);
    const v8Pack = (family, { change = () => {}, shard = () => {} } = {}) => {
      const kind = family === "R" ? "jlens" : "slens";
      const root = `packs/${kind}`;
      const held = new Map();
      const sites = {};
      for (const [name, layers] of [["out", family === "R" ? [0, 1, 2, 3] : layerMap], ["mid", layerMap]]) {
        const entry = { layers, split_half: Object.fromEntries(layers.map((layer) => [String(layer), 0.25])) };
        for (const input of ["write", "read"]) {
          const table = { tensor_files: {}, tensor_sha256: {} };
          for (const layer of layers) {
            const meta = {
              ...bundleMeta, kind: family,
              extra: { site: name, input, layer, bundle_sha256: bundleSha },
            };
            const metadata = { format: "stdlogits.lens.v1" };
            if (name === "mid" && input === "read" && layer === 1) shard(meta, metadata);
            const file = `${name}.${input}.layer-${layer}.safetensors`;
            const bytes = safetensors(
              halved(`layer_${layer}`, d, matrix(family, name, input, layer)),
              { ...metadata, meta: JSON.stringify(meta) },
            );
            held.set(`${root}/${file}`, bytes);
            table.tensor_files[String(layer)] = file;
            table.tensor_sha256[String(layer)] = sha(bytes);
          }
          entry[input] = table;
        }
        sites[name] = entry;
      }
      const manifest = {
        format: "drowse-lens-pack", format_version: 8, kind: family, dtype: "float16", d_model: d,
        n_prompts: 64, seq_len: 128, model_fingerprint: variant.modelIdentitySha256,
        model_source_fingerprint: variant.runtimeIdentity.model.sourceRevision, model_layer_count: 5,
        bundle: { sha256: bundleSha, meta: structuredClone(bundleMeta) },
        readout: { law: "canonical", rslens: "1.1.0" }, sites,
      };
      change(manifest);
      held.set(`${root}/manifest.json`, new TextEncoder().encode(JSON.stringify(manifest)));
      if (family === "R") {
        for (const name of ["browser-vocabulary.json", "browser-vocabulary.safetensors"]) {
          held.set(`${root}/${name}`, files.get(`packs/jlens/${name}`));
        }
      } else {
        const statisticsBytes = safetensors({ mean_E: { shape: [d], data: [0, 0, 0, 0] }, sigma_E: { shape: [d, d], data: new Array(d * d).fill(0) } });
        const mask = new Uint8Array(4);
        held.set(`${root}/embedding-statistics.safetensors`, statisticsBytes);
        held.set(`${root}/embedding-mask.bin`, mask);
        held.set(`${root}/embedding-statistics.json`, new TextEncoder().encode(JSON.stringify({
          format: "drowse-s-embedding-statistics-v1", runtime_identity_sha256: variant.modelIdentitySha256, d_emb: d,
          vocab_rows: 8, embedding_scale: 1, mask: { source: "x", detail: "x", kept: 1 }, tokenizer_fingerprint: "x",
          tensor_file: "embedding-statistics.safetensors", tensor_sha256: sha(statisticsBytes),
          mask_file: "embedding-mask.bin", mask_file_sha256: sha(mask), mask_words: 1, mask_digest: "tokenizer",
        })));
      }
      const packFiles = [...held].map(([path, bytes]) => ({
        path, role: "instrument", url: `https://huggingface.co/x/y/resolve/${"a".repeat(40)}/${path}`,
        revision: "a".repeat(40), bytes: bytes.byteLength, sha256: sha(bytes),
      }));
      return {
        held,
        pack: {
          id: `fixture-${kind}`, kind, displayName: `fixture ${family} lens`,
          modelIdentitySha256: variant.modelIdentitySha256, files: packFiles,
        },
      };
    };
    const fetchedShards = [];
    const loadV8 = (...packs) => BrowserInstrumentRegistry.load({
      model: { id: "fixture" }, variant, requiredCorePack: { files: [] }, contextTokens: 2048, adapter: {},
      artifacts: [],
      optionalPacks: packs.map(({ pack, held }) => {
        const artifactOf = (file) => ({ manifest: file, file: new File([held.get(file.path)], file.path) });
        return {
          pack,
          artifacts: packInstallFiles(pack, variant).map(artifactOf),
          fetchFile: async (file) => {
            fetchedShards.push(file.path);
            return artifactOf(file).file;
          },
        };
      }),
      activationSpool: {}, signal: new AbortController().signal, onDeviceLost() {},
    });

    const r = v8Pack("R");
    const s = v8Pack("S");
    assert.deepEqual(
      packLayerShard(jlens, "packs/jlens/mid.read.layer-3.safetensors"),
      { kind: "lens", site: "mid", layer: 3, input: "read" },
    );
    assert.equal(packLayerShard(jlens, "packs/jlens/mid.both.layer-3.safetensors"), null);
    assert.deepEqual(
      packInstallFiles(r.pack, variant).map((file) => file.path).filter((path) => path.includes("layer-")),
      [0, 1, 2, 3].map((layer) => `packs/jlens/out.write.layer-${layer}.safetensors`),
      "only the readout's `write` shards install",
    );
    assert.equal(packFileResidency({ kind: "slens" }, identity, "packs/slens/out.write.layer-0.safetensors"), "on_demand");

    registry = await loadV8(r, s);
    assert.equal(registry.lensSplit("R"), true);
    assert.equal(registry.lensSplit("S"), true);
    for (const family of ["R", "S"]) {
      for (const name of ["out", "mid"]) {
        for (const input of ["write", "read"]) {
          const read = await registry.lensMatrix(family, name, 2, input, signal);
          assert.equal(read[0], first(family, name, input, 2), `${family}:${name} ${input}`);
        }
      }
    }
    assert.ok(!fetchedShards.includes("packs/jlens/out.write.layer-2.safetensors"), "the readout's layers are resident");
    assert.ok(fetchedShards.includes("packs/jlens/out.read.layer-2.safetensors"));
    assert.deepEqual(registry.descriptor().jlens.layers, [0, 1, 2, 3]);
    assert.deepEqual(registry.jlensSources()[0].summary.coverage.sites.mid.splitHalf["4"], 0.25);
    // A `jlens/` atom is `W_U[v] @ M` through `write` (the fixture's one unembedding row is e_0).
    const atom = (layer) => Array.from({ length: d }, (_, i) => first("R", "out", "write", layer) + i);
    assert.deepEqual([...registry.jlensToken("yes").directions.get(2)], atom(2));
    await registry.prepareJlensWords(["zz"], {
      tokenizeText: async () => [9], vocabularySize: () => 16, decodeTokens: async () => "zz",
      unembeddingRows: async (ids) => Float32Array.from(ids.flatMap(() => [1, 0, 0, 0])),
    });
    assert.deepEqual([...registry.jlensToken("zz").directions.get(3)], atom(3));
    // The units members' view of the same packs passes the input through.
    const { compilerUnitsPackSource } = await server.ssrLoadModule("/src/hosted/runtime/units/packSource.ts");
    const source = compilerUnitsPackSource(() => ({ instrumentRegistry: () => registry }), "fixture", signal);
    assert.equal(source.lens("S").split, true);
    for (const input of ["write", "read"]) {
      assert.equal((await source.lens("S").fetch("out", 1, input))[0], first("S", "out", input, 1));
    }

    // Manifests that are not the contract's.
    for (const [label, change] of [
      ["another format", (m) => { m.format = "drowse-lens"; }],
      ["another version", (m) => { m.format_version = 9; }],
      ["the J kind", (m) => { m.kind = "J"; }],
      ["an extra key", (m) => { m.corpus_spec = "fixture"; }],
      ["no readout", (m) => { delete m.readout; }],
      ["another law", (m) => { m.readout.law = "raw"; }],
      ["no bundle digest", (m) => { delete m.bundle.sha256; }],
      ["no corpus", (m) => { delete m.bundle.meta.extra.corpus; }],
      ["another width in the bundle", (m) => { m.bundle.meta.d_model = 8; }],
      ["no mid site", (m) => { delete m.sites.mid; }],
      ["no read input", (m) => { delete m.sites.mid.read; }],
      ["no write input", (m) => { delete m.sites.out.write; }],
      ["no split-half", (m) => { delete m.sites.out.split_half; }],
      ["a layer without a shard", (m) => { delete m.sites.mid.read.tensor_files["1"]; }],
      ["a shard under another name", (m) => { m.sites.mid.read.tensor_files["1"] = "mid.write.layer-1.safetensors"; }],
    ]) {
      await assert.rejects(loadV8(v8Pack("R", { change })), { code: "JLENS_PACK_INVALID" }, label);
    }
    await assert.rejects(
      loadV8(v8Pack("R", { change: (m) => { m.sites.mid.read.tensor_sha256["1"] = "1".repeat(64); } })),
      { code: "JLENS_PACK_INVALID", message: /mismatched tensor digest/u },
    );
    await assert.rejects(
      loadV8(v8Pack("S", { change: (m) => { m.sites.mid.read.tensor_sha256["1"] = "1".repeat(64); } })),
      { code: "SLENS_PACK_INVALID", message: /mismatched tensor digest/u },
    );
    // A shard whose own metadata names another place loads with the pack and refuses when read.
    for (const [label, shard] of [
      ["no format", (_meta, metadata) => { delete metadata.format; }],
      ["another family", (meta) => { meta.kind = "S"; }],
      ["another site", (meta) => { meta.extra.site = "out"; }],
      ["another input", (meta) => { meta.extra.input = "write"; }],
      ["another layer", (meta) => { meta.extra.layer = 2; }],
      ["another bundle", (meta) => { meta.extra.bundle_sha256 = "8".repeat(64); }],
      ["other rules", (meta) => { meta.rules_hash = "r2"; }],
    ]) {
      const wrong = await loadV8(v8Pack("R", { shard }));
      await assert.rejects(wrong.lensMatrix("R", "mid", 1, "read", signal), { code: "JLENS_PACK_INVALID" }, label);
      assert.equal((await wrong.lensMatrix("R", "mid", 1, "write", signal))[0], first("R", "mid", "write", 1));
    }
    console.log("ok - lens format v8: a matrix per input, checked against the manifest and each shard's own metadata");
  }

  // The core pack's neutral statistics: stacked over layers, deeper tensors stored rank 2.
  const { isNeutralStatisticsPath, readNeutralStatistics } = await server.ssrLoadModule(
    "/src/hosted/runtime/browserInstrumentPacks.ts",
  );
  assert.equal(isNeutralStatisticsPath("neutral-statistics.json"), true);
  assert.equal(isNeutralStatisticsPath("manifolds/2048/default-deceptive.drowse"), false);
  const L = 5;
  const shapes = {
    head_mean: [L, 2, 3], head_scale: [L, 2], mid_mean: [L, d], neuron_mean: [L, 6],
    neuron_scale: [L, 2, 6], out_mean: [L, d],
  };
  const statisticsBytes = safetensors(Object.fromEntries(Object.entries(shapes).map(([name, shape]) => {
    const stored = shape.length > 2 ? [shape[0] * shape[1], shape[2]] : shape;
    return [name, { shape: stored, data: Array.from({ length: stored[0] * stored[1] }, (_, i) => i) }];
  })));
  // Each context's whitener is the one the neutral rows gave (the units pack binds the rows).
  const whitenerBytes = { 2048: new Uint8Array([1, 2, 3]), 4096: new Uint8Array([1, 2, 3]) };
  const sidecarBytes = { 2048: new Uint8Array([4, 2048]), 4096: new Uint8Array([4, 4096 % 256]) };
  const coreVariant = {
    ...variant,
    contextProfiles: [2048, 4096].map((contextTokens) => ({ contextTokens, bindingSha256: "9".repeat(64) })),
  };
  const statisticsRecord = {
    format: "drowse-neutral-statistics-v1", runtime_identity_sha256: variant.modelIdentitySha256,
    model_layer_count: L, n_documents: 96, neutral: { sha256: "c".repeat(64), rows_sha256: "d".repeat(64) }, shapes,
    tensor_file: "neutral-statistics.safetensors", tensor_sha256: sha(statisticsBytes),
    whitener: {
      rows_sha256: "d".repeat(64),
      tensors_sha256: { 2048: sha(whitenerBytes[2048]), 4096: sha(whitenerBytes[4096]) },
      sidecars_sha256: { 2048: sha(sidecarBytes[2048]), 4096: sha(sidecarBytes[4096]) },
    },
  };
  const coreFile = (path, bytes) => ({
    manifest: { path, role: "core_pack", bytes: bytes.byteLength, sha256: sha(bytes) },
    file: new File([bytes], path),
  });
  const corePack = (record, whiteners = whitenerBytes, sidecars = sidecarBytes) => [
    coreFile("neutral-statistics.json", new TextEncoder().encode(JSON.stringify(record))),
    coreFile("neutral-statistics.safetensors", statisticsBytes),
    ...Object.entries(whiteners).map(([context, bytes]) => coreFile(`${context}/neutral-whitener.safetensors`, bytes)),
    ...Object.entries(sidecars).map(([context, bytes]) => coreFile(`${context}/neutral-whitener.json`, bytes)),
  ];
  const statistics = await readNeutralStatistics(corePack(statisticsRecord), { variant: coreVariant, signal });
  assert.equal(statistics.nDocuments, 96);
  assert.deepEqual(statistics.tensors.get("neuron_scale").shape, [L, 2, 6]);
  assert.equal(statistics.tensors.get("neuron_scale").data.length, L * 12);
  assert.equal(await readNeutralStatistics([], { variant: coreVariant, signal }), null, "a pack without units has none");
  for (const [label, pack] of [
    ["another runtime", corePack({ ...statisticsRecord, runtime_identity_sha256: "0".repeat(64) })],
    ["a whitener from other rows", corePack({
      ...statisticsRecord, whitener: { ...statisticsRecord.whitener, rows_sha256: "e".repeat(64) },
    })],
    ["a refitted whitener", corePack(statisticsRecord, { ...whitenerBytes, 4096: new Uint8Array([9]) })],
    ["a missing context", corePack(statisticsRecord, { 2048: whitenerBytes[2048] })],
    ["another ridge", corePack(statisticsRecord, whitenerBytes, { ...sidecarBytes, 2048: new Uint8Array([5]) })],
    ["no sidecar digests", corePack({
      ...statisticsRecord, whitener: { ...statisticsRecord.whitener, sidecars_sha256: undefined },
    })],
    ["no whitener binding", corePack({ ...statisticsRecord, whitener: undefined })],
  ]) {
    await assert.rejects(
      readNeutralStatistics(pack, { variant: coreVariant, signal }),
      { code: "CORE_NEUTRAL_STATISTICS_INVALID" },
      label,
    );
  }
  console.log("ok - core neutral statistics read back at their logical shapes, bound to their whitener, and refuse another runtime");
} finally {
  await server.close();
}
