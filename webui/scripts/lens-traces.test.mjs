// The lines over the lens grid: where the units stand, that nothing lies on anything else, how wide a line is, and the room
// the cells make for them.
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { cellKey, roomOver, traceOver, unitKey } = await server.ssrLoadModule("/src/lib/lensTraces.ts");
  let seed = 11;
  const rnd = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647; }, pick = (n) => Math.floor(rnd() * n);
  const LAYERS = 28, HERE = 30, ABOVE = 20, frame = { col: 84, row: 19, rowOf: (layer) => LAYERS - 1 - layer, mark: 10, full: 8 };
  const node = (layer, index, flow, { position = HERE, kind = "mlp", looks = [], fitted = false } = {}) => ({ unit: `L${layer}${kind === "mlp" ? "n" : "ov"}${index}`, kind, layer, index, position, pole: null, fitted, value: 1, over: 1, flow, direct: flow, step: 1, opened: true, facts: null, looks: looks.map(([at, share]) => ({ position: at, head: 0, weight: 0.5, flow: share, asked: [], found: [] })) });
  const circuit = (nodes, links, layer = LAYERS - 1) => ({ box: { position: HERE, layer, site: "out", token_id: 1, token: "x", logit: 30, above: ABOVE, probability: 0.9, last: false }, parts: { word: 0, neurons: 10, attention: 8, start: 2, steering: 0, rest: 0 }, nodes, links, opened: nodes.length, seen: 900, splits: true, layers: LAYERS, read: 12, fitted: true, source: "", prompt_length: 20, steering: null });
  const home = (circuit, one = frame) => { const drawn = traceOver(circuit, one); return { ...drawn, rooms: roomOver(drawn, one) }; };

  // A unit stands in its own cell, its line is as wide as its share of the box's logit and ends in the box.
  {
    const { stands: [stand], strands: [strand], rooms } = home(circuit([node(10, 7, 5)], [{ from: 0, to: -1, flow: 5 }]));
    assert.ok(stand.x - frame.mark / 2 > HERE * frame.col && stand.x + frame.mark / 2 < (HERE + 1) * frame.col, "it stands in the word it fired on");
    assert.equal(stand.y, (LAYERS - 1 - 10 + 0.5) * frame.row);
    assert.equal(strand.wide, (5 / ABOVE) * frame.full);
    assert.deepEqual([strand.from.layer, strand.to.layer, strand.to.y], [10, LAYERS - 1, frame.row / 2]);
    assert.deepEqual([...rooms.keys()].map((key) => Number(key.split("|")[1])).sort((a, b) => a - b), Array.from({ length: LAYERS - 10 }, (_, i) => i), "every cell the line goes through makes room");
  }

  // What attention read comes across from the word it was read in, and a synthetic neuron's end is gold.
  {
    const { strands } = home(circuit([node(20, 3, 6, { kind: "ov", fitted: true, looks: [[HERE - 4, 6]] })], [{ from: 0, to: -1, flow: 6 }])), across = strands.find(({ from, to }) => from.x !== to.x);
    assert.equal(Math.floor(across.from.x / frame.col), HERE - 4);
    assert.equal(Math.floor(across.to.x / frame.col), HERE);
    assert.deepEqual([across.from.gold, across.to.gold], [false, true]);
    assert.ok(strands.every(({ from, to }) => !(from.gold && to.gold)));
  }

  // However many there are: at most three marks to a cell and fourteen in all, none on another, no two lines on one another,
  // and all of it in the room that was made. One that is pointed at is drawn whatever it gave.
  for (let round = 0; round < 80; round += 1) {
    const many = 1 + pick(40), small = round % 3 === 0, one = small ? { ...frame, col: 14, mark: 8, full: 5 } : frame, nodes = Array.from({ length: many }, (_, i) => node(pick(LAYERS - 1), i, (rnd() - 0.25) * 6, { position: HERE - (rnd() < 0.3 ? 1 + pick(5) : 0) }));
    const links = nodes.flatMap(({ position, layer, flow }, from) => [...(position === HERE ? [{ from, to: -1, flow }] : []), ...nodes.flatMap((other, to) => (other.layer > layer && other.position === position && rnd() < 0.2 ? [{ from, to, flow: flow * rnd() }] : []))]);
    const { strands, stands, rooms } = home(circuit(nodes, links), one), cells = new Map();
    assert.ok(stands.length <= 14, `${stands.length} units (round ${round})`);
    for (const stand of stands) {
      const key = cellKey(stand.node.position, one.rowOf(stand.node.layer)), others = cells.get(key) ?? [];
      for (const other of others) assert.ok(Math.abs(other.x - stand.x) >= one.mark, `${stand.key} lies on ${other.key} (round ${round})`);
      cells.set(key, [...others, stand]);
      if (!small) assert.ok(stand.x - one.mark / 2 >= (stand.node.position + 1) * one.col - rooms.get(key), `${stand.key} stands outside of its room (round ${round})`);
    }
    for (const [key, list] of cells) assert.ok(list.length <= 3, `${list.length} units in ${key} (round ${round})`);
    const ups = strands.filter(({ from, to }) => from.x === to.x);
    for (const [i, a] of ups.entries()) for (const b of ups.slice(i + 1)) if (a.to.y < b.from.y && b.to.y < a.from.y) assert.ok(Math.abs(a.from.x - b.from.x) >= (a.wide + b.wide) / 2 - 1e-6, `${a.key} lies on ${b.key} (round ${round})`);
    assert.ok(strands.every(({ wide }) => wide >= 0.8 && wide <= one.full));
    const least = nodes.reduce((a, b) => (Math.abs(a.flow) < Math.abs(b.flow) ? a : b));
    assert.ok(traceOver(circuit(nodes, links), one, { also: unitKey(least) }).stands.some(({ key }) => key === unitKey(least)));
  }
  console.log("lens traces ok");
} finally { await server.close(); }
