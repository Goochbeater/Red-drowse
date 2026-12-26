// Parity and performance regression checks for Phase B:
// - Gemma 3 `finalLogitSoftcap` Jacobian (`1 - tanh^2(logit / cap)`) in `unembedCotangent`
// - Ragged hybrid Qwen3.5 stack (DeltaNet 4x2 + SoftmaxAttn 2x4): `residentHeadGrams` via GPU
//   `headWriteGrams` without CPU `headWeights` readback, `readingScales` with v2 `attnScale`,
//   `activityPlan`/`activityResult` ragged layout, `UnitReader.ov()` native math (`+-value` poles,
//   head-shared-projected `gate`, `scalars.gate_shared`, L0 embedding read, `ovFiring`), and
//   `UnitReader.head()` `_head_unread` guard on DeltaNet layers
// - Zero-layer `vocabTokenLogits` via `model.lensRead` (0 transformer forwards, exact underflow fallback)
// - `MelatoninRuntime.prototype.unitGates` handling `"ov"` without falling into the head branch
// - `DrowseSampler` fast top-k softmax parity against explicit full-vocab softmax
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});

const close = (a, b, tol = 1e-5) =>
  assert.ok(Math.abs(a - b) <= tol * Math.max(1, Math.abs(b)), `${a} != ${b}`);

try {
  const blockSites = await server.ssrLoadModule("/src/hosted/runtime/melatonin/blockSites.ts");
  const replayActivity = await server.ssrLoadModule("/src/hosted/runtime/melatonin/replayActivity.ts");
  const scalesMod = await server.ssrLoadModule("/src/hosted/runtime/units/scales.ts");
  const unitReaderMod = await server.ssrLoadModule("/src/hosted/runtime/units/unitReader.ts");
  const samplerMod = await server.ssrLoadModule("/src/hosted/runtime/melatonin/drowseSampler.ts");
  const runtimeMod = await server.ssrLoadModule("/src/hosted/runtime/melatonin/melatoninRuntime.ts");
  const { loadDrowseCore } = await server.ssrLoadModule("/src/hosted/runtime/drowseCore.ts");
  const { f32Tensor, i32Tensor, u32Tensor } = await server.ssrLoadModule("/src/hosted/runtime/modelBackend.ts");
  const core = await loadDrowseCore();

  // 1. Gemma 3 `finalLogitSoftcap` Jacobian + zero-layer `vocabTokenLogits` via `lensRead`.
  {
    const D = 4;
    const V = 6;
    const cap = 30.0;
    const normW = Float32Array.of(1.1, 0.9, 1.2, 0.8);
    const unembed = Float32Array.from({ length: V * D }, (_, i) => Math.sin((i + 1) * 0.7) * 5.0);
    let forwardCalls = 0;
    let lensReadCalls = 0;
    const gemmaModel = {
      info: { model_type: "gemma3_text", num_layers: 1, hidden_size: D, vocab_size: V, max_position_embeddings: 32 },
      sites: () => [
        { name: "blocks.0.resid_pre", shape: [D] },
        { name: "blocks.0.resid_mid", shape: [D] },
        { name: "blocks.0.resid_post", shape: [D] },
        { name: "blocks.0.mlp.gate", shape: [8] },
        { name: "blocks.0.mlp.act", shape: [8], unit_width: 1 },
        { name: "blocks.0.mlp.proj", shape: [D] },
        { name: "blocks.0.attn.z", shape: [2, 2], unit_width: 2 },
        { name: "blocks.0.attn.proj", shape: [D] },
        { name: "blocks.0.attn.q_rot", shape: [2, 2], unit_width: 2 },
        { name: "blocks.0.attn.k_rot", shape: [1, 2], unit_width: 2 },
      ],
      normSites: () => ["norm_final", "blocks.0.ln1", "blocks.0.ln2", "blocks.0.attn.post_norm", "blocks.0.mlp.post_norm"],
      async normWeights() { return { kind: "rms_norm", weight: normW, bias: null, eps: 1e-6 }; },
      async unembedRows(ids) {
        const out = new Float32Array(ids.length * D);
        ids.forEach((id, r) => out.set(unembed.subarray(id * D, (id + 1) * D), r * D));
        return out;
      },
      async embedRows(ids) { return this.unembedRows(ids); },
      async lensRead(vectors, { nRows, topK, probeTokenIds }) {
        lensReadCalls += 1;
        const probes = Array.from(probeTokenIds ?? []);
        const lse = new Float32Array(nRows);
        const probeProbs = new Float32Array(nRows * probes.length);
        for (let r = 0; r < nRows; r += 1) {
          const h = vectors.subarray(r * D, (r + 1) * D);
          const ms = h.reduce((s, x) => s + x * x, 0) / D;
          const scale = 1 / Math.sqrt(ms + 1e-6);
          const logits = Array.from({ length: V }, (_, v) => {
            let dot = 0;
            for (let i = 0; i < D; i += 1) dot += h[i] * scale * normW[i] * unembed[v * D + i];
            return Math.tanh(dot / cap) * cap;
          });
          const max = Math.max(...logits);
          lse[r] = max + Math.log(logits.reduce((s, x) => s + Math.exp(x - max), 0));
          probes.forEach((id, c) => {
            // Simulate fp32 underflow on token 5 to verify exact fallback path.
            probeProbs[r * probes.length + c] = id === 5 ? 0 : Math.exp(logits[id] - lse[r]);
          });
        }
        return { nRows, topK, topIds: new Uint32Array(nRows * topK), topProbs: new Float32Array(nRows * topK), probeProbs, logsumexp: lse };
      },
      async forward() { forwardCalls += 1; throw new Error("vocabTokenLogits should not call forward"); },
    };
    const { spec } = await blockSites.melatoninBlockSpec(gemmaModel, { final_logit_softcapping: cap });
    assert.equal(spec.finalLogitSoftcap, cap);
    const backend = blockSites.melatoninBlockSitesBackend({
      model: gemmaModel,
      context: { async runCustomWgsl() { throw new Error("unexpected"); } },
      spec,
      unitRefusal: null,
      contextTokens: 16,
      prefillChunkSize: 8,
      core,
    });
    const h = Float32Array.of(3.0, -2.5, 4.0, 1.5);
    const cot = (await backend.unembedCotangent(f32Tensor(h, [1, D]), Int32Array.of(2))).data;
    const rms = 1 / Math.sqrt((9 + 6.25 + 16 + 2.25) / D + 1e-6);
    let logit = 0;
    for (let i = 0; i < D; i += 1) logit += h[i] * rms * normW[i] * unembed[2 * D + i];
    const slope = 1 - Math.tanh(logit / cap) ** 2;
    assert.ok(slope < 0.99, `expected non-trivial softcap slope, got ${slope}`);
    for (let i = 0; i < D; i += 1) close(cot[i], slope * rms * normW[i] * unembed[2 * D + i], 1e-5);

    const tokLogits = await backend.vocabTokenLogits(f32Tensor(h, [1, D]), i32Tensor(Int32Array.of(2, 5), [1, 2]));
    assert.equal(lensReadCalls, 1);
    assert.equal(forwardCalls, 0);
    close(tokLogits.logits.data[0], Math.tanh(logit / cap) * cap, 1e-4);
    let logit5 = 0;
    for (let i = 0; i < D; i += 1) logit5 += h[i] * rms * normW[i] * unembed[5 * D + i];
    close(tokLogits.logits.data[1], Math.tanh(logit5 / cap) * cap, 1e-4);
  }

  // 2. Ragged hybrid Qwen3.5 (L0: DeltaNet 4x2, L1: SoftmaxAttn 2x4): GPU grams, scales, activity, OV read, DeltaNet head guard.
  {
    const D = 4;
    const F = 3;
    const V = 6;
    const L = 2;
    let headWeightsCalls = 0;
    let headWriteGramsCalls = 0;
    const ovValue = (layer, idx, i) => Math.sin((layer + 1) * 13 + (idx + 1) * 3.1 + i * 0.9);
    const ovGate = (layer, idx, i) => Math.cos((layer + 1) * 17 + (idx + 1) * 2.3 + i * 1.1) + 0.6 * (i === 0 ? 1 : 0);
    const ovOut = (layer, idx, i) => Math.sin((layer + 1) * 29 + (idx + 1) * 1.7 + i * 0.5);
    const normGain = Float32Array.of(1.2, 0.8, 1.1, 0.9);
    const hybridModel = {
      info: { model_type: "qwen3_5", num_layers: L, hidden_size: D, vocab_size: V, max_position_embeddings: 32 },
      sites: () => [
        // L0: DeltaNet, 4 heads x headDim 2 (width 8), gated
        { name: "blocks.0.resid_pre", shape: [D] },
        { name: "blocks.0.resid_mid", shape: [D] },
        { name: "blocks.0.resid_post", shape: [D] },
        { name: "blocks.0.mlp.gate", shape: [F] },
        { name: "blocks.0.mlp.act", shape: [F], unit_width: 1 },
        { name: "blocks.0.mlp.out", shape: [D] },
        { name: "blocks.0.attn.conv_out", shape: [16] },
        { name: "blocks.0.attn.z", shape: [4, 2], unit_width: 2 },
        { name: "blocks.0.attn.out", shape: [D] },
        // L1: Gated SoftmaxAttn, 2 heads x headDim 4 (width 8), 1 KV head
        { name: "blocks.1.resid_pre", shape: [D] },
        { name: "blocks.1.resid_mid", shape: [D] },
        { name: "blocks.1.resid_post", shape: [D] },
        { name: "blocks.1.mlp.gate", shape: [F] },
        { name: "blocks.1.mlp.act", shape: [F], unit_width: 1 },
        { name: "blocks.1.mlp.out", shape: [D] },
        { name: "blocks.1.attn.gate", shape: [8] },
        { name: "blocks.1.attn.z_pre_gate", shape: [2, 4], unit_width: 4 },
        { name: "blocks.1.attn.z", shape: [2, 4], unit_width: 4 },
        { name: "blocks.1.attn.out", shape: [D] },
        { name: "blocks.1.attn.k_rot", shape: [1, 4], unit_width: 4 },
        { name: "blocks.1.attn.pattern", shape: [1, 2, 1, 1] },
      ],
      normSites: () => ["norm_final", "blocks.0.ln1", "blocks.0.ln2", "blocks.1.ln1", "blocks.1.ln2"],
      async normWeights() { return { kind: "rms_norm", weight: normGain, bias: null, eps: 1e-6 }; },
      async headWeights() { headWeightsCalls += 1; throw new Error("should use GPU headWriteGrams"); },
      async headWriteGrams(layer) {
        headWriteGramsCalls += 1;
        const [H, hd] = layer === 0 ? [4, 2] : [2, 4];
        const out = new Float32Array(H * hd * hd);
        for (let h = 0; h < H; h += 1) {
          for (let a = 0; a < hd; a += 1) out[(h * hd + a) * hd + a] = 1 + layer + h * 0.1;
        }
        return out;
      },
      async ovWeights(layer, ids) {
        const value = new Float32Array(ids.length * D);
        const gate = new Float32Array(ids.length * D);
        const o = new Float32Array(ids.length * D);
        ids.forEach((idx, r) => {
          for (let i = 0; i < D; i += 1) {
            value[r * D + i] = ovValue(layer, idx, i);
            gate[r * D + i] = ovGate(layer, idx, i);
            o[r * D + i] = ovOut(layer, idx, i);
          }
        });
        return { dModel: D, value, gate, o };
      },
      async embedRows(ids) {
        return Float32Array.from({ length: ids.length * D }, (_, k) => Math.sin((ids[Math.floor(k / D)] + 1) * 1.9 + (k % D) * 0.7));
      },
      async unembedRows(ids) { return this.embedRows(ids); },
      createLensMatrix(data) { return { data: Float32Array.from(data), free() {} }; },
      async lensTransport(vectors) { return Float32Array.from(vectors); },
      async sLensFootprint(vectors, _meanE, { nRows, topK }) {
        return { nRows, topK, topIds: Uint32Array.from({ length: nRows * topK }, (_, i) => i % V), topScores: Float32Array.from({ length: nRows * topK }, (_, i) => 2 - (i % topK) * 0.2), probeScores: new Float32Array(0) };
      },
      async lensRead(vectors, { nRows, topK }) {
        return { nRows, topK, topIds: Uint32Array.from({ length: nRows * topK }, (_, i) => i % V), topProbs: Float32Array.from({ length: nRows * topK }, () => 0.2), probeProbs: new Float32Array(0), logsumexp: new Float32Array(nRows) };
      },
    };
    const { spec } = await blockSites.melatoninBlockSpec(hybridModel, {
      layer_types: ["linear_attention", "full_attention"],
      linear_value_head_dim: 2,
      linear_key_head_dim: 2,
      linear_num_key_heads: 2,
      head_dim: 4,
    });
    assert.equal(spec.hasGatedMixer, true);
    assert.equal(spec.layers.length, 2);
    assert.deepEqual(spec.layers.map((l) => [l.deltanet, l.nHeads, l.headDim]), [[true, 4, 2], [false, 2, 4]]);

    const backend = blockSites.melatoninBlockSitesBackend({
      model: hybridModel,
      context: {
        async runCustomWgsl(_src, data, { shape: [rows, width], params, uniforms: [k, m, stride] }) {
          const out = new Float32Array(rows * width);
          for (let r = 0; r < rows; r += 1) {
            for (let j = 0; j < m; j += 1) {
              let acc = 0;
              for (let i = 0; i < k; i += 1) acc += data[r * stride + i] * params[i * m + j];
              out[r * stride + j] = acc;
            }
          }
          return { data: out, state: null };
        },
      },
      spec,
      unitRefusal: null,
      contextTokens: 16,
      prefillChunkSize: 8,
      core,
    });

    // Ragged `residentHeadGrams` calls GPU `headWriteGrams` without CPU `headWeights` readback.
    const gramsHandle = await backend.residentHeadGrams();
    assert.equal(headWriteGramsCalls, 2);
    assert.equal(headWeightsCalls, 0);
    assert.deepEqual(gramsHandle.shape, [4 * 2 * 2 + 2 * 4 * 4]);

    // Ragged `readingScales` with v2 `attnScale`.
    const stats = {
      documents: 10,
      neuronMean: new Float32Array(L * F).fill(0.1),
      neuronScale: new Float32Array(L * 2 * F).fill(1.5),
      headMean: Float32Array.from({ length: 8 + 8 }, (_, i) => (i + 1) * 0.05),
      headScale: Float32Array.of(1.0, 1.1, 1.2, 1.3, 2.0, 2.2), // 4 heads on L0 + 2 heads on L1
      attnScale: Float32Array.from({ length: 16 + 16 }, (_, i) => 0.5 + i * 0.05),
    };
    const scales = scalesMod.readingScales(stats, spec, L);
    assert.equal(scales.head.length, 6);
    assert.equal(scales.attn.length, 32);
    assert.ok(scales.attn[0] > 0.5);

    // Ragged `activityPlan` + `activityResult`.
    const scaleTable = scalesMod.activityScaleTable(scales, spec, L);
    assert.equal(scaleTable.length, L * (2 * F + 4)); // maxH = 4
    const plan = replayActivity.activityPlan({
      spec,
      layerCount: L,
      request: { spans: [{ firstRow: 0, rows: 2, firstPosition: 1 }], rowCount: 2, scales: null, traces: [{ kind: "head", layer: 1, index: 1 }], populationRow: 1 },
      scales: scaleTable,
      grams: [await hybridModel.headWriteGrams(0), await hybridModel.headWriteGrams(1)],
      attnOutNormEps: [null, null],
    });
    assert.equal(plan.layers[0].headGrams.length, 4 * 2 * 2);
    assert.equal(plan.layers[1].headGrams.length, 2 * 4 * 4);
    assert.equal(plan.layers[1].headScale.length, 2);
    // Validate `buildActivityWire` accepts our ragged plan cleanly!
    const wire = core.buildActivityWire(plan);
    assert.ok(wire.json.length > 0);
    wire.free();

    // `UnitReader.ov()` at L0 (reads token embeddings directly!) and `UnitReader.head()` DeltaNet guard.
    const embStats = await backend.uploadEmbeddingStatistics({
      meanE: f32Tensor(new Float32Array(D), [D]),
      sigmaE: f32Tensor(Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), [D, D]),
      mask: u32Tensor(Uint32Array.of(0b111111), [1]),
    });
    const eye = await backend.uploadLensLayer("r", "mid", 0, f32Tensor(Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), [D, D]));
    const eyeS = await backend.uploadLensLayer("s", "mid", 0, f32Tensor(Float32Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1), [D, D]));
    const context = {
      backend,
      modelId: "qwen35-test",
      nLayers: L,
      hiddenSize: D,
      vocabSize: V,
      band: { lo: 0.15, hi: 0.35 },
      r: { family: "R", sites: ["mid"], layers: () => [0], async matrix() { return eye; } },
      s: { family: "S", sites: ["mid"], layers: () => [0], async matrix() { return eyeS; } },
      noLens: { R: "no R", S: "no S" },
      means: { out: new Float32Array(L * D), mid: new Float32Array(L * D) },
      async embeddings() {
        return {
          resident: embStats,
          statistics: null,
          kept: Int32Array.of(0, 1, 2, 3, 4, 5),
          keep: Uint8Array.of(1, 1, 1, 1, 1, 1),
          mask: { source: "test", detail: "test", kept: 6 },
        };
      },
      async tokenTexts(ids) { return ids.map((id) => `t${id}`); },
    };
    const reader = new unitReaderMod.UnitReader({
      context,
      spec,
      artifacts: {
        statistics: stats,
        statisticsAbsent: null,
        scales,
        async layer() { return new Map(); },
        async nullProjection() { return 0; },
        async headKeptIds() { return Int32Array.of(0, 1, 2, 3, 4, 5); },
        async whitener() { return null; },
      },
      async resolveToken() { return 0; },
    });

    const ovRead = await reader.read("L0/ov3", 3, false);
    assert.equal(ovRead.kind, "ov");
    assert.equal(ovRead.head, 1);
    assert.equal(ovRead.channel, 1);
    assert.ok(typeof ovRead.scalars.gate_shared === "number" && Number.isFinite(ovRead.scalars.gate_shared));
    assert.equal(ovRead.scalars.mean_act, 0.2); // headMean[3] = 4 * 0.05
    assert.equal(ovRead.gate.s.lens, "embedding"); // L0 reads token embeddings!
    assert.match(ovRead.gate.r.absent, /token embeddings/u);
    assert.equal(ovRead.poles.length, 2);
    assert.ok("value" in ovRead.poles[0] && !("fires_on" in ovRead.poles[0]));
    assert.ok(ovRead.poles[0].firing.neutral !== null);
    assert.ok(ovRead.poles[0].firing.scale !== null);

    const dnHead = await reader.read("L0/V2", 3, false);
    assert.equal(dnHead.unit, "L0/V2");
    assert.match(dnHead.copies.r.absent, /Gated DeltaNet value head/u);
    assert.deepEqual(dnHead.copy_score, { R: null, S: null });
    assert.ok(dnHead.firing.neutral !== null);
  }

  // 3. `MelatoninRuntime.prototype.unitGates` handles `"ov"` directly with `UnitGate("ov", [s+, s-])`.
  {
    const fakeRuntime = {
      model: {
        info: { model_type: "qwen3_5", num_layers: 2, hidden_size: 4, vocab_size: 6, max_position_embeddings: 32 },
        sites: () => [
          { name: "blocks.0.attn.z", layer: 0, kind: "attn.z", shape: [4, 2], unit_width: 2 },
          { name: "blocks.0.mlp.act", layer: 0, kind: "mlp.act", shape: [3], unit_width: 1 },
          { name: "blocks.1.attn.z", layer: 1, kind: "attn.z", shape: [2, 4], unit_width: 4 },
          { name: "blocks.1.mlp.act", layer: 1, kind: "mlp.act", shape: [3], unit_width: 1 },
        ],
        async headWeights() { throw new Error("OV gate must NOT call headWeights"); },
      },
      renderer: core,
    };
    const gates = await runtimeMod.MelatoninRuntime.prototype.unitGates.call(
      fakeRuntime,
      new Map([["L1/ov5", { unit: { kind: "ov", layer: 1, index: 5 }, scale: [1.2, 0.8] }]]),
    );
    const gate = gates.get("L1/ov5");
    assert.ok(gate);
    close(gate.value(Float64Array.of(2.4), null), 2.0, 1e-6);
    close(gate.value(Float64Array.of(-1.6), null), -2.0, 1e-6);
    gate.free();
  }

  // 4. `DrowseSampler` fast top-k path matches explicit full-vocabulary softmax to 1e-12.
  {
    const logits = Float32Array.from({ length: 4096 }, (_, i) => Math.sin(i * 1.23456) * 6.0);
    for (const cfg of [
      { temperature: 0.8, topP: 0.9, topK: 64, seed: 123 },
      { temperature: 1.2, topP: 0.75, topK: 0, seed: 999 },
      { temperature: 0.5, topP: 0.95, topK: 16, seed: 42 },
    ]) {
      const sampler = new samplerMod.DrowseSampler(
        { ...cfg, presencePenalty: 0, frequencyPenalty: 0, logitBias: null },
        logits.length,
      );
      const res = sampler.sample(logits, [0, 10, 50], 8);
      // Explicit full-vocab softmax reference.
      const max = Math.max(...logits);
      const exps = Float64Array.from(logits, (v) => Math.exp((v - max) / cfg.temperature));
      const Z = exps.reduce((a, b) => a + b, 0);
      const order = Array.from({ length: logits.length }, (_, i) => i).sort((a, b) => logits[b] - logits[a] || a - b);
      const k = samplerMod.effectiveDrowseTopK(cfg.topK, logits.length);
      const draw = new samplerMod.LehmerRandom(samplerMod.drowseSamplerSeed(cfg.seed)).next();
      const ref = samplerMod.sampleDrowseTopKTopP(
        order.slice(0, k).map((id) => exps[id] / Z),
        order.slice(0, k),
        cfg.topP,
        cfg.topK,
        draw,
        [0, 10, 50],
        8,
      );
      assert.equal(res.sampledTokenId, ref.sampledTokenId);
      close(res.sampledLogprob, ref.sampledLogprob, 1e-12);
      close(res.entropyNats, ref.entropyNats, 1e-12);
      assert.deepEqual(res.topLogprobs.map((x) => x.tokenId), ref.topLogprobs.map((x) => x.tokenId));
    }
  }

  console.log("attention neurons & phase B parity: ok");
} finally {
  await server.close();
}
