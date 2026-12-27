#!/usr/bin/env node
// drowse-core's prompt render, tokenized segment by segment with melatonin's tokenizer, against the
// ids of the model's own chat template, tokenized whole by Hugging Face
// (browser-runtime/prompt_goldens.py).
//
// Usage: prompt-goldens-check.mjs TOKENIZER_DIR GOLDENS.json
//   TOKENIZER_DIR holds the model's tokenizer.json (and tokenizer_config.json, config.json and
//   generation_config.json when it has them), as MelatoninRuntime reads them.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";

const [tokenizerDirectory, goldensPath] = process.argv.slice(2).map((value) => resolve(value));
if (!tokenizerDirectory || !goldensPath) throw new Error("usage: prompt-goldens-check.mjs TOKENIZER_DIR GOLDENS.json");
const optional = async (name) => readFile(resolve(tokenizerDirectory, name), "utf8").catch(() => null);

const server = await createServer({
  root: resolve(import.meta.dirname, ".."),
  configFile: false,
  appType: "custom",
  logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});
try {
  const { Tokenizer } = await server.ssrLoadModule("@stdlogits/melatonin");
  const { loadDrowseCore } = await server.ssrLoadModule("/src/hosted/runtime/drowseCore.ts");
  const { tokenizerSettings } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/melatoninRuntime.ts");
  const { renderPromptIds } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/promptIds.ts");
  const core = await loadDrowseCore();
  const goldens = JSON.parse(await readFile(goldensPath, "utf8"));
  const tokenizerJson = await readFile(resolve(tokenizerDirectory, "tokenizer.json"), "utf8");
  const settings = tokenizerSettings(
    tokenizerJson,
    await optional("tokenizer_config.json"),
    (await optional("config.json")) ?? "{}",
    await optional("generation_config.json"),
    await optional("chat_template.jinja"),
  );
  const tokenizer = Tokenizer.fromJson(tokenizerJson, (await optional("tokenizer_config.json")) ?? undefined);
  const grammar = core.builtinGrammar(goldens.grammar);
  assert.ok(grammar, `drowse-core has no ${goldens.grammar} grammar`);
  const promptTokenizer = {
    encode: (text) => tokenizer.encode(text),
    tokenId: (content) => settings.addedTokens.get(content) ?? null,
    bosTokenId: settings.bosTokenId,
  };
  let failed = false;
  console.log(`${goldens.grammar}: ${goldens.cases.length} golden prompts`);
  for (const golden of goldens.cases) {
    const messages = [
      ...(golden.system ? [{ role: "system", content: golden.system }] : []),
      ...golden.turns.map((turn) => ({ role: turn.role, content: turn.text })),
    ];
    const { ids } = renderPromptIds({
      input: { kind: "chat", messages },
      thinking: golden.thinking,
    }, { kind: "grammar", grammar }, core, promptTokenizer);
    const at = golden.ids.findIndex((id, index) => ids[index] !== id);
    const same = at === -1 && ids.length === golden.ids.length;
    if (!same) failed = true;
    console.log(`  ${golden.id.padEnd(18)} ${same ? "=" : `≠ at ${at === -1 ? ids.length : at}`} (${golden.ids.length} ids)`);
  }
  if (failed) {
    console.error("prompt goldens: FAILED");
    process.exitCode = 1;
  } else {
    console.log("prompt goldens: ok");
  }
} finally {
  await server.close();
}
