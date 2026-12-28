// What led up to a box of the lens (units/circuit.ts) over the fixture's tiny model, held against the model taken apart by
// hand: what a box says has to be exactly what it was made of, and so has every unit that was opened.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

const near = (found, expected, within, what) => assert.ok(Math.abs(found - expected) <= within, `${what}: ${found} for ${expected}`);
const dot = (a, b, at = 0, from = 0, n = a.length) => { let sum = 0; for (let i = 0; i < n; i += 1) sum += a[at + i] * b[from + i]; return sum; };

try {
  const [{ fixtureUnits }, { cpuBlockSitesBackend }, { BrowserUnitsService }, { readAttentionLayer, firing, filterOf, patternOf }, { DenseSequence, finalLogits, rmsScale }, { drawing, layerFile }, { tinyLenses }, file] = await Promise.all(
    ["units/fixtureUnits.ts", "units/cpuBackend.ts", "units/unitsService.ts", "units/attentionBasis.ts", "units/denseModel.ts", "units/drawnBasis.ts", "units/tinyModels.ts", "fixtures/units-tiny-models-v1.json"].map((name) => server.ssrLoadModule(`/src/hosted/runtime/${name}`)));
  const { model, tokenizer, packs } = await fixtureUnits(), { spec, layerCount: L, hiddenSize: D } = model, { headDim: d, nHeads: H, nKvHeads: G, dFF: F, rmsEps: eps } = spec;
  const { random, normal } = drawing(11), shape = { heads: H, keyHeads: G, headDim: d }, layers = Array.from({ length: L }, (_, layer) => readAttentionLayer(layerFile(shape, { random, normal }), layer, shape));
  const lenses = tinyLenses(file.default, "gemma3"), usual = Float64Array.from({ length: D }, (_, i) => { let sum = 0; for (let id = 0; id < model.vocabSize; id += 1) sum += model.embed[id * D + i]; return sum / model.vocabSize; });

  // ---- the model, by hand: everything it held at every place
  const prompt = [tokenizer.bos ?? 0, ...tokenizer.encode("Kp=q;")], rows = tokenizer.encode("Wx7&zR Kp=q; Wx7&zR"), ids = [...prompt, ...rows], n = ids.length, held = [], looked = [];
  new DenseSequence(model, n).forward(ids, {
    capture: (layer, site) => { held[layer] = Object.fromEntries(Object.entries(site).map(([name, values]) => [name, values.slice()])); },
    attention: (layer, weights) => { looked[layer] = weights.slice(); },
  });
  const cell = (layer, name, position, width = D) => held[layer][name].subarray(position * width, (position + 1) * width), weight = (layer, head, position, from) => looked[layer][(head * n + position) * n + from];
  const column = (matrix, inner, c) => Float64Array.from({ length: D }, (_, i) => matrix[i * inner + c]);
  /** What a write of a neuron, and of a channel of a head, is worth along `v`. */
  const neuronAlong = (v, layer, index, position) => { const { down, mlpOutNorm } = model.blocks[layer], w = column(down, F, index); return cell(layer, "act", position, F)[index] * rmsScale(cell(layer, "mlpO", position), 0, D, eps) * w.reduce((sum, x, i) => sum + v[i] * mlpOutNorm[i] * x, 0); };
  const channels = (v, layer, head, position) => { const { o, attnOutNorm } = model.blocks[layer], r = rmsScale(cell(layer, "attnO", position), 0, D, eps); return Float64Array.from({ length: d }, (_, c) => r * column(o, H * d, head * d + c).reduce((sum, x, i) => sum + v[i] * attnOutNorm[i] * x, 0)); };
  const lookAlong = (v, layer, index, position, from) => { const head = Math.floor(index / d), value = cell(layer, "v", from, G * d).subarray(Math.floor(head / (H / G)) * d); return weight(layer, head, position, from) * firing(layers[layer].o, head, value)[index % d] * dot(channels(v, layer, head, position), patternOf(layers[layer].o, index)); };
  /** What a neuron read, as the direction along which a write is worth its share of it. */
  const readBy = ({ kind, layer, index, position }, from) => {
    const { gate, up, mlpInNorm, v: value, inputNorm } = model.blocks[layer];
    if (kind === "mlp") {
      const state = cell(layer, "mid", position), out = new Float64Array(D);
      for (const matrix of [gate, up]) { const row = Float64Array.from({ length: D }, (_, i) => matrix[index * D + i] * mlpInNorm[i]), much = dot(row, state); for (let i = 0; i < D; i += 1) out[i] += row[i] / (2 * much); }
      return out;
    }
    const head = Math.floor(index / d), group = Math.floor(head / (H / G)), reads = filterOf(layers[layer].o, index), r = rmsScale(cell(layer, "blockIn", from), 0, D, eps), fired = firing(layers[layer].o, head, cell(layer, "v", from, G * d).subarray(group * d))[index % d];
    return Float64Array.from({ length: D }, (_, i) => { let sum = 0; for (let c = 0; c < d; c += 1) sum += reads[c] * value[(group * d + c) * D + i]; return (sum * inputNorm[i] * r) / fired; });
  };

  // ---- a box, asked of the service
  const cpu = cpuBlockSitesBackend(model, { contextTokens: 64 }), replays = [], backend = { ...cpu, openReplay: (request, signal) => { replays.push(request); return cpu.openReplay(request, signal); } };
  const service = ({ fitted = true, lens = true, steering = null, blocks = backend } = {}) => new BrowserUnitsService({
    modelId: "fixture", blockSites: () => blocks,
    packs: () => ({ ...packs, lens: (family) => lens ? packs.lens(family) : null, attention: fitted ? { source: "random", layers: () => layers.map(({ layer }) => layer), layer: async (layer) => layers[layer], matches: () => [], match: async () => null } : undefined }),
    tokenTexts: async (list) => list.map((id) => tokenizer.decode([id])), resolveToken: async (word) => tokenizer.encode(word)[0],
    replay: () => ({ async nodeForward(_node, rawIndex, { produced }) {
      const anchor = rawIndex ?? rows.length - 1;
      return { forward: { ids: Int32Array.from(produced ? [...prompt, ...rows.slice(0, anchor)] : ids), promptLength: prompt.length, rawIds: Int32Array.from(rows), rawIndex: anchor, spans: [{ firstRow: 0, stopRow: rows.length, at: prompt.length - 1 }] }, program: null, steering, canThink: false };
    } }),
  });
  const read = (own, options) => own.request("circuit", ["node", options]);
  const at = 14;
  for (const { layer, site, tokenId } of [{ layer: null, site: "out", tokenId: null }, { layer: 1, site: "out", tokenId: ids[3] }, { layer: 1, site: "mid", tokenId: null }, { layer: 3, site: "mid", tokenId: null }]) {
    const told = await read(service(), { position: at, layer, site, tokenId, steps: 4, units: 128, words: 16 }), l = layer ?? L - 1, what = `L${l}:${site}`, state = cell(l, site, at), matrix = l === L - 1 ? null : lenses.get(`R:${site}`).get(l); // (This lens was fitted to the layer before the last, so that the last reads by itself from its attention on.)
    const row = matrix ? Float32Array.from({ length: D }, (_, i) => dot(matrix, state, i * D, 0, D)) : state, logits = finalLogits(model, row), id = told.box.token_id, r = rmsScale(row, 0, D, eps);
    const u = Float64Array.from({ length: D }, (_, i) => r * model.finalNorm[i] * (model.embed[id * D + i] - usual[i])), g = matrix ? Float64Array.from({ length: D }, (_, i) => { let sum = 0; for (let j = 0; j < D; j += 1) sum += u[j] * matrix[j * D + i]; return sum; }) : u;
    if (tokenId !== null) assert.equal(id, tokenId); else assert.equal(id, logits.indexOf(Math.max(...logits)), `${what}: its likeliest word`);
    near(told.box.logit, logits[id], 2e-3 * (1 + Math.abs(logits[id])), `${what}: the logit`);
    near(told.box.above, logits[id] - logits.reduce((sum, x) => sum + x, 0) / logits.length, 5e-3 * (1 + Math.abs(logits[id])), `${what}: how far above an average word`);
    const most = Math.max(...logits), all = logits.reduce((sum, x) => sum + Math.exp(x - most), 0);
    near(told.box.probability, Math.exp(logits[id] - most) / all, 1e-4, `${what}: the probability`);
    assert.equal(told.box.last, l === L - 1 && site === "out");

    // Everything that was ever added comes to the logit.
    const { word, neurons, attention, start, steering, rest } = told.parts, to = site === "mid" ? l : l + 1;
    near(word, dot(g, cell(0, "blockIn", at)), 1e-3, `${what}: the word itself`);
    near(neurons, Array.from({ length: to }, (_, k) => Array.from({ length: F }, (_, index) => neuronAlong(g, k, index, at)).reduce((a, b) => a + b, 0)).reduce((a, b) => a + b, 0), 1e-2, `${what}: every neuron`);
    near(attention + start, Array.from({ length: l + 1 }, (_, k) => dot(g, cell(k, "mid", at).map((x, i) => x - cell(k, "blockIn", at)[i]))).reduce((a, b) => a + b, 0), 1e-2, `${what}: attention`);
    assert.equal(steering, 0);
    near(rest, 0, 1e-2, `${what}: nothing is left over`);
    near(word + neurons + attention + start + rest, told.box.above, 1e-4, `${what}: together`);

    // What each unit gave it, and what each of those was made of.
    assert.ok(told.nodes.length > 40 && told.nodes.every(({ flow }, i) => i === 0 || Math.abs(flow) <= Math.abs(told.nodes[i - 1].flow) + 1e-6), "the most flow first");
    assert.ok(told.nodes.every(({ kind, layer: k, position }) => (kind === "mlp" ? k < to : k <= l) && position <= at));
    for (const node of told.nodes) {
      if (node.kind === "mlp") { near(node.value, cell(node.layer, "act", node.position, F)[node.index], 1e-4 * (1 + Math.abs(node.value)), "how hard it fired"); assert.equal(node.looks.length, 0); }
      else {
        assert.ok(node.kind === "ov" && node.fitted && node.looks.length > 0 && node.unit === `L${node.layer}/ov${node.index}`);
        for (const look of node.looks) { assert.equal(look.head, Math.floor(node.index / d)); near(look.weight, weight(node.layer, look.head, node.position, look.position), 1e-4, "the weight"); assert.ok(look.position > 0 && look.position <= node.position); }
        assert.ok(node.looks[0].asked[0].kind === "q" && node.looks[0].found[0].kind === "k");
      }
      if (node.kind === "mlp" && node.direct !== 0) near(node.direct, neuronAlong(g, node.layer, node.index, at), 1e-3 * (1 + Math.abs(node.direct)), `${what}: ${node.unit} by itself`);
    }
    // (A link that isn't among the strongest isn't told: of a unit with all of them, they come to its flow.)
    let checked = 0, left = 0;
    for (const link of told.links) {
      const from = told.nodes[link.from], end = told.nodes[link.to];
      if (link.to < 0) { if (from.kind === "mlp") near(link.flow, neuronAlong(g, from.layer, from.index, at), 1e-3 * (1 + Math.abs(link.flow)), `${what}: ${from.unit} to the box`); continue; }
      assert.ok(end.opened && 2 * from.layer + (from.kind === "mlp" ? 1 : 0) < 2 * end.layer + (end.kind === "mlp" ? 1 : 0), "only what came before");
      // (Four of an attention neuron's looks are told, the strongest first. Of a neuron of which there are more, not all it did is here to add up.)
      if (end.looks.length > 3 || from.looks.length > 3) continue;
      const reads = end.kind === "mlp" ? [{ position: end.position, flow: end.flow }] : end.looks.filter(({ position }) => position === from.position);
      let sum = 0;
      for (const { position, flow } of reads) { const v = readBy(end, position); sum += flow * (from.kind === "mlp" ? neuronAlong(v, from.layer, from.index, position) : from.looks.reduce((all, look) => all + lookAlong(v, from.layer, from.index, position, look.position), 0)); }
      // (Only the strongest of what a unit was made of is followed: a look that was too faint for that isn't in its link.)
      if (Math.abs(sum - link.flow) <= 2e-3 * (1 + Math.abs(link.flow))) checked += 1; else { assert.ok(from.kind === "ov" && from.looks.length > 1 || end.kind === "ov" && end.looks.length > 1, `${what}: ${from.unit} to ${end.unit}: ${link.flow} for ${sum}`); left += 1; }
    }
    if (process.env.TELL) console.log(what, told.links.length, "links", checked, "checked", left, "in part");
    assert.ok(checked > 2 && checked > left, `${what}: ${checked} links held against the model, ${left} only in part`);
    // What one neuron read was all there: its shares come to one.
    for (const opened of told.nodes.filter(({ kind, opened }) => kind === "mlp" && opened).slice(0, 4)) near(dot(readBy(opened), cell(opened.layer, "mid", opened.position)), 1, 1e-6, "a neuron's shares");
  }

  // A look at one word, by itself: what it gave the box and what stood there.
  {
    const told = await read(service(), { position: at, steps: 1, units: 128 });
    assert.ok(told.nodes.every(({ step, opened, direct, flow }) => step === 1 && !opened && Math.abs(direct - flow) < 1e-5) && told.links.every(({ to }) => to === -1), "one step is the box's own");
    const u = (() => { const row = cell(L - 1, "out", at), r = rmsScale(row, 0, D, eps); return Float64Array.from({ length: D }, (_, i) => r * model.finalNorm[i] * (model.embed[told.box.token_id * D + i] - usual[i])); })();
    const looks = told.nodes.filter(({ kind }) => kind === "ov");
    assert.ok(looks.length > 5);
    for (const node of looks) for (const look of node.looks) near(look.flow, lookAlong(u, node.layer, node.index, at, look.position), 2e-3 * (1 + Math.abs(look.flow)), `${node.unit} at ${look.position}`);
  }

  // The words before are read once, and an earlier word only where it is asked for.
  {
    const own = service(); replays.length = 0;
    await read(own, { position: at, steps: 1, units: 8 });
    assert.equal(replays.length, 2);
    await read(own, { position: at - 2, steps: 3, units: 8, words: 0 });
    assert.equal(replays.length, 3);
    const more = await read(own, { position: at, steps: 4, units: 32, words: 2 });
    assert.ok(replays.length <= 6 && more.nodes.some(({ position }) => position < at));
  }
  // Without fitted neurons a look is its head's, and isn't taken apart; without a lens only the last layer is read.
  {
    const told = await read(service({ fitted: false }), { position: at, steps: 3, units: 64 });
    assert.ok(told.nodes.some(({ kind }) => kind === "head") && told.nodes.every(({ kind, unit, opened }) => kind !== "ov" && (kind !== "head" || (!opened && /^L\d+\/Q\d+$/u.test(unit)))));
    await read(service({ lens: false }), { position: at, steps: 2, units: 8 });
    await assert.rejects(read(service({ lens: false }), { position: at, layer: 1 }), (error) => error.code === "LensNotFittedError");
    await assert.rejects(read(service(), { position: 99 }), /position must be below/u);
    await assert.rejects(read(service(), { position: at, layer: 9 }), /layer must be in/u);
    await assert.rejects(read(service(), { position: at, units: 0 }), /units must be in/u);
  }
  console.log("circuit: ok");
} finally {
  await server.close();
}
