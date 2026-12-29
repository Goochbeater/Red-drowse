// The light of a picture on what stands about it (lib/river/shed): which side of a button is lit, by how much and in what color.
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { FAR, around, lit, reach, shown, told } = await server.ssrLoadModule("/src/lib/river/shed.ts");
  const button = { x: 400, y: 300, w: 120, h: 40, round: 20 }, bar = { x: 100, y: 500, w: 900, h: 60, round: 28 }, cell = 16;
  /** Lights of one color, as `lit` gives them. */
  const lights = (list, color = [0.2, 0.5, 1]) => Float32Array.from(list.flatMap(([x, y, much = 1]) => [x, y, ...color.map((c) => c * much), much]));
  const sum = (out, rim, side) => rim.reduce((all, place, k) => (side(place) ? all + out[4 * k + 2] : all), 0);

  // The places lie on the rim, look outward, and go once around from the top.
  for (const box of [button, bar, { ...button, round: 0 }, { ...button, w: 40 }]) {
    const rim = around(box);
    for (const { x, y, nx, ny, turn } of rim) {
      assert.ok(Math.abs(Math.hypot(nx, ny) - 1) < 1e-9 && x * nx + y * ny > 0);
      assert.ok(turn >= 0 && turn < 1 && Math.abs(x) <= box.w / 2 + 1e-9 && Math.abs(y) <= box.h / 2 + 1e-9);
    }
    assert.ok(rim.every(({ turn }, k) => k === 0 || turn >= rim[k - 1].turn));
  }
  assert.ok(around(bar).length > around(button).length);

  // A small picture, cell by cell: what is dark in it counts for nothing, and the rest is where it is in the window.
  const glow = { cell, cols: 3, rows: 2, light: new Float32Array(24) };
  glow.light.set([0.1, 0.2, 0.3, 0], 4 * 4);
  assert.deepEqual([...lit(glow, 100, 50)].map((v) => +v.toFixed(3)), [100 + 1.5 * cell, 50 + 1.5 * cell, 0.1, 0.2, 0.3, 0]);

  // Light from above falls on the top, and from below on the bottom.
  const rim = around(button), mx = button.x + button.w / 2, my = button.y + button.h / 2;
  const from = (list, color) => reach(lights(list, color), cell, button, rim), top = (p) => p.ny < -0.9, foot = (p) => p.ny > 0.9, left = (p) => p.nx < -0.9, right = (p) => p.nx > 0.9;
  const above = from([[mx, my - 90]]), below = from([[mx, my + 90]]);
  assert.ok(sum(above, rim, top) > 6 * sum(above, rim, foot) && Math.abs(sum(above, rim, top) - sum(below, rim, foot)) < 1e-6);
  assert.ok(Math.abs(sum(above, rim, left) - sum(above, rim, right)) < 1e-6);
  const beside = from([[mx - 200, my]]);
  assert.ok(sum(beside, rim, left) > 0 && sum(beside, rim, right) === 0);
  // It is the less the farther away the light is, and what shines from two places adds up.
  assert.ok(sum(from([[mx, my - 220]]), rim, top) < 0.4 * sum(above, rim, top));
  const both = from([[mx, my - 90], [mx - 200, my]]);
  both.forEach((v, k) => assert.ok(Math.abs(v - above[k] - beside[k]) < 1e-6));
  // What a body lies on doesn't light it.
  assert.ok(from([[mx, my], [mx + 30, my + 4]]).every((v) => v === 0));

  // Told to the style sheet: once around and closed, nothing where there is nothing, brighter for more light, in its color.
  const stops = (text) => [...text.matchAll(/rgb\((\d+) (\d+) (\d+)\/([\d.]+)\) (-?[\d.]+)deg/g)].map((m) => m.slice(1).map(Number)), most = (text) => Math.max(...stops(text).map((s) => s[3]));
  assert.equal(told(shown(new Float32Array(4 * rim.length), true), rim), "");
  for (const dark of [true, false]) {
    const said = told(shown(from([[mx, my - 60, 20]]), dark), rim), more = told(shown(from([[mx, my - 60, 60]]), dark), rim), all = stops(said);
    assert.ok(said.startsWith("conic-gradient(") && all[0][4] < 0 && all.at(-1)[4] >= 360 && all.every((s, k) => k === 0 || s[4] >= all[k - 1][4]));
    assert.ok(most(more) > most(said) && most(more) <= 1);
    const [r, g, b] = all.reduce((best, s) => (s[3] > best[3] ? s : best));
    assert.ok(b > g && g > r);
  }
} finally {
  await server.close();
}
