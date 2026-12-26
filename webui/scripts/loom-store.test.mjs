import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({
  root: fileURLToPath(new URL("..", import.meta.url)),
  appType: "custom", logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});

try {
  const filters = [];
  const navigations = [];
  let treeReads = 0;
  let fetchedSnapshot;
  const { installRuntimeClient } = await server.ssrLoadModule("/src/lib/runtime/registry.ts");
  installRuntimeClient({ mode: "browser", tree: {
    get: async () => { treeReads += 1; return fetchedSnapshot; },
    filter: expr => new Promise((resolve, reject) => filters.push({ expr, resolve, reject })),
    navigate: nodeId => new Promise(resolve => navigations.push({ nodeId, resolve })),
  } });
  const { applyTreeSnapshot, applyTreeDelta, loomTree, syncChatLogFromTree, refreshLoomTree } =
    await server.ssrLoadModule("/src/lib/stores/loom.svelte.ts");
  const { applyTreeFilter, clearTreeFilter, filterState, loomUiState } =
    await server.ssrLoadModule("/src/lib/stores/loomUi.svelte.ts");
  const { chatLog, genStatus, clearChat } = await server.ssrLoadModule("/src/lib/stores/chat.svelte.ts");
  const { enqueuePending, drainNextPendingAction, pendingActions } =
    await server.ssrLoadModule("/src/lib/stores/pending.svelte.ts");
  const node = (id, parent_id, steering = null) => ({
    id, parent_id, role: parent_id === null ? "system" : "assistant", text: id,
    role_label: null, recipe: { steering }, applied_steering: steering,
    finish_reason: "stop", aggregate_readings: {}, tokens: [], thinking_tokens: [],
  });
  const snapshot = {
    tree_format: 2, drowse_version: "test", session_id: "default", model_id: "fixture",
    name: null, root_id: "root", active_node_id: "b", rev: 1,
    nodes: [node("root", null), node("a", "root"), node("b", "a", "0.3 calm"), node("c", "root")],
    children_of: { root: ["a", "c"], a: ["b"], b: [], c: [] }, cast: {},
  };
  applyTreeSnapshot(snapshot);
  applyTreeDelta({ rev: 2, active_node_id: "c" });
  applyTreeDelta({ rev: 3, updated: [{ ...loomTree.nodes.get("b"), starred: true }] });
  applyTreeDelta({ rev: 4, removed: ["b"] });
  assert.equal(loomTree.nodes.has("b"), false);
  applyTreeSnapshot({ ...snapshot, rev: 7 });

  // Regression: stepping back to an earlier version of a question showed it alone, without what had been said after it.
  {
    const { endBelow } = await server.ssrLoadModule("/src/lib/stores/loom.svelte.ts");
    const at = (id, parent, created_at) => ({ ...node(id, parent), created_at });
    applyTreeSnapshot({ ...snapshot, rev: 7.1, active_node_id: "a2", nodes: [node("root", null), at("a", "root", 1), at("a1", "a", 2), at("a2", "a", 3), at("c", "root", 4), at("c1", "c", 5), at("c2", "c", 6)],
      children_of: { root: ["a", "c"], a: ["a1", "a2"], c: ["c1", "c2"], a1: [], a2: [], c1: [], c2: [] } });
    assert.equal(endBelow("c"), "c2", "a way that was never followed ends at what was written last");
    applyTreeDelta({ rev: 7.2, active_node_id: "c1" });
    applyTreeDelta({ rev: 7.3, active_node_id: "a1" });
    assert.equal(endBelow("c"), "c1", "and one that was, where it was left");
    applyTreeDelta({ rev: 7.4, removed: ["c1"] });
    assert.equal(endBelow("c"), "c2", "unless that is gone");
    assert.equal(endBelow("a1"), "a1");
  }

  // Regression: a reply's "perplexity N" came only from the live done frame, so a reload dropped it;
  // the node keeps the same rollup.
  applyTreeSnapshot({ ...snapshot, rev: 8, nodes: snapshot.nodes.map((n) => (n.id === "b" ? { ...n, mean_logprob: -0.18 } : n)) });
  syncChatLogFromTree();
  assert.equal(chatLog.turns.find((turn) => turn.nodeId === "b")?.meanLogprob, -0.18);

  genStatus.active = true;
  loomTree.pendingNodeId = "b";
  applyTreeDelta({ rev: 9, updated: [{ ...loomTree.nodes.get("b"), text: "", finish_reason: null }] });
  const pending = chatLog.turns.at(-1);
  pending.text = "A reply is streaming";
  pending.tokens = [{ text: pending.text, rawIndex: 0 }];
  applyTreeDelta({ rev: 10, updated: [{ ...loomTree.nodes.get("c"), starred: true }] });
  assert.equal(chatLog.turns.at(-1).text, "A reply is streaming");
  assert.equal(chatLog.turns.at(-1).tokens.length, 1);
  chatLog.turns.find = () => { throw new Error("quadratic turn search"); };
  syncChatLogFromTree();
  applyTreeDelta({ rev: 11, updated: [{ ...loomTree.nodes.get("b"), text: "Final reply", finish_reason: "stop",
    tokens: [{ text: "Final", raw_index: 0, token_id: 7 }, { text: " reply", raw_index: 1, token_id: 8 }] }] });
  assert.equal(chatLog.turns.at(-1).text, "Final reply");
  assert.deepEqual(chatLog.turns.at(-1).tokens.map(token => token.text), ["Final", " reply"]);
  // Mutations elsewhere in the tree keep a finished turn's token arrays, so
  // the transcript's per-array token views stay cached.
  const finishedTokens = chatLog.turns.at(-1).tokens;
  applyTreeDelta({ rev: 11.1, updated: [{ ...loomTree.nodes.get("c"), notes: "elsewhere" }] });
  applyTreeDelta({ rev: 11.2, updated: [{ ...loomTree.nodes.get("a"), starred: true }] });
  assert.equal(chatLog.turns.at(-1).tokens, finishedTokens, "unchanged nodes are not re-hydrated");
  applyTreeDelta({ rev: 11.3, updated: [{ ...loomTree.nodes.get("b"), starred: true }] });
  assert.notEqual(chatLog.turns.at(-1).tokens, finishedTokens, "a replaced node record re-hydrates its turn");
  assert.equal(chatLog.turns.at(-1).tokens.length, 2);
  genStatus.active = false;
  const currentSnapshot = { ...snapshot, rev: 12, nodes: [...loomTree.nodes.values()] };
  applyTreeSnapshot(currentSnapshot, { reconcile: true });
  applyTreeSnapshot({ ...currentSnapshot, rev: 14, model_id: "another-model" }, { reconcile: true });
  genStatus.startedAt = 1;
  genStatus.tokensSoFar = 24;
  genStatus.tokPerSec = 7.3;
  assert.equal(applyTreeSnapshot({ ...currentSnapshot, rev: 1 }), true,
    "a different model sharing the default session id can have a lower revision");
  assert.equal(loomTree.modelId, "fixture");
  assert.equal(loomTree.rev, 1);
  assert.equal(genStatus.startedAt, null, "another model cannot inherit the previous run's status");
  assert.equal(genStatus.tokensSoFar, 0);
  assert.equal(genStatus.tokPerSec, 0);
  assert.equal(applyTreeSnapshot({ ...currentSnapshot, rev: 0 }), false,
    "stale revisions are still rejected within the same model and session");
  assert.equal(loomTree.rev, 1);
  genStatus.active = true;
  genStatus.tokensSoFar = 17;
  loomTree.pendingNodeId = "b";
  const freshTree = { ...snapshot, root_id: "fresh", active_node_id: "fresh", rev: 0,
    nodes: [{ ...node("fresh", null), text: "" }], children_of: { fresh: [] } };
  assert.equal(applyTreeSnapshot(freshTree), true,
    "a new chat in the same model and default session starts at revision zero");
  assert.equal(loomTree.root_id, "fresh");
  assert.equal(loomTree.nodes.has("b"), false);
  assert.equal(chatLog.turns.length, 0);
  assert.equal(loomTree.pendingNodeId, null);
  assert.equal(genStatus.active, false);
  assert.equal(genStatus.tokensSoFar, 0);
  applyTreeSnapshot({ ...currentSnapshot, rev: 1 });
  fetchedSnapshot = { ...currentSnapshot, rev: 15 };
  genStatus.active = true;
  await refreshLoomTree();
  assert.equal(treeReads, 0, "a live map does not queue a read behind generation");
  genStatus.active = false;
  await refreshLoomTree();
  assert.equal(treeReads, 1, "refresh works again after generation");
  assert.equal(loomTree.rev, 15);
  genStatus.active = true;
  loomTree.loaded = false;
  await refreshLoomTree();
  assert.equal(treeReads, 2, "an initial snapshot is never suppressed");
  genStatus.active = false;
  applyTreeSnapshot({ ...snapshot, rev: 20, nodes: snapshot.nodes.map(n => ({ ...n,
    text: n.id === "a" ? "Hello,\n WORLD" : n.id === "b" ? "hello world fox" : "elsewhere",
    starred: n.id === "b",
  })) });
  await applyTreeFilter("hello, world", "text");
  assert.deepEqual([...filterState.matchingIds], ["a"]);
  assert.equal(filters.length, 0, "ordinary text never reaches the measurement parser");
  await applyTreeFilter("text:hello, starred", "advanced");
  assert.deepEqual([...filterState.matchingIds], ["b"]);
  const advanced = applyTreeFilter("text:hello, starred, agg:calm>0.5", "advanced");
  assert.equal(filters.at(-1).expr, "agg:calm>0.5");
  filters.at(-1).resolve({ matching_node_ids: ["a", "b", "c"] });
  await advanced;
  assert.deepEqual([...filterState.matchingIds], ["b"], "local and measurement filters intersect");
  const stale = applyTreeFilter("agg:calm>0.1", "advanced");
  await applyTreeFilter("elsewhere", "text");
  filters.at(-1).resolve({ matching_node_ids: ["b"] });
  await stale;
  assert.deepEqual([...filterState.matchingIds], ["root", "c"]);
  const cleared = applyTreeFilter("agg:calm>0.1", "advanced");
  clearTreeFilter();
  filters.at(-1).reject(new Error("stale failure"));
  await cleared;
  assert.equal(filterState.error, null);
  assert.equal(filterState.matchingIds, null);
  assert.equal(filterState.loading, false);
  await applyTreeFilter("text:", "advanced");
  assert.ok(filterState.error);
  await applyTreeFilter("sort:confidence", "advanced");
  assert.equal(loomUiState.siblingSort, "confidence");
  assert.equal(filterState.matchingIds, null);
  await applyTreeFilter(" ", "text");
  assert.equal(loomUiState.siblingSort, "default");
  assert.equal(filterState.error, null);
  genStatus.active = true;
  clearChat();
  let nextActionNode = null;
  enqueuePending({ label: "next message", text: null, awaitsGen: false, rebuild: null,
    apply: () => { nextActionNode = loomTree.active_node_id; } });
  assert.equal(navigations.length, 0, "clearing waits for the active generation");
  genStatus.active = false;
  const drained = drainNextPendingAction();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(navigations.length, 1);
  assert.equal(navigations[0].nodeId, "root");
  assert.equal(nextActionNode, null, "the next action must wait for clearing to finish");
  fetchedSnapshot = { ...snapshot, rev: 21, active_node_id: "root" };
  navigations[0].resolve();
  await drained;
  assert.equal(nextActionNode, "root", "a queued message starts from the cleared conversation");
  assert.equal(chatLog.turns.some(turn => turn.role !== "system"), false);
  assert.equal(loomTree.nodes.size, snapshot.nodes.length, "clearing preserves existing branches");
  assert.equal(pendingActions.queue.length, 0);

  // Regression (a9, the thread column): choosing prompt A after reply B dropped B from the column,
  // and the map or the weave was the only way back. The turns below the chosen one stay, dimmed and
  // clickable, the way you last came down (else each node's newest child).
  {
    const { rememberWay, wayDown } = await server.ssrLoadModule("/src/lib/threadPath.ts");
    const kids = new Map([["root", ["a", "c"]], ["a", ["b", "b2"]], ["b", ["d"]], ["b2", []], ["c", []], ["d", []]]);
    const way = new Map();
    assert.deepEqual(wayDown("a", kids, way), ["b2"], "nothing remembered: the newest child");
    rememberWay(way, ["root", "a", "b", "d"]);
    assert.deepEqual(wayDown("root", kids, way), ["a", "b", "d"], "the way you came, to the leaf");
    assert.deepEqual(wayDown("a", kids, way), ["b", "d"]);
    assert.deepEqual(wayDown("d", kids, way), [], "a leaf has nothing below");
    rememberWay(way, ["root", "a", "b2"]);
    assert.deepEqual(wayDown("a", kids, way), ["b2"], "a later path replaces the way");
    kids.set("a", ["b"]);
    assert.deepEqual(wayDown("a", kids, way), ["b", "d"], "a remembered child that is gone falls back");

    const { render } = await server.ssrLoadModule("svelte/server");
    const { default: Thread } = await server.ssrLoadModule("/src/panels/workbench/Thread.svelte");
    applyTreeSnapshot({ ...snapshot, rev: 30, active_node_id: "a" });
    const html = render(Thread).body;
    const row = (id) => new RegExp(`<button[^>]*class="dw-nodeRow[^"]*"[^>]*>(?:(?!</button>).)*<span class="dw-snip[^"]*">${id}</span>`, "s").exec(html)?.[0] ?? "";
    assert.match(row("a"), /aria-current="true"/, "the chosen turn");
    assert.ok(row("b"), "the reply below it stays listed");
    assert.match(row("b"), /class="dw-nodeRow[^"]*\bafter\b/, "dimmed");
    assert.doesNotMatch(row("b"), /aria-current|disabled/, "and still clickable");
    assert.doesNotMatch(row("a"), /\bafter\b/);
    assert.equal(row("c"), "", "a sibling branch stays a branch");
  }
  console.log("Loom store invalidation, streaming, and search checks passed");
} finally {
  await server.close();
}
