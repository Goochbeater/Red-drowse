import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { cp, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { createServer } from "vite";
import { readCoreManifoldSource } from "./hosted-core-manifold-source.mjs";
import { lockedModelExecutionProfiles } from "./hosted-model-profiles.mjs";

const exec = promisify(execFile);
const webuiRoot = resolve(import.meta.dirname, "..");
const repositoryRoot = resolve(webuiRoot, "..");
for (const script of ["build-hosted-whitener.mjs", "validate-hosted-core-pack.mjs"]) {
  await exec(process.execPath, ["--check", resolve(import.meta.dirname, script)]);
}
const runtimeLock = JSON.parse(await readFile(
  resolve(repositoryRoot, "browser-runtime/runtime-lock.json"),
  "utf8",
));
const qwen4b = runtimeLock.models.find((model) => model.id === "qwen3-4b");
assert.equal(qwen4b.weightFormat, "mlc-q4f32_1");
assert.deepEqual(lockedModelExecutionProfiles(qwen4b), {
  thinkingProfile: qwen4b.thinkingProfile,
  weightFormat: "mlc-q4f32_1",
  requiredFeatures: [],
  prefillChunkSize: 2048,
});
assert.throws(
  () => lockedModelExecutionProfiles({ ...qwen4b, prefillChunkSize: undefined }),
  /prefill chunk does not fit/,
);
const seedSource = resolve(
  repositoryRoot,
  "browser-runtime/release-inputs/core-manifolds/welcoming.detached",
);
const seed = await readCoreManifoldSource(seedSource);
assert.equal(seed.name, "welcoming.detached");
assert.equal(seed.fitMode, "pca");
assert.deepEqual(seed.tags, ["starter", "tone"]);
assert.deepEqual(seed.source, { uri: "local", repository: null, revision: null });
assert.deepEqual(seed.nodes.map((node) => node.label), ["welcoming", "detached"]);
assert.deepEqual(seed.nodes.map((node) => node.statements.length), [48, 48]);

const invalidRoot = await mkdtemp(join(tmpdir(), "drowse-core-manifold-source-"));
const invalidSource = join(invalidRoot, "welcoming.detached");
try {
  await cp(seedSource, invalidSource, { recursive: true });
  await writeFile(join(invalidSource, "fitted.safetensors"), "not allowed");
  await assert.rejects(
    readCoreManifoldSource(invalidSource),
    /unexpected file closure/,
  );
  await rm(join(invalidSource, "fitted.safetensors"));
  const provenance = JSON.parse(await readFile(join(invalidSource, "provenance.json"), "utf8"));
  provenance.baseline_prompts_sha256 = "0".repeat(64);
  await writeFile(join(invalidSource, "provenance.json"), `${JSON.stringify(provenance, null, 2)}\n`);
  await assert.rejects(
    readCoreManifoldSource(invalidSource),
    /source provenance is invalid/,
  );
} finally {
  await rm(invalidRoot, { recursive: true, force: true });
}

const help = await exec(process.execPath, [
  resolve(import.meta.dirname, "build-hosted-whitener.mjs"),
  "--help",
]);
assert.match(help.stdout, /MODEL_ID MODEL_DIR OUTPUT_DIR/);
assert.doesNotMatch(help.stdout, /WEBLLM|\.wasm/);
assert.match(help.stdout, /--browser-neutral-rows/);
assert.match(help.stdout, /--manifold-source DIR/);
assert.match(help.stdout, /--runtime-lock PATH/);
assert.match(help.stdout, /--manual-browser/);
await assert.rejects(
  exec(process.execPath, [
    resolve(import.meta.dirname, "build-hosted-whitener.mjs"),
    "model", "directory", "output",
  ]),
  /--manifold-source is required/,
);
await assert.rejects(
  exec(process.execPath, [
    resolve(import.meta.dirname, "build-hosted-whitener.mjs"),
    "model", "directory", "output", "--manifold-source", "x", "--browser-neutral-rows", "--neutral-statistics", "y",
  ]),
  /are exclusive/,
);

const vite = await createServer({
  root: webuiRoot,
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  publicDir: resolve(webuiRoot, "public-hosted"),
  server: { middlewareMode: true, watch: null },
});
try {
  const transformed = await vite.transformRequest("/scripts/hosted-whitener.worker.ts");
  assert.ok(transformed?.code.includes("await loadDrowseCore()"));
  assert.ok(transformed.code.includes("BrowserFittingCoordinator"));
  // The model runs on melatonin as the app loads it, once, in the largest context; every
  // context's sidecars and archives bind its own context binding.
  assert.ok(transformed.code.includes("loadBuilderRuntime(request.model, Math.max(...request.contexts))"));
  assert.ok(!/webLlm|WebLlm|structuredHook/.test(transformed.code));
  assert.ok(transformed.code.includes('self.postMessage({ type: "ready" })'));
  assert.ok(transformed.code.includes("contextBindingSha256(identitySha256, contextTokens)"));
  assert.ok(transformed.code.includes("for (const context of contexts)"));
  assert.ok(transformed.code.includes("fittingWorker.dispose()"));
  // drowse-core fits every concept (a one-node one folds monopolar) and one builder writes the
  // pack; the whitener comes from the native neutral rows when given.
  assert.ok(transformed.code.includes("coordinator.fitGeometry("));
  assert.ok(transformed.code.includes("geometry: fitted.geometry"));
  assert.ok(transformed.code.includes("browserFittedPack(packInput)"));
  assert.ok(transformed.code.includes('fetch("/neutral-rows"'));
  assert.ok(transformed.code.includes("fitNeutralWhitener(fitting, native.matrices, native.rows, columns, layerMap)"));

  // drowse-core's monopolar fold from the browser's whitener, against drowse's own
  // (`_fit_monopolar`, `fold_directions_to_subspace`): the kernel's whitener over neutral rows,
  // handed to the core as factors, and drowse's fp32 whitener over the same rows give the same
  // ray and share.
  const [{ fitNeutralWhitener }, { loadDrowseCore }, { runGeometryJob }] = await Promise.all([
    vite.ssrLoadModule("/src/hosted/fitting/neutralWhitener.ts"),
    vite.ssrLoadModule("/src/hosted/runtime/drowseCore.ts"),
    vite.ssrLoadModule("/src/hosted/fitting/geometry.ts"),
  ]);
  const kernel = await loadDrowseCore();
  const N = 12;
  const D = 6;
  const layerMap = [0, 1];
  let state = 7;
  const noise = () => ((state = (state * 1103515245 + 12345) % 2147483648) / 2147483648) - 0.5;
  const neutralRows = layerMap.map((layer) => Array.from({ length: N * D }, (_, i) => noise() * (1 + (i % D)) + layer));
  const concept = layerMap.map((layer) => Array.from({ length: D }, (_, i) => (i === layer ? 3 : 0.5) + noise()));
  const fitted = fitNeutralWhitener(kernel, neutralRows.map((rows) => Float64Array.from(rows)), N, D, layerMap);
  const geometry = (name, labels, centroids) => runGeometryJob(kernel, {
    operation: "geometry",
    request: { name, mode: "pca", node_labels: labels, max_dim: 1, var_threshold: 0.7 },
    nodeCount: labels.length,
    layers: layerMap.map((layer, slot) => ({
      layer,
      whitener: fitted.whiteners.get(layer),
      centroids: Float64Array.from(centroids(slot)),
    })),
    sigma: null,
  }, null);
  const folded = await geometry("c", ["c"], (slot) => concept[slot]);
  assert.equal(folded.provenance.effective_fit_mode, "monopolar");
  // The fold by its definition, over the neutral rows' ridged covariance Σ = λI + XᵀX/N with
  // λ = ‖X‖²/(N·D): with δ the concept less the neutral mean μ and m = √(δᵀΣ⁻¹δ), the basis is δ/m,
  // the read Σ⁻¹δ/m, the mean μ's part along the basis and the share m.
  const solve = (matrix, vector) => {
    const rows = matrix.map((row, i) => [...row, vector[i]]);
    for (let k = 0; k < rows.length; k += 1) {
      const pivot = rows.findIndex((row, i) => i >= k && Math.abs(row[k]) === Math.max(...rows.slice(k).map((r) => Math.abs(r[k]))));
      [rows[k], rows[pivot]] = [rows[pivot], rows[k]];
      for (let i = 0; i < rows.length; i += 1) {
        if (i === k) continue;
        const factor = rows[i][k] / rows[k][k];
        rows[i] = rows[i].map((value, j) => value - factor * rows[k][j]);
      }
    }
    return rows.map((row, i) => row[rows.length] / row[i]);
  };
  const close = (actual, expected, label) => {
    assert.equal(actual.length, expected.length, label);
    for (let i = 0; i < expected.length; i += 1) {
      assert.ok(Math.abs(actual[i] - expected[i]) <= 1e-5 * (1 + Math.abs(expected[i])), `${label}[${i}]: ${actual[i]} vs ${expected[i]}`);
    }
  };
  for (const [slot, layer] of layerMap.entries()) {
    const columns = Array.from({ length: D }, (_, j) => Array.from({ length: N }, (_, n) => neutralRows[slot][n * D + j]));
    const mean = columns.map((column) => column.reduce((sum, value) => sum + value, 0) / N);
    const centered = columns.map((column, j) => column.map((value) => value - mean[j]));
    const inner = (a, b) => a.reduce((sum, value, i) => sum + value * b[i], 0);
    const ridge = centered.reduce((sum, column) => sum + inner(column, column), 0) / (N * D);
    const covariance = centered.map((a, i) => centered.map((b, j) => inner(a, b) / N + (i === j ? ridge : 0)));
    const delta = concept[slot].map((value, j) => value - mean[j]);
    const raised = solve(covariance, delta);
    const length = Math.sqrt(inner(delta, raised));
    const ours = folded.layers.find((entry) => entry.layer === layer);
    const basis = delta.map((value) => value / length);
    const read = raised.map((value) => value / length);
    close(ours.basis, basis, `L${layer} basis`);
    close(ours.read, read, `L${layer} read`);
    close(ours.mean, basis.map((value) => value * inner(read, mean)), `L${layer} mean`);
    close([ours.share], [length], `L${layer} share`);
    assert.equal(ours.rank, 1);
  }
  assert.deepEqual([...folded.nodeCoords], [1]);
  await assert.rejects(
    geometry("c", ["c"], (slot) => fitted.whiteners.get(layerMap[slot]).mean),
    (error) => error.kind === "value" && /only zero vectors/.test(error.message),
  );
  const { browserFittedPack } = await vite.ssrLoadModule("/src/hosted/artifacts/fittedAuthoring.ts");
  const { validateDrowseArchive } = await vite.ssrLoadModule("/src/hosted/artifacts/drowseArchive.ts");
  const identity = {
    runtimeIdentitySha256: "1".repeat(64),
    contextBindingSha256: "2".repeat(64),
    modelSourceFingerprint: null,
    captureSha256: "3".repeat(64),
    captureVersion: 4,
    captureRenderSha256: "4".repeat(64),
    baselinePromptsSha256: "5".repeat(64),
    fitPolicyVersion: 2,
  };
  // A one-node core concept (6.0's deceptive) authors and validates as a monopolar archive.
  const deceptive = await readCoreManifoldSource(
    resolve(repositoryRoot, "browser-runtime/release-inputs/core-manifolds/deceptive"),
  );
  const monopolarArchive = await browserFittedPack({
    manifold: deceptive,
    closure: { source: deceptive.source, tags: deceptive.tags, template: null },
    modelId: "fixture/model",
    producerVersion: "browser-test",
    identity,
    geometry: await geometry(deceptive.name, deceptive.nodes.map((node) => node.label), (slot) => concept[slot]),
  });
  const monopolar = await validateDrowseArchive(monopolarArchive);
  assert.deepEqual(monopolar.primaryIdentity, ["default", "deceptive"]);
  assert.equal(monopolar.fittedArtifacts.length, 1);
  // The hosted starter, a two-node pca concept, authors as a flat discover archive.
  const archive = await browserFittedPack({
    manifold: seed,
    closure: { source: seed.source, tags: seed.tags, template: null },
    modelId: "fixture/model",
    producerVersion: "browser-test",
    identity,
    geometry: await geometry(seed.name, seed.nodes.map((node) => node.label), (slot) => [
      ...concept[slot],
      ...concept[slot].map((value, column) => -value + column),
    ]),
  });
  const verified = await validateDrowseArchive(archive);
  assert.deepEqual(verified.primaryIdentity, ["default", "welcoming.detached"]);
  assert.equal(verified.fittedArtifacts.length, 1);
  assert.equal(verified.fittedArtifacts[0].variant, "raw");
  assert.equal(verified.fittedArtifacts[0].modelId, "fixture/model");
  assert.equal(verified.fittedArtifacts[0].contextBindingSha256, "2".repeat(64));
  assert.match(verified.fittedArtifacts[0].tensorPath, /\.safetensors$/);
  assert.equal(verified.manifold.source, "local");
  assert.deepEqual(verified.manifold.tags, ["starter", "tone"]);
} finally {
  await vite.close();
}

const builderSource = await readFile(resolve(import.meta.dirname, "build-hosted-whitener.mjs"), "utf8");
assert.match(builderSource, /prepareBuilderModel\(runtimeLock, options\.modelId, options\.modelDirectory\)/);
assert.match(builderSource, /serveBuilderModelFile\(/);
assert.match(builderSource, /readRuntimeLock\(runtimeLockPath\)/);
assert.match(builderSource, /options\.manualBrowser \? null : await launchReleaseToolContext/);
assert.match(builderSource, /message\.type !== "done"/);
assert.doesNotMatch(builderSource, /manifold === null|manifold !== null/);
const validatorSource = await readFile(resolve(import.meta.dirname, "validate-hosted-core-pack.mjs"), "utf8");
assert.match(validatorSource, /variant: binding\.variant\(\)/);
assert.match(validatorSource, /readRuntimeLock\(runtimeLockPath\)/);

// The core roster: Drowse's seventeen default concepts, each tagged in a default probe category and
// three of them one-node, and the hosted starter.
const coreManifolds = resolve(repositoryRoot, "browser-runtime/release-inputs/core-manifolds");
const roster = (await readdir(coreManifolds)).sort();
const concepts = roster.filter((name) => name !== "welcoming.detached");
assert.equal(roster.length, 18);
assert.equal(concepts.length, 17);
const oneNode = [];
for (const name of concepts) {
  const concept = await readCoreManifoldSource(resolve(coreManifolds, name));
  assert.equal(`${concept.namespace}/${concept.name}`, `default/${name}`);
  assert.equal(concept.source.uri, "bundled");
  assert.ok(concept.tags.some((tag) => ["epistemic", "alignment", "register", "cultural"].includes(tag)), `${name} has a default probe category`);
  if (concept.nodes.length === 1) oneNode.push(name);
}
assert.deepEqual(oneNode, ["deceptive", "manipulative", "refusing"]);

console.log("Hosted whitener release-tool checks passed");
