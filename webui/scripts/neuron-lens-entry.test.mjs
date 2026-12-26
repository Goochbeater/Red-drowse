// A unit's Neuron Lens entry, read from a small catalog made here: the record that says where the entry lies, the deflated
// entry itself, a head's from its layer's file, and what a server that ignores ranges answers.
import assert from "node:assert/strict";
import { deflateSync } from "node:zlib";
import { createServer } from "vite";

const WIRE = 32, poles = [
  { pole: 1, label: { fires: "reflexive pronouns", fc: 0.7, writes: "themselves, itself", wc: 0.8 }, act: { top: 200, max: 356, rate: 0.0000919, slices: [0.000126, 0.000007, 0.0000147, 0.0000881] }, contexts: [["it doesn't⟦ lend⟧ itself"], ["they⟦ lend⟧ themselves"]] },
  { pole: -1, label: { fires: "", fc: 0, writes: "delimiters", wc: 0.3 }, act: { top: 12, max: 20, rate: 0.01 }, contexts: [] },
];
const packed = deflateSync(Buffer.from(JSON.stringify({ n: 3, poles }))), before = Buffer.from("something else in the pack");
const graph = Buffer.alloc(WIRE * 10);
graph[3 * WIRE + 2] = 1; graph.writeUInt32LE(before.length, 3 * WIRE + 4); graph.writeUInt32LE(packed.length, 3 * WIRE + 8);
const files = {
  "index.json": JSON.stringify({ neuronsPerLayer: 5, wire: WIRE }),
  "mlp/L07/graph.bin": graph, "mlp/L07/units-01.bin": Buffer.concat([before, packed, Buffer.from("after")]),
  "heads/L07.json": JSON.stringify({ layer: 7, heads: [{ h: 0 }, { h: 5, label: { fires: "a pronoun", fc: 0.3, attends: "its noun", ac: 0.2, writes: "copies it", wc: 0.4 }, act: { top: 4, rate: 0.08 }, contexts: ["⟪Ann⟫ said⟦ she⟧"] }] }),
};
const manifest = Object.fromEntries(Object.keys(files).map((name) => [name, `o-${name.replaceAll("/", "_")}`]));
let asked = [], ranges = true, broken = false;
globalThis.fetch = async (url, { headers = {} } = {}) => {
  asked.push(String(url));
  if (broken) return new Response("no", { status: 503 });
  if (!String(url).includes("/o/")) return Response.json(manifest);
  const name = Object.keys(manifest).find((key) => String(url).endsWith(manifest[key])), body = Buffer.from(files[name]), m = /bytes=(\d+)-(\d+)/.exec(headers.Range ?? "");
  return m && ranges ? new Response(body.subarray(Number(m[1]), Number(m[2]) + 1), { status: 206 }) : new Response(body);
};

const server = await createServer({ configFile: "vite.config.ts", server: { middlewareMode: true, watch: null }, appType: "custom", logLevel: "error" });
try {
  const { fetchUnitCatalogEntry } = await server.ssrLoadModule("/src/hosted/runtime/units/neuronLensEntry.ts");
  const read = (ref, model = "Qwen/Qwen3-1.7B") => fetchUnitCatalogEntry(model, ref, undefined, 28);

  const neuron = { unit: "L7/n3", kind: "mlp", layer: 7, index: 3 };
  broken = true;
  await assert.rejects(read(neuron), /503/, "a catalog that cannot be reached is told, not taken for one without the unit");
  broken = false;
  const entry = await read(neuron);
  assert.equal(entry.url, "https://neuron-lens.com/qwen3-1.7b/L7/n3");
  assert.deepEqual(entry.poles.map((p) => p.pole), ["+", "-"]);
  assert.deepEqual({ ...entry.poles[0].label, credit: "", url: "" }, { fires: "reflexive pronouns", fires_conf: 70, writes: "themselves, itself", writes_conf: 80, credit: "", url: "" });
  assert.equal("fires" in entry.poles[1].label, false, "a side nobody labelled has no label");
  assert.equal(entry.poles[1].label.writes_conf, 30);
  assert.equal(entry.poles[0].rate, 0.0000919);
  assert.deepEqual(entry.poles[0].slices, { web: 0.000126, chinese: 0.000007, code: 0.0000147, chat: 0.0000881 });
  assert.deepEqual(entry.poles[0].contexts, ["it doesn't⟦ lend⟧ itself", "they⟦ lend⟧ themselves"]);
  const n = asked.length;
  assert.equal(await read(neuron), entry); assert.equal(asked.length, n, "an entry is read once");

  assert.equal(await read({ unit: "L7/n4", kind: "mlp", layer: 7, index: 4 }), null, "a record without an entry");
  ranges = false;
  const head = await read({ unit: "L7/Q5", kind: "head", layer: 7, index: 5 });
  assert.equal(head.poles.length, 1); assert.equal(head.poles[0].pole, null);
  assert.equal(head.poles[0].label.attends, "its noun"); assert.deepEqual(head.poles[0].contexts, ["⟪Ann⟫ said⟦ she⟧"]);
  assert.equal(await read({ unit: "L7/Q9", kind: "head", layer: 7, index: 9 }), null);
  assert.equal(await read(neuron, "gpt2-base"), null, "a model without a catalog");
  console.log("a unit's Neuron Lens entry reads");
} finally { await server.close(); }
