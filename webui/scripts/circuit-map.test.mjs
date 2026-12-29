// The map of how an answer came about (Circuits): where its words, its neurons and what the lens read stand, how wide each
// stream is, and what is told of them.
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { brief } = await server.ssrLoadModule("/src/lib/brief.ts"), { FOOT, FULL, HEAD, TOLD, layMap, looksOf, mains, standKey, turns } = await server.ssrLoadModule("/src/lib/simple/circuitMap.ts");

  let seed = 7;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }, pick = (n) => Math.floor(rnd() * n);
  const LAYERS = 26, ROW = 17;
  const measure = { word: (text) => text.length * 8.4, read: (text) => text.length * 6.6, box: (text) => text.length * 6.6 + 16, name: (text) => text.length * 6.9 + 13 };
  const WORDS = ["Ice", "floats", "on", "water", "because", "it", "is", "less", "dense", "than", "the", "extraordinarily", "a", ".", "molecules"];

  /** A neuron that did something at a word: a share of all that raised it, and for one of attention where that came from. */
  const node = (position, layer, index, kind, share, { fitted = kind !== "mlp", looks = [], flow = share } = {}) => ({ unit: `L${layer}${kind === "mlp" ? "n" : "ov"}${index}`, kind, layer, index, position, pole: null, fitted, value: 1, over: 1, flow: flow * 10, direct: share * 10, step: 1, opened: true, looks: looks.map(([at, part]) => ({ position: at, head: null, weight: part, flow: share * 10 * part, asked: [], found: [] })), facts: null });
  const trace = (position, nodes, links = []) => ({ box: { position, layer: null, site: "out", token_id: 1, token: "x", logit: 20, above: 10, probability: 0.9, last: false }, parts: { word: 0, neurons: 5, attention: 3, start: 0, steering: 0, rest: 2 }, nodes, links, opened: nodes.length, seen: 900, splits: true, layers: LAYERS });
  /** A word with some neurons, made up. */
  const made = (position, n) => {
    const nodes = [];
    let left = 0.9;
    for (let i = 0; i < n; i += 1) { const share = left * (0.1 + 0.4 * rnd()), kind = rnd() < 0.55 ? "mlp" : "ov"; left -= share; nodes.push(node(position, 6 + pick(LAYERS - 6), i, kind, share, { looks: kind === "ov" && position > 100 ? [[100 + pick(position - 100), 1]] : [] })); }
    return trace(position, nodes);
  };
  const boxesOf = () => { const list = []; for (let layer = 4; layer < LAYERS - 1; layer += 1 + pick(8)) list.push({ layer, id: layer, text: WORDS[pick(WORDS.length)], p: rnd() }); return list; };
  const lay = (columns, more = {}) => layMap({ columns, asked: null, open: null, layers: LAYERS, row: ROW, measure, name: (one) => `neuron ${one.index}, and more`, ...more });
  const column = (position, n = pick(7)) => ({ position, read: WORDS[pick(WORDS.length)], word: WORDS[pick(WORDS.length)], id: 1, trace: n < 0 ? null : made(position, n), boxes: boxesOf() });
  const across = (a, b) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

  // However many neurons a word has, and whatever the lens read of it: nothing that is written or drawn lies on anything else.
  for (let round = 0; round < 60; round += 1) {
    const columns = Array.from({ length: 12 }, (_, i) => column(100 + i, round % 5 === 0 && i > 6 ? -1 : undefined)), map = lay(columns);
    const boxes = [
      ...map.beads.map(({ key, x, y, w }) => ({ key, left: x, right: x + w, top: y - 9, bottom: y + 9 })),
      ...map.stands.map(({ key, x, y, size }) => ({ key, left: x - size / 2, right: x + size / 2, top: y - Math.min(size, ROW) / 2 + 0.5, bottom: y + Math.min(size, ROW) / 2 - 0.5 })),
      ...map.columns.flatMap(({ position, x }, i) => [[measure.word(columns[i].word), -LAYERS * ROW - HEAD, "w"], [measure.read(columns[i].read), FOOT, "r"]].map(([w, y, kind]) => ({ key: `${kind}:${position}`, left: x - w / 2, right: x + w / 2, top: y - 9, bottom: y + 9 }))),
    ];
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) assert.ok(!across(a, b), `${a.key} lies on ${b.key} (round ${round})`);
    // The words stand in their order.
    for (let i = 1; i < map.columns.length; i += 1) assert.ok(map.columns[i].x > map.columns[i - 1].x + 40);
    // Each neuron stands at the height of its layer, on its own side: what the word itself led to at the right, what came from earlier words at the left.
    for (const { node: own, x, y } of map.stands) {
      const at = map.columns.find(({ position }) => position === own.position).x;
      assert.ok(Math.abs(y + (own.layer + 0.5) * ROW) < 1e-6);
      assert.ok(own.kind === "mlp" ? x > at : x < at);
    }
  }

  // What one gave is as wide as its share, all the way to the word, and lies beside the others without covering them.
  for (let round = 0; round < 40; round += 1) {
    const own = column(100, 6), map = lay([own]), [{ x }] = map.columns, trunk = map.threads.find(({ kind }) => kind === "trunk"), strands = map.threads.filter(({ kind }) => kind === "strand");
    const lanes = [{ key: "trunk", at: x, half: trunk.half }, ...strands.map(({ key, points, half }) => ({ key, at: points.at(-1)[0], half }))].sort((a, b) => a.at - b.at);
    for (let i = 1; i < lanes.length; i += 1) assert.ok(lanes[i].at - lanes[i].half >= lanes[i - 1].at + lanes[i - 1].half - 1e-6, "two streams cover each other");
    for (const { of, half, points } of strands) {
      const { share } = map.stands.find(({ key }) => key === of[0]);
      assert.ok(Math.abs(2 * half - Math.max(1.2, FULL * share)) < 1e-6);
      assert.ok(points.at(-1)[1] < -LAYERS * ROW, "it goes on past the last layer");
      assert.ok(points.every(([, y], i) => i === 0 || y <= points[i - 1][1] + 1e-6), "a stream only ever goes up");
    }
    const strongest = own.trace.nodes.filter(({ direct }) => direct / 10 >= TOLD).sort((a, b) => b.direct - a.direct).slice(0, 5);
    assert.deepEqual(map.stands.map(({ key }) => key).sort(), strongest.map(standKey).sort());
  }

  // Gold is for what was made for the model: the neurons that were fitted, and the lines that belong to them.
  {
    const real = node(101, 12, 1, "ov", 0.3, { fitted: false, looks: [[100, 1]] }), gold = node(101, 15, 2, "ov", 0.3, { looks: [[100, 1]] }), plain = node(101, 18, 3, "mlp", 0.2);
    const map = lay([column(100, 0), { ...column(101, 0), trace: trace(101, [real, gold, plain]) }]);
    const of = (one, kind) => map.threads.find((thread) => thread.kind === kind && thread.of.includes(standKey(one)));
    assert.ok(of(gold, "strand").gold && of(gold, "look").gold);
    assert.ok(!of(real, "strand").gold && !of(real, "look").gold && !of(plain, "strand").gold);
    // What attention brought comes from the word it was read at.
    assert.ok(Math.abs(of(gold, "look").points[0][0] - map.columns[0].x) < 1e-6);
  }

  // A box that is open: its own strands end there, the word's stream goes on faintly, and what led to it is named.
  {
    const looked = node(101, 9, 4, "ov", 0.4, { looks: [[100, 1]] }), other = node(101, 11, 5, "mlp", 0.25), early = node(100, 5, 6, "mlp", 0, { flow: 0.2 }), against = node(101, 8, 7, "mlp", 0, { flow: -0.2 });
    const deep = trace(101, [looked, other, early, against], [{ from: 2, to: 0, flow: 2 }, { from: 0, to: -1, flow: 4 }]);
    const columns = [column(100, 3), { ...column(101, 3), boxes: [{ layer: 14, id: 9, text: "less", p: 0.7 }] }, column(102, 3)].map((one, i) => (i === 1 ? one : { ...one, boxes: [] }));
    const map = lay(columns, { open: { position: 101, layer: 14, id: 9, text: "less", trace: deep } }), end = -(14 + 0.5) * ROW + 10;
    assert.deepEqual(map.stands.map(({ key }) => key).sort(), deep.nodes.map(standKey).sort());
    assert.equal(map.stands.find(({ against: held }) => held).key, standKey(against));
    for (const { points, position } of map.threads.filter(({ kind }) => kind === "strand")) { assert.equal(position, 101); assert.equal(points.at(-1)[1], end); }
    assert.ok(map.threads.some(({ kind, position }) => kind === "past" && position === 101));
    assert.ok(map.beads.some(({ open, layer, position }) => open && layer === 14 && position === 101));
    assert.ok(map.stands.find(({ key }) => key === standKey(looked)).name, "the strongest is named");
    // A neuron that made another fire: a line from the one to the other.
    const link = map.threads.find(({ kind }) => kind === "link"), [a, b] = [early, looked].map((one) => map.stands.find(({ key }) => key === standKey(one)));
    assert.deepEqual([link.points[0], link.points.at(-1)].map((p) => p.map(Math.round)), [[a.x, a.y], [b.x, b.y]].map((p) => p.map(Math.round)));
    // No two names over each other.
    const names = map.stands.filter(({ name }) => name).map(({ name }) => ({ left: name.x, right: name.x + name.w, top: name.y - 8, bottom: name.y + 8 }));
    for (const [i, one] of names.entries()) for (const two of names.slice(i + 1)) assert.ok(!across(one, two));
  }

  // The question stands to the left of all of it, at the foot.
  {
    const asked = { w: 180, h: 60, words: [{ position: 90, x: 20, y: 10, w: 40 }] }, first = { ...column(100, 0), trace: trace(100, [node(100, 14, 1, "ov", 0.5, { looks: [[90, 1]] })]) }, map = lay([first, column(101)], { asked });
    assert.ok(map.asked.x + asked.w < map.columns[0].x - measure.read(first.read) / 2);
    const from = map.threads.find(({ kind }) => kind === "look").points[0];
    assert.ok(Math.abs(from[0] - (map.asked.x + 40)) < 1e-6 && Math.abs(from[1] - (map.asked.y + 10)) < 1e-6, "from the word of the question");
    const far = lay([first, column(101)], { asked, apart: 72 });
    assert.ok(Math.abs(far.asked.x - (map.asked.x - 32)) < 1e-6 && far.columns[0].x === map.columns[0].x, "further off where both aren't seen at once");
  }

  // What a neuron read is told by word, all its looks at one word together.
  assert.deepEqual(looksOf({ looks: [{ position: 3, flow: 1, weight: 0.2 }, { position: 5, flow: 1.5, weight: 0.3 }, { position: 3, flow: 1, weight: 0.1 }] }).map(({ position, flow }) => [position, flow]), [[3, 2], [5, 1.5]]);

  // As much of a name as there is room for, and never half a quotation.
  const upTo = (n) => (text) => text.length <= n;
  assert.equal(brief("Ice, glaciers, snow, and frozen terrain", upTo(60)), "Ice, glaciers, snow, and frozen terrain");
  assert.equal(brief("Ice, glaciers, snow, and frozen terrain", upTo(20)), "Ice, glaciers, snow");
  assert.equal(brief("Density terms (density, dens)", upTo(20)), "Density terms");
  assert.equal(brief("\"less\" and \"least\" as a comparative, or so", upTo(40)), "\"less\" and \"least\" as a comparative");

  // Of what the lens read on the way: the words it was sure of, each told where it first came to it, and none of them twice.
  const read = [["a", 0.1], ["cold", 0.6], ["cold", 0.8], ["warm", 0.5], ["cold", 0.7], ["less", 0.9]].map(([text, p], i) => ({ layer: i * 4 + 4, id: text.charCodeAt(0), text, p }));
  assert.deepEqual(turns(read, "l".charCodeAt(0)).map(({ text, layer, p }) => [text, layer, p]), [["cold", 8, 0.8], ["warm", 16, 0.5], ["less", 24, 0.9]]);
  assert.deepEqual(turns(read, "l".charCodeAt(0), { most: 1 }).map(({ text }) => text), ["less"], "the word that was written comes first");

  // What did the most in the whole answer: its share of every word that has been followed.
  {
    const same = (position, share) => trace(position, [node(position, 20, 77, "mlp", share), node(position, 21, position, "mlp", 0.1)]), found = mains([{ position: 1, trace: same(1, 0.4) }, { position: 2, trace: same(2, 0.2) }, { position: 3, trace: null }]);
    assert.equal(found[0].unit, "L20n77");
    assert.ok(Math.abs(found[0].share - 0.3) < 1e-9);
    assert.deepEqual(found[0].words.map(({ position }) => position), [1, 2]);
  }

  // A word that hardly stands above an average one, or stands under it: its streams are as wide as its share of all that raised it, and never wider than the whole.
  for (const above of [0.0001, -3]) {
    const few = trace(1, [node(1, 20, 1, "mlp", 0.5), node(1, 21, 2, "mlp", 0.25), node(1, 22, 3, "ov", 0.25)]);
    few.box.above = above;
    const { threads } = lay([{ ...column(1), trace: few }]);
    assert.ok(threads.every(({ half }) => half <= FULL / 2 + 1e-9), "no stream is wider than a whole word");
    assert.ok(Math.abs(mains([{ position: 1, trace: few }])[0].share - 0.5) < 1e-9);
  }
  console.log("circuit map: ok");
} finally {
  await server.close();
}
