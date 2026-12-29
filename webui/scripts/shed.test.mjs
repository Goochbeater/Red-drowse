// The light of a picture on what stands about it (lib/river/shed): which side of a button is lit, by how much and in what color.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { apart, around, blend, gather, lamp, lean, lit, reach, shown, sided, told } = await server.ssrLoadModule("/src/lib/river/shed.ts");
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
  const from = (list, color) => reach(gather(lights(list, color), cell, { x: 0, y: 0 }, { w: 2000, h: 1200 }), button, rim), top = (p) => p.ny < -0.9, foot = (p) => p.ny > 0.9, left = (p) => p.nx < -0.9, right = (p) => p.nx > 0.9;
  const above = from([[mx, my - 90]]), below = from([[mx, my + 90]]);
  assert.ok(sum(above, rim, top) > 6 * sum(above, rim, foot) && Math.abs(sum(above, rim, top) - sum(below, rim, foot)) < 1e-6);
  assert.ok(Math.abs(sum(above, rim, left) - sum(above, rim, right)) < 1e-6);
  const beside = from([[mx - 200, my]]);
  assert.ok(sum(beside, rim, left) > 0 && sum(beside, rim, right) === 0);
  // It is the less the farther away the light is, and what shines from two places adds up.
  assert.ok(sum(from([[mx, my - 220]]), rim, top) < 0.4 * sum(above, rim, top));
  const both = from([[mx, my - 90], [mx - 200, my]]);
  both.forEach((v, k) => assert.ok(Math.abs(v - above[k] - beside[k]) < 1e-6));
  // It is one law from beside the light to the other side of the window: always less, never a jump, and nothing at last of a small one.
  const peak = (light) => Math.max(...shown(light, true).filter((_, i) => i % 4 === 3)), far = [80, 160, 320, 640, 960, 1280].map((d) => peak(from([[mx + 60 + d, my, 12]])));
  assert.ok(far.every((v, i) => i === 0 || v < far[i - 1]) && far[0] > 0.5 && far.at(-1) < 0.4 * far[1]);
  for (let d = 20; d < 1200; d += 8) assert.ok(Math.abs(peak(from([[mx + 60 + d, my, 12]])) - peak(from([[mx + 68 + d, my, 12]]))) < 0.05);
  assert.ok(peak(from([[mx + 1100, my, 0.02]])) < 0.05);
  // What stands between takes it away.
  const all_ = lights([[mx, my - 90]]), window_ = { w: 2000, h: 1200 };
  assert.equal(gather(all_, cell, { x: 0, y: 0 }, window_, [{ x: mx - 50, y: my - 140, w: 100, h: 100 }]).cells.length, 0);
  // A thing in a sheet is lit from the side the sheet is, and less.
  const sheet = { x: 200, y: 150, w: 600, h: 500, round: 30 }, from_ = lamp(gather(lights([[1200, 400, 12]]), cell, { x: 0, y: 0 }, window_), sheet), inside = new Float32Array(4 * rim.length);
  lean(inside, from_, rim, 0.5);
  assert.ok(sum(inside, rim, right) > 0 && sum(inside, rim, left) === 0 && lamp(gather(new Float32Array(0), cell, { x: 0, y: 0 }, window_), sheet) === null);
  // Light from everywhere alike is no outline, and light from one side stays as it is.
  assert.ok(sided(new Float32Array(16).fill(0.3)).every((v) => Math.abs(v) < 1e-6));
  assert.deepEqual([...sided(Float32Array.from(beside))], [...beside]);
  // Gold on the left and cyan on the right: every place between has the color of one or the other, neither gray nor green, and as much light as both.
  const cells_ = Float32Array.from([...lights([[mx - 260, my + 60, 6]], [0.8, 0.55, 0.08]), ...lights([[mx + 260, my + 60, 6]], [0.05, 0.5, 0.8])]), [warm, cool] = apart(cells_).map((own) => reach(gather(own, cell, { x: 0, y: 0 }, window_), button, rim)), one_ = blend(warm, cool);
  rim.forEach((_, k) => {
    const [r, g, b, m] = one_.subarray(4 * k, 4 * k + 4), all = warm[4 * k + 3] + cool[4 * k + 3];
    assert.ok(Math.abs(m - all) < 1e-5 + 0.02 * all);
    if (all > 0 && Math.abs(Math.log(Math.max(warm[4 * k + 3], 1e-9) / Math.max(cool[4 * k + 3], 1e-9))) > 0.4) assert.ok(Math.max(r, b) > 1.12 * g);
  });
  // Gold and blue meet without a gray between them.
  for (const dark of [true, false]) {
    const gold = [0.9, 0.55, 0.08], blue = [0.1, 0.4, 0.95], mix = shown(Float32Array.from([...gold.map((v, i) => 0.05 * (v + 0.8 * blue[i])), 0.09]), dark), one = [...mix.slice(0, 3)];
    assert.ok((Math.max(...one) - Math.min(...one)) / Math.max(...one) > 0.12, String(one));
  }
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

  // Safari never tells a ::after of a change to a registered property that isn't handed down by itself, however the layer asks for it: the light would stay as it was at first.
  const sheet = readFileSync(new URL("../src/lib/style/drowse.css", import.meta.url), "utf8");
  assert.match(sheet, /@property --shed \{ syntax: "\*"; inherits: true; \}/);
  assert.match(sheet, /:where\(\[data-shed\]\) > \* \{ --shed: initial; \}/, "what stands in a lit thing doesn't take its light, and isn't worked out anew with it");
  assert.doesNotMatch(sheet.replace(/\/\*[\s\S]*?\*\//g, ""), /--[\w-]+: inherit/);
} finally {
  await server.close();
}
