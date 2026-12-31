import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });
try {
  const { loadShare } = await server.ssrLoadModule("/src/lib/runtime/loadShare.ts");
  const say = (phase, rest = {}) => loadShare({ kind: "model_load", phase, ...rest });
  const way = [
    say("runtime_loading"),
    ...[0, 100, 300, 625].map((loadedBytes) => say("weights_streaming", { progress: { loadedBytes, totalBytes: 625 } })),
    say("runtime_ready"),
    ...[0, 0.25, 0.9].map((share) => say("core_pack_loading", { share })),
    say("core_pack_ready"),
  ];
  assert.ok(way.every((share) => typeof share === "number" && share > 0 && share <= 1), String(way));
  assert.deepEqual([...way].sort((a, b) => a - b), way, "a load only ever gets further");
  assert.equal(way.at(-1), 1);
  assert.equal(say("weights_streaming", { progress: { loadedBytes: 900, totalBytes: 625 } }), say("runtime_ready"), "more than was announced is all of it");
  for (const nothing of [null, undefined, "loading", {}, { kind: "download" }, { kind: "model_load", phase: "weights_streaming" }, { kind: "model_load", phase: "weights_streaming", progress: { loadedBytes: 1, totalBytes: 0 } }, { kind: "model_load", phase: "core_pack_loading" }, { kind: "model_load", phase: "something new" }]) assert.equal(loadShare(nothing), null);
  console.log("load share tests passed");
} finally { await server.close(); }
