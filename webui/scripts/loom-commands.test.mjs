import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const root = fileURLToPath(new URL("..", import.meta.url));
const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});

try {
  // Loom dialog helpers: fan-out strengths and go-to-turn id prefixes.
  const { parseStrengthList, resolveNodeIdPrefix, fanoutConcepts, fanoutRecipe } = await server.ssrLoadModule("/src/panels/loom/loomCommands.ts");
  // Regression: the guided-variation dialog took a free-text "steering direction" and built
  // ``steering=${alpha} ${text}``, so any expression could be typed there. It now picks a fitted
  // flat concept and a node, and each variation's recipe is the chips' own term for it.
  const concept = (name, fit_mode, fitted, labels) => ({
    namespace: "default", name, fit_mode, resolved_fit_mode: fit_mode === "auto" ? null : fit_mode, fitted_for_session: fitted,
    node_count: labels.length, node_labels: labels, node_coords: labels.map((_, i) => [i === 0 ? 1 : -1]),
  });
  const catalog = [
    concept("verbose.concise", "pca", true, ["verbose", "concise"]),
    concept("emotions", "spectral", true, ["wonder", "dread"]),
    concept("calm.anxious", "pca", false, ["calm", "anxious"]),
    concept("tone", "auto", true, ["warm", "cold"]),
  ];
  assert.deepEqual(fanoutConcepts(catalog).map((row) => row.name), ["verbose.concise"], "fitted flat concepts only");
  assert.equal(fanoutRecipe(catalog[0], "concise", -0.5), "steering=-0.5 default/verbose.concise%concise");
  assert.equal(fanoutRecipe(catalog[0], "verbose", 0.1 + 0.2), "steering=0.3 default/verbose.concise%verbose", "the strength as %g");
  assert.equal(fanoutRecipe(catalog[0], "0.3 jlens/x + verbose", 0.3), null, "only one of its nodes");
  // A variation's sampling is the call's (the composer's), which outranks the anchor it composes
  // onto (compose_call), so the partial recipe
  // carries the steering alone.
  assert.deepEqual(parseStrengthList("0, 0.3, -1"), [0, 0.3, -1]);
  assert.deepEqual(parseStrengthList("linspace(-1, 1, 5)"), [-1, -0.5, 0, 0.5, 1]);
  assert.deepEqual(parseStrengthList("0:1:0.25"), [0, 0.25, 0.5, 0.75, 1]);
  for (const bad of ["", "0, x", "linspace(0, 1, 0)", "1:0:0.5", "0:1:0"]) assert.deepEqual(parseStrengthList(bad), [], bad);
  const ids = ["01ABC", "01ABD", "02XYZ"];
  assert.deepEqual(resolveNodeIdPrefix("02", ids, "01ABC"), { id: "02XYZ", matches: ["02XYZ"] });
  assert.deepEqual(resolveNodeIdPrefix("01AB", ids, "01ABC"), { id: null, matches: ["01ABC", "01ABD"] });
  assert.equal(resolveNodeIdPrefix("01ABC", ["01ABC", "01ABCD"], null).id, "01ABC", "an exact id wins over longer prefixes");
  assert.equal(resolveNodeIdPrefix("root", ids, "01ABC").id, "01ABC");

  const { splitTokenSentences } = await server.ssrLoadModule("/src/panels/loom/loomSentences.ts");
  assert.deepEqual(
    splitTokenSentences([
      { text: "Hello" },
      { text: " world. " },
      { text: "How" },
      { text: " are" },
      { text: " you?" },
      { text: " Fine" },
    ]),
    [
      { start: 0, end: 1, text: "Hello world. " },
      { start: 2, end: 4, text: "How are you?" },
      { start: 5, end: 5, text: " Fine" },
    ],
    "sentence groups retain exact token indexes and bytes",
  );
  assert.deepEqual(
    splitTokenSentences([
      { text: "First." },
      { text: "\n\n" },
      { text: "Second." },
    ]),
    [
      { start: 0, end: 0, text: "First." },
      { start: 1, end: 2, text: "\n\nSecond." },
    ],
    "blank line tokens do not become empty sentence branches",
  );

  const { pinchMetrics, scaleFromPinch } = await server.ssrLoadModule(
    "/src/lib/pointerGesture.ts",
  );

  assert.deepEqual(
    pinchMetrics({ x: 0, y: 0 }, { x: 6, y: 8 }),
    { center: { x: 3, y: 4 }, distance: 10 },
  );
  assert.equal(scaleFromPinch(1, 100, 150, 0.5, 2), 1.5);
  assert.equal(scaleFromPinch(1, 100, 10, 0.5, 2), 0.5);
  assert.equal(scaleFromPinch(1, 100, 300, 0.5, 2), 2);
  assert.equal(scaleFromPinch(1, 0, 100, 0.5, 2), 1);

  const { loomTextMatches, loomSearchExcerpt } = await server.ssrLoadModule("/src/lib/loomSearch.ts");
  assert.equal(loomTextMatches("Hello,\n  WORLD", "hello, world"), true);
  assert.equal(loomTextMatches("hello world", "hello, world"), false);
  assert.equal(loomTextMatches("[literal].*", ".*"), true);
  assert.equal(loomTextMatches("anything", "  "), false);
  assert.equal(loomSearchExcerpt("x".repeat(200) + " HELLO world", "hello").match, "HELLO");
  assert.ok(loomSearchExcerpt("x".repeat(200) + " HELLO world", "hello").before.startsWith("…"));

  // Regression: a reply that is all thinking read "Empty" in the loom.
  const { loomNodeSnippet } = await server.ssrLoadModule("/src/lib/loomSearch.ts");
  assert.equal(loomNodeSnippet({ text: " Hi\n there ", thinking_text: null }), "Hi there");
  assert.equal(loomNodeSnippet({ text: "", thinking_text: "hmm", thinking_tokens: [1, 2, 3] }), "Thinking only · 3 tokens");
  assert.equal(loomNodeSnippet({ text: "", thinking_text: "hmm", thinking_tokens: null }), "Thinking only");
  assert.equal(loomNodeSnippet({ text: "", thinking_text: null }), "Empty turn");
  assert.equal(loomNodeSnippet({ text: "", thinking_text: "" }, "Empty"), "Empty");

  // A per-token diff repeats one side's token while the other side catches up (the server's
  // byte-offset walk), so each pane shows its tokens once, in order, keyed by their own index.
  const { diffSideTokens } = await server.ssrLoadModule("/src/panels/loom/loomDiff.ts");
  const span = (a_index, b_index, a_text, b_text, aligned = false) => ({ a_index, b_index, a_text, b_text, aligned, reading_deltas: [] });
  const drift = [
    span(0, 0, "The", "The", true),
    span(1, 1, " sun", " su", false),
    span(1, 2, " sun", "n", false),
    span(2, 3, " rose", " rose", true),
    span(3, -1, ".", ""),
    span(-1, 4, "", "!"),
  ];
  assert.deepEqual(diffSideTokens(drift, "a").map(row => row.a_text), ["The", " sun", " rose", "."]);
  assert.deepEqual(diffSideTokens(drift, "b").map(row => row.b_text), ["The", " su", "n", " rose", "!"]);
  assert.equal(new Set(diffSideTokens(drift, "a").map(row => row.a_index)).size, 4, "no repeated A keys");
  assert.deepEqual(diffSideTokens([], "b"), []);
  console.log("loom dialogs, sentences, search and diff passed");
} finally {
  await server.close();
}
