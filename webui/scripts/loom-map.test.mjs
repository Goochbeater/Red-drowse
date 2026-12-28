// The loom of the Simple view: how a conversation is cut into passages, where they stand, what is told of them from far
// off, and the ball that all of it goes on.
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { columnAt, lineAt, passages, place, settled, labels, lineOf, streamOf, undecided, wordAt, FULL } = await server.ssrLoadModule("/src/lib/loom/delta.ts");
  const { Ball } = await server.ssrLoadModule("/src/lib/loom/ball.ts");
  const { firstDiffWordSplit, suggestedConversationName } = await server.ssrLoadModule("/src/lib/simple/wordReplace.ts");

  const knots = new Map(), kids = new Map([["root", []]]), ids = new Map();
  const words = (text, odds = 0.5) => (text.match(/\s*\S+/g) ?? []).map((piece, raw) => { if (!ids.has(piece)) ids.set(piece, ids.size); return { id: ids.get(piece), text: piece, p: odds, raw }; });
  const add = (id, up, role, text, more = {}) => {
    knots.set(id, { id, up, role, text, words: role === "assistant" ? words(text, more.odds) : null, steered: null, starred: false, note: "", live: false, ...more });
    kids.get(up).push(id);
    kids.set(id, []);
  };
  const measure = (text) => text.length * 8;
  const lay = (way, run = "across", { whole = true, opened = new Map(), exact = false } = {}) => { const tree = passages(knots, (id) => kids.get(id) ?? [], "root", new Set(way), exact), { all, ...box } = place(tree, { run, wide: 420, measure, whole, opened }); return { tree, all, box }; };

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

  // Every word of a long passage is there. Folded, it keeps its beginning and says how much is put away; either way
  // about, one passage can be opened or folded by itself.
  const LONG_ = `Think of a crowd. ${"Every molecule holds on to four others and keeps them at a distance. ".repeat(14)}`;
  add("long", "q", "assistant", LONG_);
  {
    const said = ({ lines }) => lines.map(({ text }) => text).join(" "), of = (more) => lay(["q", "long"], "across", more).tree.byKnot.get("long");
    const full = of({}), folded = of({ whole: false });
    assert.equal(full.folds, true);
    assert.equal(said(full), LONG_.trim());
    const cut = folded.lines.find(({ at }) => at < 0);
    assert.match(cut.text, /^\d+ more words$/);
    assert.equal(folded.lines.filter(({ at }) => at >= 0).reduce((sum, { text }) => sum + text.split(" ").length, 0) + parseInt(cut.text), LONG_.trim().split(" ").length, "what is folded away is counted right");
    assert.equal(said(of({ opened: new Map([[full.key, false]]) })), said(folded));
    assert.equal(said(of({ whole: false, opened: new Map([[full.key, true]]) })), said(full));
  }

  // A long passage goes on beside itself: every line is in one column, none is higher than it may be, and no paragraph
  // begins at a column's foot. A line that has been written stays where it is, whatever comes after it.
  {
    const TALK = Array.from({ length: 9 }, (_, i) => `${i + 1}. A heading\n${"- Something is said about it at some length, and then a little more of it. ".repeat(1 + (i % 3)).trim()}`).join("\n"), ROWS = 10;
    const of = (text, run = "across", rows = ROWS) => { knots.set("talk", { id: "talk", up: "q", role: "assistant", text, words: words(text), steered: null, starred: false, note: "", live: true }); if (!kids.get("q").includes("talk")) { kids.get("q").push("talk"); kids.set("talk", []); } const tree = passages(knots, (id) => kids.get(id) ?? [], "root", new Set(["q", "talk"])); place(tree, { run, wide: 420, rows, measure, whole: true, opened: new Map() }); return tree.byKnot.get("talk"); };
    const full = of(TALK), begins = (one, i) => one.lines[i].at > 0 && one.text[one.lines[i].at - 1] === "\n";
    assert.ok(full.columns.length > 3);
    assert.deepEqual(full.columns.flatMap(({ from, to }) => Array.from({ length: to - from }, (_, i) => from + i)), full.lines.map((_, i) => i));
    for (const { from, to } of full.columns) { assert.ok(to - from <= ROWS); for (let i = from + ROWS - 2; i < to; i += 1) assert.ok(!begins(full, i), `a paragraph begins on line ${i - from} of a column`); }
    assert.equal(full.h, Math.max(...full.columns.map(({ from, to }) => to - from)) * 24);
    assert.ok(full.lines.every((line, i) => { const [x] = lineAt(full, i); return x + line.wide <= full.w && columnAt(full, x + line.wide / 2).x === x; }));
    const pieces = TALK.match(/\s*\S+/g);
    for (let n = 6; n < pieces.length; n += 5) { const some = of(pieces.slice(0, n).join("")); for (let i = 0; i < some.lines.length - 1; i += 1) { assert.equal(some.lines[i].text, full.lines[i].text); assert.deepEqual(lineAt(some, i), lineAt(full, i), `line ${i} moved after ${n} words`); } }
    assert.equal(of(TALK, "down").columns.length, 1, "down a page it is one column");
    // (Where there are empty lines between the paragraphs, none stands at the head of a column, and a column is no higher for one at its foot.)
    const airy = of(TALK.replaceAll("\n", "\n\n"));
    assert.ok(airy.columns.length >= full.columns.length, `${airy.columns.length} columns for ${full.columns.length}`); assert.ok(airy.h <= ROWS * 24, `${airy.h / 24} lines high`);
    for (const { from, to } of airy.columns) { assert.ok(airy.lines[from].text.trim(), `an empty line at the head of a column, ${from}`); assert.ok(airy.lines.slice(from + ROWS, to).every(({ text }) => !text.trim()), `${to - from} lines in a column`); }
    knots.delete("talk"); kids.set("q", kids.get("q").filter((id) => id !== "talk"));
  }

  // An answer that is being written goes along the words it shares with another, and nothing moves for it until it says
  // something else. Then its words stay where they are, and what they stand on goes down as there are more of them.
  {
    const said = "The sky is blue because the air scatters its light", other = said + " in all directions and most of all the blue", put = (id, text, live) => { knots.set(id, { id, up: "lone", role: "assistant", text, words: words(text), steered: null, starred: false, note: "", live }); if (!kids.get("lone").includes(id)) { kids.get("lone").push(id); kids.set(id, []); } };
    const lay = (ahead = [3, 12]) => { const tree = passages(knots, (id) => kids.get(id) ?? [], "lone", new Set(["new"])); const { all } = place(tree, { run: "across", wide: 200, rows: 12, ahead, measure, whole: true, opened: new Map() }); return { tree, all }; };
    kids.set("lone", []); put("old", other, false);
    const before = lay().all.map(({ key, x, y, w, h }) => ({ key, x, y, w, h })), parts = words(said);
    for (let n = 0; n <= parts.length; n += 1) {
      put("new", parts.slice(0, n).map(({ text }) => text).join(""), true);
      const { tree, all } = lay(), on = tree.byKnot.get("new");
      assert.deepEqual(all.map(({ key, x, y, w, h }) => ({ key, x, y, w, h })), before, `something moved after ${n} words that were said before`);
      assert.equal(on, tree.byKnot.get("old")); assert.equal(on.rides, n); assert.ok(on.on);
    }
    let first = null;
    for (const more of ["for", "for a", "for a reason", "for a reason that has to do with how it is made", "for a reason that has to do with how it is made and with what there is in it, all the way up to where it ends"]) {
      put("new", `${said} ${more}`, true);
      const { tree } = lay(), one = tree.byKnot.get("new"), [, , down] = settled(one);
      assert.equal(one.rides, null); assert.ok(one.live && one.up && one.from === parts.length);
      first ??= [one.x, one.y]; assert.deepEqual([one.x, one.y], first, "what is being written moved");
      assert.ok(down > one.lines.length * 24, "its stream runs through its text");
    }
    // (Something that has no words yet is not shown beside answers that have.)
    put("new", "", false); assert.deepEqual(lay().all.map(({ key }) => key), before.map(({ key }) => key));
    for (const id of ["old", "new"]) { knots.delete(id); kids.delete(id); } kids.delete("lone");
  }

  // Any conversation at all, against the answers it was made of.
  {
    let seed = 7;
    const dice = (n) => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return (seed >> 8) % n; };
    const kept = new Map(knots), keptKids = new Map([...kids].map(([id, own]) => [id, [...own]]));
    for (let round = 0; round < 60; round += 1) {
      knots.clear(); kids.clear(); kids.set("root", []);
      const said = new Map();
      const answer = (id, up) => {
        // (Few words to choose from, so that answers often begin alike, end inside one another, or are the same.)
        const list = Array.from({ length: 1 + dice(7) }, (_, raw) => { const word = dice(3), p = (1 + dice(98)) / 100; return { id: word, text: ` ${["one", "two", "**three**"][word]}`, p, raw, others: [{ id: 9, text: " nine", p: 0.01 }] }; });
        said.set(id, list);
        knots.set(id, { id, up, role: "assistant", text: list.map(({ text }) => text).join(""), words: list, steered: dice(4) ? null : `steer ${dice(2)}`, starred: false, note: "", live: false });
        kids.get(up).push(id); kids.set(id, []);
      };
      const asked = (id, up) => { knots.set(id, { id, up, role: "user", text: `Question ${id}`, words: null, steered: null, starred: false, note: "", live: false }); kids.get(up).push(id); kids.set(id, []); };
      asked("q", "root");
      for (let i = 0; i < 2 + dice(5); i += 1) answer(`a${i}`, "q");
      asked("q2", "a0");
      for (let i = 0; i < 2 + dice(3); i += 1) answer(`b${i}`, "q2");
      const { all, tree } = lay(["q", "a1"], "across", { exact: round % 2 === 1 });
      const line = (id) => { const own = []; for (let one = tree.byKnot.get(id); one && one.role === "assistant" && one.knots.includes(id); one = one.up) own.unshift(one); return own; };
      for (const [id, list] of said) {
        const own = line(id);
        assert.deepEqual(own.flatMap(({ words }) => words.map((word) => word.id)), list.map((word) => word.id), `${id} is told word for word`);
        own.reduce((at, one) => { assert.equal(one.from, at); assert.equal(one.to, at + one.words.length); return one.to; }, 0);
        // Where it parts from each other answer to the same thing is just where their words do.
        for (const other of said.keys()) {
          if (other === id || knots.get(other).up !== knots.get(id).up) continue;
          const b = said.get(other);
          let same = 0;
          while (list[same] && b[same] && list[same].id === b[same].id) same += 1;
          const shared = own.filter((one) => one.knots.includes(other));
          // (Two that say the same all the way through are two passages of the same words, each with what follows it.)
          assert.equal(shared.at(-1)?.to ?? 0, same, `${id} and ${other} part after ${same} words`);
        }
      }
      for (const one of all.filter(({ role }) => role === "assistant")) {
        const beside = one.up.kids.filter(({ role, from }) => role === "assistant" && from === one.from), told = one.knots.find((id) => id === "a1") ?? one.knots[0];
        assert.equal(one.share, beside.length > 1 || one.from > 0 ? said.get(told)[one.from].p : null, "a way is told to be as likely as the word it opens with was");
        const alike = new Set(one.knots.map((id) => knots.get(id).steered));
        if (one.steered) { assert.equal(alike.size, 1); assert.ok(alike.has(one.steered)); }
        if (alike.size > 1) assert.equal(one.steered, null, "what is steered in two ways is not told to be steered in one");
        assert.ok(one.half <= FULL * Math.max(one.share ?? 1, 1.1 / FULL) + 1e-9);
      }
    }
    knots.clear(); kids.clear();
    for (const [id, own] of kept) knots.set(id, own);
    for (const [id, own] of keptKids) kids.set(id, own);
  }

  // How near it came to another word.
  assert.equal(undecided({ p: 0.5, others: [{ p: 0.5 }] }), 1);
  assert.equal(undecided({ p: 0.8, others: [{ p: 0.2 }] }), 0.25);
  assert.equal(undecided({ p: 1, others: [] }), 0);
  assert.equal(undecided({ p: null }), 0);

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
    for (const slim of [1, 0.42]) for (const zoom of [0.4, 0.2, 0.06]) {
      const told = labels(all, { zoom, run: "across", measure, first: null, across: 1400, slim }), boxes = all.filter(({ key }) => told.has(key)).map((one) => { const { wide, tall, over, inset } = told.get(one.key), asks = one.role === "user"; return { key: one.key, asks, x: asks ? (one.x + one.w / 2) * zoom - wide / 2 : one.x * zoom + inset, y: asks ? (one.y + one.h / 2) * zoom - tall / 2 : (one.y + lineOf(one)) * zoom - over - tall, w: wide, h: tall }; });
      assert.ok(told.size > 0 && told.has(tree.first[0].key), `at ${zoom} the first question is told`);
      assert.equal(clash(boxes), null, `labels at ${zoom}`);
      // No stream runs through what is told of an answer (a question lies in its own).
      const through = boxes.filter(({ asks }) => !asks).find((box) => all.some((one) => { const line = streamOf(one, "across", [one.x - 60, one.y + lineOf(one)]); return line.some(([x, y]) => x * zoom > box.x + 1 && x * zoom < box.x + box.w - 1 && y * zoom > box.y && y * zoom < box.y + box.h); }));
      assert.equal(through?.key, undefined, `a stream runs through a label at ${zoom}`);
    }
    assert.ok(box.right > box.left && box.bottom > box.top);
  }

  // Down one column: the way that is read, and each of the others in a line or two where it parts.
  {
    const { all, tree } = lay(["q", "a3", "c3.4"], "down"), way = all.filter(({ side }) => !side);
    assert.equal(clash(all), null);
    assert.ok(all.every((one, i) => !i || one.y >= all[i - 1].y + all[i - 1].h), "one under another");
    assert.deepEqual(way, way.filter(({ on }) => on));
    // A way that wasn't taken says how much more of it there is, and is there whole when that is asked for.
    const cut = all.filter(({ side, folds }) => side && folds), words = (lines) => lines.filter(({ at }) => at >= 0).reduce((sum, { text }) => sum + text.split(" ").length, 0);
    assert.ok(cut.length > 0 && all.filter(({ side }) => side).every(({ lines, folds }) => (folds ? lines.length === 3 : lines.length <= 4)));
    for (const { key, text, lines } of cut) {
      const own = lay(["q", "a3", "c3.4"], "down", { opened: new Map([[key, true]]) }).all.find((one) => one.key === key);
      assert.equal(own.lines.map((line) => line.text).join(" "), text);
      assert.equal(words(lines) + parseInt(lines[2].text), words(own.lines));
    }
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
