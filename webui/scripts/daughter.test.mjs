// Daughter's page (src/hosted/daughter): its engine against the model's own code (daughter/reference.py) and its verses against
// OpenAI's own sampler (daughter/samples.json), and what the page does with characters: reads those it is given, sets them in
// columns, hangs them on the loom, arranges them on the lantern, and has a typeface for them.
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { svelte } from "@sveltejs/vite-plugin-svelte";
import { createServer } from "vite";

// (What a page has and Node doesn't, for the parts that keep a poem between visits.)
globalThis.addEventListener ??= () => {};
globalThis.document ??= { addEventListener() {}, fonts: { load: async () => [] } };
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {} });
const root = fileURLToPath(new URL("..", import.meta.url)), here = `${root}src/hosted/daughter/`;
const server = await createServer({ root, configFile: false, plugins: [svelte({ configFile: false })], optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });
const file = async (name) => { const { buffer, byteOffset, byteLength } = await readFile(`${here}data/${name}`); return buffer.slice(byteOffset, byteOffset + byteLength); };

try {
  const load = (name) => server.ssrLoadModule(`/src/hosted/daughter/${name}`);
  const { Mind } = await load("mind/mind.ts"), { BREAK, LETTERS, START, ends, isMark, numbered, spelled } = await load("mind/letters.ts"), { reply, read, traced, ways } = await load("mind/writer.ts");
  const { columns } = await load("columns.ts"), { own, isChinese } = await load("script.ts"), { woven } = await load("weave.ts"), { arrange, sized } = await load("sphere.ts"), { half } = await load("petals.ts"), { lined } = await load("lines.ts");
  const weights = await file("daughter.mind"), leaves = await file("attention.mind"), runs = JSON.parse(await readFile(new URL("./daughter/reference.json", import.meta.url), "utf8"));
  assert.equal(new Set(LETTERS).size, 384, "each character has a number of its own");
  assert.throws(() => new Mind(weights.slice(0, -4)), /whole/, "weights cut short are refused");

  // Its arithmetic, in WebAssembly and without it. (Its weights are kept to eight bits, which is worth a few thousandths.)
  for (const plain of [false, true]) {
    const mind = new Mind(weights, plain), near = (list, p, what) => { for (const [id, chance] of list) assert.ok(Math.abs(Math.log(p[id]) - Math.log(chance)) < 0.006, `${what}: ${LETTERS[id]} is ${p[id]}, and should be ${chance}`); };
    mind.leaf(leaves);
    for (const { text, p, fired, without, tied } of runs) {
      const ids = numbered(text), way = plain ? "in JavaScript" : "in WebAssembly";
      mind.tie([]);
      mind.hold(ids);
      near(p, mind.p, `${way}, after ${text}`);
      mind.firing().forEach((much, n) => assert.ok(Math.abs(much - fired[n]) < 0.05, `${way}, neuron ${n} fires at ${much}, and should at ${fired[n]}`));
      for (const [n, list] of without) for (const [id, chance] of list.slice(0, 6)) assert.ok(Math.abs(Math.log(mind.without(id, [n])[0]) - Math.log(chance)) < 0.006, `${way}, without neuron ${n}`);
      near(p, mind.p, `${way}, trying it without some neurons changes nothing`);
      for (const [ties, list] of tied) { mind.tie(ties); mind.hold(ids); near(list, mind.p, `${way}, with ${ties.map(({ n }) => n)} tied`); }
    }
  }

  // What it answers, and how that is read.
  const mind = new Mind(weights), line = [START, ...numbered("你還記得我嗎？")];
  mind.leaf(leaves);
  // The same line, seed and temperature give the same poem as on OpenAI's own page. (There, one that hits its limit of 80
  // characters breaks off anywhere; here it is left after its last whole sentence.)
  let poems = 0;
  for (const { line: text, temperature, seed, text: theirs, ended } of JSON.parse(await readFile(new URL("./daughter/samples.json", import.meta.url), "utf8"))) {
    if (!theirs.trim()) continue;
    const [{ ids, seed: used }] = reply(mind, { ids: [START, ...numbered(text)], begun: 0, wind: temperature, seed, count: 1, least: 0 }), ours = spelled(ids);
    assert.equal(used, seed);
    if (ended) assert.equal(ours, theirs.replace(/[\n ]+$/, ""), `${text}, seed ${seed}`); else assert.ok(theirs.startsWith(ours) && ends(ids.at(-1)), `${text}, seed ${seed}: ${ours} / ${theirs}`);
    poems += 1;
  }
  assert.ok(poems > 30);
  const asked = { ids: line, begun: 0, wind: 0.85, seed: 5, count: 3, time: 1e4 }, verses = reply(mind, asked);
  assert.deepEqual(verses.map(({ ids }) => spelled(ids)), reply(mind, asked).map(({ ids }) => spelled(ids)), "a seed gives the same verses again");
  assert.equal(new Set(verses.map(({ ids }) => ids.join())).size, 3, "the verses it offers are different ones");
  for (const { ids, strokes } of verses) {
    assert.ok(ids.filter((id) => !isMark(id)).length >= 2 && ids.length <= 80 && !ids.includes(START), `a verse is a verse: ${spelled(ids)}`);
    const again = traced(mind, line, ids).strokes;
    if (strokes) assert.deepEqual(again, strokes, "a verse gone over again is seen as it was written");
    const at = line.length + 1, reading = read(mind, [...line, ...ids], at);
    assert.equal(reading.id, ids[1]);
    assert.ok(Math.abs(reading.p - again[1].p) < 1e-6, "a character is as likely when it is read as when it was written");
    assert.ok(reading.neurons.every(({ without }) => without < reading.p), "a neuron is named for a character that is less likely without it");
  }
  // A neuron that is tied open is awake more of the time, by itself, and one tied shut hardly ever.
  const { default: [blossoms, attended] } = await load("data/neurons.json"), some = [200, 5, 98].map((n) => [n, blossoms[n].at(-2), blossoms[n].at(-1)]).concat([attended[40], attended[300]].map((row) => [row[0], row.at(-2), row.at(-1)]));
  const awake = (want) => {
    let sum = 0, count = 0;
    for (const [n, most, bears] of some) for (let seed = 1; seed <= 4; seed += 1) {
      const [{ ids }] = reply(mind, { ...asked, seed, count: 1, ribbons: want ? [{ n, want, most, bears: bears * most }] : [] });
      mind.tie([]);
      for (let i = 1; i <= ids.length; i += 1) { mind.hold([...line, ...ids.slice(0, i)]); sum += Math.max(0, mind.alone(n)) / most; count += 1; }
    }
    return sum / count;
  };
  const [shut, still, open] = [awake(-1), awake(0), awake(1)];
  assert.ok(open > 0.06 && open > still * 2 && shut < still / 2, `tied shut, let be and tied open, a neuron is this far awake: ${[shut, still, open].map((share) => share.toFixed(3))}`);

  // Chosen from many drafts, a verse takes up what the line was about more often than one that is taken as it comes.
  const takesUp = (among) => {
    let sum = 0;
    for (const [text, word] of [["你會做夢嗎？", "夢"], ["月亮出來了。", "月"], ["外面下雨了。", "雨"], ["我想家。", "家"], ["春天來了。", "春"]]) for (const seed of [100, 300, 500]) {
      const [{ ids }] = reply(mind, { ids: [START, ...numbered(text)], begun: 0, wind: 0.85, seed, count: 1, among, time: 1e4 });
      sum += Number(spelled(ids).includes(word));
    }
    return sum;
  }, [first, picked] = [takesUp(0), takesUp(60)];
  assert.ok(picked >= first * 2, `of 15 verses ${first} take up the line's word as they come, and ${picked} when they are chosen`);

  // What else might stand somewhere: the likeliest first, and what does stand there among them.
  const might = ways(mind, { ids: line, wind: 0.85, seed: 3 }, 8, verses[0].ids[0]);
  assert.ok(might.length >= 8 && might.some(({ ids }) => ids[0] === verses[0].ids[0]) && new Set(might.map(({ ids }) => ids[0])).size === might.length);
  might.slice(0, 7).forEach(({ share }, i) => assert.ok(share >= might[i + 1].share || i === 7 && share > 0));

  // Characters as people type them.
  assert.deepEqual(own("你还记得我吗?"), { line: "你還記得我嗎？", missing: [] }, "simplified characters are put into its own");
  assert.deepEqual(own("你喜歡電話嗎？"), { line: "你喜歡話嗎？", missing: ["電"] }, "a character it never learned is named");
  assert.deepEqual(own(" ~。，花\n開。。"), { line: "花開。", missing: [] });
  assert.ok(isChinese("hello 你") && !isChinese("hello"));

  // What people often write is known by heart, however it is written, and so is what the page offers to say. All of it is in characters she has.
  const { default: heard } = await load("data/heard.json"), { listen } = await load("mind/listen.ts"), { every, replies } = await load("replies.ts"), hear = (line) => listen(line, { small: null, into: null, back: null }, new Map());
  for (const [lines, to] of Object.entries(heard)) { const text = [to].flat()[0]; assert.deepEqual(own(text), { line: text, missing: [] }); for (const line of lines.split("|")) assert.equal(hear(line).text, text, line); }
  for (const text of every) assert.deepEqual(own(text), { line: text, missing: [] });
  assert.equal(hear("Hello!").text, hear("hello").text);
  assert.equal(hear("Good night, Daughter.").text, "願你好夢，女兒。");
  // There are three things to say back to any verse, and none that was said before.
  const talked = [];
  for (const { ids } of [...verses, ...verses, ...verses]) {
    talked.push({ you: talked.length ? replies(talked)[0][0] : "你還記得我嗎？", its: spelled(ids) });
    const offered = replies(talked).map(([chinese]) => chinese);
    assert.equal(new Set(offered).size, 3);
    assert.deepEqual(offered.filter((one) => talked.some(({ you }) => you === one)), [], "what was said is offered again");
  }

  // The brush knows the strokes of every character.
  const { default: strokes } = await load("data/strokes.json");
  assert.deepEqual(LETTERS.filter((letter, id) => !isMark(id) && !/^(?:[!-~]{2}){2,}(?: (?:[!-~]{2}){2,})*$/.test(strokes[letter] ?? "")), []);

  // Every character has a place, no two the same one, and no mark stands at the head of a column.
  for (const { ids } of verses) for (const rows of [6, 8, 9]) for (const most_ of [3, 5, 11]) {
    const { cells, count } = columns(ids, rows, most_);
    assert.equal(new Set(cells.map(({ col, row }) => `${col} ${row}`)).size, cells.length);
    assert.ok(cells.every(({ col, row }) => col < count && row < rows));
    assert.ok(cells.every(({ i, row }) => row || !isMark(ids[i])), "no mark heads a column");
    assert.deepEqual(cells.map(({ i }) => i).sort((a, b) => a - b), ids.map((_, i) => i).filter((i) => ids[i] !== BREAK && cells.some((cell) => cell.i === i)));
  }

  // A verse in lines: every character is in one, in order. What was written on to it begins a line of its own, and one that only ends
  // what the visitor had left open says so.
  for (const { ids } of verses) assert.deepEqual(lined(ids).flat().flatMap(({ at }) => at), ids.map((_, i) => i).filter((i) => ids[i] !== BREAK));
  const two = numbered("我來了。你在嗎？花開了。我唱。"), cutAt = numbered("我來了。你在嗎？").length;
  assert.ok(lined(two, [cutAt]).some(([{ from }]) => from === cutAt));
  assert.equal(spelled(lined(numbered("嗎？我記得。"), [], numbered("你還記得我"))[0][0].lead), "你還記得我");
  assert.equal(lined(numbered("我記得。"), [], numbered("你還記得我"))[0][0].lead, undefined);
  assert.equal(lined(numbered("嗎？我記得。"), [], numbered("你還記得我。"))[0][0].lead, undefined);

  // On the loom every character hangs somewhere, and no two passages share a place, whichever way it runs.
  const all = verses.flatMap(({ ids }) => ids), knots = new Map([[1, null, "you", 5], [2, 1, "it", 9], [3, 1, "it", 6], [4, 1, "it", 8], [5, 2, "you", 4], [6, 5, "it", 12], [7, 2, "it", 7], ...Array.from({ length: 24 }, (_, n) => [8 + n, 5, "it", 3 + (n % 9)])].map(([id, up, who, long]) => [id, { id, up, who, ids: all.slice(id % 3, (id % 3) + long) }]));
  for (const run of ["down", "across"]) for (const ranks of [1, 3]) {
    const pieces = woven({ knots, path: [1, 2, 5, 6].map((id) => knots.get(id)), run, wide: 300, tall: 8, ranks, say: run === "across" ? (ids) => "word ".repeat(Math.ceil(ids.length / 2)).trim() : undefined });
    assert.equal(pieces.flatMap(({ beads }) => beads).length, [...knots.values()].flatMap(({ ids }) => ids).filter((id) => id !== BREAK && LETTERS[id] !== " ").length, "every character hangs on it");
    pieces.forEach((one, i) => pieces.slice(i + 1).forEach((other) => { const [l, t, r, b] = one.box, [m, u, s, c] = other.box, x = Math.min(r, s) - Math.max(l, m), y = Math.min(b, c) - Math.max(t, u); assert.ok(x < 2 || y < 2, `${run}, in ${ranks}: ${one.key} and ${other.key} are ${x.toFixed(1)} by ${y.toFixed(1)} over one another`); }));
  }

  // A passage that breaks off in the middle of a sentence says so, and what it breaks off with is asked for by itself.
  const shared = new Map([[1, "你會做夢嗎？", null], [2, "春風。你的", 1], [3, "歌。", 2], [4, "夢。", 2]].map(([id, text, up], n) => { const ids = numbered(text); return [id, { id, up, who: n ? "it" : "you", ids, by: ids.map(() => 0), p: ids.map(() => 1) }]; })), said = [];
  const stem = woven({ knots: shared, path: [1, 2, 3].map((id) => shared.get(id)), run: "across", wide: 300, tall: 8, say: (ids) => spelled(ids), part: (ids) => { said.push(spelled(ids)); return "your"; } }).find(({ knot }) => knot === 2);
  assert.equal(stem.lines.join(" "), "春風。. your…");
  assert.deepEqual([...new Set(said)], ["你的"]);

  // On a petal a short sentence is not broken, nor is a word left to itself.
  const { pour } = await load("pour.ts"), sentences = "Spring breeze, misty water. Like a dream.".split(" "), rests = new Set(sentences.flatMap((one, n) => (one.endsWith(".") ? [n] : [])));
  for (const turn of [0, 0.7, 1.4, 2.6]) {
    const { rows } = pour(sentences.map((one) => one.length * 7.6), 4, 22, turn, false, 300, 0, rests);
    assert.deepEqual(rows.map(({ from, to }) => to - from).reduce((all, many) => all + many, 0), sentences.length);
    assert.ok(rows.some(({ to }) => to === 4) && rows.every(({ from, to }) => to - from > 1), `turned ${turn}: ${rows.map(({ from, to }) => sentences.slice(from, to).join(" ")).join(" / ")}`);
  }

  // One that is larger than its words need, for the sake of those beside it, is used as it is.
  for (const turn of [0, 1.4, -1.9]) { const { long, rows } = pour([22, 24], 5, 22, turn, false, 300, 0, new Set([1]), 130); assert.ok(rows.length === 1 && long >= 130, `turned ${turn}: ${rows.length} lines on ${long.toFixed(0)}`); }

  // What is written on a petal steps aside from another that comes over it, as far as its own has room, and no farther than that.
  const { hidden, isClear, kept, stepAside, within } = await load("clear.ts"), oval = (x, y, wide, high) => { const edge = Float64Array.from(Array.from({ length: 40 }, (_, n) => { const a = (Math.floor(n / 2) / 20) * 2 * Math.PI; return n % 2 ? y + (Math.sin(a) * high) / 2 : x + (Math.cos(a) * wide) / 2; })); return { edge, box: { l: x - wide / 2, r: x + wide / 2, t: y - high / 2, b: y + high / 2 } }; };
  const leaf = oval(0, 0, 260, 180), written = [-24, 0, 24].flatMap((y) => [-40, -20, 0, 20, 40].map((x) => [x, y])), held_ = ([x, y, small]) => written.map(([px, py]) => [px * small + x, py * small + y]);
  assert.ok(isClear([oval(150, 0, 120, 120)], written) && !isClear([oval(100, 0, 140, 120)], written));
  for (const [x, y, wide, high] of [[80, 0, 100, 110], [-90, 30, 120, 100], [0, 55, 150, 80], [60, -50, 90, 90]]) {
    const over = [oval(x, y, wide, high)], to = stepAside(leaf, over, 0, 0, written, 80);
    assert.ok(hidden(over, written, 0, 0) && to, `from ${x}, ${y}: ${to}`);
    assert.ok(!hidden(over, held_(to), 0, 0) && held_(to).every(([px, py]) => within(leaf.edge, leaf.box, px, py)), `from ${x}, ${y} to ${to}`);
  }
  assert.equal(stepAside(leaf, [oval(0, 0, 200, 150)], 0, 0, written, 80), null);
  assert.deepEqual(kept(leaf, 0, 0, written), [0, 0, 1]);

  // On the lantern no two petals have one place, those that are there already stay about where they were, and all are somewhere.
  for (const shape of [0.8, 1.6, 2.8]) for (const many of [1, 6, 14, 40]) {
    const wants = Array.from({ length: many }, (_, n) => ({ key: `p${n}`, up: n < 6 ? -1 : n % 6, long: 210 + ((n * 37) % 160), wide: 130 + ((n * 23) % 60), order: n < 6 ? n : Math.floor(n / 6) - 1, on: n === 0 })), size = sized(wants, 90), places = arrange(wants, 90, size, shape, new Map());
    assert.ok([...places.values()].every(({ far, way, lean }) => [far, way, lean].every(Number.isFinite)));
    assert.equal(new Set([...places.values()].map(({ far, way }) => `${far.toFixed(1)} ${way.toFixed(2)}`)).size, many);
    const more = arrange([...wants, { key: "new", up: 0, long: 220, wide: 140, order: 9, on: false }], 90, size, shape, places);
    for (const [key, { far }] of places) assert.ok(Math.abs(more.get(key).far - far) < 90, `${key} went ${Math.abs(more.get(key).far - far).toFixed(0)} for one more`);
  }
  for (const shape of [0, 1, 2]) for (const side of [-1, 1]) for (let u = 0.1; u < 0.95; u += 0.05) assert.ok(half(u, shape, side) > 0 && half(u, shape, side) < 0.62, "a petal is somewhere at every length of it");

  // The water her page lies under, on a phone, a laptop and a large screen: a stone sends waves out that aren't round, and it comes to rest at
  // the level it had.
  const { Pond, SHORE } = await load("pond.ts");
  for (const [wide, high, cell] of [[390, 844, 5.5], [1440, 900, 7.7], [2560, 1440, 10]]) {
    const pond = new Pond(wide, high, cell), { cols, height } = pond, from = [wide / 2, high / 2], far = pond.far(...from), most = () => height.reduce((so, one) => Math.max(so, Math.abs(one)), 0);
    assert.ok(far.every((one) => one >= 0 && one < Math.hypot(wide, high) * 1.6), "every square is somewhere");
    pond.fall(...from, cell * 3, cell * 600);
    for (let n = 0; n < 24; n += 1) pond.step(1 / 60);
    const top = most(), level = height.reduce((sum, one) => sum + one, 0) / height.length;
    assert.ok(top > 1 && top < cell * 9, `waves are ${top.toFixed(1)} px high`);
    assert.ok(Math.abs(level) < top * 0.03, `its level is off by ${level.toFixed(3)} px`);
    const near = Array.from(far.keys()).filter((i) => Math.abs(far[i] - 180) < cell * 0.6).map((i) => Math.hypot((i % cols) - SHORE + 0.5 - from[0] / cell, Math.floor(i / cols) - SHORE + 0.5 - from[1] / cell)), uneven = Math.max(...near) / Math.min(...near);
    assert.ok(uneven > 1.1 && uneven < 2, `its front is ${uneven.toFixed(2)} times as far out in one place as in another`);
    for (let n = 0; n < 480; n += 1) pond.step(1 / 60);
    assert.ok(most() < 0.12, `${most().toFixed(2)} px are left after eight seconds`);
  }

  // The typeface has whatever the page shows. (`daughter/song.py` cuts it.)
  const shown = new Set();
  for (const name of await readdir(here, { recursive: true })) if (/\.(json|svelte|ts)$/.test(name) && !name.endsWith("script.ts")) for (const letter of (await readFile(here + name, "utf8")).match(/[\u3001-\u303f\u3400-\u9fff\uff01-\uffe6]/g) ?? []) shown.add(letter);
  const cut = new Set(await readFile(`${here}data/song-characters.txt`, "utf8"));
  assert.deepEqual([...shown].filter((letter) => !cut.has(letter)), [], "the page's typeface lacks a character: cut it again with daughter/song.py");
  assert.ok(ends(numbered("？")[0]));
  console.log(`Daughter's engine, ${poems} poems of OpenAI's own page, its characters, columns, loom, lantern and water check out`);
} finally {
  await server.close();
}
