#!/usr/bin/env node
// What the pack builder takes from the app (`browser-runtime/build_hosted_packs.py`,
// `fit_lens.py`): a converted model's identity, its files checked against the runtime lock, and the
// neutral rows as the app itself renders and tokenizes them, so the packs' statistics are taken on
// the tokens the browser would read.

import { readFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { createServer } from "vite";
import { prepareBuilderModel } from "./melatonin-builder.mjs";
import { readRuntimeLock } from "./runtime-lock-document.mjs";

const USAGE = "Usage: hosted-pack-inputs.mjs MODEL_ID MODEL_DIR OUTPUT.json [--runtime-lock PATH]\n";
const webuiRoot = resolve(import.meta.dirname, "..");
const DATA = resolve(webuiRoot, "src/lib/data");
const LENGTH_DIRECTIVE = "Answer in one short paragraph.";

/** Each neutral statement as the answer to its baseline prompt (they cycle), in capture form. */
export function neutralCaptureRows(statements, prompts) {
  if (statements.length === 0 || prompts.length === 0 || statements.length % prompts.length !== 0) {
    throw new Error(`${statements.length} neutral statements do not answer ${prompts.length} baseline prompts evenly`);
  }
  return statements.map((statement, index) => ({
    system: LENGTH_DIRECTIVE,
    messages: [
      { role: "user", content: prompts[index % prompts.length] },
      { role: "assistant", content: statement },
    ],
  }));
}

/** The neutral rows' ids and pooled positions for the model in `directory` (`lock` its entry), by
 *  the renderer and tokenizer the app loads it with. */
export async function renderNeutralRows(directory, lock) {
  const server = await createServer({
    root: webuiRoot, configFile: false, appType: "custom", logLevel: "silent",
    server: { middlewareMode: true, watch: null },
  });
  try {
    const read = (name) => readFile(resolve(directory, name), "utf8");
    const optional = (name) => read(name).catch(() => null);
    const { Tokenizer } = await server.ssrLoadModule("@stdlogits/melatonin");
    const { loadDrowseCore } = await server.ssrLoadModule("/src/hosted/runtime/drowseCore.ts");
    const { tokenizerSettings } = await server.ssrLoadModule("/src/hosted/runtime/melatonin/melatoninRuntime.ts");
    const { captureTokenizer, grammarName, prepareCaptureRow } = await server.ssrLoadModule(
      "/src/hosted/runtime/melatonin/promptIds.ts",
    );
    const mlc = lock.weightFormat.startsWith("mlc-");
    const tokenizerJson = await read("tokenizer.json");
    const tokenizerConfig = await optional("tokenizer_config.json");
    const settings = tokenizerSettings(
      tokenizerJson, tokenizerConfig, await read(mlc ? "mlc-chat-config.json" : "config.json"),
      mlc ? null : await optional("generation_config.json"), await optional("chat_template.jinja"),
    );
    const tokenizer = captureTokenizer(Tokenizer.fromJson(tokenizerJson, tokenizerConfig ?? undefined), settings);
    const renderer = await loadDrowseCore();
    // As `MelatoninRuntime.prepareCaptureRows` picks it.
    const grammar = settings.baseModel ? null : renderer.builtinGrammar(grammarName(lock.architecture));
    if (!settings.baseModel && grammar === null) throw new Error(`drowse-core has no turn grammar for ${lock.architecture}`);
    const rows = neutralCaptureRows(
      JSON.parse(await readFile(resolve(DATA, "neutral_statements.json"), "utf8")),
      JSON.parse(await readFile(resolve(DATA, "baseline_prompts.json"), "utf8")),
    );
    return rows.map((row) => {
      const { inputIds, position } = prepareCaptureRow(row, grammar, renderer, tokenizer);
      return { input_ids: inputIds, content_end: position };
    });
  } finally {
    await server.close();
  }
}

if (process.argv[1] !== undefined && import.meta.filename === resolve(process.argv[1])) {
  const positional = [];
  let lockPath = resolve(webuiRoot, "../browser-runtime/runtime-lock.json");
  for (let index = 2; index < process.argv.length; index += 1) {
    if (process.argv[index] === "--runtime-lock") lockPath = resolve(process.argv[++index]);
    else positional.push(process.argv[index]);
  }
  if (positional.length !== 3) {
    process.stderr.write(USAGE);
    process.exit(2);
  }
  const [modelId, directory, output] = positional;
  const { value: runtimeLock } = await readRuntimeLock(lockPath);
  const { lock, modelIdentity, modelIdentitySha256 } = await prepareBuilderModel(runtimeLock, modelId, directory);
  await writeFile(output, `${JSON.stringify({
    format: "drowse-pack-inputs-v1",
    modelId,
    runtimeIdentity: modelIdentity,
    runtimeIdentitySha256: modelIdentitySha256,
    neutral: { rows: await renderNeutralRows(resolve(directory), lock) },
  })}\n`, { flag: "wx" });
}
