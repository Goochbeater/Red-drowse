// The units service over the fixture's tiny model (units/fixtureUnits.ts): what a token's reading keeps on the
// device and how it is put there ahead, the warm-up, the activity it holds between words, and the partial ranking.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({
  root: fileURLToPath(new URL("..", import.meta.url)),
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});

/** The same record, its numbers to float32's rounding. */
function alike(found, expected, at) {
  if (typeof expected === "number") return assert.ok(Math.abs(found - expected) < 2e-4, `${at}: ${found} for ${expected}`);
  if (expected === null || typeof expected !== "object") return assert.equal(found, expected, at);
  assert.deepEqual(Object.keys(found), Object.keys(expected), at);
  for (const key of Object.keys(expected)) alike(found[key], expected[key], `${at}.${key}`);
}

try {
  const [{ fixtureUnits }, { cpuBlockSitesBackend }, { BrowserUnitsService, residentLensLimit }, { topIndices }] = await Promise.all([
    server.ssrLoadModule("/src/hosted/runtime/units/fixtureUnits.ts"),
    server.ssrLoadModule("/src/hosted/runtime/units/cpuBackend.ts"),
    server.ssrLoadModule("/src/hosted/runtime/units/unitsService.ts"),
    server.ssrLoadModule("/src/hosted/runtime/units/linalg.ts"),
  ]);
  const { model, tokenizer, packs } = await fixtureUnits();
  const prompt = [tokenizer.bos ?? 0, ...tokenizer.encode("Kp=q;")];
  const rows = tokenizer.encode("Wx7&zR Kp=q; Wx7&zR");
  const options = { k: 4, units: 6, patterns: 3 };

  /** A service whose fetches, uploads and replays are counted; `failing` names a fetch that fails once. */
  const fresh = ({ failing = null, device = null } = {}) => {
    const seen = { fetched: [], kept: new Set(), uploaded: [], released: 0, together: 0, replays: [], device: 0 };
    let fetching = 0;
    const cpu = cpuBlockSitesBackend(model, { contextTokens: 64 });
    const backend = {
      ...cpu,
      uploadLensLayer: (family, site, layer, matrix) => {
        seen.uploaded.push(`${family}:${site}:${layer}`);
        return cpu.uploadLensLayer(family, site, layer, matrix);
      },
      release: (handle) => {
        if (handle.kind === "lens_layer") seen.released += 1;
        return cpu.release(handle);
      },
      openReplay: (request, signal) => {
        seen.replays.push(request);
        return cpu.openReplay(request, signal);
      },
    };
    for (const [name, call] of Object.entries(device?.(cpu) ?? {})) {
      backend[name] = (...args) => {
        seen.device += 1;
        return call(...args);
      };
    }
    const service = new BrowserUnitsService({
      modelId: "fixture",
      blockSites: () => backend,
      packs: () => ({
        ...packs,
        lens(family) {
          const lens = packs.lens(family);
          return {
            ...lens,
            async fetch(site, layer, input, keep) {
              const name = `${family}:${site}:${layer}`;
              seen.fetched.push(name);
              seen.kept.add(keep);
              fetching += 1;
              seen.together = Math.max(seen.together, fetching);
              await new Promise((resolve) => setTimeout(resolve, 1));
              fetching -= 1;
              if (failing === name) {
                failing = null;
                throw new Error("no network");
              }
              return lens.fetch(site, layer, input);
            },
          };
        },
      }),
      tokenTexts: async (ids) => ids.map((id) => tokenizer.decode([id])),
      resolveToken: async (word) => tokenizer.encode(word)[0],
      replay: () => ({
        async nodeForward(_node, rawIndex) {
          const anchor = rawIndex ?? rows.length - 1;
          return {
            forward: {
              ids: Int32Array.from([...prompt, ...rows.slice(0, anchor)]),
              promptLength: prompt.length,
              rawIds: Int32Array.from(rows),
              rawIndex: anchor,
              spans: [{ firstRow: 0, stopRow: rows.length, at: prompt.length - 1 }],
            },
            program: null,
            steering: null,
            canThink: false,
          };
        },
      }),
    });
    return { service, seen };
  };
  // A hybrid model's catalog names the QK neurons that can't be read here: asking for one's label keeps the others'.
  {
    const cpu = cpuBlockSitesBackend(model, { contextTokens: 64 }), own = cpu.capabilities();
    const uniform = { mixerKind: "attention", deltanet: false, mixerGated: true, dFF: own.blockSpec.dFF, nHeads: own.blockSpec.nHeads, nKvHeads: own.blockSpec.nKvHeads, headDim: own.blockSpec.headDim, keyDim: own.blockSpec.headDim };
    const layers = Array.from({ length: own.layerCount }, (_, layer) => (layer === 0 ? { ...uniform, mixerKind: "deltanet", deltanet: true } : uniform));
    const hybrid = new BrowserUnitsService({ modelId: "fixture", blockSites: () => ({ ...cpu, capabilities: () => ({ ...own, blockSpec: { ...own.blockSpec, layers, hasGatedMixer: true } }) }), packs: () => packs });
    const asked = await hybrid.request("unitLabels", [["L1/ov0", "L0/qk1"]]);
    assert.equal(asked.catalog.bound, false);
    await assert.rejects(hybrid.request("unitLabels", [["L1/qk1"]]), /qk1/u, "only a DeltaNet layer has QK neurons");
  }

  const matrices = ["R", "S"].flatMap((family) => {
    const lens = packs.lens(family);
    return lens.sites.flatMap((site) => lens.layers(site).map((layer) => `${family}:${site}:${layer}`));
  });

  // Everything a reading keeps goes to the device once, a few at a time, whoever asks for it.
  const ready = fresh();
  assert.equal(await ready.service.readOn(), false);
  const total = matrices.length + 1; // and the embedding statistics
  assert.deepEqual(await ready.service.prepare(3), { loaded: 3, total });
  assert.equal(ready.seen.fetched.length, 3);
  const steps = [];
  assert.deepEqual(await ready.service.prepare(Infinity, (loaded, of) => steps.push([loaded, of])), { loaded: total, total });
  assert.deepEqual(steps.at(-1), [total, total]);
  assert.deepEqual(steps.map(([loaded]) => loaded), steps.map(([loaded]) => loaded).sort((a, b) => a - b));
  assert.deepEqual([...ready.seen.fetched].sort(), [...matrices].sort());
  assert.ok(ready.seen.together <= 8);
  assert.deepEqual([...ready.seen.kept], [false], "a matrix that stays on the device leaves no copy behind");

  // The warm-up is a reading on a sequence of its own.
  await ready.service.warm();
  assert.equal(ready.seen.replays.length, 1);
  assert.equal(ready.seen.replays[0].prefix, undefined);

  // A reading after that fetches nothing, and is the one a service that prepared nothing gives, or one short of memory.
  const read = (service, rawIndex, onProgress) => service.request("tokenAnatomy", ["node", rawIndex, options], { onProgress });
  const events = [];
  const first = fresh();
  const words = [0, 5, 12, 3];
  const expected = [];
  for (const word of words) expected.push(await read(first.service, word, (event) => events.push(event)));
  assert.deepEqual([...first.seen.fetched].sort(), [...matrices].sort());
  assert.equal(events[0].event, "progress");
  assert.deepEqual({ ...events.at(-1).data }, {
    kind: "token_readout", family: "lens", nodeId: "node", rawIndex: 0, phase: "loading",
    completed: total, total, progress: 1, message: "Loading the lenses",
  });
  for (const [i, word] of words.entries()) assert.deepEqual(await read(ready.service, word), expected[i]);
  assert.equal(ready.seen.fetched.length, matrices.length);
  assert.equal(ready.seen.released, 0);
  const { navigator } = globalThis;
  Object.defineProperty(globalThis, "navigator", { configurable: true, value: { deviceMemory: 4, userAgent: "" } });
  try {
    const scarce = fresh();
    assert.deepEqual(await scarce.service.prepare(Infinity), { loaded: 0, total: 0 });
    await scarce.service.warm();
    assert.equal(scarce.seen.replays.length, 0);
    for (const [i, word] of words.entries()) {
      assert.deepEqual(await read(scarce.service, word, () => assert.fail("nothing is loaded ahead")), expected[i]);
    }
    assert.deepEqual([...scarce.seen.kept], [true]);
  } finally {
    Object.defineProperty(globalThis, "navigator", { configurable: true, value: navigator });
  }
  assert.equal(residentLensLimit(packs.lens("R"), 4096, false), Infinity);

  // A matrix that did not come is asked for again.
  const broken = fresh({ failing: matrices[1] });
  await assert.rejects(broken.service.prepare(Infinity), /no network/u);
  assert.deepEqual(await broken.service.prepare(Infinity), { loaded: total, total });
  assert.equal(broken.seen.fetched.filter((name) => name === matrices[1]).length, 2);
  assert.deepEqual(await read(broken.service, 5), expected[1]);

  // The residual stream itself: the same numbers whatever the run of positions, and a text by itself as the node it would be.
  const whole = await ready.service.request("activations", [{ nodeId: "node" }, {}]), count = whole.stop, width = whole.width;
  assert.deepEqual([whole.layers, whole.start, count, whole.tokens.length, whole.data.length], [[...Array(model.blocks.length).keys()], 0, whole.total, count, model.blocks.length * count * width]);
  const part = await ready.service.request("activations", [{ nodeId: "node" }, { layers: [1], start: 2, stop: 5 }]);
  assert.deepEqual([...part.data], [...whole.data.subarray((count + 2) * width, (count + 5) * width)]);
  await assert.rejects(ready.service.request("activations", [{}, {}]), /one node or one text/);
  await assert.rejects(ready.service.request("activations", [{ text: "a" }, {}]), /reads nodes only/);
  await assert.rejects(ready.service.request("activations", [{ nodeId: "node" }, { start: count }]), /below stop/);
  await assert.rejects(ready.service.request("activations", [{ nodeId: "node" }, { site: "in" }]), /site must be/);

  // A reply's activity is reduced once; another word replays the one row its population is read at.
  const activity = (service, rawIndex, more = {}) => service.request("unitActivity", ["node", { top: 5, rawIndex, ...more }]);
  const holding = fresh();
  for (const rawIndex of [4, 0, 9, null, rows.length - 1]) {
    assert.deepEqual(await activity(holding.service, rawIndex), await activity(fresh().service, rawIndex), `row ${rawIndex}`);
  }
  assert.deepEqual(holding.seen.replays.map(({ activity: { rowCount }, tokenCount }) => [rowCount, tokenCount]), [
    [rows.length, prompt.length + rows.length - 1],
    [1, prompt.length],
    [1, prompt.length + 9],
    [1, prompt.length + rows.length - 1],
  ]);
  const traced = { units: ["L1/n3"] };
  assert.deepEqual(await activity(holding.service, 4, traced), await activity(fresh().service, 4, traced));
  assert.equal(holding.seen.replays.at(-1).activity.rowCount, rows.length, "traces of other units are another reduction");

  // Sums over the vocabulary done where the embedding lives read the units as the rows' products do.
  const rowsOnly = fresh().service;
  const onDevice = fresh({
    device: (cpu) => ({
      async vocabScores({ kind, factor, statistics }) {
        const ids = Int32Array.from({ length: model.vocabSize }, (_, v) => v);
        const rows = await cpu.vocabRowsTimes({ kind, ids, factor, ...(statistics ? { statistics } : {}) });
        const [n, m] = rows.shape;
        return { dtype: "f32", shape: [m, n], data: Float32Array.from({ length: m * n }, (_, i) => rows.data[(i % n) * m + Math.floor(i / n)]) };
      },
      async vocabGram(x, y) {
        const [n, p] = x.shape;
        const q = y.shape[1];
        const out = new Float64Array(p * q);
        for (let r = 0; r < n; r += 1) for (let i = 0; i < p; i += 1) for (let j = 0; j < q; j += 1) out[i * q + j] += x.data[r * p + i] * y.data[r * q + j];
        return out;
      },
    }),
  });
  for (const unit of ["L0/n3", "L2/n5", "L0/Q1", "L1/Q3", "L3/Q0"]) {
    for (const hideHubs of [false, true]) {
      const args = [unit, { k: 6, hideHubs }];
      alike(await onDevice.service.request("unitRead", args), await rowsOnly.request("unitRead", args), `${unit} ${hideHubs}`);
    }
  }
  assert.ok(onDevice.seen.device > 0);

  // The best few of a long list, without sorting it: by score, then by index.
  for (const [length, count, distinct] of [[5000, 16, 50], [40, 40, 7], [40, 60, 40], [3, 0, 3], [0, 4, 1]]) {
    const scores = Array.from({ length }, (_, i) => (i * 7919) % distinct);
    const sorted = scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b).slice(0, count);
    assert.deepEqual([...topIndices(length, count, (i) => scores[i])], sorted, `${count} of ${length}`);
  }
  console.log("units service: residency, reading ahead, held activity and partial ranking pass");
  // The lens grid's cell at (layer, the position of the token before row `i`) is what that token's
  // anatomy reads, and a head's pattern holds the anatomy's row at that position.
  {
    const { service } = fresh();
    const call = (method, ...args) => service.request(method, ["node", ...args]);
    const total = prompt.length + rows.length - 1;
    const grids = {};
    for (const family of ["R", "S"]) {
      grids[family] = await call("lensGrid", { family, start: 0, stop: 64, k: 4, watch: [rows[0]] });
      assert.equal(grids[family].total, total, "a stop past the end is the end");
      assert.equal(grids[family].columns.length, total);
      assert.equal(grids[family].columns[prompt.length - 1].raw_index, 0);
      assert.equal(grids[family].columns[prompt.length - 2].raw_index, null);
      assert.equal(grids[family].columns.at(-1).next_id, rows.at(-1));
      assert.equal(grids[family].ids.length, grids[family].layers.length * total * 4);
    }
    const float16 = (text) => {
      const bytes = Buffer.from(text, "base64");
      return Array.from({ length: bytes.length / 2 }, (_, i) => {
        const bits = bytes.readUInt16LE(2 * i);
        const exponent = (bits >> 10) & 31;
        const fraction = bits & 1023;
        return exponent === 0 ? fraction * 2 ** -24 : (1024 + fraction) * 2 ** (exponent - 25);
      });
    };
    const heads = new Map();
    for (const rawIndex of [0, 1, 4, 9, 12, rows.length - 1]) {
      const column = prompt.length - 1 + rawIndex;
      const { anatomy } = (await call("tokenAnatomy", rawIndex, options)).measurements;
      for (const family of ["R", "S"]) {
        const grid = grids[family];
        grid.layers.forEach(({ layer }, l) => {
          const read = anatomy.layers[layer].reads_as[family.toLowerCase()];
          if (read.absent !== null) return;
          const at = (l * total + column) * 4;
          assert.deepEqual(grid.ids.slice(at, at + 4), read.tokens.map((t) => t.token_id), `${family} L${layer} row ${rawIndex}`);
          read.tokens.forEach((t, j) => assert.ok(Math.abs(grid.values[at + j] - t.value) < 2e-5));
          assert.equal(grid.tokens[grid.ids[at]], read.tokens[0].token);
          assert.equal(grid.layers[l].lens, read.lens);
        });
      }
      for (const pattern of anatomy.patterns) heads.set(pattern.unit, [...(heads.get(pattern.unit) ?? []), { column, weights: pattern.weights }]);
    }
    assert.ok(heads.size > 0);
    for (const [unit, expected] of heads) {
      const pattern = await call("headPattern", unit, {});
      const weights = float16(pattern.weights);
      assert.equal(weights.length, (total * (total + 1)) / 2);
      assert.equal(pattern.columns.length, total);
      for (const { column, weights: row } of expected) {
        row.forEach((weight, j) => assert.ok(Math.abs(weights[(column * (column + 1)) / 2 + j] - weight) < 6e-4, `${unit} at ${column}`));
      }
    }

    // Ranks and values of watched ids against a count over the whole vocabulary.
    for (const family of ["R", "S"]) {
      const at = { family, start: 3, stop: 8, k: 1 };
      const first = await call("lensGrid", at);
      const values = [];
      for (let id = 0; id < model.vocabSize; id += 8) {
        const watch = Array.from({ length: Math.min(8, model.vocabSize - id) }, (_, j) => id + j);
        const grid = await call("lensGrid", { ...at, watch });
        grid.watch.forEach((track) => values.push(track));
      }
      const kept = family === "S" ? new Set((await service.request("lensGrid", ["node", { ...at, k: 16 }])).ids) : null;
      const cells = first.layers.length * 5;
      for (let cell = 0; cell < cells; cell += 1) {
        // S ranks among the token mask, whose members are the ids that can top a cell.
        const top = first.ids[cell];
        assert.equal(values[top].ranks[cell], 0, `${family} top-1 has rank 0`);
        if (family === "R") {
          for (const id of [0, 7, rows[2], model.vocabSize - 1]) {
            const above = values.filter((track) => track.values[cell] > values[id].values[cell]).length;
            assert.equal(values[id].ranks[cell], above);
          }
        }
        assert.ok(kept === null || kept.has(top));
      }
    }

    const last = await call("lensGrid", {});
    assert.deepEqual([last.columns[0].position, last.columns.length], [Math.max(0, total - 32), Math.min(32, total)]);
    const mid = await call("lensGrid", { site: "mid", start: 0, stop: 2 });
    assert.equal(mid.columns.length, 2);
    await assert.rejects(call("lensGrid", { start: total }), /start must be below/u);
    await assert.rejects(call("lensGrid", { start: -1 }), /start must be at least 0/u);
    await assert.rejects(call("lensGrid", { start: 4, stop: 4 }), /stop must be greater than start/u);
    await assert.rejects(call("lensGrid", { start: 0, stop: 65 }), /at most 64 positions/u);
    await assert.rejects(call("lensGrid", { k: 17 }), /k must be in/u);
    await assert.rejects(call("lensGrid", { watch: [model.vocabSize] }), /watch ids/u);
    await assert.rejects(call("headPattern", "L1/n3", {}), /is not a head/u);
  }

} finally {
  await server.close();
}
