// The pack builder's inputs on tiny converted models: the model identity the packs bind, and the
// neutral rows as the app renders them, checked against ids written out here byte by byte (the
// fixture tokenizer has one token per byte), for a chat model and a base one.
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { FIXTURE_ENGINE } from "./catalog-fixture.mjs";
import { f16ModelFiles, lockModelFor, writeModelDirectory } from "./hosted-model-fixture.mjs";
import { neutralCaptureRows } from "./hosted-pack-inputs.mjs";
import { digestCanonical, lockedModelIdentity } from "./hosted-runtime-identity.mjs";
import { formatRuntimeLock } from "./runtime-lock-document.mjs";

const exec = promisify(execFile);
const script = resolve(import.meta.dirname, "hosted-pack-inputs.mjs");
const data = async (name) => JSON.parse(await readFile(resolve(import.meta.dirname, "../src/lib/data", name), "utf8"));

// The prompts cycle; a corpus that does not answer them evenly is refused.
{
  const rows = neutralCaptureRows(["a", "b", "c", "d"], ["p", "q"]);
  assert.deepEqual(rows.map((row) => row.messages.map((message) => message.content)), [["p", "a"], ["q", "b"], ["p", "c"], ["q", "d"]]);
  assert.ok(rows.every((row) => row.system === "Answer in one short paragraph."));
  assert.throws(() => neutralCaptureRows(["a", "b", "c"], ["p", "q"]), /3 neutral statements do not answer 2 baseline prompts/);
  assert.throws(() => neutralCaptureRows([], ["p"]), /0 neutral statements/);
}

// GPT-2's byte alphabet: a printable byte is its own character, the rest follow from U+0100.
const printable = (byte) => (byte >= 33 && byte <= 126) || (byte >= 161 && byte <= 172) || (byte >= 174 && byte <= 255);
let next = 256;
const vocab = Object.fromEntries(Array.from({ length: 256 }, (_, byte) => [String.fromCodePoint(printable(byte) ? byte : next++), byte]));
const SPECIAL = { "<bos>": 256, "<eos>": 257, "<start_of_turn>": 258, "<end_of_turn>": 259 };
const tokenizer = (bos) => JSON.stringify({
  version: "1.0",
  added_tokens: Object.entries(SPECIAL).map(([content, id]) => ({
    id, content, single_word: false, lstrip: false, rstrip: false, normalized: false, special: true,
  })),
  normalizer: null,
  pre_tokenizer: { type: "ByteLevel", add_prefix_space: false, trim_offsets: true, use_regex: true },
  post_processor: bos
    ? { type: "TemplateProcessing", single: [{ SpecialToken: { id: "<bos>", type_id: 0 } }, { Sequence: { id: "A", type_id: 0 } }], pair: [], special_tokens: {} }
    : null,
  decoder: { type: "ByteLevel" },
  model: { type: "BPE", vocab, merges: [] },
});
const bytes = (text) => [...Buffer.from(text, "utf8")];

const statements = await data("neutral_statements.json");
const prompts = await data("baseline_prompts.json");
const directive = "Answer in one short paragraph.";
const chatRow = (prompt, statement) => {
  const upToContent = [
    SPECIAL["<bos>"], SPECIAL["<start_of_turn>"], ...bytes(`user\n${directive}\n\n${prompt}`), SPECIAL["<end_of_turn>"], ...bytes("\n"),
    SPECIAL["<start_of_turn>"], ...bytes(`model\n${statement}`),
  ];
  return { input_ids: [...upToContent, SPECIAL["<end_of_turn>"], ...bytes("\n")], content_end: upToContent.length - 1 };
};
const baseRow = (prompt, statement) => {
  const ids = bytes(`${directive}\n${prompt}\n${statement}`);
  return { input_ids: ids, content_end: ids.length - 1 };
};

const root = await mkdtemp(join(tmpdir(), "drowse-pack-inputs-"));
try {
  const cases = [
    { id: "gemma-fixture", architecture: "gemma3_text", modelType: undefined, bos: true, config: { eos_token: "<eos>", chat_template: "{{ messages }}" }, row: chatRow },
    { id: "gpt2-fixture", architecture: "gpt2", modelType: "base", bos: false, config: { eos_token: "<eos>" }, row: baseRow },
  ];
  const models = cases.map((entry) => {
    const files = f16ModelFiles({
      modelType: entry.architecture, tokenizer: tokenizer(entry.bos), tokenizerConfig: JSON.stringify(entry.config),
    });
    return {
      ...entry, files,
      lock: lockModelFor(files, {
        id: entry.id, architecture: entry.architecture, weightFormat: "safetensors-f16", contextProfiles: [1024],
        ...(entry.modelType === undefined ? {} : { modelType: entry.modelType }),
      }),
    };
  });
  const lock = {
    $schema: "./runtime-lock.schema.json", schemaVersion: 3, status: "verified", engine: FIXTURE_ENGINE,
    wireFormat: "melatonin-hook-program-v1", models: models.map((model) => model.lock),
  };
  const lockPath = join(root, "lock.json");
  await writeFile(lockPath, formatRuntimeLock(lock));
  await Promise.all(models.map(async ({ id, files, row }) => {
    const directory = join(root, id);
    const output = join(root, `${id}.json`);
    await writeModelDirectory(directory, files);
    await exec(process.execPath, [script, id, directory, output, "--runtime-lock", lockPath]);
    const inputs = JSON.parse(await readFile(output, "utf8"));
    const identity = lockedModelIdentity(lock, id);
    assert.deepEqual(Object.keys(inputs), ["format", "modelId", "runtimeIdentity", "runtimeIdentitySha256", "neutral"]);
    assert.equal(inputs.format, "drowse-pack-inputs-v1");
    assert.equal(inputs.modelId, id);
    assert.deepEqual(inputs.runtimeIdentity, identity);
    assert.equal(inputs.runtimeIdentitySha256, digestCanonical(identity));
    assert.equal(inputs.neutral.rows.length, statements.length);
    inputs.neutral.rows.forEach((rendered, index) => {
      assert.deepEqual(rendered, row(prompts[index % prompts.length], statements[index]), `${id} row ${index}`);
    });
    // An existing file is not written over, and files the lock does not name are refused.
    await assert.rejects(exec(process.execPath, [script, id, directory, output, "--runtime-lock", lockPath]), /EEXIST/);
    await writeFile(join(directory, "model.safetensors"), Buffer.concat([files["model.safetensors"], Buffer.from([0])]));
    await assert.rejects(exec(process.execPath, [script, id, directory, `${output}.2`, "--runtime-lock", lockPath]));
  }));
  await assert.rejects(exec(process.execPath, [script, "gpt2-fixture"]), /Usage: hosted-pack-inputs/);
} finally {
  await rm(root, { recursive: true, force: true });
}
console.log("Pack inputs: the bound identity, chat and base neutral rows byte by byte, and refusals passed");
