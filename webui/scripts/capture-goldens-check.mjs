#!/usr/bin/env node
// Fit capture and choice scoring against tests/fixtures/prompt_goldens.json (format 2): each
// capture row's ids and pooling index as the app prepares it (`prepareCaptureRow`), and each
// scoring context's sequences and cuts (`choiceSequences`). Tokenizers come from the HF cache at
// the fixture's pinned revisions; a family whose files are not cached is reported and skipped. A row
// the app does not render (a system turn in the history, a family drowse-core has no grammar for)
// has its pooling index checked alone.
//
// Usage: capture-goldens-check.mjs [GOLDENS.json] [HF_HUB_DIR]
//   GOLDENS.json defaults to that fixture, HF_HUB_DIR to ~/.cache/huggingface/hub.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { resolve } from "node:path";
import { createServer } from "vite";

const root = resolve(import.meta.dirname, "..");
const goldensPath = resolve(process.argv[2] ?? resolve(root, "../tests/fixtures/prompt_goldens.json"));
const hub = resolve(process.argv[3] ?? resolve(homedir(), ".cache/huggingface/hub"));

const server = await createServer({
  root,
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});
try {
  const { Tokenizer } = await server.ssrLoadModule("@stdlogits/melatonin");
  const { tokenizerSettings } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/melatoninRuntime.ts");
  const { captureTokenizer, lastContentIndex, prepareCaptureRow } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/promptIds.ts");
  const { loadDrowseCore } = await server.ssrLoadModule("/src/hosted/runtime/drowseCore.ts");
  const { choiceSequences } = await server.ssrLoadModule("/src/hosted/runtime/choiceScoring.ts");
  const goldens = JSON.parse(await readFile(goldensPath, "utf8"));
  if (goldens.format !== 2) throw new Error(`${goldensPath} is format ${goldens.format}; this check reads format 2`);
  const renderer = await loadDrowseCore();
  let checked = 0;
  let skipped = 0;
  let refusals = 0;
  for (const family of goldens.families) {
    const directory = resolve(hub, `models--${family.repo.replaceAll("/", "--")}`, "snapshots", family.revision);
    const optional = (name) => readFile(resolve(directory, name), "utf8").catch(() => null);
    const tokenizerJson = await optional("tokenizer.json");
    if (tokenizerJson === null) {
      console.log(`${family.name}: SKIPPED (${family.repo}@${family.revision.slice(0, 8)} is not cached)`);
      skipped += 1;
      continue;
    }
    const tokenizerConfig = await optional("tokenizer_config.json");
    const tokenizer = Tokenizer.fromJson(tokenizerJson, tokenizerConfig ?? undefined);
    const settings = tokenizerSettings(tokenizerJson, tokenizerConfig, (await optional("config.json")) ?? "{}", null, null);
    const tokens = captureTokenizer(tokenizer, settings);
    const grammar = family.kind === "base" ? null : renderer.builtinGrammar(family.name);
    // HF `tokenizer(text, add_special_tokens=...)`: the post-processor's BOS when asked for.
    const encode = (text, special = false) => {
      const ids = [...tokenizer.encode(text)];
      return special && settings.bosTokenId !== null ? [settings.bosTokenId, ...ids] : ids;
    };
    for (const row of family.capture) {
      const name = `${family.name} capture ${row.case.name}`;
      // A shape the family's template refuses (gemma2's system turn) has nothing to pool.
      if (row.error !== undefined) {
        refusals += 1;
        continue;
      }
      const history = typeof row.case.prompt === "string" ? [{ role: "user", content: row.case.prompt }] : row.case.prompt;
      if ((family.kind === "base" || grammar !== null) && history.every((message) => message.role !== "system")) {
        // A case's role names every assistant turn.
        const messages = [...history, { role: "assistant", content: row.case.response }]
          .map((message) => message.role === "assistant" ? { ...message, roleName: row.case.role } : message);
        const prepared = prepareCaptureRow({ system: "Answer in one short paragraph.", messages }, grammar, renderer, tokens);
        assert.deepEqual(prepared, { inputIds: row.ids, position: row.content_end }, name);
      } else {
        const position = lastContentIndex(row.ids, tokens.contentSkipIds, (id) => tokens.decode([id]));
        assert.equal(position, row.content_end, name);
      }
      checked += 1;
    }
    for (const context of family.score) {
      const name = `${family.name} score ${context.case.name}`;
      if (context.error !== undefined) {
        refusals += 1;
        continue;
      }
      const renderIds = encode(context.text, context.add_special_tokens);
      const { seqs, cuts } = choiceSequences(renderIds, (text) => encode(text), context.case.assistant_prefix, context.case.choices);
      assert.deepEqual(seqs, context.seqs, name);
      assert.deepEqual(cuts, context.cuts, name);
      checked += 1;
    }
    console.log(`${family.name}: ${family.capture.length} capture rows, ${family.score.length} scoring contexts`);
  }
  console.log(
    `capture goldens: ok (${checked} checked, ${refusals} template refusals` +
    `${skipped ? `, ${skipped} families not cached` : ""})`,
  );
} finally {
  await server.close();
}
