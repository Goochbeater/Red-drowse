// The loom of the Simple view: how a conversation is cut into passages, where they stand, what is told of them from far
// off, and the ball that all of it goes on.
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { passages, place, labels, lineOf, streamOf, wordAt, FULL } = await server.ssrLoadModule("/src/lib/loom/delta.ts");
  const { Ball } = await server.ssrLoadModule("/src/lib/loom/ball.ts");
  const { firstDiffWordSplit, suggestedConversationName } = await server.ssrLoadModule("/src/lib/simple/wordReplace.ts");

  const knots = new Map(), kids = new Map([["root", []]]), ids = new Map();
  const words = (text, odds = 0.5) => text.match(/\s*\S+/g).map((piece, raw) => { if (!ids.has(piece)) ids.set(piece, ids.size); return { id: ids.get(piece), text: piece, p: odds, raw }; });
  const add = (id, up, role, text, more = {}) => {
    knots.set(id, { id, up, role, text, words: role === "assistant" ? words(text, more.odds) : null, steered: null, starred: false, note: "", live: false, ...more });
    kids.get(up).push(id);
    kids.set(id, []);
  };
  const measure = (text) => text.length * 8;
  const lay = (way, run = "across", open = new Set()) => { const tree = passages(knots, (id) => kids.get(id) ?? [], "root", new Set(way)), { all, ...box } = place(tree, { run, wide: 420, measure, open }); return { tree, all, box }; };

  add("q", "root", "user", "Why does ice float?");
  add("a", "q", "assistant", "Ice floats because it is less dense than water.", { odds: 0.25 });
  add("b", "q", "assistant", "Ice floats because its lattice has room in it.", { odds: 0.1 });

  // Answers that begin alike are one passage up to the word they part at.
  {
    const { tree, all } = lay(["q", "a"]), [ask] = tree.first, [shared] = ask.kids;
    assert.equal(all.length, 4);
    assert.equal(shared.text, "Ice floats because");
    assert.deepEqual(shared.knots, ["a", "b"]);
    assert.equal(shared.on, true);
    assert.deepEqual(shared.kids.map(({ text, on, share }) => [text, on, share]), [["it is less dense than water.", true, 0.25], ["its lattice has room in it.", false, 0.1]]);
    assert.equal(tree.byKnot.get("b"), shared.kids[1]);
    assert.equal(shared.kids[0].from, 3, "a passage knows which of its answer's words it begins at");
    assert.equal(wordAt(shared.kids[0], 7), 2);
    // A way is as wide as it was likely, the whole of its length.
    assert.ok(Math.abs(shared.kids[0].half - FULL * 0.25) < 1e-9);
    // One way on, and one line of the page: its stream goes straight on from the question's.
    assert.equal(ask.y + lineOf(ask), shared.y + lineOf(shared));
    const line = streamOf(shared, "across", [0, 0]);
    assert.ok(line.every(([, y]) => Math.abs(y - (shared.y + lineOf(shared))) < 1e-6));
  }

  // An answer that is still being written has the caret; what it shares with others doesn't.
  {
    knots.get("b").live = true;
    const { tree } = lay(["q", "b"]);
    assert.deepEqual([tree.first[0].kids[0].live, tree.byKnot.get("b").live], [false, true]);
    knots.get("b").live = false;
  }

  // A long passage keeps its beginning and says how much is folded away; opened it is all there.
  add("long", "q", "assistant", `Think of a crowd. ${"Every molecule holds on to four others and keeps them at a distance. ".repeat(14)}`);
  {
    const folded = lay(["q", "long"]).tree.byKnot.get("long"), whole = lay(["q", "long"], "across", new Set([folded.key])).tree.byKnot.get("long");
    assert.equal(folded.folds, true);
    assert.match(folded.lines.find(({ at }) => at < 0).text, /^\d+ more words$/);
    assert.ok(whole.lines.length > folded.lines.length && whole.lines.every(({ at }) => at >= 0));
  }

  // Many branches: nothing lies on anything else, quickly.
  for (let i = 0; i < 12; i += 1) {
    add(`a${i}`, "q", "assistant", `Branch ${i} says ${"that water makes room when it freezes ".repeat(1 + (i % 5))}`, { odds: 0.08 });
    for (let k = 0; k < 17; k += 1) add(`c${i}.${k}`, `a${i}`, k % 3 ? "assistant" : "user", `${k} And so ${i} it goes on ${"for a while ".repeat(k % 7)}`, { odds: 0.05 });
  }
  const clash = (list) => { for (let i = 0; i < list.length; i += 1) for (let j = i + 1; j < list.length; j += 1) { const [a, b] = [list[i], list[j]]; if (a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y) return `${a.key} and ${b.key}`; } return null; };
  {
    const from = performance.now(), { all, box, tree } = lay(["q", "a3", "c3.4"]), took = performance.now() - from;
    assert.ok(all.length > 210, `${all.length} passages`);
    assert.ok(took < 250, `laid in ${took.toFixed(0)} ms`);
    assert.equal(clash(all), null);
    // Another way read moves nothing.
    const before = new Map(all.map(({ key, x, y }) => [key, [x, y]]));
    assert.ok(lay(["q", "a9"]).all.every(({ key, x, y }) => { const at = before.get(key); return at[0] === x && at[1] === y; }));
    // From far off as much is told as there is room for, and never one thing over another.
    for (const zoom of [0.4, 0.2, 0.06]) {
      const told = labels(all, { zoom, run: "across", measure, first: null, across: 1400 }), boxes = all.filter(({ key }) => told.has(key)).map((one) => { const { wide, lines } = told.get(one.key), asks = one.role === "user", tall = asks ? 24 : Math.min(lines, Math.ceil(measure(one.text) * 0.837 / wide)) * 17; return { key: one.key, x: asks ? (one.x + one.w / 2) * zoom - wide / 2 : one.x * zoom, y: asks ? (one.y + one.h / 2) * zoom - 12 : (one.y + lineOf(one)) * zoom - 7 - tall, w: wide, h: tall }; });
      assert.ok(told.size > 0 && told.has(tree.first[0].key), `at ${zoom} the first question is told`);
      assert.equal(clash(boxes), null, `labels at ${zoom}`);
    }
    assert.ok(box.right > box.left && box.bottom > box.top);
  }

  // Down one column: the way that is read, and each of the others in a line or two where it parts.
  {
    const { all, tree } = lay(["q", "a3", "c3.4"], "down"), way = all.filter(({ side }) => !side);
    assert.equal(clash(all), null);
    assert.ok(all.every((one, i) => !i || one.y >= all[i - 1].y + all[i - 1].h), "one under another");
    assert.deepEqual(way, way.filter(({ on }) => on));
    assert.ok(all.filter(({ side }) => side).every(({ lines }) => lines.length <= 2));
    const count = (one) => one.kids.reduce((sum, kid) => sum + 1 + count(kid), 0);
    assert.equal(all.length + all.filter(({ side }) => side).reduce((sum, { after }) => sum + after, 0), tree.first.reduce((sum, one) => sum + 1 + count(one), 0), "nothing goes uncounted");
  }

  // The ball: what is chosen comes to the front with its stream from left to right, and a push runs out.
  {
    const { tree, all } = lay(["q", "a3", "c3.4"]), ball = new Ball(), one = tree.byKnot.get("c3.4");
    ball.arrange(tree.first);
    ball.go(one.key, 0);
    const at = ball.seen(one.key), run = ball.course(one.key, { x: 0, y: 0, zoom: 1, fx: 0, fy: 0 });
    assert.ok(at.z > 0.999 && Math.hypot(at.x, at.y) < 1e-6 * ball.r);
    assert.ok(run[run.length - 4] > run[4 * 20], "it runs to the right");
    assert.equal(ball.nearest(0, 0), one.key);
    for (const { key } of all) { const course = ball.course(key, { x: 0, y: 0, zoom: 1, fx: 0, fy: 0 }); assert.ok(course.every(Number.isFinite)); for (let i = 0; i < course.length; i += 4) assert.ok(Math.hypot(course[i], course[i + 1]) < ball.r * 1.07); }
    ball.go(all[0].key);
    for (let i = 0; i < 120; i += 1) ball.step(1 / 60, false);
    assert.ok(ball.seen(all[0].key).z > 0.999);
    ball.fling(900, 0);
    assert.equal(ball.step(1 / 60, false), true);
    for (let i = 0; i < 600; i += 1) ball.step(1 / 60, false);
    assert.equal(ball.step(1 / 60, false), false);
  }

  const diff = firstDiffWordSplit("The ocean is calm today.", "The ocean is wild today.");
  assert.deepEqual([diff.same, diff.prefix, diff.restA, diff.restB], [false, "The ocean is ", "calm today.", "wild today."]);
  assert.equal(suggestedConversationName({ root_id: "root", nodes: [{ id: "root", parent_id: null, role: "system", text: "" }, { id: "q", parent_id: "root", role: "user", text: "Why does ice float on water?" }] }), "Why does ice float on water?");

  console.log("loom map, column, labels and ball passed");
} finally {
  await server.close();
}
