// The block-sites surface on melatonin against a scripted model: the block spec read off the
// model and its config, replays (chunking, one session, the anatomy taps and pattern capture,
// each segment's frame as the prepared program's mask, gate scores from the last chunk, one replay
// at a time, unit activity on drowse-core's replay reducers), the weight and vocabulary reads
// (head grams through drowse-core's gram kernel), teacher-forced scoring, and GPT-NeoX's
// LayerNorm, ungated and parallel blocks read on native's conventions.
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

const L = 2;
const D = 4;
const H = 2;
const KV = 1;
const HD = 2;
const F = 3;
const V = 6;
const SITE_WIDTH = {
  resid_pre: D, resid_mid: D, resid_post: D, "ln1.out": D, "ln2.out": D, "mlp.gate": F, "mlp.act": F,
  "mlp.proj": D, "mlp.out": D, "attn.z": H * HD, "attn.proj": D, "attn.out": D,
  "attn.q_rot": H * HD, "attn.k_rot": KV * HD, "attn.q": H * HD, "attn.k": KV * HD,
};
/** What a routed model (Sprout) taps besides: its running cell, its routers' shares and the queries behind their maps. */
const ROUTED_WIDTH = { cell_mid: D, route_pre: 5, route_mid: 5, "attn.q_map": H * HD, route_final: 5, resid_final: D };
Object.assign(SITE_WIDTH, ROUTED_WIDTH);
const SITE_CODE = Object.fromEntries(Object.keys(SITE_WIDTH).map((name, index) => [name, index + 1]));
const value = (seed) => Math.sin(seed * 12.9898) * 0.5;
/** The value a scripted read gives: its site, layer, absolute position, column and whether it
 *  was read before the writes. */
const readValue = (site, layer, position, column, before) =>
  value(SITE_CODE[site] * 1000 + layer * 100 + position * 10 + column + (before ? 0.5 : 0));
const weight = (kind, layer, row, column) => value(kind * 7919 + layer * 613 + row * 31 + column);

/** A gemma3-shaped model: two layers, d 4, two heads of width 2 over one KV head, three neurons,
 *  sandwich norms, six tokens. Every read answers `readValue`; a forward whose program patches
 *  `norm_final` answers `W_U · rows` for its logits. As `gpt2` or `gpt_neox` its norms are
 *  LayerNorms with biases, its MLP ungated, and (`gpt_neox`) its blocks parallel, with no
 *  `resid_mid` site. As `olmicro` its embedding goes through a norm; as `sprout` its residual is
 *  routed, its queries meet its keys through a map, and it has no norms behind its sublayers. */
class BlockModel {
  constructor({ modelType = "gemma3_text" } = {}) {
    this.info = { model_type: modelType, num_layers: L, hidden_size: D, vocab_size: V, max_position_embeddings: 64 };
    this.layerNorm = modelType === "gpt2" || modelType === "gpt_neox";
    this.parallel = modelType === "gpt_neox";
    this.routed = modelType === "sprout";
    this.unrotated = this.routed || modelType === "olmicro";
    this.forwards = [];
    this.prepared = [];
    this.sessions = [];
    this.writeDotLayers = [];
    this.headDotLayers = [];
    this.lensMatrices = [];
    this.transports = [];
    this.footprints = [];
    this.embedScale = modelType.startsWith("gemma") ? Math.sqrt(D) : 1;
  }

  sites() {
    const out = [];
    const absent = this.layerNorm
      ? ["mlp.gate", "mlp.proj", "attn.proj", ...(this.parallel ? ["resid_mid", "attn.q", "attn.k"] : ["attn.q_rot", "attn.k_rot"])]
      : [...(this.unrotated ? ["attn.q_rot", "attn.k_rot"] : ["attn.q", "attn.k"]), ...(this.routed ? ["mlp.proj", "attn.proj"] : [])];
    for (let layer = 0; layer < L; layer += 1) {
      for (const [name, width] of Object.entries(SITE_WIDTH)) {
        if (absent.includes(name) || (name in ROUTED_WIDTH && (!this.routed || name.endsWith("_final") || (name === "route_pre" && layer === 0)))) continue;
        const shape = name === "attn.z" || name === "attn.q_rot" || name === "attn.q" ? [H, HD] : name === "attn.k_rot" || name === "attn.k" ? [KV, HD] : [width];
        out.push({ name: `blocks.${layer}.${name}`, layer, kind: name, shape, unit_width: name === "attn.z" ? HD : name === "mlp.act" ? 1 : null, description: "" });
      }
    }
    if (this.routed) for (const name of ["route_final", "resid_final"]) out.push({ name, layer: null, kind: name, shape: [SITE_WIDTH[name]], unit_width: null, description: "" });
    return out;
  }

  normSites() {
    const out = this.info.model_type === "olmicro" ? ["embed_norm", "norm_final"] : ["norm_final"];
    for (let layer = 0; layer < L; layer += 1) {
      out.push(`blocks.${layer}.ln1`, `blocks.${layer}.ln2`);
      if (!this.layerNorm && !this.routed) out.push(`blocks.${layer}.attn.post_norm`, `blocks.${layer}.mlp.post_norm`, `blocks.${layer}.attn.q_norm`);
    }
    return out;
  }

  async normWeights(site) {
    const code = [...site].reduce((total, char) => total + char.charCodeAt(0), 0);
    const weight = Float32Array.from({ length: D }, (_, i) => 1 + value(code + i));
    return this.layerNorm
      ? { kind: "layer_norm", weight, bias: Float32Array.from({ length: D }, (_, i) => value(code + 50 + i)), eps: 1e-5 }
      : { kind: "rms_norm", weight, bias: null, eps: 1e-6 };
  }

  async neuronWeights(layer, ids) {
    const rows = (kind) => Float32Array.from({ length: ids.length * D }, (_, i) => weight(kind, layer, ids[Math.floor(i / D)], i % D));
    return { dModel: D, gate: this.layerNorm ? null : rows(1), up: rows(2), down: rows(3) };
  }

  async neuronWriteDots(layer, vectors, ids) {
    this.writeDotLayers.push(layer);
    const m = vectors.length / D;
    return Float32Array.from({ length: m * ids.length }, (_, at) => {
      const [r, n] = [Math.floor(at / ids.length), ids[at % ids.length]];
      return Array.from({ length: D }, (_, i) => vectors[r * D + i] * weight(3, layer, n, i)).reduce((a, b) => a + b, 0);
    });
  }

  async neuronReadDots(layer, vectors, ids, { gain, centred, unit }) {
    const m = vectors.length / D;
    return Float32Array.from((this.layerNorm ? [2] : [1, 2]).flatMap((kind) => Array.from({ length: m }, (_, r) => Array.from(ids, (n) => {
      const row = Array.from({ length: D }, (_, i) => gain[i] * weight(kind, layer, n, i));
      const mean = centred ? row.reduce((a, b) => a + b, 0) / D : 0;
      const norm = unit ? Math.sqrt(row.reduce((a, b) => a + (b - mean) ** 2, 0)) : 1;
      return row.reduce((a, b, i) => a + ((b - mean) / norm) * vectors[r * D + i], 0);
    })).flat()));
  }

  async headWriteDots(layer, vectors, ids) {
    this.headDotLayers.push(layer);
    const m = vectors.length / D;
    const cols = Array.from(ids).flatMap((head) => Array.from({ length: HD }, (_, j) => head * HD + j));
    return Float32Array.from({ length: m * cols.length }, (_, at) => {
      const [r, col] = [Math.floor(at / cols.length), cols[at % cols.length]];
      return Array.from({ length: D }, (_, i) => vectors[r * D + i] * weight(7, layer, col, i)).reduce((a, b) => a + b, 0);
    });
  }

  createLensMatrix(data) {
    const matrix = { data: Float32Array.from(data), freed: false, free() { this.freed = true; } };
    this.lensMatrices.push(matrix);
    return matrix;
  }

  async lensTransport(vectors, matrices, { transpose }) {
    this.transports.push({ blocks: matrices.length, transpose });
    assert.ok(matrices.every((matrix) => !matrix.freed), "a transport reads a freed lens matrix");
    const m = vectors.length / (matrices.length * D);
    return Float32Array.from({ length: vectors.length }, (_, at) => {
      const [row, j] = [Math.floor(at / D), at % D];
      const plane = matrices[Math.floor(row / m)].data;
      return Array.from({ length: D }, (_, i) => vectors[row * D + i] * (transpose ? plane[j * D + i] : plane[i * D + j])).reduce((a, b) => a + b, 0);
    });
  }

  /** `z(v) = (s_E·(u · E[v]) − u · mean_E) / sqrt(max(varU, 1e-30))` over the input embedding,
   *  the masked ids at −∞, top `topK` by z desc, id asc. */
  async sLensFootprint(vectors, meanE, { nRows, varU, maskIds = [], topK, probeTokenIds }) {
    if (probeTokenIds !== undefined) {
      const embed = await this.embedRows(probeTokenIds);
      const probeScores = new Float32Array(nRows * probeTokenIds.length);
      for (let r = 0; r < nRows; r += 1) {
        const u = vectors.subarray(r * D, (r + 1) * D);
        const offset = u.reduce((sum, ui, i) => sum + ui * meanE[i], 0);
        for (let v = 0; v < probeTokenIds.length; v += 1) {
          probeScores[r * probeTokenIds.length + v] =
            (this.embedScale * u.reduce((sum, ui, i) => sum + ui * embed[v * D + i], 0) - offset) / Math.sqrt(varU[r]);
        }
      }
      return { nRows, probeScores };
    }
    this.footprints.push({ nRows, varU: Array.from(varU), maskIds: Array.from(maskIds), topK });
    const embed = await this.embedRows(Array.from({ length: V }, (_, v) => v));
    const topIds = new Uint32Array(nRows * topK);
    const topScores = new Float32Array(nRows * topK);
    for (let r = 0; r < nRows; r += 1) {
      const u = vectors.subarray(r * D, (r + 1) * D);
      const offset = u.reduce((sum, ui, i) => sum + ui * meanE[i], 0);
      const z = Array.from({ length: V }, (_, v) => maskIds.includes(v)
        ? -Infinity
        : (this.embedScale * u.reduce((sum, ui, i) => sum + ui * embed[v * D + i], 0) - offset) / Math.sqrt(Math.max(varU[r], 1e-30)));
      const order = z.map((_, v) => v).sort((a, b) => (z[b] - z[a]) || a - b).slice(0, topK);
      order.forEach((v, j) => { topIds[r * topK + j] = v; topScores[r * topK + j] = z[v]; });
    }
    return { nRows, topK, topIds, topScores, probeScores: new Float32Array(0) };
  }

  async headWeights(layer, ids) {
    const rows = (kind, head) => Float32Array.from({ length: HD * D }, (_, i) => weight(kind, layer, head * HD + Math.floor(i / D), i % D));
    const stack = (kind, group) => {
      const out = new Float32Array(ids.length * HD * D);
      ids.forEach((head, n) => out.set(rows(kind, group ? Math.floor(head / (H / KV)) : head), n * HD * D));
      return out;
    };
    const qkMap = this.routed ? Float32Array.from({ length: ids.length * HD * HD }, (_, i) => weight(9, layer, ids[Math.floor(i / (HD * HD))], i % (HD * HD))) : undefined;
    this.headWeightReads = (this.headWeightReads ?? 0) + 1;
    return { headDim: HD, dModel: D, q: stack(4, false), k: stack(5, true), v: stack(6, true), o: stack(7, false), ...(qkMap ? { qkMap } : {}) };
  }

  async embedRows(ids) {
    return Float32Array.from({ length: ids.length * D }, (_, i) => weight(8, 0, ids[Math.floor(i / D)], i % D));
  }

  async unembedRows(ids) {
    return this.embedRows(ids);
  }

  newSession(maxSeq) {
    const session = { maxSeq, pos: 0, freed: false, free() { this.freed = true; } };
    this.sessions.push(session);
    return session;
  }

  prepareHooksFromWire(json, buffers) {
    const hooks = { wire: JSON.parse(json), buffers, masks: [], freed: false, setActive(mask) { this.masks.push(Array.from(mask, Number)); }, free() { this.freed = true; } };
    this.prepared.push(hooks);
    return hooks;
  }

  async forward(ids, { session, hooks, logits = "all" } = {}) {
    const first = session?.pos ?? 0;
    const count = ids.length;
    this.forwards.push({ ids: Array.from(ids), first, logits, mask: hooks?.masks.at(-1) ?? null, hooks });
    if (session) {
      assert.ok(first + count <= session.maxSeq, "a forward overruns its session");
      session.pos += count;
    }
    const reads = {};
    const active = hooks?.masks.at(-1) ?? null;
    hooks?.wire.actions.forEach((action, index) => {
      if ((action.op !== "read" && action.op !== "read_units") || (active !== null && active[index] === 0)) return;
      const [, layer, ...rest] = action.site.includes(".") ? action.site.split(".") : [, 0, action.site];
      const site = rest.join(".");
      const unitWidth = action.unit_width ?? 1;
      const columns = action.op === "read_units"
        ? action.indices.flatMap((unit) => Array.from({ length: unitWidth }, (_, j) => unit * unitWidth + j))
        : Array.from({ length: SITE_WIDTH[site] }, (_, column) => column);
      const width = columns.length;
      const positions = action.positions.kind === "all"
        ? Array.from({ length: count }, (_, i) => first + i)
        : action.positions.kind === "last"
          ? [first + count - 1]
          : action.positions.indices.filter((position) => position >= first && position < first + count);
      const data = new Float32Array(positions.length * width);
      positions.forEach((position, row) => {
        columns.forEach((column, c) => {
          data[row * width + c] = readValue(site, Number(layer), position, column, action.before_writes === true);
        });
      });
      reads[action.tag] = { data, shape: [positions.length, width] };
    });
    const patch = hooks?.wire.actions.find((action) => action.op === "patch");
    const rows = logits === "none" ? [] : logits === "last" ? [count - 1] : logits === "all" ? Array.from({ length: count }, (_, i) => i) : logits.positions;
    const out = new Float32Array(rows.length * V);
    const unembed = await this.unembedRows(Array.from({ length: V }, (_, v) => v));
    rows.forEach((row, r) => {
      for (let v = 0; v < V; v += 1) {
        if (patch) {
          let dot = 0;
          for (let i = 0; i < D; i += 1) dot += unembed[v * D + i] * hooks.buffers[0][row * D + i];
          out[r * V + v] = dot;
        } else {
          out[r * V + v] = value((first + row) * 17 + v * 3) * 4;
        }
      }
    });
    return { logits: out, logitsShape: [1, rows.length, V], reads };
  }
}

/** `runCustomWgsl` for the product kernel (`rows [n, k] · params [k, m]` in each row's place) and
 *  drowse-core's head-gram kernel (`G_h = M_hᵀ M_h` into the state, `M_h = γ ⊙ W_O` rows). */
const context = {
  calls: 0,
  grams: 0,
  centred: [],
  async runCustomWgsl(source, data, { shape: [rows, width], params, uniforms, workgroups, state, entryPoint }) {
    if (source.includes("array<vec4<f32>> = ") || source.includes("params: array<vec4<f32>>")) {
      const [n, p, q, block] = uniforms;
      const out = new Float32Array(state.length);
      for (let r = 0; r < n; r += 1) {
        for (let i = 0; i < p; i += 1) {
          for (let j = 0; j < q; j += 1) out[(Math.floor(r / block) * p + i) * q + j] += params[r * (p + q) + i] * params[r * (p + q) + p + j];
        }
      }
      return { data: Float32Array.from(data), shape: [rows, width], state: out };
    }
    if (state !== undefined) {
      const [heads, hd, d, flags] = uniforms;
      assert.equal(typeof entryPoint, "string");
      assert.ok(Array.isArray(workgroups) && workgroups.length === 3);
      assert.deepEqual([rows, width], [heads * hd, d]);
      this.grams += 1;
      this.centred.push((flags & 2) === 2);
      const gamma = (flags & 1) === 1 ? params : null;
      // Each write row centred over d when the kernel is told to (a LayerNorm model's).
      const rowsOf = Float32Array.from(data);
      if ((flags & 2) === 2) {
        for (let r = 0; r < rows; r += 1) {
          const mean = rowsOf.subarray(r * d, (r + 1) * d).reduce((a, b) => a + b, 0) / d;
          for (let c = 0; c < d; c += 1) rowsOf[r * d + c] -= mean;
        }
      }
      const out = new Float32Array(state.length);
      for (let h = 0; h < heads; h += 1) {
        for (let i = 0; i < hd; i += 1) {
          for (let j = 0; j < hd; j += 1) {
            let total = 0;
            for (let c = 0; c < d; c += 1) {
              const g = gamma === null ? 1 : gamma[c];
              total += g * rowsOf[(h * hd + i) * d + c] * g * rowsOf[(h * hd + j) * d + c];
            }
            out[(h * hd + i) * hd + j] = total;
          }
        }
      }
      return { data: Float32Array.from(data), shape: [rows, width], state: out };
    }
    const [k, m, stride] = uniforms;
    assert.equal(workgroups, "per_row");
    assert.equal(stride, width);
    this.calls += 1;
    const out = Float32Array.from(data);
    for (let r = 0; r < rows; r += 1) {
      for (let j = 0; j < m; j += 1) {
        let total = 0;
        for (let i = 0; i < k; i += 1) total += data[r * width + i] * params[i * m + j];
        out[r * width + j] = total;
      }
    }
    return { data: out, shape: [rows, width], state: null };
  },
};

const near = (actual, expected, tolerance = 1e-5) => {
  assert.equal(actual.length, expected.length);
  for (let i = 0; i < expected.length; i += 1) {
    assert.ok(Math.abs(actual[i] - expected[i]) <= tolerance * Math.max(1, Math.abs(expected[i])), `index ${i}: ${actual[i]} vs ${expected[i]}`);
  }
};

try {
  const blockSites = await server.ssrLoadModule("/src/hosted/runtime/melatonin/blockSites.ts");
  const { scoreSequences } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/sequenceScoring.ts");
  const { anatomyTapLayout } = await server.ssrLoadModule("/src/hosted/runtime/modelBackend.ts");
  const { loadDrowseCore } = await server.ssrLoadModule("/src/hosted/runtime/drowseCore.ts");
  const core = await loadDrowseCore();

  // The block spec: shapes from melatonin's sites, norms from its norm sites, the rest from the
  // config, an MLC chat config's nested text config overriding its top-level placeholders.
  const model = new BlockModel();
  const mlcConfig = {
    model_type: "gemma3_text",
    sliding_window_size: -1,
    model_config: {
      sliding_window_size: -1,
      text_config: {
        query_pre_attn_scalar: 16, sliding_window_size: 3, sliding_window_pattern: 2,
        position_embedding_base: 1000000, rope_local_base_freq: 10000,
        kwargs: { final_logit_softcapping: null, attn_logit_softcapping: null },
      },
    },
  };
  const { spec, refusal } = await blockSites.melatoninBlockSpec(model, mlcConfig);
  assert.equal(refusal, null);
  assert.deepEqual(
    { ...spec },
    {
      dFF: F, nHeads: H, nKvHeads: KV, headDim: HD, sandwich: true, centred: false, parallel: false, gated: true,
      normOffset: 1, activation: "gelu_tanh",
      embedScale: 2, rmsEps: 1e-6, qkNorm: true, attnScaling: 0.25, attnLogitSoftcap: null, finalLogitSoftcap: null,
      ropeTheta: 1000000, ropeLocalTheta: 10000, ropeGlobalScale: 1, ropePartial: 1, ropeInGraph: true, slidingWindow: 3, slidingPattern: 2,
    },
  );
  // Untied embeddings read (the footprint ranks the input embedding itself); Qwen3.5's hybrid
  // stack describes per-layer DeltaNet + gated softmax attention specs.
  assert.equal((await blockSites.melatoninBlockSpec(model, { tie_word_embeddings: false })).refusal, null);
  {
    const qwen35Model = new BlockModel({ modelType: "qwen3_5" });
    qwen35Model.sites = () => [
      { name: "blocks.0.attn.z", layer: 0, kind: "attn.z", shape: [H * HD], unit_width: 1, description: "" },
      { name: "blocks.0.attn.conv_out", layer: 0, kind: "attn.conv_out", shape: [H * HD], unit_width: 1, description: "" },
      { name: "blocks.0.attn.v", layer: 0, kind: "attn.v", shape: [H, HD], unit_width: HD, description: "" },
      { name: "blocks.0.mlp.act", layer: 0, kind: "mlp.act", shape: [F], unit_width: 1, description: "" },
      { name: "blocks.0.mlp.gate", layer: 0, kind: "mlp.gate", shape: [F], unit_width: 1, description: "" },
      { name: "blocks.0.resid_mid", layer: 0, kind: "resid_mid", shape: [D], unit_width: null, description: "" },
      { name: "blocks.1.attn.z", layer: 1, kind: "attn.z", shape: [H * HD], unit_width: 1, description: "" },
      { name: "blocks.1.attn.gate", layer: 1, kind: "attn.gate", shape: [H * HD], unit_width: 1, description: "" },
      { name: "blocks.1.attn.z_pre_gate", layer: 1, kind: "attn.z_pre_gate", shape: [H, HD], unit_width: HD, description: "" },
      { name: "blocks.1.attn.k_rot", layer: 1, kind: "attn.k_rot", shape: [KV, HD], unit_width: HD, description: "" },
      { name: "blocks.1.mlp.act", layer: 1, kind: "mlp.act", shape: [F], unit_width: 1, description: "" },
      { name: "blocks.1.mlp.gate", layer: 1, kind: "mlp.gate", shape: [F], unit_width: 1, description: "" },
      { name: "blocks.1.resid_mid", layer: 1, kind: "resid_mid", shape: [D], unit_width: null, description: "" },
    ];
    const qwen35 = await blockSites.melatoninBlockSpec(qwen35Model, { layer_types: ["linear_attention", "full_attention"] });
    assert.equal(qwen35.refusal, null);
    assert.equal(qwen35.spec.hasGatedMixer, true);
    assert.equal(qwen35.spec.layers.length, 2);
    assert.equal(qwen35.spec.layers[0].deltanet, true);
    assert.equal(qwen35.spec.layers[0].mixerGated, true);
    assert.equal(qwen35.spec.layers[1].deltanet, false);
    assert.equal(qwen35.spec.layers[1].mixerGated, true);
  }
  // GPT-2 and GPT-NeoX: LayerNorms (centred), ungated MLPs, learned or partial rotary positions,
  // GPT-NeoX's blocks parallel (melatonin taps no `resid_mid`).
  const lnSpec = (family, overrides) => ({
    dFF: F, nHeads: H, nKvHeads: KV, headDim: HD, sandwich: false, centred: true, parallel: false, gated: false,
    normOffset: 0, activation: "gelu_tanh", embedScale: 1, rmsEps: 1e-5, qkNorm: false, attnScaling: HD ** -0.5,
    attnLogitSoftcap: null, finalLogitSoftcap: null, ropeTheta: 10000, ropeLocalTheta: null, ropeGlobalScale: 1,
    ropeInGraph: false, slidingWindow: null, slidingPattern: null, ...overrides,
  });
  const gpt2 = await blockSites.melatoninBlockSpec(new BlockModel({ modelType: "gpt2" }), { activation_function: "gelu_new" });
  assert.deepEqual([{ ...gpt2.spec }, gpt2.refusal], [lnSpec("gpt2", { ropePartial: 0 }), null]);
  const neox = await blockSites.melatoninBlockSpec(new BlockModel({ modelType: "gpt_neox" }), { hidden_act: "gelu", rotary_emb_base: 10000, use_parallel_residual: true });
  assert.deepEqual([{ ...neox.spec }, neox.refusal], [lnSpec("gpt_neox", { parallel: true, activation: "gelu", ropePartial: 0.25 }), null]);

  const surface = (options = {}) => blockSites.melatoninBlockSitesBackend({
    model, context, spec, unitRefusal: null, contextTokens: 16, prefillChunkSize: 2, core, ...options,
  });
  const { activityPlan } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/replayActivity.ts");
  const sites = surface();
  const layout = anatomyTapLayout(D, spec);

  // An unsteered replay: one session sized to the replay, prefill-sized chunks with no logits,
  // the anatomy taps at position 2 and the keys and query the pattern rows read.
  {
    model.forwards.length = 0;
    const replay = await sites.openReplay({ program: null, anatomyPosition: 2, activity: null, patternLayers: [0, 1], tokenCount: 5 });
    assert.deepEqual(await replay.forward({ tokenIds: Int32Array.of(0, 1, 2), frame: new Uint8Array(0) }), { gateScores: null });
    await replay.forward({ tokenIds: Int32Array.of(3, 4), frame: new Uint8Array(0) });
    const result = await replay.finish();
    assert.deepEqual(model.forwards.map((entry) => [entry.ids, entry.first, entry.logits]), [[[0, 1], 0, "none"], [[2], 2, "none"], [[3, 4], 3, "none"]]);
    assert.equal(model.sessions.at(-1).maxSeq, 5);
    assert.ok(model.sessions.at(-1).freed && model.prepared.at(-1).freed);
    const taps = result.anatomyTaps.data;
    assert.deepEqual(result.anatomyTaps.shape, [L, layout.stride]);
    const expect = (layer, offset, site, siteLayer, width, before = false) =>
      near(taps.subarray(layer * layout.stride + offset, layer * layout.stride + offset + width),
        Array.from({ length: width }, (_, column) => readValue(site, siteLayer, 2, column, before)));
    for (let layer = 0; layer < L; layer += 1) {
      // block_in[0] is block 0's input; block_in[L] is out[L - 1].
      expect(layer, layout.blockIn, layer === 0 ? "resid_pre" : "resid_post", layer === 0 ? 0 : layer - 1, D);
      expect(layer, layout.mid, "resid_mid", layer, D);
      expect(layer, layout.outPre, "resid_post", layer, D, true);
      expect(layer, layout.out, "resid_post", layer, D);
      expect(layer, layout.attnO, "attn.proj", layer, D);
      expect(layer, layout.mlpO, "mlp.proj", layer, D);
      expect(layer, layout.act, "mlp.act", layer, F);
      expect(layer, layout.z, "attn.z", layer, H * HD);
    }
    // Head 1 of layer 1 (a full-attention layer: pattern 2) over keys 0..2 of its KV group.
    const rows = await sites.attentionRows(result.patterns, [{ layer: 1, head: 1 }, { layer: 0, head: 0 }]);
    assert.deepEqual(rows.shape, [2, 3]);
    const softmax = (layer, head, lo) => {
      const scores = [0, 1, 2].map((j) => j < lo ? -Infinity : [0, 1].reduce((total, i) =>
        total + readValue("attn.q_rot", layer, 2, head * HD + i, false) * readValue("attn.k_rot", layer, j, i, false), 0) * 0.25);
      const max = Math.max(...scores);
      const total = scores.reduce((sum, score) => sum + Math.exp(score - max), 0);
      return scores.map((score) => Math.exp(score - max) / total);
    };
    near(rows.data.subarray(0, 3), softmax(1, 1, 0));
    // Layer 0 is local with window 3: position 2 sees 0..2, the whole row.
    near(rows.data.subarray(3, 6), softmax(0, 0, 0));
    await sites.release(result.patterns);
    await assert.rejects(sites.attentionRows(result.patterns, [{ layer: 1, head: 0 }]), /not a resident pattern_capture/u);
  }

  // A lens grid's residuals (every asked layer at a run of positions, across chunks) and one
  // head's whole pattern, whose rows are the pattern reads at each position.
  {
    const run = async (backend, request) => {
      const replay = await backend.openReplay({ program: null, anatomyPosition: null, activity: null, patternLayers: null, tokenCount: 5, ...request });
      await replay.forward({ tokenIds: Int32Array.of(0, 1, 2, 3, 4), frame: new Uint8Array(0) });
      return replay.finish();
    };
    for (const [asked, site] of [["out", "resid_post"], ["mid", "resid_mid"]]) {
      const { residuals } = await run(sites, { residuals: { site: asked, layers: [0, 1], start: 1, stop: 4 } });
      assert.deepEqual(residuals.shape, [2, 3, D]);
      near(residuals.data, Array.from({ length: 2 * 3 * D }, (_, at) =>
        readValue(site, Math.floor(at / (3 * D)), 1 + Math.floor(at / D) % 3, at % D, false)));
    }
    const rows = [];
    for (let position = 0; position < 5; position += 1) {
      const { patterns } = await run(sites, { anatomyPosition: position, patternLayers: [1] });
      rows.push(...(await sites.attentionRows(patterns, [{ layer: 1, head: 1 }])).data);
      await sites.release(patterns);
    }
    const whole = await run(sites, { headPattern: { layer: 1, head: 1 } });
    near(whole.headPattern.data, rows);

    // A model with the pattern as a site: `[1, H, positions, keys]`.
    class PatternModel extends BlockModel {
      sites() {
        return [...super.sites(), ...[0, 1].map((layer) => ({ name: `blocks.${layer}.attn.pattern`, layer, kind: "attn.pattern", shape: [], unit_width: null, description: "" }))];
      }
      async forward(ids, options) {
        const first = options.session?.pos ?? 0;
        const result = await super.forward(ids, { ...options, hooks: undefined });
        const keys = first + ids.length;
        for (const action of options.hooks.wire.actions) {
          const data = Float32Array.from({ length: H * ids.length * keys }, (_, at) =>
            100 * Math.floor(at / (ids.length * keys)) + 10 * (first + Math.floor(at / keys) % ids.length) + (at % keys));
          result.reads[action.tag] = { data, shape: [1, H, ids.length, keys] };
        }
        return result;
      }
    }
    const direct = blockSites.melatoninBlockSitesBackend({ model: new PatternModel(), context, spec, unitRefusal: null, contextTokens: 16, prefillChunkSize: 2, core });
    const { headPattern } = await run(direct, { headPattern: { layer: 0, head: 1 } });
    assert.deepEqual(Array.from(headPattern.data), [100, 110, 111, 120, 121, 122, 130, 131, 132, 133, 140, 141, 142, 143, 144]);
  }

  // A routed model (Sprout): its running cell in the block's places, and beside them what each sublayer read and what
  // the next reader gets, with the routers' shares; its queries meet its keys behind their map.
  {
    const routedModel = new BlockModel({ modelType: "sprout" });
    const { spec: routed, refusal: none } = await blockSites.melatoninBlockSpec(routedModel, { routing_block_size: 1 });
    assert.equal(none, null);
    assert.deepEqual([routed.routed, routed.sandwich, routed.activation, routed.ropePartial, routed.embedNorm], [{ cellLayers: 1 }, false, "silu", 0, undefined]);
    const backend = blockSites.melatoninBlockSitesBackend({ model: routedModel, context, spec: routed, unitRefusal: null, contextTokens: 16, prefillChunkSize: 2, core }), places = anatomyTapLayout(D, routed);
    const replay = await backend.openReplay({ program: null, anatomyPosition: 2, activity: null, patternLayers: [1], residuals: { site: "out", layers: [0, 1], start: 1, stop: 3 }, tokenCount: 3 });
    await replay.forward({ tokenIds: Int32Array.of(0, 1, 2), frame: new Uint8Array(0) });
    const { anatomyTaps, residuals, patterns } = await replay.finish();
    const row = (site, layer, width = D, position = 2, before = false) => Array.from({ length: width }, (_, column) => readValue(site, layer, position, column, before));
    for (let layer = 0; layer < L; layer += 1) {
      const got = (field, width = D) => anatomyTaps.data.subarray(layer * places.stride + places[field], layer * places.stride + places[field] + width), wrote = row("attn.out", layer);
      near(got("mid"), row("cell_mid", layer));
      near(got("blockIn"), row("cell_mid", layer).map((x, i) => x - wrote[i]));
      near(got("outPre"), row("resid_post", layer, D, 2, true));
      near(got("out"), row("resid_post", layer));
      near(got("attnO"), wrote);
      near(got("attnIn"), row("resid_pre", layer));
      near(got("mlpIn"), row("resid_mid", layer));
      near(got("seen"), layer + 1 < L ? row("resid_pre", layer + 1) : row("resid_final", 0));
      near(got("routes", 15), [...(layer === 0 ? [1, 0, 0, 0, 0] : row("route_pre", layer, 5)), ...row("route_mid", layer, 5), ...(layer + 1 < L ? row("route_pre", layer + 1, 5) : row("route_final", 0, 5))]);
    }
    near(residuals.data, [1, 2].flatMap((position) => row("resid_pre", 1, D, position)).concat([1, 2].flatMap((position) => row("resid_final", 0, D, position))));
    const looks = (await backend.attentionRows(patterns, [{ layer: 1, head: 1 }])).data, scores = [0, 1, 2].map((j) => [0, 1].reduce((sum, i) => sum + readValue("attn.q_map", 1, 2, HD + i, false) * readValue("attn.k", 1, j, i, false), 0) * HD ** -0.5), whole = scores.reduce((sum, x) => sum + Math.exp(x), 0);
    near(looks, scores.map((x) => Math.exp(x) / whole));
    await backend.release(patterns);
    // A head's map is read once.
    const map = await backend.queryKeyMap(1, 1), reads = routedModel.headWeightReads;
    near(map, Array.from({ length: HD * HD }, (_, i) => weight(9, 1, 1, i)));
    assert.equal(await backend.queryKeyMap(1, 1), map);
    assert.equal(routedModel.headWeightReads, reads);
    await assert.rejects(async () => sites.queryKeyMap(0, 0), /no map between its queries and keys/u);
  }

  // Olmicro: what a token adds is its embedding through the model's own norm.
  {
    const normed = new BlockModel({ modelType: "olmicro" }), { spec: own, refusal: none } = await blockSites.melatoninBlockSpec(normed, {});
    assert.equal(none, null);
    assert.deepEqual([own.embedNorm, own.routed, own.sandwich, own.activation, own.ropePartial], [true, undefined, true, "silu", 0]);
    const backend = blockSites.melatoninBlockSitesBackend({ model: normed, context, spec: own, unitRefusal: null, contextTokens: 16, prefillChunkSize: 2, core }), { weight: gamma, eps } = await normed.normWeights("embed_norm");
    const meanE = Float32Array.of(0.1, -0.2, 0.3, 0.05), identity = { dtype: "f32", shape: [D, D], data: Float32Array.from({ length: D * D }, (_, i) => (i % (D + 1) ? 0 : 1)) };
    const statistics = await backend.uploadEmbeddingStatistics({ meanE: { dtype: "f32", shape: [D], data: meanE }, sigmaE: identity, mask: { dtype: "u32", shape: [1], data: Uint32Array.of(63) } });
    const rows = await backend.vocabRowsTimes({ kind: "embed", ids: Int32Array.of(3, 5), factor: identity, statistics }), raw = await normed.embedRows([3, 5]);
    near(rows.data, Array.from(raw, (x, at) => { const from = Math.floor(at / D) * D, scale = 1 / Math.sqrt(raw.subarray(from, from + D).reduce((sum, y) => sum + y * y, 0) / D + eps); return gamma[at % D] * x * scale - meanE[at % D]; }));
    // Its unembedding is that matrix without the norm: no shortcut over the embedding gives its scores.
    assert.equal(await backend.vocabScores({ kind: "unembed", factor: identity }), null);
    await backend.release(statistics);
  }

  // One replay at a time; a replay fed short does not finish; cancelling frees it.
  {
    const first = await sites.openReplay({ program: null, anatomyPosition: null, activity: null, patternLayers: null, tokenCount: 3 });
    await assert.rejects(
      sites.openReplay({ program: null, anatomyPosition: null, activity: null, patternLayers: null, tokenCount: 3 }),
      (error) => error.code === "REPLAY_BUSY" && error.status === 409,
    );
    await first.forward({ tokenIds: Int32Array.of(0, 1), frame: new Uint8Array(0) });
    await assert.rejects(first.finish(), /REPLAY_INCOMPLETE/u);
    const second = await sites.openReplay({ program: null, anatomyPosition: null, activity: null, patternLayers: null, tokenCount: 3 });
    await second.cancel();
    assert.ok(model.sessions.at(-1).freed);
  }

  // On the generation's session a replay starts after the tokens it already holds, on the same
  // forward grid, and reads what one from the first token reads.
  {
    const { SessionPrefix } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/sessionPrefix.ts");
    const { driveReplay, readOn } = await server.ssrLoadModule("/src/hosted/runtime/units/nodeReplay.ts");
    const session = {
      maxSeq: 200, pos: 0, cleared: 0,
      truncate(length) { this.pos = length; }, reset() { this.pos = 0; }, clearState() { this.cleared += 1; }, free() { assert.fail("a replay freed the generation's session"); },
    };
    const prefix = new SessionPrefix(session);
    const options = { contextTokens: 200, prefillChunkSize: 16 };
    const shared = surface({ ...options, shared: { session, prefix } });
    const alone = surface(options);
    const ids = Int32Array.from({ length: 150 }, (_, i) => i % 7);
    const node = (length) => ({ ids: ids.slice(0, length), promptLength: 4 });
    const read = async (backend, position) => {
      model.forwards.length = 0;
      const { anatomyTaps } = await driveReplay(backend, { program: null, anatomyPosition: position, activity: null, patternLayers: null }, node(position + 1));
      return { taps: anatomyTaps.data, fed: model.forwards.map((entry) => [entry.first, entry.first + entry.ids.length]) };
    };
    for (const [position, fed] of [
      [30, [[0, 16], [16, 31]]],
      [30, [[26, 31]]], // never a forward of so few tokens that the engine computes it another way
      [20, [[16, 21]]],
      [60, [[20, 32], [32, 48], [48, 61]]],
    ]) {
      const own = await read(alone, position);
      const held = await read(shared, position);
      assert.deepEqual(held.fed, fed);
      assert.equal(own.fed[0][0], 0);
      assert.deepEqual(held.taps, own.taps);
    }
    // Reading on feeds what is left a little at a time, each step until the device has done it.
    model.forwards.length = 0;
    assert.equal(await readOn(shared, node(150), null), true);
    assert.equal(prefix.held, 123);
    assert.equal(await readOn(shared, node(150), null), false);
    assert.equal(prefix.held, 149);
    assert.ok(model.forwards.every((entry) => entry.logits === "last"));
    assert.deepEqual((await read(shared, 140)).fed, [[136, 141]]);
    assert.equal(await readOn(alone, node(150), null), false);
    // Another reply shares what the two have in common; a replay that asks for its own session leaves this one.
    ids[50] = 9;
    assert.deepEqual((await read(shared, 60)).fed, [[50, 61]]);
    const other = await shared.openReplay({ program: null, anatomyPosition: null, activity: null, patternLayers: null, tokenCount: 3 });
    await other.cancel();
    assert.equal(prefix.held, 60);
    assert.equal(session.cleared, 0);
    // An activity replay starts no later than the first row it reduces, and leaves no state behind.
    const scales = await shared.uploadUnitScales({ dtype: "f32", shape: [L, 2 * F + H], data: new Float32Array(L * (2 * F + H)).fill(1) });
    const reduction = await shared.openReplay({
      program: null, anatomyPosition: null, patternLayers: null, tokenCount: 61, prefix: ids.slice(0, 61),
      activity: { spans: [{ firstRow: 0, rows: 3, firstPosition: 40 }], rowCount: 3, scales, traces: [], populationRow: null },
    });
    assert.equal(reduction.start, 40);
    await reduction.cancel();
    assert.equal(session.cleared, 1);
    context.grams = 0;
  }

  // Unit activity runs on drowse-core's replay reducers: the replay runs their wire (every
  // reducer on in every forward, the anatomy reads appended after them), and finishing reads the
  // session's state slot back as B1's peaks (value, row, rank |value|; a unit no row reached
  // reads row −1, rank −1), traces and population, as the wire's own decoder reads it.
  const scaleData = Float32Array.from({ length: L * (2 * F + H) }, (_, i) => 0.5 + Math.abs(value(i + 100)));
  const traces = [{ kind: "mlp", layer: 1, index: 2 }, { kind: "head", layer: 0, index: 1 }];
  const activityOf = (scales) => ({ spans: [{ firstRow: 0, rows: 3, firstPosition: 1 }], rowCount: 3, scales, traces, populationRow: 1 });
  /** The reducers' wire for the test's plan, and a state slot holding a peak for every unit but
   *  the last neuron and head of each layer. */
  const reducerState = async () => {
    const plan = activityPlan({
      spec, layerCount: L, request: activityOf(null), scales: scaleData,
      grams: new Float32Array(L * H * HD * HD), attnOutNormEps: [1e-6, 1e-6],
    });
    const wire = core.buildActivityWire(plan);
    const state = new Float32Array(wire.stateLen);
    const peaks = (base, width) => {
      for (let unit = 0; unit < width; unit += 1) {
        state[base + unit] = value(base + unit + 7) * 3;
        state[base + width + unit] = unit === width - 1 ? 0 : 1 + (unit % 3);
      }
    };
    for (let layer = 0; layer < L; layer += 1) peaks(layer * 2 * F, F);
    for (let layer = 0; layer < L; layer += 1) peaks(L * 2 * F + layer * 2 * H, H);
    const tracesAt = L * 2 * (F + H);
    for (let i = 0; i < traces.length * 3 + L * (F + H); i += 1) state[tracesAt + i] = value(i + 300);
    return { wire, state };
  };
  {
    const scales = await sites.uploadUnitScales({ dtype: "f32", shape: [L, 2 * F + H], data: scaleData });
    const { wire, state } = await reducerState();
    model.forwards.length = 0;
    const replay = await sites.openReplay({ program: null, anatomyPosition: 1, activity: activityOf(scales), patternLayers: null, tokenCount: 4 });
    const session = model.sessions.at(-1);
    session.getState = async (slot) => {
      assert.equal(slot, "drowse.activity");
      return state;
    };
    await replay.forward({ tokenIds: Int32Array.of(0, 1), frame: new Uint8Array(0) });
    await replay.forward({ tokenIds: Int32Array.of(2, 3), frame: new Uint8Array(0) });
    const result = await replay.finish();
    const hooks = model.prepared.at(-1);
    const reducers = JSON.parse(wire.json).actions;
    assert.deepEqual(hooks.wire.actions.slice(0, reducers.length), reducers);
    assert.ok(reducers.every((action) => action.op === "custom_wgsl"));
    assert.ok(hooks.wire.actions.slice(reducers.length).every((action) => action.op === "read"));
    assert.ok(model.forwards.every((entry) => entry.mask.length === hooks.wire.actions.length && entry.mask.every((on) => on === 1)));
    assert.ok(context.grams === L, "one gram kernel per layer");

    const layout = { value: 0, row: F, rank: 2 * F, headValue: 3 * F, headRow: 3 * F + H, headRank: 3 * F + 2 * H };
    assert.deepEqual(result.activity.state.shape, [L, 3 * (F + H)]);
    const got = result.activity.state.data;
    const decoded = wire.decode(state, 32);
    for (const peak of decoded.top) {
      const base = peak.layer * 3 * (F + H) + (peak.kind === "mlp" ? 0 : 3 * F);
      const width = peak.kind === "mlp" ? F : H;
      assert.equal(got[base + peak.index], Math.fround(peak.peak), peak.unit);
      assert.equal(got[base + width + peak.index], peak.raw_index, peak.unit);
      assert.equal(got[base + 2 * width + peak.index], Math.abs(Math.fround(peak.peak)), peak.unit);
    }
    assert.equal(decoded.top.length, L * (F - 1) + L * (H - 1));
    for (let layer = 0; layer < L; layer += 1) {
      const base = layer * 3 * (F + H);
      assert.deepEqual([got[base + layout.row + F - 1], got[base + layout.rank + F - 1]], [-1, -1]);
      assert.deepEqual([got[base + layout.headRow + H - 1], got[base + layout.headRank + H - 1]], [-1, -1]);
    }
    assert.deepEqual(result.activity.traces.shape, [2, 3]);
    decoded.traces.forEach((trace, t) => near(result.activity.traces.data.subarray(t * 3, (t + 1) * 3), Array.from(trace), 0));
    assert.deepEqual(result.activity.population.shape, [L, F + H]);
    decoded.population.layers.forEach(({ layer, neurons, heads }) => {
      near(result.activity.population.data.subarray(layer * (F + H), layer * (F + H) + F), Array.from(neurons), 0);
      near(result.activity.population.data.subarray(layer * (F + H) + F, (layer + 1) * (F + H)), Array.from(heads), 0);
    });
    assert.ok(hooks.freed && session.freed);
    wire.free();
  }

  // A steered replay: each segment's frame is the prepared program's mask (the reads appended
  // after it always on; an all-zero frame runs every write off and every read on), and the gates
  // score from the segment's last chunk. The prefill ends the prompt, so the generated-only "a"
  // fires on its last row alone (fire code 2): off in the chunk before, its last-row form in the
  // chunk holding that row.
  {
    const both = { prompt: true, generated: true, thinking: true, response: true, first_n: null, after_n: null, gate: null };
    const factors = new core.WhitenerFactors();
    const identity = Float64Array.from({ length: 16 }, (_, index) => (index % 5 === 0 ? 1 : 0));
    for (const layer of [0, 1]) factors.addLayer(layer, [0, 0, 0, 0], identity, [1, 1, 1, 1], 1e-3);
    const composer = new core.Composer(2, { 0: [0, 0, 0, 0], 1: [0, 0, 0, 0] }, factors.finish());
    composer.addVector("a", { 0: [1, 0, 0, 0], 1: [1, 0, 0, 0] }, 0.8, { control: { ...both, prompt: false } });
    composer.addVector("b", { 0: [0, 1, 0, 0], 1: [0, 1, 0, 0] }, 0.5, {
      control: { ...both, gate: { probe: "L1/n0", op: ">=", threshold: 0.5 } },
    });
    const program = composer.finish();
    const gate = new core.UnitGate("mlp", [1, 1]);
    const replayProgram = blockSites.melatoninReplayProgram({ program, gates: { units: new Map([["L1/n0", gate]]) } });
    assert.equal(replayProgram.controls.length, 3);
    model.forwards.length = 0;
    const replay = await sites.openReplay({ program: replayProgram, anatomyPosition: 3, activity: null, patternLayers: null, tokenCount: 5 });
    const prefill = replayProgram.frame(true, false, 0, null, true, 3);
    assert.deepEqual(Array.from(prefill), [1, 2, 0]);
    const scored = await replay.forward({ tokenIds: Int32Array.of(0, 1, 2), frame: Uint8Array.from(prefill) });
    const silent = new Uint8Array(3);
    await replay.forward({ tokenIds: Int32Array.of(3), frame: silent });
    await replay.forward({ tokenIds: Int32Array.of(4), frame: Uint8Array.from(replayProgram.frame(false, false, 2, scored.gateScores)) });
    await replay.finish();
    const hooks = model.prepared.at(-1);
    const wire = program.toMelatoninWire({ dModel: D, layers: [{ headDim: HD }, { headDim: HD }] }, {});
    const programActions = JSON.parse(wire.json).actions.length;
    const extra = hooks.wire.actions.length - programActions;
    assert.ok(extra > 0 && hooks.wire.actions.slice(programActions).every((action) => action.op === "read"));
    const withExtras = (mask) => [...Array.from(mask, Number), ...new Array(extra).fill(1)];
    const readOnly = JSON.parse(wire.json).actions.map((action) => (["read", "read_units", "cache"].includes(action.op) ? 1 : 0));
    assert.deepEqual(model.forwards.map((entry) => entry.mask), [
      withExtras(wire.mask(Uint8Array.of(1, 0, 0))),
      withExtras(wire.mask(Uint8Array.from(prefill))),
      withExtras(readOnly),
      withExtras(wire.mask(Uint8Array.from(replayProgram.frame(false, false, 2, scored.gateScores)))),
    ]);
    // The gate read the last chunk's last row (position 2) of neuron 0 at layer 1, before the
    // writes.
    const [key] = Object.keys(scored.gateScores);
    assert.equal(scored.gateScores[key], gate.value([Math.fround(readValue("mlp.act", 1, 2, 0, true))]));
    wire.free();

    // Steered with unit activity: the program's activity wire (the reducers ahead of its writes)
    // takes the steering wire's place; a silent frame keeps the reducers and gate reads on and
    // every write off.
    const scales = await sites.uploadUnitScales({ dtype: "f32", shape: [L, 2 * F + H], data: scaleData });
    const { wire: unsteered, state } = await reducerState();
    model.forwards.length = 0;
    const active = await sites.openReplay({ program: replayProgram, anatomyPosition: null, activity: activityOf(scales), patternLayers: null, tokenCount: 4 });
    model.sessions.at(-1).getState = async () => state;
    const opened = await active.forward({ tokenIds: Int32Array.of(0, 1, 2), frame: Uint8Array.from(prefill) });
    await active.forward({ tokenIds: Int32Array.of(3), frame: silent });
    const steeredResult = await active.finish();
    const plan = activityPlan({ spec, layerCount: L, request: activityOf(null), scales: scaleData, grams: new Float32Array(L * H * HD * HD), attnOutNormEps: [1e-6, 1e-6] });
    const activityWire = program.toActivityWire(plan, { dModel: D, layers: [0, 1].map(() => ({ headDim: HD, attnProj: true, mlpProj: true })), residualProbes: {} }, {});
    const steeredHooks = model.prepared.at(-1);
    assert.deepEqual(steeredHooks.wire.actions, JSON.parse(activityWire.json).actions);
    assert.ok(steeredHooks.wire.actions.slice(0, activityWire.replayActions).every((action) => action.op === "custom_wgsl"));
    const silentMask = model.forwards.at(-1).mask;
    assert.deepEqual(model.forwards[0].mask, Array.from(activityWire.mask(Uint8Array.of(1, 0, 0)), Number));
    assert.deepEqual(model.forwards[1].mask, Array.from(activityWire.mask(Uint8Array.from(prefill)), Number));
    assert.deepEqual(silentMask, Array.from(activityWire.mask(silent), Number));
    assert.ok(silentMask.slice(0, activityWire.replayActions).every((on) => on === 1) && silentMask.includes(0));
    assert.ok(Object.keys(opened.gateScores).length === 1);
    assert.deepEqual(steeredResult.activity.state.data, (await (async () => {
      const replayAgain = await sites.openReplay({ program: null, anatomyPosition: null, activity: activityOf(scales), patternLayers: null, tokenCount: 4 });
      model.sessions.at(-1).getState = async () => state;
      await replayAgain.forward({ tokenIds: Int32Array.of(0, 1, 2, 3), frame: new Uint8Array(0) });
      return (await replayAgain.finish()).activity.state.data;
    })()));
    activityWire.free();
    unsteered.free();
    program.free();
  }

  // Weight reads: a neuron's write (γ_mo ⊙ W_down[:, n]) and unit-norm reads (γ_mi ⊙ gate, up), a
  // head's write (γ_ao ⊙ W_O columns, [d, hd]) and its gram, the write scores and the neurons'
  // contributions through melatonin's write dots.
  {
    const unit = [{ kind: "mlp", layer: 1, index: 2 }];
    const weights = await model.neuronWeights(1, [2]);
    const mo = (await model.normWeights("blocks.1.mlp.post_norm")).weight;
    near((await sites.unitWeightRows("neuron_write", unit)).data, Array.from({ length: D }, (_, i) => mo[i] * weights.down[i]));
    const reads = (await sites.unitWeightRows("neuron_read", unit)).data;
    for (const part of [0, 1]) {
      const row = reads.subarray(part * D, (part + 1) * D);
      near([Math.hypot(...row)], [1]);
    }
    const head = await model.headWeights(0, [1]);
    const ao = (await model.normWeights("blocks.0.attn.post_norm")).weight;
    const write = Array.from({ length: D * HD }, (_, at) => ao[Math.floor(at / HD)] * head.o[(at % HD) * D + Math.floor(at / HD)]);
    near((await sites.unitWeightRows("head_write", [{ kind: "head", layer: 0, index: 1 }])).data, write);
    const gram = Array.from({ length: HD * HD }, (_, at) => {
      const [a, c] = [Math.floor(at / HD), at % HD];
      return Array.from({ length: D }, (_, i) => write[i * HD + a] * write[i * HD + c]).reduce((x, y) => x + y, 0);
    });
    near((await sites.headWriteGrams([{ layer: 0, head: 1 }])).data, gram);
    const x = { dtype: "f32", shape: [1, 1, D], data: Float32Array.of(1, -1, 0.5, 2) };
    const all = await model.neuronWeights(1, [0, 1, 2]);
    const products = context.calls;
    near((await sites.layerWriteScores(x, Int32Array.of(1))).data,
      [0, 1, 2].map((n) => Array.from({ length: D }, (_, i) => x.data[i] * mo[i] * all.down[n * D + i]).reduce((a, b) => a + b, 0)));
    // c_n = act_n · ((g ⊙ γ_mo) · W_down[:, n]) · r_mo at two layers at once.
    const g = Float32Array.of(0.3, -0.7, 1.1, 0.2, -0.4, 0.9, 0.1, 1.3);
    const act = Float32Array.of(0.5, -2, 1.5, 1, 0.25, -0.75);
    const mlpO = Float32Array.of(1, 0.5, -0.25, 2, -1, 0.75, 0.5, 0.25);
    const contributions = await sites.neuronContributions(
      { dtype: "f32", shape: [2, D], data: g }, { dtype: "f32", shape: [2, F], data: act },
      { dtype: "f32", shape: [2, D], data: mlpO }, Int32Array.of(0, 1));
    assert.deepEqual(contributions.shape, [2, F]);
    const expected = [];
    for (const [l, layer] of [0, 1].entries()) {
      const gm = (await model.normWeights(`blocks.${layer}.mlp.post_norm`)).weight;
      const down = (await model.neuronWeights(layer, [0, 1, 2])).down;
      const r = 1 / Math.sqrt(mlpO.subarray(l * D, (l + 1) * D).reduce((sum, v) => sum + v * v, 0) / D + 1e-6);
      for (let n = 0; n < F; n += 1) {
        const dot = Array.from({ length: D }, (_, i) => g[l * D + i] * gm[i] * down[n * D + i]).reduce((a, b) => a + b, 0);
        expected.push(act[l * F + n] * dot * r);
      }
    }
    near(contributions.data, expected);
    // c_h = r_ao · Σ_j ((g ⊙ γ_ao)ᵀ W_O)[h·hd + j] · z[h·hd + j] at two layers at once.
    const z = Float32Array.of(0.5, -1, 0.25, 2, -0.5, 1.5, 0.75, -0.25);
    const attnO = Float32Array.of(0.25, -1, 2, 0.5, 1, 1, -0.5, 0.75);
    const headC = await sites.headContributions(
      { dtype: "f32", shape: [2, D], data: g }, { dtype: "f32", shape: [2, H * HD], data: z },
      { dtype: "f32", shape: [2, D], data: attnO }, Int32Array.of(0, 1));
    assert.deepEqual(headC.shape, [2, H]);
    const expectedHeads = [];
    for (const [l, layer] of [0, 1].entries()) {
      const ga = (await model.normWeights(`blocks.${layer}.attn.post_norm`)).weight;
      const o = (await model.headWeights(layer, [0, 1])).o;
      const r = 1 / Math.sqrt(attnO.subarray(l * D, (l + 1) * D).reduce((sum, v) => sum + v * v, 0) / D + 1e-6);
      for (let h = 0; h < H; h += 1) {
        let total = 0;
        for (let j = 0; j < HD; j += 1) {
          const dot = Array.from({ length: D }, (_, i) => g[l * D + i] * ga[i] * o[(h * HD + j) * D + i]).reduce((a, b) => a + b, 0);
          total += dot * z[l * H * HD + h * HD + j];
        }
        expectedHeads.push(r * total);
      }
    }
    near(headC.data, expectedHeads);
    // One write-dot read per layer, the layers of a call at once, and no weight rows through the GPU product.
    assert.deepEqual(model.writeDotLayers.slice(-3).sort(), [0, 1, 1]);
    assert.deepEqual(model.headDotLayers.slice(-2).sort(), [0, 1]);
    assert.equal(context.calls, products);
  }

  // Lens matrices: resident on the GPU from upload to release, and every product with one (rows
  // through several at once, vocabulary rows through one, the S footprint directions and probes)
  // runs on melatonin's lens transport, one call each.
  {
    const planes = [0, 1].map((layer) => Float32Array.from({ length: D * D }, (_, i) => value(9000 + layer * 100 + i)));
    const handles = [];
    for (const [layer, plane] of planes.entries()) {
      handles.push(await sites.uploadLensLayer("s", "out", layer, { dtype: "f32", shape: [D, D], data: plane }));
    }
    const made = model.lensMatrices.slice(-2);
    const times = (x, plane, transposed) => Array.from({ length: D }, (_, j) =>
      Array.from({ length: D }, (_, i) => x[i] * (transposed ? plane[j * D + i] : plane[i * D + j])).reduce((a, b) => a + b, 0));
    const before = model.transports.length;
    const products = context.calls;
    const rows = Float32Array.of(1, -0.5, 0.25, 2, -1, 0.75, 1.5, -0.25);
    for (const transposed of [false, true]) {
      const moved = await sites.lensTransport({ dtype: "f32", shape: [2, 1, D], data: rows }, handles, transposed);
      near(moved.data, [0, 1].flatMap((c) => times(rows.subarray(c * D, (c + 1) * D), planes[c], transposed)));
    }
    const { weight: gf } = await model.normWeights("norm_final");
    const unembed = await model.unembedRows([4, 0, 2]);
    const through = await sites.vocabRowsTimes({ kind: "unembed", ids: Int32Array.of(4, 0, 2), factor: { lens: handles[1], transpose: true } });
    near(through.data, [0, 1, 2].flatMap((r) => times(Array.from({ length: D }, (_, i) => unembed[r * D + i] * gf[i]), planes[1], true)));

    // S: K_L ẽ_v for both layers against the host product over the transposed planes, and the
    // probes' z against `(u · ẽ_q) / sqrt(uᵀ Σ_E u)`, `u = (h_L − μ_L) @ K_L`.
    const sigmaE = Float32Array.from({ length: D * D }, (_, i) => (Math.floor(i / D) === i % D ? 1 : 0) + 0.1 * value(500 + i) ** 2);
    const stats = await sites.uploadEmbeddingStatistics({
      meanE: { dtype: "f32", shape: [D], data: Float32Array.of(0.1, -0.2, 0.05, 0.3) },
      sigmaE: { dtype: "f32", shape: [D, D], data: sigmaE },
      mask: { dtype: "u32", shape: [1], data: Uint32Array.of(0b111111) },
    });
    const ids = Int32Array.of(3, 5);
    const directions = await sites.footprintDirections(handles, ids, stats);
    const transposedPlanes = planes.map((plane) => Float32Array.from({ length: D * D }, (_, at) => plane[(at % D) * D + Math.floor(at / D)]));
    for (const c of [0, 1]) {
      const viaProduct = await sites.vocabRowsTimes({ kind: "embed", ids, factor: { dtype: "f32", shape: [D, D], data: transposedPlanes[c] }, statistics: stats });
      near(directions.data.subarray(c * ids.length * D, (c + 1) * ids.length * D), viaProduct.data);
    }
    const hidden = Float32Array.of(0.5, 1, -1, 0.25, 2, -0.5, 0.75, 1);
    const meansOut = Float32Array.of(0.1, 0.1, -0.2, 0, 0.3, -0.1, 0.2, 0.4);
    const eTilde = Float32Array.of(1, 0.5, -0.5, 0.25, -1, 2, 0.5, 0.75, 0.3, -0.3, 1, 1);
    const probes = await sites.slensProbes({
      hidden: { dtype: "f32", shape: [L, D], data: hidden }, meansOut: { dtype: "f32", shape: [L, D], data: meansOut },
      lens: handles, eTilde: { dtype: "f32", shape: [3, D], data: eTilde }, statistics: stats,
    });
    const expectedProbes = [0, 1].flatMap((layer) => {
      const u = times(Array.from({ length: D }, (_, i) => hidden[layer * D + i] - meansOut[layer * D + i]), planes[layer], false);
      const q = u.reduce((sum, ui, i) => sum + ui * u.reduce((row, uj, j) => row + sigmaE[i * D + j] * uj, 0), 0);
      return [0, 1, 2].map((p) => u.reduce((sum, ui, i) => sum + ui * eTilde[p * D + i], 0) / Math.sqrt(q));
    });
    near(probes.data, expectedProbes);
    assert.deepEqual(model.transports.slice(before).map((t) => t.blocks), [2, 2, 1, 2, 2]);

    // The footprint ranks on the GPU (melatonin's `sLensFootprint`): `uᵀ Σ_E u` (`Σ_E u` through
    // `Σ_E` resident on the GPU) and the mask's dropped ids go in, each row's top k comes back, and
    // no vocabulary forward runs.
    const dropping = await sites.uploadEmbeddingStatistics({
      meanE: { dtype: "f32", shape: [D], data: Float32Array.of(0.1, -0.2, 0.05, 0.3) },
      sigmaE: { dtype: "f32", shape: [D, D], data: sigmaE },
      mask: { dtype: "u32", shape: [1], data: Uint32Array.of(0b111011) },
    });
    const u = Float32Array.of(1, -0.5, 0.25, 2, -1, 0.75, 1.5, -0.25);
    const forwards = model.forwards.length;
    const transports = model.transports.length;
    const top = await sites.footprintTopK({ dtype: "f32", shape: [2, D], data: u }, 3, dropping);
    assert.equal(model.forwards.length, forwards, "the footprint runs no vocabulary forward");
    assert.deepEqual(model.transports.slice(transports), [{ blocks: 1, transpose: false }], "Σ_E u is one GPU transport");
    const embed = await model.embedRows([0, 1, 2, 3, 4, 5]);
    const meanE = [0.1, -0.2, 0.05, 0.3];
    const expectedTop = [0, 1].map((r) => {
      const ur = Array.from(u.subarray(r * D, (r + 1) * D));
      const q = ur.reduce((sum, ui, i) => sum + ui * ur.reduce((row, uj, j) => row + sigmaE[i * D + j] * uj, 0), 0);
      const offset = ur.reduce((sum, ui, i) => sum + ui * meanE[i], 0);
      const z = [0, 1, 3, 4, 5].map((v) => [v, (Math.sqrt(D) * ur.reduce((sum, ui, i) => sum + ui * embed[v * D + i], 0) - offset) / Math.sqrt(q)]);
      return z.sort((a, b) => (b[1] - a[1]) || a[0] - b[0]).slice(0, 3);
    });
    assert.deepEqual(top.ids.shape, [2, 3]);
    assert.deepEqual(Array.from(top.ids.data), expectedTop.flatMap((row) => row.map(([v]) => v)));
    near(top.z.data, expectedTop.flatMap((row) => row.map(([, z]) => z)));
    const call = model.footprints.at(-1);
    assert.deepEqual([call.nRows, call.maskIds, call.topK], [2, [2], 3]);
    // Only four tokens kept: a wider k is cut to them.
    const narrow = await sites.uploadEmbeddingStatistics({
      meanE: { dtype: "f32", shape: [D], data: Float32Array.of(0.1, -0.2, 0.05, 0.3) },
      sigmaE: { dtype: "f32", shape: [D, D], data: sigmaE },
      mask: { dtype: "u32", shape: [1], data: Uint32Array.of(0b011011) },
    });
    assert.deepEqual((await sites.footprintTopK({ dtype: "f32", shape: [2, D], data: u }, 8, narrow)).ids.shape, [2, 4]);
    // Released, the statistics free their GPU `Σ_E`.
    const sigmas = model.lensMatrices.filter((matrix) => matrix.data.length === D * D && matrix.data.every((x, i) => x === sigmaE[i]));
    assert.ok(sigmas.length >= 2 && sigmas.every((matrix) => !matrix.freed));
    await sites.release(dropping);
    await sites.release(narrow);
    assert.equal(sigmas.filter((matrix) => matrix.freed).length, 2, "both statistics' Σ_E are freed");
    assert.equal(context.calls - products, 2, "only the two reference products ran on the custom kernel");

    // Released, each matrix is freed and its handle refused.
    for (const handle of handles) await sites.release(handle);
    assert.ok(made.every((matrix) => matrix.freed));
    await assert.rejects(sites.lensTransport({ dtype: "f32", shape: [1, 1, D], data: rows.subarray(0, D) }, [handles[0]], false), TypeError);
  }

  // Vocabulary reads: every token's logit of a residual row is lm_head over the final norm's
  // output, patched in for placeholder tokens.
  {
    const row = Float32Array.of(0.5, -1, 2, 0.25);
    const { weight, eps } = await model.normWeights("norm_final");
    const scale = 1 / Math.sqrt(row.reduce((sum, v) => sum + v * v, 0) / D + eps);
    const unembed = await model.unembedRows([0, 1, 2, 3, 4, 5]);
    const logits = Array.from({ length: V }, (_, v) => Array.from({ length: D }, (_, i) => unembed[v * D + i] * row[i] * scale * weight[i]).reduce((a, b) => a + b, 0));
    const read = await sites.vocabTokenLogits({ dtype: "f32", shape: [1, D], data: row }, { dtype: "i32", shape: [1, 2], data: Int32Array.of(4, 1) });
    near(read.logits.data, [logits[4], logits[1]]);
    const max = Math.max(...logits);
    near(read.logSumExp.data, [max + Math.log(logits.reduce((sum, v) => sum + Math.exp(v - max), 0))]);
  }

  // The unembedding here is the embedding, so every token's score comes off the embedding and no
  // rows are read back: the same numbers as the rows' products. An unembedding of its own keeps
  // the rows and the forward.
  {
    const all = Int32Array.from({ length: V }, (_, v) => v);
    const factor = { dtype: "f32", shape: [D, 3], data: Float32Array.from({ length: D * 3 }, (_, i) => value(i + 7)) };
    const mask = Uint32Array.of(2 ** V - 1);
    const statistics = await sites.uploadEmbeddingStatistics({
      meanE: { dtype: "f32", shape: [D], data: Float32Array.from({ length: D }, (_, i) => value(i + 300)) },
      sigmaE: { dtype: "f32", shape: [D, D], data: Float32Array.from({ length: D * D }, (_, i) => (i % (D + 1) ? 0 : 1)) },
      mask: { dtype: "u32", shape: [1], data: mask },
    });
    for (const kind of ["embed", "unembed"]) {
      const request = { kind, factor, ...(kind === "embed" ? { statistics } : {}) };
      const rows = await sites.vocabRowsTimes({ ...request, ids: all });
      const scores = await sites.vocabScores(request);
      assert.deepEqual(scores.shape, [3, V]);
      for (let v = 0; v < V; v += 1) near([0, 1, 2].map((j) => scores.data[j * V + v]), Array.from(rows.data.subarray(v * 3, v * 3 + 3)));
    }
    await sites.release(statistics);

    const n = 1100;
    const x = Float32Array.from({ length: n * 2 }, (_, i) => value(i + 11));
    const y = Float32Array.from({ length: n * 5 }, (_, i) => value(i + 13));
    const gram = await sites.vocabGram({ dtype: "f32", shape: [n, 2], data: x }, { dtype: "f32", shape: [n, 5], data: y });
    for (let i = 0; i < 2; i += 1) {
      for (let j = 0; j < 5; j += 1) {
        let sum = 0;
        for (let r = 0; r < n; r += 1) sum += x[r * 2 + i] * y[r * 5 + j];
        assert.ok(Math.abs(gram[i * 5 + j] - sum) < 1e-3);
      }
    }

    const untied = new BlockModel();
    untied.unembedRows = async (ids) => (await untied.embedRows(ids)).map((value) => value * 2);
    const own = blockSites.melatoninBlockSitesBackend({ model: untied, context, spec, unitRefusal: null, contextTokens: 16, prefillChunkSize: 2, core });
    assert.equal(await own.vocabScores({ kind: "unembed", factor }), null);
    await own.vocabLogitMoments({ dtype: "f32", shape: [1, D], data: Float32Array.of(0.5, -1, 2, 0.25) });
    const patch = untied.forwards.at(-1).hooks.wire.actions[0];
    assert.deepEqual([patch.op, patch.site, patch.alpha], ["patch", "norm_final", 1]);
  }

  // GPT-NeoX on native's anatomy conventions (`model/units.py`, `loom/node_replay.py`): a parallel
  // block's `mid` is its input plus the attention write; writes, read rows and cotangents are
  // centred over d; an ungated neuron reads one row; the final norm is a LayerNorm with a bias;
  // a head's OV and input reads refuse with native's text.
  {
    assert.ok(context.centred.length > 0 && context.centred.every((flag) => !flag), "an RMSNorm model's grams are not centred");
    const nx = new BlockModel({ modelType: "gpt_neox" });
    const { spec: nxSpec } = await blockSites.melatoninBlockSpec(nx, { hidden_act: "gelu" });
    const nxSites = blockSites.melatoninBlockSitesBackend({ model: nx, context, spec: nxSpec, unitRefusal: null, contextTokens: 16, prefillChunkSize: 2, core });
    const nxLayout = anatomyTapLayout(D, nxSpec);
    const centred = (row) => {
      const mean = row.reduce((a, b) => a + b, 0) / row.length;
      return row.map((x) => x - mean);
    };
    const dot = (a, b) => a.reduce((sum, x, i) => sum + x * b[i], 0);
    const unit = (row) => {
      const norm = Math.max(Math.hypot(...row), 1e-12);
      return row.map((x) => x / norm);
    };

    const replay = await nxSites.openReplay({ program: null, anatomyPosition: 2, activity: null, patternLayers: null, tokenCount: 3 });
    await replay.forward({ tokenIds: Int32Array.of(0, 1, 2), frame: new Uint8Array(0) });
    const taps = (await replay.finish()).anatomyTaps.data;
    assert.ok(nx.prepared.at(-1).wire.actions.every((action) => !action.site.endsWith("resid_mid")), "a parallel block reads no resid_mid");
    for (let layer = 0; layer < L; layer += 1) {
      const blockIn = Array.from({ length: D }, (_, i) => layer === 0 ? readValue("resid_pre", 0, 2, i, false) : readValue("resid_post", layer - 1, 2, i, false));
      const mid = blockIn.map((x, i) => x + readValue("attn.out", layer, 2, i, false));
      near(taps.subarray(layer * nxLayout.stride + nxLayout.mid, layer * nxLayout.stride + nxLayout.mid + D), mid);
    }
    const grid = await nxSites.openReplay({
      program: null, anatomyPosition: null, activity: null, patternLayers: null, tokenCount: 3,
      residuals: { site: "mid", layers: [1], start: 2, stop: 3 },
    });
    await grid.forward({ tokenIds: Int32Array.of(0, 1, 2), frame: new Uint8Array(0) });
    near((await grid.finish()).residuals.data, taps.subarray(nxLayout.stride + nxLayout.mid, nxLayout.stride + nxLayout.mid + D));

    const ref = { kind: "mlp", layer: 1, index: 2 };
    const down = Array.from({ length: D }, (_, i) => weight(3, 1, 2, i));
    near((await nxSites.unitWeightRows("neuron_write", [ref])).data, centred(down));
    const gmi = (await nx.normWeights("blocks.1.ln2")).weight;
    const fc = Array.from({ length: D }, (_, i) => weight(2, 1, 2, i));
    near((await nxSites.unitWeightRows("neuron_read", [ref])).data, [...unit(centred(fc.map((x, i) => x * gmi[i]))), 0, 0, 0, 0]);
    const o = (await nx.headWeights(0, [1])).o;
    const headWrite = (await nxSites.unitWeightRows("head_write", [{ kind: "head", layer: 0, index: 1 }])).data;
    for (let j = 0; j < HD; j += 1) {
      near(Array.from({ length: D }, (_, i) => headWrite[i * HD + j]), centred(Array.from({ length: D }, (_, i) => o[j * D + i])));
    }
    const grams = (await nxSites.headWriteGrams([{ layer: 0, head: 1 }])).data;
    near(grams, Array.from({ length: HD * HD }, (_, at) =>
      Array.from({ length: D }, (_, i) => headWrite[i * HD + Math.floor(at / HD)] * headWrite[i * HD + (at % HD)]).reduce((a, b) => a + b, 0)));
    assert.deepEqual(context.centred.slice(-1), [true]);
    await assert.rejects(nxSites.unitWeightRows("head_read", [{ kind: "head", layer: 0, index: 1 }]),
      (error) => error.code === "UnsupportedBlockError" && error.status === 422 && /no softmax self-attention/u.test(error.message));

    const x = Float32Array.of(1, -0.5, 0.25, 2);
    const downs = [0, 1, 2].map((n) => Array.from({ length: D }, (_, i) => weight(3, 1, n, i)));
    near((await nxSites.layerWriteScores({ dtype: "f32", shape: [1, 1, D], data: x }, Int32Array.of(1))).data, downs.map((w) => dot(Array.from(x), centred(w))));
    const gmi0 = (await nx.normWeights("blocks.0.ln2")).weight;
    const reads = (await nxSites.layerReadScores({ dtype: "f32", shape: [1, 1, D], data: x }, Int32Array.of(0))).data;
    near(reads, [
      ...[0, 1, 2].map((n) => dot(unit(centred(Array.from({ length: D }, (_, i) => weight(2, 0, n, i) * gmi0[i]))), Array.from(x))),
      0, 0, 0,
    ]);

    const g = Float32Array.of(0.3, -0.7, 1.1, 0.2);
    const act = Float32Array.of(0.5, -2, 1.5);
    const contributions = await nxSites.neuronContributions({ dtype: "f32", shape: [1, D], data: g }, { dtype: "f32", shape: [1, F], data: act },
      { dtype: "f32", shape: [1, D], data: Float32Array.of(1, 2, 3, 4) }, Int32Array.of(1));
    near(contributions.data, downs.map((w, n) => act[n] * dot(centred(Array.from(g)), w)));
    const z = Float32Array.of(0.5, -1, 0.25, 2);
    const o1 = (await nx.headWeights(1, [0, 1])).o;
    const headC = await nxSites.headContributions({ dtype: "f32", shape: [1, D], data: g }, { dtype: "f32", shape: [1, H * HD], data: z },
      { dtype: "f32", shape: [1, D], data: Float32Array.of(1, 2, 3, 4) }, Int32Array.of(1));
    near(headC.data, [0, 1].map((h) => [0, 1].reduce((sum, j) =>
      sum + dot(centred(Array.from(g)), Array.from({ length: D }, (_, i) => o1[(h * HD + j) * D + i])) * z[h * HD + j], 0)));

    // The final norm: `u = r · γ_f ⊙ W_U[v]` centred, `r` over the centred row; the logits are
    // `W_U · (γ_f ⊙ (h − mean)·r + β_f)`.
    const h = Float32Array.of(0.5, -1, 2, 0.25);
    const { weight: gf, bias: bf, eps } = await nx.normWeights("norm_final");
    const hc = centred(Array.from(h));
    const r = 1 / Math.sqrt(hc.reduce((sum, v) => sum + v * v, 0) / D + eps);
    const unembed = await nx.unembedRows([0, 1, 2, 3, 4, 5]);
    const row4 = Array.from(unembed.subarray(4 * D, 5 * D));
    near((await nxSites.unembedCotangent({ dtype: "f32", shape: [1, D], data: h }, Int32Array.of(4))).data, centred(row4.map((w, i) => r * gf[i] * w)));
    const normed = hc.map((v, i) => v * r * gf[i] + bf[i]);
    const logits = Array.from({ length: V }, (_, v) => dot(normed, Array.from(unembed.subarray(v * D, (v + 1) * D))));
    const read = await nxSites.vocabTokenLogits({ dtype: "f32", shape: [1, D], data: h }, { dtype: "i32", shape: [1, 2], data: Int32Array.of(4, 1) });
    near(read.logits.data, [logits[4], logits[1]]);
  }

  // Teacher-forced scoring: prefill-sized chunks on a fresh session, logits only where a position
  // predicts a scored token, the steering at rest; the log-softmax at each predictor.
  {
    model.forwards.length = 0;
    const engine = { model, prefillChunkSize: 2, vocabSize: V };
    const [scores, empty] = await scoreSequences(engine, { sequences: [[0, 1, 2, 3, 4], [5, 5]], cuts: [2, 2], hookProgram: null });
    assert.deepEqual(empty, []);
    assert.deepEqual(model.forwards.map((entry) => [entry.ids, entry.first, entry.logits]), [
      [[0, 1], 0, { positions: [1] }],
      [[2, 3], 2, { positions: [0, 1] }],
    ]);
    const logprob = (position, token) => {
      const row = Array.from({ length: V }, (_, v) => Math.fround(value(position * 17 + v * 3) * 4));
      const max = Math.max(...row);
      return row[token] - max - Math.log(row.reduce((sum, v) => sum + Math.exp(v - max), 0));
    };
    near(scores, [logprob(1, 2), logprob(2, 3), logprob(3, 4)]);
    assert.ok(model.sessions.at(-1).freed);
    await assert.rejects(
      scoreSequences(engine, { sequences: [[0, 9]], cuts: [1], hookProgram: null }),
      (error) => error.code === "INVALID_REPLAY_REQUEST",
    );
  }
  console.log("melatonin block sites: ok");
} finally {
  await server.close();
}
