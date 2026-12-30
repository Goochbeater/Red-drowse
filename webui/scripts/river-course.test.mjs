// What a stream's lights are told of their way (lib/river/engine), read from the table that goes to the graphics card.
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { River } = await server.ssrLoadModule("/src/lib/river/engine.ts"), { told } = await server.ssrLoadModule("/src/lib/river/courses.ts");
  // (A graphics card that agrees to everything.)
  const gl = new Proxy({}, { get: (_, name) => (/^[A-Z_\d]+$/.test(String(name)) ? 1 : name === "isContextLost" ? () => false : name === "getExtension" ? () => null : () => ({})) });
  const river = new River({ getContext: () => gl, width: 600, height: 200, addEventListener() {}, removeEventListener() {} });
  river.take({ layers: 4, units: [500, 0, 0] }, 2000);
  river.resize(600, 200, 1);
  const at = told((s) => [600 * s, 100, 80, 1]), layer = { rest: 0.2, strands: [{ off: 0, half: 20, share: 0.8 }] }, far = () => river.table[1];

  // How far a light of a braid is carried from its layer is the same however long the picture stands there.
  river.run([{ key: "layers", braid: { layers: [layer, layer, layer, layer] }, lights: 2000, speed: 0.5, at }], { seconds: 0.001 });
  river.pace = 1;
  river.draw(0.016);
  assert.equal(far(), 0.5, "from the first picture on");
  for (let i = 0; i < 200; i += 1) river.draw(1);
  assert.equal(far(), 0.5, "and after three minutes");
  console.log("a stream's lights are told their way");

  // What scrolls the page takes the picture along: only a way that it went by itself is one its lights have to go.
  const { byScroll } = await server.ssrLoadModule("/src/lib/river/scrolled.ts"), zero = (pair) => pair.map((v) => v + 0);
  assert.deepEqual(zero(byScroll([0, 500], [0, 380], [0, 1000], [0, 1120])), [0, -120], "all of it was the scroll's doing");
  assert.deepEqual(zero(byScroll([0, 500], [60, 380], [0, 1000], [0, 1120])), [0, -120], "and none of what moved it to the right");
  assert.deepEqual(zero(byScroll([0, 500], [0, 340], [0, 1000], [0, 1120])), [0, -120], "nor what it went farther than that");
  assert.deepEqual(zero(byScroll([0, 500], [0, 500], [0, 1000], [0, 1120])), [0, 0], "what is held where it is hasn't moved, however far the page has been scrolled");
  assert.deepEqual(zero(byScroll([0, 500], [0, 560], [0, 1000], [0, 1120])), [0, 0], "nor has the scroll moved it the other way");
} finally { await server.close(); }
