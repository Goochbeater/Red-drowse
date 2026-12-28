// The fixture runtime's tiny models (webui/src/hosted/runtime/units/): each arch's weights
// regenerate to the model file's digests and its tokenizer reads the recorded short prompt.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({
  root: fileURLToPath(new URL("..", import.meta.url)),
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});
try {
  const tiny = await server.ssrLoadModule("/src/hosted/runtime/units/tinyModels.ts");
  const file = JSON.parse(readFileSync(new URL("../src/hosted/runtime/fixtures/units-tiny-models-v1.json", import.meta.url), "utf8"));

  for (const arch of ["gemma3", "qwen3"]) {
    const record = file.arches[arch];
    const tensors = tiny.tinyTensors(file, arch);
    for (const entry of record.tensors) {
      const value = tensors.get(entry.name);
      const digest = createHash("sha256").update(Buffer.from(value.buffer, value.byteOffset, value.byteLength)).digest("hex");
      assert.equal(digest, entry.sha256, `${arch} ${entry.name} regenerates to its digest`);
    }
    const tokenizer = tiny.tinyTokenizer(record);
    assert.equal(tokenizer.size, record.tokenizer.size);
    const text = { gemma3: "Kp=q;Wx7&zR", qwen3: "Kp=q;Wx7&zR!" }[arch];
    const ids = [...(record.tokenizer.bos === null ? [] : [record.tokenizer.bos]), ...tokenizer.encode(text)];
    assert.deepEqual(ids, record.short_prompt, `${arch} short prompt tokenizes as drowse's`);
    assert.equal(tokenizer.decode(record.short_prompt), (record.tokenizer.bos === null ? "" : "<bos>") + text);
  }
  // A label fetch that fails says so in the catalog status, so the caller asks again, and the
  // request still answers.
  const { fetchNeuronLensLabels } = await server.ssrLoadModule("/src/hosted/runtime/units/neuronLensLabels.ts");
  const online = globalThis.fetch;
  globalThis.fetch = async () => { throw new TypeError("offline"); };
  try {
    const refs = [{ unit: "L0/n1", kind: "mlp", layer: 0, index: 1 }, { unit: "L0/Q2", kind: "head", layer: 0, index: 2 }];
    const offline = await fetchNeuronLensLabels("Qwen/Qwen3-1.7B", refs);
    assert.equal(offline.catalog.bound, false);
    assert.match(offline.catalog.reason, /could not be fetched/u);
    assert.deepEqual(offline.labels.map((row) => row.label), [null, null, null]);
    globalThis.fetch = async () => Response.json({});
    assert.equal((await fetchNeuronLensLabels("Qwen/Qwen3-1.7B", refs)).catalog.bound, true);
  } finally {
    globalThis.fetch = online;
  }
  console.log("units tiny models: weights and tokenizers regenerate");

  // A v8 lens holds a matrix per input: over two that differ, every unit read equals the read
  // through one matrix per place holding its input's, as a v7 pack serves it.
  {
    const { fixtureReplay, fixtureUnits } = await server.ssrLoadModule("/src/hosted/runtime/units/fixtureUnits.ts");
    const { cpuBlockSitesBackend } = await server.ssrLoadModule("/src/hosted/runtime/units/cpuBackend.ts");
    const { BrowserUnitsService } = await server.ssrLoadModule("/src/hosted/runtime/units/unitsService.ts");
    const { footprintTop } = await server.ssrLoadModule("/src/hosted/runtime/units/slens.ts");
    const { referenceReadContext } = await server.ssrLoadModule("/src/hosted/runtime/units/referenceContext.ts");
    const { parseSteeringExpression } = await server.ssrLoadModule("/src/hosted/runtime/steeringExpression.ts");
    const { model, tokenizer, packs } = await fixtureUnits();
    const d = model.hiddenSize;
    const otherMatrix = (family, site, layer) => tiny.lensMatrix(
      file.generator.seed, 5000 + 200 * (family === "R" ? 0 : 1) + 100 * (site === "out" ? 0 : 1) + layer, d,
    );
    const tree = { nodes: [{ id: "root", parent_id: null, text: "" }, { id: "n", parent_id: "root", text: "Kp=q;Wx7" }] };
    const replay = fixtureReplay(() => tree, tokenizer);
    const word = "a";
    assert.equal(tokenizer.encode(word).length, 1);
    const tokenId = tokenizer.encode(word)[0];
    const lensProbes = ["jlens", "slens"].map((namespace) => ({
      family: "lens", namespace, name: `${namespace}/${word}`, word, token_id: tokenId, layers: [0, 1],
    }));

    // `pick(family, site, input)`: "W" the fixture's matrix, "R" the other one.
    async function reads(pick, split) {
      const uploads = [];
      const device = cpuBlockSitesBackend(model, { contextTokens: 128 });
      const { anatomyTapLayout } = await server.ssrLoadModule("/src/hosted/runtime/modelBackend.ts");
      const layout = anatomyTapLayout(d, model.spec);
      const backend = {
        ...device,
        // The reference backend does not steer: stand a steering delta in what the anatomy taps.
        openReplay: async (...args) => {
          const open = await device.openReplay(...args);
          return {
            ...open,
            finish: async () => {
              const result = await open.finish();
              const taps = result.anatomyTaps?.data;
              if (taps) {
                for (let layer = 0; layer < model.layerCount; layer += 1) {
                  for (let i = 0; i < d; i += 1) taps[layer * layout.stride + layout.outPre + i] -= Math.cos(layer + 3 * i);
                }
              }
              return result;
            },
          };
        },
        uploadLensLayer: (family, site, layer, matrix) => {
          uploads.push(`${family}:${site}:${layer}`);
          return device.uploadLensLayer(family, site, layer, matrix);
        },
      };
      const over = {
        ...packs,
        lens: (family) => {
          const base = packs.lens(family);
          return {
            ...base,
            split,
            fetch: async (site, layer, input) =>
              pick(family, site, input) === "W" ? base.fetch(site, layer) : otherMatrix(family, site, layer),
          };
        },
      };
      const service = new BrowserUnitsService({
        modelId: "tiny",
        blockSites: () => backend,
        packs: () => over,
        tokenTexts: async (ids) => ids.map((id) => tokenizer.decode([id])),
        resolveToken: async (text) => tokenizer.encode(text)[0],
        replay: () => replay,
      });
      const request = (method, args, context) => service.request(method, args, context);
      const out = {};
      for (const hideHubs of [false, true]) {
        for (const unit of ["L0/mlp3", "L1/mlp3", "L1/Q1", "L2/Q1"]) {
          out[`${unit} ${hideHubs}`] = await request("unitRead", [unit, { k: 5, hideHubs }]);
        }
      }
      for (const by of ["writes", "fires"]) out[`top ${by}`] = await request("unitTop", [word, { by, k: 12 }]);
      const anatomy = await request("tokenAnatomy", ["n", 3, { k: 4 }], { lensProbes });
      out.anatomy = anatomy.measurements.anatomy;
      out.probes = anatomy.measurements.instruments.lens.readings;
      const source = await service.programSource();
      await source.prepare(parseSteeringExpression(`0.5 slens/${word}`, { manifolds: [] }));
      out.atom = [...source.slensAtom(word).directions].map(([layer, direction]) => [layer, [...direction]]);
      const hidden = Float32Array.from({ length: model.layerCount * d }, (_, i) => Math.sin(i + 1));
      out.slensReadings = (await service.slensReads(hidden, [{ name: word, tokenId }])).readings;
      return { out, uploads };
    }

    const split = await reads((_family, _site, input) => input === "write" ? "W" : "R", true);
    const allWrite = await reads(() => "W", false);
    const allRead = await reads(() => "R", false);
    // A neuron writes at `out` and fires on `mid`; a head writes at `mid` and reads the block
    // below's `out`: one matrix per place can stand for each of them.
    const neuronPlaces = await reads((_family, site) => site === "out" ? "W" : "R", false);
    const headPlaces = await reads((_family, site) => site === "out" ? "R" : "W", false);
    const same = (key, expected, pick = (value) => value) => {
      assert.deepEqual(pick(split.out[key]), pick(expected.out[key]), key);
    };
    const differ = (key, left, right, pick = (value) => value) => {
      assert.notDeepEqual(pick(left.out[key]), pick(right.out[key]), `${key}: the two matrices must read differently`);
    };
    // The tiny lenses fit R at `mid` layers 1 and 3 and S at 0 and 2: each family has its units.
    for (const hideHubs of [false, true]) {
      for (const [half, neuronUnit, headUnit] of [["r", "L1/mlp3", "L1/Q1"], ["s", "L0/mlp3", "L2/Q1"]]) {
        const neuron = `${neuronUnit} ${hideHubs}`;
        for (const [where, other] of [["writes", allRead], ["fires_on", allWrite]]) {
          const pick = (value) => value.poles.map((pole) => pole[where][half]);
          differ(neuron, neuronPlaces, other, pick);
          same(neuron, neuronPlaces, pick);
        }
        const head = `${headUnit} ${hideHubs}`;
        for (const pick of [(value) => value.copies[half], (value) => value.suppresses[half]]) {
          same(head, headPlaces, pick);
          differ(head, headPlaces, allWrite, pick);
          differ(head, headPlaces, allRead, pick);
        }
        const inputs = (value) => ["query", "key", "value"].map((role) => value.inputs[role][half]);
        same(head, headPlaces, inputs);
        differ(head, headPlaces, allWrite, inputs);
      }
      same(`L1/Q1 ${hideHubs}`, headPlaces, (value) => value.copy_score);
    }
    for (const half of ["r", "s"]) {
      const pick = (value) => value.hits.map((hit) => [hit.unit, hit.pole, hit[half]]);
      differ("top writes", allWrite, allRead, pick);
      differ("top fires", allWrite, allRead, pick);
      same("top writes", allWrite, pick);
      same("top fires", allRead, pick);
    }
    for (const key of ["anatomy", "probes", "slensReadings"]) {
      differ(key, allWrite, allRead);
      same(key, allWrite);
    }
    // The anatomy's R and S reads of each delta, and its contributions through the R lens.
    for (const pick of [
      (value) => value.layers.map((layer) => [layer.reads_as.r, layer.attention.r, layer.mlp.r]),
      (value) => value.layers.map((layer) => [layer.reads_as.s, layer.attention.s, layer.mlp.s]),
      (value) => value.units,
      (value) => value.layers.map((layer) => layer.steering.r),
      (value) => value.layers.map((layer) => layer.steering.s),
    ]) {
      differ("anatomy", allWrite, allRead, pick);
      same("anatomy", allWrite, pick);
    }
    differ("atom", allWrite, allRead);
    same("atom", allRead);
    // One upload per place where one matrix serves both inputs, one per input where it does not.
    for (const shared of [allWrite, allRead, neuronPlaces, headPlaces]) {
      assert.equal(new Set(shared.uploads).size, shared.uploads.length, "a v7 place uploads once");
    }
    assert.ok(split.uploads.length > new Set(split.uploads).size);

    // The reference context's host lens, and the S top-k of a residual.
    const table = (matrix) => new Map([[1, matrix]]);
    const context = (lenses) => referenceReadContext({
      backend: cpuBlockSitesBackend(model, { contextTokens: 16 }), model, modelId: "tiny", band: { lo: 0.15, hi: 0.35 },
      lenses: new Map(lenses), keep: new Uint8Array(model.vocabSize).fill(1), mask: { source: "x", detail: "x" },
      means: { out: new Float32Array(model.layerCount * d), mid: null }, decode: (id) => String(id),
    });
    const residual = Float32Array.from({ length: d }, (_, i) => Math.cos(i));
    const top = async (lenses) => footprintTop(context(lenses), residual, 1, 6);
    const write = otherMatrix("S", "out", 1);
    const read = otherMatrix("S", "mid", 1);
    assert.deepEqual(await top([["S:out", table(write)], ["S:out:read", table(read)]]), await top([["S:out", table(write)]]));
    assert.notDeepEqual(await top([["S:out", table(write)]]), await top([["S:out", table(read)]]));
    console.log("units reads: each takes its input's lens matrix, one upload where a pack holds one");
  }
} finally {
  await server.close();
}
