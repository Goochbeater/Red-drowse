// A word's attention (units/attention.ts) over the fixture's tiny model and bases drawn at random: whatever the basis,
// its parts have to come to exactly what the heads computed.
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

let seed = 7;
const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
const normal = () => Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random());
const near = (found, expected, within, what) => assert.ok(Math.abs(found - expected) <= within, `${what}: ${found} for ${expected}`);

/** A half float of `x`, to the nearest. */
function half(x) {
  const f = new Float32Array([x]), bits = new Uint32Array(f.buffer)[0], sign = (bits >>> 16) & 0x8000;
  const magnitude = Math.abs(x);
  if (magnitude < 2 ** -14) return sign | Math.round(magnitude * 2 ** 24);
  let exponent = Math.floor(Math.log2(magnitude)), fraction = Math.round((magnitude / 2 ** exponent - 1) * 1024);
  if (fraction === 1024) { exponent += 1; fraction = 0; }
  return sign | ((exponent + 15) << 10) | fraction;
}

/** The inverse of `[d, d]`, by Gauss-Jordan. */
function inverse(m, d) {
  const a = Array.from({ length: d }, (_, r) => Array.from({ length: 2 * d }, (_, c) => c < d ? m[r * d + c] : Number(c - d === r)));
  for (let k = 0; k < d; k += 1) {
    let best = k;
    for (let r = k + 1; r < d; r += 1) if (Math.abs(a[r][k]) > Math.abs(a[best][k])) best = r;
    [a[k], a[best]] = [a[best], a[k]];
    const pivot = a[k][k];
    for (let c = 0; c < 2 * d; c += 1) a[k][c] /= pivot;
    for (let r = 0; r < d; r += 1) if (r !== k) { const by = a[r][k]; for (let c = 0; c < 2 * d; c += 1) a[r][c] -= by * a[k][c]; }
  }
  return Float64Array.from(a.flatMap((row) => row.slice(d)));
}

/** A layer file as `pack.py` writes one, of a random basis. */
function layerFile({ heads, keyHeads, headDim: d }, gated = false) {
  const tensors = {};
  const put = (name, dtype, shape, bytes) => { tensors[name] = { dtype, shape, bytes }; };
  const u8 = (array) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  for (const [name, count] of [["k", keyHeads], ["q", heads], ...(gated ? [] : [["o", heads]])]) {
    const n = count * d, w = new Uint16Array(n * d), a = new Uint16Array(n * d);
    for (let h = 0; h < count; h += 1) {
      const m = Float64Array.from({ length: d * d }, (_, i) => normal() + (i % (d + 1) === 0 ? 2 : 0));
      const stored = m.map((x) => half(x)); w.set(stored, h * d * d);
      const back = inverse(m, d); a.set(back.map((x) => half(x)), h * d * d);
    }
    put(`${name}.w`, "F16", [n, d], u8(w));
    if (name === "o") put("o.a", "F16", [n, d], u8(a));
    put(`${name}.mu`, "F32", [count, d], u8(Float32Array.from({ length: n }, () => 0.3 * normal())));
    put(`${name}.std`, "F32", [count, d], u8(Float32Array.from({ length: n }, () => 0.2 + random())));
    for (const what of ["fires", "ends"]) put(`${name}.${what}`, "I32", [2 * n, 5], u8(Int32Array.from({ length: 10 * n }, (_, i) => (i % 5 === 4 ? -1 : i % 7))));
    put(`${name}.tails`, "F16", [n], u8(Uint16Array.from({ length: n }, () => half(3))));
    for (const what of ["top", "often"]) put(`${name}.${what}`, "F16", [2 * n], u8(Uint16Array.from({ length: 2 * n }, () => half(0.5))));
    put(`${name}.steady`, "U8", [n], new Uint8Array(n).fill(204));
    for (const what of ["focus", "aim"]) put(`${name}.${what}`, "U8", [2 * n], new Uint8Array(2 * n).fill(51));
    for (const what of ["fires_alike", "ends_alike"]) put(`${name}.${what}`, "U8", [2 * n], new Uint8Array(2 * n).fill(97));
  }
  const width = { I32: 4, F32: 4, F16: 2, U8: 1 }, names = Object.keys(tensors).sort((x, y) => width[tensors[y].dtype] - width[tensors[x].dtype]);
  let at = 0;
  const header = Object.fromEntries(names.map((name) => { const { dtype, shape, bytes } = tensors[name], from = at; at += bytes.length; return [name, { dtype, shape, data_offsets: [from, at] }]; }));
  let text = JSON.stringify(header);
  while (new TextEncoder().encode(text).length % 8) text += " ";
  const head = new TextEncoder().encode(text), out = new Uint8Array(8 + head.length + at);
  new DataView(out.buffer).setBigUint64(0, BigInt(head.length), true);
  out.set(head, 8);
  for (const name of names) out.set(tensors[name].bytes, 8 + head.length + header[name].data_offsets[0]);
  return out.buffer;
}

try {
  const [{ fixtureUnits }, { cpuBlockSitesBackend }, { BrowserUnitsService }, { readAttentionLayer, firing, carrying, basisOf, filterOf, patternOf }, { matchOf, recall }, { DenseSequence }, { parseSteeringExpression }, { outputPushes }, { anatomyTapLayout }] = await Promise.all(
    ["units/fixtureUnits", "units/cpuBackend", "units/unitsService", "units/attentionBasis", "units/attention", "units/denseModel", "steeringExpression", "units/fittedUnits", "modelBackend"].map((name) => server.ssrLoadModule(`/src/hosted/runtime/${name}.ts`)));
  const { model, tokenizer, packs } = await fixtureUnits(), { spec, layerCount: L } = model;
  const shape = { heads: spec.nHeads, keyHeads: spec.nKvHeads, headDim: spec.headDim }, d = spec.headDim;
  const files = Array.from({ length: L }, () => layerFile(shape)), layers = files.map((bytes, layer) => readAttentionLayer(bytes, layer, shape));

  // ---- a basis: its channels are the vector, both ways through the inverse
  for (const side of [layers[0].k, layers[0].q, layers[0].o]) {
    const head = side.heads - 1, x = Float32Array.from({ length: d }, normal), b = Float32Array.from({ length: d }, normal), own = firing(side, head, x), basis = basisOf(side, head);
    const back = new Float64Array(d);
    for (let c = 0; c < d; c += 1) { const way = basis.pattern(c); for (let i = 0; i < d; i += 1) back[i] += own[c] * way[i]; }
    let whole = 0, parts = 0;
    const along = basis.carrying(b), quick = carrying(side, head, b);
    for (let i = 0; i < d; i += 1) { near(back[i] + side.mu[head * d + i], x[i], 2e-4, "x is its channels"); whole += b[i] * (x[i] - side.mu[head * d + i]); parts += own[i] * along[i]; near(quick[i], along[i], 0.02 * (1 + Math.abs(along[i])), "the shipped inverse"); }
    near(parts, whole, 1e-3, "b . x is its channels'");
  }
  assert.throws(() => readAttentionLayer(files[0].slice(0, 400), 0, shape), /damaged/u);
  assert.throws(() => readAttentionLayer(files[0], 0, { ...shape, headDim: 2 * d }), /damaged/u);

  // ---- a linear layer: read back from the word, its memory gives what running it forward does
  {
    const width = 6, rows = 9, value = 4, k = Float32Array.from({ length: rows * width }, normal), v = Float32Array.from({ length: rows * value }, normal), q = Float32Array.from({ length: width }, normal);
    for (let s = 0; s < rows; s += 1) { const norm = Math.hypot(...k.subarray(s * width, (s + 1) * width)); for (let c = 0; c < width; c += 1) k[s * width + c] /= norm; }
    const beta = Float32Array.from({ length: rows }, random), decay = Float32Array.from({ length: rows }, () => -0.2 * random());
    let S = new Float64Array(width * value);
    for (let s = 0; s < rows; s += 1) {
      const kept = S.map((x) => x * Math.exp(decay[s])), said = Array.from({ length: value }, (_, j) => { let sum = 0; for (let c = 0; c < width; c += 1) sum += kept[c * value + j] * k[s * width + c]; return sum; });
      S = kept.map((x, i) => x + beta[s] * k[s * width + Math.floor(i / value)] * (v[s * value + (i % value)] - said[i % value]));
    }
    const each = new Float64Array(width), alpha = recall(q, 0, k, width, 0, width, beta, decay, 1, 0, rows - 1, { row: 4, into: each });
    for (let j = 0; j < value; j += 1) {
      let forward = 0, back = 0;
      for (let c = 0; c < width; c += 1) forward += q[c] * S[c * value + j];
      for (let s = 0; s < rows; s += 1) back += alpha[s] * v[s * value + j];
      near(back, forward, 1e-5, "a linear layer's memory");
    }
    near(each.reduce((sum, x) => sum + x, 0), alpha[4], 1e-9, "a word's part of it, channel by channel");
  }

  // ---- a word of a reply
  const cpu = cpuBlockSitesBackend(model, { contextTokens: 64 });
  const prompt = [tokenizer.bos ?? 0, ...tokenizer.encode("Kp=q;")], rows = tokenizer.encode("Wx7&zR Kp=q; Wx7&zR"), replays = [];
  const backend = { ...cpu, openReplay: (request, signal) => { replays.push(request); return cpu.openReplay(request, signal); } };
  const service = ({ fitted = true, lens = true, steering = null, blocks = backend } = {}) => new BrowserUnitsService({
    modelId: "fixture",
    blockSites: () => blocks,
    packs: () => ({ ...packs, lens: (family) => lens ? packs.lens(family) : null, attention: fitted ? { source: "random", layers: () => layers.map(({ layer }) => layer), layer: async (layer) => layers[layer], matches: () => [], match: async () => null } : undefined }),
    tokenTexts: async (ids) => ids.map((id) => tokenizer.decode([id])),
    resolveToken: async (word) => tokenizer.encode(word)[0],
    replay: () => ({ async nodeForward(_node, rawIndex) {
      const anchor = rawIndex ?? rows.length - 1;
      return { forward: { ids: Int32Array.from([...prompt, ...rows.slice(0, anchor)]), promptLength: prompt.length, rawIds: Int32Array.from(rows), rawIndex: anchor, spans: [{ firstRow: 0, stopRow: rows.length, at: prompt.length - 1 }] }, program: null, steering, canThink: false };
    } }),
  });
  const read = async (own, rawIndex, options = {}) => (await own.request("tokenAttention", ["node", rawIndex, { words: 64, looks: 16, ...options }])).measurements.attention;
  for (const lens of [true, false]) {
    const own = service({ lens }), at = 12, told = await read(own, at), n = prompt.length + at;
    assert.equal(told.through, lens ? "lens" : "direct");
    assert.equal(told.context.length, n);
    assert.equal(told.token.position, n - 1);
    // Everything every head added, told by the words it came from.
    const anatomy = (await own.request("tokenAnatomy", ["node", at, { k: 4, units: 64, patterns: 3 }])).measurements.anatomy;
    if (lens) near(told.total, anatomy.layers.reduce((sum, { heads }) => sum + heads.reduce((own, { contribution }) => own + contribution, 0), 0), 2e-3, "the heads' pushes");
    near(told.start + told.words.reduce((sum, { push }) => sum + push, 0), told.total, 1e-4, "the words' pushes");
    assert.ok(told.words.every(({ push }, i) => i === 0 || Math.abs(push) <= Math.abs(told.words[i - 1].push) + 1e-6), "the strongest first");
    for (const { row, push, looks } of told.words) for (const look of looks) {
      assert.ok(look.push * push > 0, "a word's looks pushed as it did");
      if (lens) { const pattern = anatomy.patterns.find(({ layer, head }) => layer === look.layer && head === look.head); if (pattern) near(look.weight, pattern.weights[row], 1e-4, "the weight"); }
      near(look.made.place + look.made.asked + look.made.found + look.made.match, Math.sign(look.made.place + look.made.asked + look.made.found + look.made.match), 1e-4, "what a match is made of");
      assert.ok(look.asked.length === 3 && look.found.length === 3 && look.asked.every(({ kind, fitted, index }) => kind === "q" && fitted && Math.floor(index / d) === look.head) && look.found.every(({ kind, fitted }) => kind === "k" && fitted));
      for (const side of [look.asked, look.found]) assert.ok(side.every(({ without }, i) => i === 0 || without >= side[i - 1].without - 1e-6), "the one that mattered most first");
      assert.equal(look.asked[0].facts.fires.length, 4, "an unnamed word is left out");
      near(look.asked[0].facts.steady, 0.8, 1e-6, "steadiness");
      near(look.asked[0].facts.ends_alike, 0.97, 1e-6, "how alike its words are");
    }
  }
  assert.ok(replays.some(({ sites }) => sites?.some(({ name, start }) => name === "k" && start === 0)));

  // The words before are read once for the reply, not once for each word of it.
  {
    const own = service(); await read(own, 5); const before = replays.length; await read(own, 9); await read(own, 3);
    assert.equal(replays.length - before, 2);
  }
  // Without the fitted neurons the words and weights are still told.
  {
    const told = await read(service({ fitted: false }), 12), full = await read(service(), 12);
    assert.equal(told.fitted, false);
    assert.ok(told.words[0].looks.every(({ asked, found, made, brought }) => asked.length + found.length + brought.length === 0 && made === null));
    near(told.words[0].push, full.words[0].push, 1e-6, "the same words");
  }

  // ---- each of them as a unit: what it did for a word, what it is about, where it fired, and how it is silenced
  {
    const own = service(), at = 12, n = prompt.length + at, H = spec.nHeads, G = spec.nKvHeads, width = H * d;
    const anatomy = (await own.request("tokenAnatomy", ["node", at, { k: 4, units: 64, patterns: 3 }])).measurements.anatomy;
    const whole = [...prompt, ...rows], seen = [];
    new DenseSequence(model, whole.length).forward(whole, { capture: (layer, site) => { seen[layer] = { q: site.q.slice(), k: site.k.slice(), z: site.z.slice(), attnO: site.attnO.slice() }; } });
    // (The lens reaches the attention of some layers; of those every output neuron is told.)
    const reached = anatomy.layers.filter(({ heads }) => heads.length > 0);
    assert.ok(width <= 64 && reached.length > 0 && anatomy.layers.every(({ ov, heads }) => heads.length > 0 ? ov.length === width && ov.every(({ fitted, kind }) => fitted && kind === "ov") : ov === undefined), "every output neuron of every head");
    for (const { layer, ov } of reached) {
      const z = seen[layer].z.subarray((n - 1) * width, n * width), fit = layers[layer].o;
      for (const { index, activation, activation_over_scale } of ov) {
        const value = firing(fit, Math.floor(index / d), z, Math.floor(index / d) * d)[index % d];
        near(activation, value, 2e-4 * (1 + Math.abs(value)), "how hard it fired, in spreads");
        near(activation_over_scale, value / Math.max(1, fit.top[value >= 0 ? index : index + width]), 2e-4 * (1 + Math.abs(value)), "against its strongest");
      }
    }
    {
      const z = Float32Array.from({ length: width }, normal), b = Float32Array.from({ length: width }, normal), { o } = layers[0], { pushed } = outputPushes(layers[0], z, b);
      near(pushed.reduce((sum, push) => sum + push, 0) + b.reduce((sum, value, i) => sum + value * o.mu[i], 0), b.reduce((sum, value, i) => sum + value * z[i], 0), 0.1, "together, and with what is the same for every word, they push as the heads do");
    }
    // Without the pack the heads are told, as they always were.
    assert.ok((await service({ fitted: false }).request("tokenAnatomy", ["node", at, { k: 4, units: 8, patterns: 1 }])).measurements.anatomy.layers.every(({ ov }) => ov === undefined));

    const names = ["L1/ov3", `L1/q${d + 2}`, "L0/k1", "L0/n4"], activity = await own.request("unitActivity", ["node", { top: 4, units: names }]);
    const places = [["ov3", 1, "o", "z", 3, 0], [`q${d + 2}`, 1, "q", "q", d + 2, 0], ["k1", 0, "k", "k", 1, 1]];
    for (const [name, layer, side, site, index, ahead] of places) {
      const basis = layers[layer][side], wide = basis.heads * d, head = Math.floor(index / d), trace = activity.traces[`L${layer}/${name}`];
      assert.equal(trace.length, rows.length);
      rows.forEach((_, row) => {
        const position = prompt.length - 1 + row + ahead;
        const value = position >= whole.length - 1 && ahead ? 0 : firing(basis, head, seen[layer][site], position * wide + head * d)[index % d];
        near(trace[row], value / Math.max(1, basis.top[value >= 0 ? index : index + wide]), 3e-4 * (1 + Math.abs(value)), `${name} on token ${row}`);
      });
    }
    assert.equal(activity.traces["L0/n4"].length, rows.length, "a neuron beside them");
    assert.equal(activity.attention, undefined, "only where it is asked for");

    // The strongest of every layer: at one token as the traces have them, over the reply each at its peak.
    await assert.rejects(own.request("unitActivity", ["node", { attention: "qk" }]), /attention must be q, k or ov/);
    for (const [kind, side] of [["ov", "o"], ["q", "q"], ["k", "k"]]) for (const rawIndex of [null, 1]) {
      const { attention: told } = await own.request("unitActivity", ["node", { top: 1, attention: kind, ...(rawIndex === null ? {} : { rawIndex }) }]), wide = layers[0][side].heads * d;
      assert.deepEqual([told.kind, told.channels, told.layers, told.total, told.synthetic], [kind, wide, layers.length, layers.length * wide, layers.length * wide]);
      assert.equal(told.top.length, layers.length * Math.min(told.each, wide), `every layer tells its strongest ${kind}`);
      assert.ok(told.top.every(({ peak }, i, all) => i === 0 || Math.abs(all[i - 1].peak) >= Math.abs(peak)), "the strongest first");
      const some = [...told.top.slice(0, 3), told.top.at(-1)], { traces } = await own.request("unitActivity", ["node", { top: 1, units: [...new Set(some.map(({ unit }) => unit))] }]);
      for (const one of some) {
        const trace = traces[one.unit], best = rawIndex ?? trace.reduce((at, value, row) => Math.abs(value) > Math.abs(trace[at]) ? row : at, 0);
        near(one.peak, trace[best], 2e-3 * (1 + Math.abs(trace[best])), `${one.unit} at ${rawIndex ?? "its peak"}`);
        if (rawIndex !== null) assert.equal(one.raw_index, rawIndex);
        assert.ok(one.facts.fires.length > 0 && one.facts.fires.every((token) => typeof token === "string"));
      }
    }

    for (const [name, layer, side, , index] of places) {
      const told = await own.request("unitRead", [`L${layer}/${name}`, { k: 5 }]), basis = layers[layer][side], reads = filterOf(basis, index), adds = patternOf(basis, index);
      assert.ok(told.fitted && told.unit === `L${layer}/${name}` && told.source === "random" && told.head === Math.floor(index / d));
      assert.deepEqual(told.heads, side === "k" ? Array.from({ length: H / G }, (_, i) => told.head * (H / G) + i) : [told.head]);
      assert.deepEqual(told.poles.map(({ pole, fires }) => [pole, fires.length]), [["+", 4], ["-", 4]]);
      assert.equal(told.poles.every(({ writes }) => (writes !== null) === (side === "o")), true, "only what is handed on writes words");
      near(reads.reduce((sum, r, i) => sum + r * adds[i], 0), 1, 4e-3, "a spread of it reads as one");
      if (side === "o") {
        const W = (await cpu.unitWeightRows("head_write", [{ kind: "head", layer, index: told.head }])).data, D = W.length / d;
        const written = Float32Array.from({ length: D }, (_, i) => { let sum = 0; for (let j = 0; j < d; j += 1) sum += W[i * d + j] * adds[j]; return sum; });
        near(told.scalars.w_norm, Math.hypot(...written), 1e-3, "what it writes");
        assert.ok(told.poles[0].writes.r.tokens.length + told.poles[0].writes.s.tokens.length > 0);
        const source = await own.programSource();
        await source.prepare(parseSteeringExpression("0.5 L1/ov3"));
        written.forEach((value, i) => near(source.ovWrite(1, 3)[i], value, 1e-3, "a push goes along it"));
      }
      const source = await own.programSource(), ref = { kind: name.replace(/\d+/u, ""), layer, index, fitted: true };
      assert.equal(source.fittedUnit(ref), null);
      await source.prepare(parseSteeringExpression(`!L${layer}/${name}`));
      const unit = source.fittedUnit(ref), x = Float32Array.from({ length: d }, normal), on = unit.read.reduce((sum, r, i) => sum + r * x[i], -unit.mean), less = x.map((value, i) => value - on * unit.write[i]);
      near(on, firing(basis, unit.head, x)[index % d], 1e-3, "its reading");
      const left = firing(basis, unit.head, less), before = firing(basis, unit.head, x);
      left.forEach((value, c) => near(value, c === index % d ? 0 : before[c], 0.02 * (1 + Math.abs(on)), "silenced, and the others as they were"));
      assert.deepEqual([unit.start, unit.width], [unit.head * d, basis.heads * d]);
    }
    await assert.rejects(service({ fitted: false }).request("unitRead", ["L1/q2", {}]), /aren't on this device yet/u);
    await assert.rejects(own.request("unitRead", [`L1/k${G * d}`, {}]), /outside block 1/u);
    assert.equal((await own.request("headPattern", ["node", `L1/k${d - 1}`, {}])).head, 0);
  }

  // ---- a word whose recipe took something out of a head's output: what arrived is what its words are told by
  {
    const at = 12, fit = layers[1].o, layout = anatomyTapLayout(model.hiddenSize, spec), H = spec.nHeads, plain = await read(service(), at);
    // (What a term does to a head's output at the word.)
    const without = (change) => ({ ...cpu, async openReplay(request, signal) {
      const replay = await cpu.openReplay(request, signal), finish = replay.finish.bind(replay);
      return Object.assign(Object.create(replay), { finish: async () => { const done = await finish(); if (done.anatomyTaps) change(done.anatomyTaps.data.subarray(layout.stride + layout.z, layout.stride + layout.z + H * d)); return done; } });
    } });
    const one = plain.words.flatMap(({ looks }) => looks).find(({ layer, brought }) => layer === 1 && brought.length > 0), { head } = one, neuron = one.brought[0].unit, reads = filterOf(fit, one.brought[0].index), adds = patternOf(fit, one.brought[0].index);
    const silence = (amount) => (z) => { let on = 0; for (let i = 0; i < d; i += 1) on += reads[i] * (z[head * d + i] - fit.mu[head * d + i]); for (let i = 0; i < d; i += 1) z[head * d + i] -= amount * on * adds[i]; };
    for (const [recipe, change, left] of [[`!${neuron}`, silence(1), 0], [`0.25 !${neuron}`, silence(0.25), 0.75], [`!L1/Q${head}`, (z) => z.fill(0.3, head * d, (head + 1) * d), 0], [`!${neuron} @after`, () => undefined, 1]]) {
      const own = service({ steering: recipe, blocks: without(change) }), told = await read(own, at), anatomy = (await own.request("tokenAnatomy", ["node", at, { k: 4, units: 64, patterns: 3 }])).measurements.anatomy;
      assert.equal(told.steering, recipe);
      near(told.total, anatomy.layers.reduce((sum, { heads }) => sum + heads.reduce((own, { contribution }) => own + contribution, 0), 0), 2e-3, `what arrived under ${recipe}`);
      near(told.start + told.words.reduce((sum, { push }) => sum + push, 0), told.total, 1e-4, "the words' pushes");
      let seen = 0;
      for (const { row, looks } of plain.words) for (const look of looks) for (const part of look.brought) {
        if (look.layer !== 1 || look.head !== head) continue;
        const now = told.words.find((word) => word.row === row)?.looks.find((one) => one.layer === 1 && one.head === head), same = now?.brought.find(({ unit }) => unit === part.unit), kept = recipe.includes("/Q") || part.unit === neuron ? left : 1;
        if (kept === 0) assert.equal(same, undefined, `${part.unit} never arrived`);
        else if (same) { near(same.share * now.push, kept * part.share * look.push, 0.01 * (1 + Math.abs(part.share * look.push)), `${part.unit} under ${recipe}`); if (part.unit === neuron) seen += 1; }
      }
      if (left > 0) assert.ok(seen > 0, "it is told of");
    }
  }

  // ---- one look taken apart, against the model itself
  const ids = [...prompt, ...rows], sequence = new DenseSequence(model, ids.length), seen = [];
  sequence.forward(ids, { capture: (layer, site) => { seen[layer] = { q: site.q.slice(), k: site.k.slice(), v: site.v.slice(), z: site.z.slice() }; }, attention: (layer, probs) => { seen[layer] ??= {}; seen[`p${layer}`] = probs.slice(); } });
  const T = ids.length, position = T - 1;
  for (let layer = 0; layer < L; layer += 1) for (let head = 0; head < spec.nHeads; head += 1) {
    const { q, k, v, z } = seen[layer], fit = layers[layer], query = q.slice(position * spec.nHeads * d, (position + 1) * spec.nHeads * d), group = Math.floor(head / (spec.nHeads / spec.nKvHeads));
    const p = Array.from({ length: T }, (_, s) => seen[`p${layer}`][(head * T + position) * T + s]);
    for (const source of [T - 2, T - 4]) {
      if (p[source] === 0) continue;
      const match = matchOf(spec, fit, head, query, k, position, source);
      const max = Math.max(...match.scores.slice(match.from)), weights = [...match.scores].map((score, s) => s < match.from ? 0 : Math.exp(score - max)), all = weights.reduce((sum, w) => sum + w, 0);
      weights.forEach((w, s) => near(w / all, p[s], 2e-5, `L${layer}Q${head} at ${s}`));
      // Without a neuron: the model's own head, that channel taken out of its query or key.
      const out = (side, h, index, x, at) => { const c = index - h * d, way = basisOf(side, h).pattern(c), by = firing(side, h, x, at)[c], less = Float32Array.from(x); for (let i = 0; i < d; i += 1) less[at + i] -= by * way[i]; return less; };
      const again = (q2, k2) => { const own = matchOf(spec, fit, head, q2, k2, position, source).scores, top = Math.max(...own.slice(match.from)); let sum = 0; for (let s = match.from; s < T; s += 1) sum += Math.exp(own[s] - top); return Math.exp(own[source] - top) / sum; };
      for (const { index, without } of match.asked) near(without, again(out(fit.q, head, index, query, head * d), k), 2e-5, "without the query's neuron");
      for (const { index, without } of match.found) near(without, again(query, out(fit.k, group, index, k, (source * spec.nKvHeads + group) * d)), 2e-5, "without the key's neuron");
    }
    // What a head hands on is its output's channels, from every word it looked at.
    const b = Float32Array.from({ length: d }, normal), y = basisOf(fit.o, head).carrying(b);
    let whole = 0, parts = 0;
    for (let i = 0; i < d; i += 1) whole += b[i] * z[(position * spec.nHeads + head) * d + i];
    for (let s = 0; s < T; s += 1) { const own = firing(fit.o, head, v, (s * spec.nKvHeads + group) * d); for (let c = 0; c < d; c += 1) parts += p[s] * (own[c] * y[c] + b[c] * fit.o.mu[head * d + c]); }
    near(parts, whole, 2e-3, "a head's output");
  }
  console.log("attention neurons: ok");
} finally {
  await server.close();
}
