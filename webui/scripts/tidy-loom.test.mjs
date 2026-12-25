import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});

try {
  const { buildTidyLoom } = await server.ssrLoadModule("/src/lib/loom/tidyWeave.ts");
  const { arrangeGlobe, GlobeSpin, sized, stands } = await server.ssrLoadModule("/src/lib/loom/globe.ts");
  const { firstDiffWordSplit, suggestedConversationName } = await server.ssrLoadModule("/src/lib/simple/wordReplace.ts");

  // 1. Build a 220-node branching tree and verify zero card overlaps and fast layout.
  const nodes = new Map();
  const childrenOf = new Map();
  const add = (id, parentId, role, text, opts = {}) => {
    nodes.set(id, {
      id,
      parent_id: parentId,
      role,
      text,
      starred: Boolean(opts.starred),
      applied_steering: opts.steering ?? null,
      recipe: role === "assistant" ? { steering: opts.steering ?? "" } : null,
      mean_logprob: opts.mean_logprob ?? -0.8,
    });
    if (!childrenOf.has(id)) childrenOf.set(id, []);
    if (parentId !== null) {
      const list = childrenOf.get(parentId) ?? [];
      list.push(id);
      childrenOf.set(parentId, list);
    }
  };

  add("root", null, "system", "");
  add("u0", "root", "user", "Why does ice float on water?");
  for (let b = 0; b < 12; b += 1) {
    const aid = `a0_${b}`;
    const longText = b === 0
      ? "Ice floats because water expands when it freezes into an open crystalline lattice held by hydrogen bonds. ".repeat(6)
      : `Ice floats because branch ${b} explains crystalline hydrogen bonds in a fresh way.`;
    add(aid, "u0", "assistant", longText, { starred: b === 2, steering: b % 3 === 0 ? "concise" : null });
    for (let c = 0; c < 17; c += 1) {
      add(`c_${b}_${c}`, aid, "assistant", `Continuation ${b}.${c} exploring density and buoyancy.`);
    }
  }
  assert.equal(nodes.size, 1 + 1 + 12 + 12 * 17); // 218 nodes

  const t0 = performance.now();
  const across = buildTidyLoom({
    nodes,
    childrenOf,
    rootId: "root",
    activePath: ["root", "u0", "a0_0", "c_0_0"],
    run: "across",
  });
  const dt = performance.now() - t0;
  assert.equal(across.nodes.length, 217, "synthetic empty root is skipped");
  assert.ok(dt < 250, `217-node tidy layout ran quickly (${dt.toFixed(1)}ms)`);

  // Verify zero pairwise overlap across all 217 positioned cards.
  for (let i = 0; i < across.nodes.length; i += 1) {
    const a = across.nodes[i];
    for (let j = i + 1; j < across.nodes.length; j += 1) {
      const b = across.nodes[j];
      const overlapX = a.x < b.x + b.w - 0.5 && a.x + a.w > b.x + 0.5;
      const overlapY = a.y < b.y + b.h - 0.5 && a.y + a.h > b.y + 0.5;
      assert.ok(!(overlapX && overlapY), `cards ${a.id} and ${b.id} must not overlap`);
    }
  }

  // Verify long passage folding & first-diff annotations & subtree collapse.
  const longNode = across.byId.get("a0_0");
  assert.equal(longNode.isLong, true);
  assert.ok(longNode.previewTail !== null, "long passage folds with opening and closing lines");
  const sib1 = across.byId.get("a0_1");
  assert.ok(sib1.firstDiff && sib1.firstDiff.includes("branch"), "sibling marks first differing word");

  const collapsed = buildTidyLoom({
    nodes,
    childrenOf,
    rootId: "root",
    activePath: ["root", "u0", "a0_0"],
    run: "down",
    collapsedIds: new Set(["a0_0", "a0_1"]),
  });
  assert.equal(collapsed.nodes.length, 217 - 34);
  assert.equal(collapsed.byId.get("a0_0").hiddenCount, 17);

  // 2. Globe geometry & upright Spin camera physics.
  const globeItems = across.nodes.slice(0, 30).map((n, idx) => ({
    key: n.id,
    up: idx === 0 ? -1 : 0,
    long: 130,
    wide: 120,
    order: idx,
    on: n.onPath,
  }));
  const radius = sized(globeItems, 44);
  assert.ok(radius >= 240);
  const places = arrangeGlobe(globeItems, 44, radius, 1.5, new Map());
  assert.equal(places.size, globeItems.length);
  const firstPos = stands(places.get(globeItems[0].key), radius).at;
  assert.ok(Math.abs(Math.hypot(...firstPos) - 1) < 1e-4, "globe point sits on unit sphere");

  const spin = new GlobeSpin();
  spin.face(firstPos, true);
  const proj = spin.project(firstPos);
  assert.ok(proj[2] > 0.9, `facing point moves to front (z=${proj[2].toFixed(3)})`);
  spin.drag(0.2, 0.1, 0.016);
  assert.equal(spin.step(0.016, false), true, "dragged globe coasts with inertia");
  assert.equal(spin.step(0.016, true), false, "reduced motion halts coast immediately");

  // 3. Diff & title helpers.
  const diff = firstDiffWordSplit("The ocean is calm today.", "The ocean is wild today.");
  assert.equal(diff.same, false);
  assert.equal(diff.prefix, "The ocean is ");
  assert.equal(diff.restA, "calm today.");
  assert.equal(diff.restB, "wild today.");
  assert.equal(
    suggestedConversationName({ root_id: "root", nodes: [...nodes.values()] }),
    "Why does ice float on water?",
  );

  console.log("tidy loom (217 nodes, zero overlaps, collapse, folding) and 3D globe passed");
} finally {
  await server.close();
}
