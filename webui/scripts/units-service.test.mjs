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
            async fetch(site, layer, keep) {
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
              return lens.fetch(site, layer);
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
} finally {
  await server.close();
}
