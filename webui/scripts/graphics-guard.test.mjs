import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });
try {
  const { Guard, LIMIT, LOSSES_STORAGE_KEY, REMEMBERED, TOGETHER } = await server.ssrLoadModule("/src/lib/river/guard.ts");
  const store = () => {
    const held = new Map();
    return { held, getItem: (key) => held.get(key) ?? null, setItem: (key, value) => held.set(key, value), removeItem: (key) => held.delete(key) };
  };
  let now = 1_000_000;
  const written = store();
  const guard = new Guard(() => written, () => now);
  let told = 0;
  guard.heard(() => { told += 1; });
  assert.equal(guard.safe, false);
  assert.equal(guard.lost(), false, "one loss is a bad moment");
  // Every canvas on the page goes at once when the card resets: that is one loss.
  now += TOGETHER - 1;
  assert.equal(guard.lost(), false);
  assert.equal(guard.losses().length, 1);
  assert.equal(told, 1);
  now += TOGETHER;
  assert.equal(guard.lost(), true, "it happened again");
  assert.equal(guard.losses().length, LIMIT);
  assert.equal(told, 2);
  // It is written down: a page that was killed and opened again knows.
  assert.equal(new Guard(() => written, () => now).safe, true);
  assert.ok(JSON.parse(written.held.get(LOSSES_STORAGE_KEY)).length === 2);
  now += REMEMBERED;
  assert.equal(guard.safe, false, "it is not held against a device for ever");
  guard.lost();
  now += TOGETHER;
  guard.lost();
  assert.equal(guard.safe, true);
  guard.forget();
  assert.equal(guard.safe, false);
  assert.equal(written.held.has(LOSSES_STORAGE_KEY), false);
  // Where nothing can be written down it is still held for the visit.
  const none = new Guard(() => null, () => now);
  none.lost();
  now += TOGETHER;
  assert.equal(none.lost(), true);
  // What cannot be read is nothing.
  const bad = store();
  bad.held.set(LOSSES_STORAGE_KEY, "{not json");
  assert.equal(new Guard(() => bad, () => now).safe, false);
  console.log("graphics guard tests passed");
} finally { await server.close(); }
