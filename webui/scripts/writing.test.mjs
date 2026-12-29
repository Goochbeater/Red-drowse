import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const server = await createServer({ root: fileURLToPath(new URL("..", import.meta.url)), configFile: false, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });
try {
  const { changed, keeping, ready, rewritten, textOf, written } = await server.ssrLoadModule("/src/lib/writing/spans.ts");
  const { BrowserLoomRuntime } = await server.ssrLoadModule("/src/hosted/runtime/browserLoom.ts");
  const { validateHostedLoomTree } = await server.ssrLoadModule("/src/lib/sessionPersistence.ts");

  const tokens = (...all) => all.map((text, i) => ({ text, thinking: false, tokenId: i + 10, rawIndex: i, logprob: -0.5 }));
  const turns = [
    { role: "user", generated: false, nodeId: "a", text: "Once upon" },
    { role: "assistant", generated: true, nodeId: "b", text: " a moon rose", tokens: tokens(" a", " moon", " rose") },
    { role: "user", generated: false, nodeId: "c", text: " and set." },
  ], text = turns.map((turn) => turn.text).join(""), spans = written(turns);
  assert.equal(textOf(spans), text);
  assert.deepEqual(spans.map(({ by, tokens: own }) => [by, own?.length ?? null]), [["you", null], ["model", 3], ["you", null]]);
  assert.equal(written(turns)[1], spans[1], "a stretch that is as it was is the same one again");
  assert.deepEqual(written([turns[0], { role: "system", text: "Drowse stopped." }, turns[1]]).map(({ turn, text: own }) => [turn, own]), [[0, "Once upon"], [2, " a moon rose"]], "what the app says is not of the text");
  assert.equal(written([{ ...turns[1], generated: false }])[0].tokens, null, "words nobody recorded can't be read");
  assert.equal(written([{ ...turns[1], text: " a sun rose" }])[0].tokens, null, "tokens that say something else are not this text's");

  // What was changed, also inside a letter of two halves.
  assert.deepEqual(changed("abc", "abXc"), { from: 2, to: 2, put: "X" });
  assert.deepEqual(changed("aa", "aaa"), { from: 2, to: 2, put: "a" });
  assert.deepEqual(changed("a🌙b", "a🌘b"), { from: 1, to: 3, put: "🌘" });

  const edit = (now) => { const out = rewritten(spans, text, now); assert.equal(textOf(out), now); return out.map(({ by, text: own, tokens: of }) => [by, own, of?.length ?? null]); };
  // At the end: only yours is added to.
  assert.deepEqual(edit(`${text} So`), [["you", "Once upon", null], ["model", " a moon rose", 3], ["you", " and set. So", null]]);
  // In the middle of what the model wrote: what stands before keeps its tokens, what stands behind is its words without them.
  assert.deepEqual(edit("Once upon a red moon rose and set."), [["you", "Once upon", null], ["model", " a", 1], ["you", " red", null], ["model", " moon rose", null], ["you", " and set.", null]]);
  // A token that was cut into goes with the edit.
  assert.deepEqual(edit("Once upon a mood rose and set."), [["you", "Once upon", null], ["model", " a", 1], ["you", " mood", null], ["model", " rose", null], ["you", " and set.", null]]);
  // Everything behind a changed beginning loses its readings.
  assert.deepEqual(edit("Twice upon a moon rose and set."), [["you", "Twice upon", null], ["model", " a moon rose", null], ["you", " and set.", null]]);
  assert.deepEqual(edit("Once upon a moon"), [["you", "Once upon", null], ["model", " a moon", 2]]);
  assert.deepEqual(edit(""), []);

  const loose = (node) => node === "c", keep = (now, own = loose) => keeping(rewritten(spans, text, now), spans, "root", own);
  assert.deepEqual(keep(text), { do: "nothing" });
  assert.deepEqual(keep(`${text} So`), { do: "edit", node: "c", text: " and set. So" }, "what is being typed stays one node");
  assert.deepEqual(keep(`${text} So`, () => false), { do: "graft", under: "b", pieces: [{ role: "user", text: " and set. So" }] });
  assert.deepEqual(keep("Once upon a moon rose"), { do: "go", to: "b" });
  assert.deepEqual(keep(""), { do: "go", to: "root" });
  assert.deepEqual(keep("Once upon a red moon rose and set."), { do: "graft", under: "a", pieces: [{ of: "b", tokens: 1 }, { role: "user", text: " red" }, { role: "assistant", text: " moon rose" }, { role: "user", text: " and set." }] });
  assert.deepEqual(keeping(rewritten([], "", "Once"), [], "root", loose), { do: "graft", under: "root", pieces: [{ role: "user", text: "Once" }] });
  assert.equal(ready("Once upon a "), "Once upon a");
  assert.equal(ready("Once.\n\n"), "Once.\n\n");

  // The same in the tree: what is kept of the model's is kept with its readings, and nothing that was there goes.
  let made = 0, at = 100;
  const generation = {
    runtimeCapabilities: () => ({ topK: true, positionSpans: true, forcedReplay: true, replayScoring: false, tokenizer: true, namedRoles: true, userSeatGeneration: true, sceneStitching: true }),
    prompts: [],
    async tokenizeText(own) { return Array.from(own, (letter) => letter.codePointAt(0)); },
    async streamGeneration(plan, onToken) {
      this.prompts.push(plan.input.prompt);
      const words = [" a", " moon", " rose"];
      for (const [rawIndex, own] of words.entries()) { const token = { text: own, thinking: false, tokenId: 500 + rawIndex, logprob: -0.1 * (rawIndex + 1), perplexity: 1, rawIndex, topAlts: null, odds: [{ id: 500 + rawIndex, text: own, logprob: -0.1 }] }; await plan.onRawToken?.(token); await onToken(token); }
      return { text: words.join(""), tokens: 3, finishReason: "length", usage: { promptTokens: 2, completionTokens: 3, totalTokens: 5 }, meanLogprob: -0.2, meanSurprise: 0.2, prefillTokensPerSecond: 1, decodeTokensPerSecond: 1 };
    },
    async stop() {},
  };
  const session = { id: "default", model_id: "fixture/base", model_type: "x", device: "webgpu", dtype: "float32", created: 0, config: { temperature: 1, top_p: 1, top_k: null, max_tokens: 64, system_prompt: null, thinking: false }, profiles: [], probes: [], history_length: 0, supports_thinking: false, thinking_is_optional: false, is_base_model: true, jlens_fitted: false, instruments: [], default_steering: null, role_substitution_supported: false, user_role_supported: false, default_assistant_role: null, default_user_role: null, scene_mode: false, thinking_input_supported: false, strips_history_thinking: false };
  const loom = new BrowserLoomRuntime({ session, generation, now: () => ++at, createId: (kind) => `${kind}-${++made}` });
  const tree = (method, ...args) => loom.request({ service: "tree", method, args }), node = (id) => loom.snapshot().tree.nodes.find((one) => one.id === id), path = () => { const out = []; for (let one = node(loom.snapshot().tree.active_node_id); one?.parent_id; one = node(one.parent_id)) out.unshift(one); return out; };
  const events = [];
  const first = await loom.request({ service: "tree", method: "graft", args: [loom.snapshot().tree.root_id, [{ role: "user", text: "Once upon" }]] }, (event) => events.push(event.data));
  assert.deepEqual(events.map(({ op, active_node_id }) => [op, active_node_id]), [["branch", first.node_ids[0]]], "whoever looks on is told once");
  await loom.generate({ type: "generate", input: null, stateless: false, append_same_role: false, parent_node_id: first.node_ids[0], raw: true }, () => {});
  const wrote = path().at(-1);
  assert.equal(wrote.text, " a moon rose");
  await tree("graft", first.node_ids[0], [{ of: wrote.id, tokens: 2 }, { role: "user", text: " sank" }]);
  assert.deepEqual(path().map(({ role, text: own }) => [role, own]), [["user", "Once upon"], ["assistant", " a moon"], ["user", " sank"]]);
  const kept = path()[1];
  assert.deepEqual(kept.tokens, wrote.tokens.slice(0, 2));
  assert.deepEqual(kept.raw_token_ids, [500, 501]);
  assert.deepEqual(kept.recipe, wrote.recipe);
  assert.ok(Math.abs(kept.mean_logprob + 0.15) < 1e-9);
  assert.equal(node(wrote.id).text, " a moon rose", "the way it was stays");
  validateHostedLoomTree(loom.snapshot().tree);
  await loom.generate({ type: "generate", input: null, stateless: false, append_same_role: false, parent_node_id: path().at(-1).id, raw: true }, () => {});
  assert.equal(generation.prompts.at(-1), "Once upon a moon sank", "the model goes on from the text as it stands");
  // Two in a row by the same hand stay two, also after what the model wrote.
  await tree("graft", first.node_ids[0], [{ of: wrote.id, tokens: 1 }, { role: "assistant", text: " rose" }]);
  assert.deepEqual(path().map(({ text: own, recipe }) => [own, recipe !== null]), [["Once upon", false], [" a", true], [" rose", false]]);
  const before = loom.snapshot().tree.rev;
  for (const pieces of [[], [{ role: "system", text: "x" }], [{ role: "user", text: "" }], [{ role: "user", text: "x" }, { of: wrote.id, tokens: 1 }], [{ of: wrote.id, tokens: 9 }], [{ of: wrote.id, tokens: 0 }], [{ of: first.node_ids[0], tokens: 1 }]]) await assert.rejects(tree("graft", first.node_ids[0], pieces), (error) => /INVALID_RUNTIME_REQUEST|LOOM_EDIT_CONFLICT/.test(error.code), JSON.stringify(pieces));
  assert.equal(loom.snapshot().tree.rev, before, "a text that can't be put there leaves the tree as it was");
} finally {
  await server.close();
}
console.log("writing: ok");
