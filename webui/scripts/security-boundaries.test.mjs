import assert from "node:assert/strict";
import { clearDrowseLocalData, registerDrowseLocalDataClearer } from "../src/lib/runtime/localData.ts";

const data = new Map([["drowse.chat", "synthetic-private-text"], ["saklas.chat", "legacy"], ["polythetic:chunk-recovery", "old"], ["drowse:chunk-recovery", "current"], ["unrelated", "keep"]]);
const storage = {
  get length() { return data.size; },
  key(index) { return [...data.keys()][index] ?? null; },
  removeItem(key) {
    if (key === "drowse.chat") throw new Error("storage write denied");
    data.delete(key);
  },
};
let stopped = false;
const unregister = registerDrowseLocalDataClearer(() => { stopped = true; });
try {
  assert.throws(() => clearDrowseLocalData(storage), /could not clear/i);
  assert.ok(stopped);
  assert.ok(!data.has("saklas.chat"));
  assert.ok(!data.has("polythetic:chunk-recovery"));
  assert.ok(!data.has("drowse:chunk-recovery"));
  assert.equal(data.get("unrelated"), "keep");
  assert.equal(data.get("drowse.chat"), "synthetic-private-text");
  storage.removeItem = key => { data.delete(key); };
  clearDrowseLocalData(storage);
  assert.deepEqual([...data.keys()], ["unrelated"]);
} finally {
  unregister();
}
console.log("Security boundaries: explicit, retryable local-data deletion failures passed");
