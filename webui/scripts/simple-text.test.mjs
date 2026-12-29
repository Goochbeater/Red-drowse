import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { joined, kept } from "../src/lib/simple/joined.ts";
import { runs, typeset } from "../src/lib/simple/typeset.ts";
import { WORDS, wordStrength } from "../src/lib/simple/strengths.ts";

// Regression: on a base model what was added in the Simple view ran into the last word ("on RobertThe next morning").
for (const [before, text, whole] of [
  ["knock on Robert", "The next morning", " The next morning"],
  ["She said:", "“Come in.”", " “Come in.”"],
  ["the end\n", "A new line", "A new line"],
  ["the end ", "A word", "A word"],
  ["the harbor", ", which was busy", ", which was busy"],
  ["the keeper", "’s lamp", "’s lamp"],
  ["the keeper", "'s lamp", "'s lamp"],
  ["the keeper (", "an old man", "an old man"],
  ["灯塔", "很亮", "很亮"],
  ["", "The start", "The start"],
]) assert.equal(joined(before, text), whole, `${before}|${text}`);
assert.equal(kept(" his brother", "her sister "), " her sister", "an edit keeps the space it began with");
assert.equal(kept("Hello", "  Hi"), "Hi");

const lock = JSON.parse(await readFile(new URL("../../browser-runtime/runtime-lock.json", import.meta.url), "utf8")), ids = new Set(JSON.stringify(lock).match(/"id":"[^"]+"/g).map((id) => id.slice(6, -1)));
for (const [model, { first, most }] of Object.entries(WORDS)) assert.ok(ids.has(model) && first < most, model);
assert.deepEqual(wordStrength("stdlogits/Qwen3-1.7B"), WORDS["qwen3-1.7b"]);
assert.ok(wordStrength(null).most > 0);
// Regression: every token of a name in code had a ground and a margin of its own, so `a_name(b)` was read as "a _ name ( b )".
const [said] = typeset(["Call `", "a", "_name", "(b,", " c", ")`", " now."].map((text) => ({ text })));
assert.deepEqual(runs(said.pieces).map(({ at, code, own }) => [at, code, own.map(({ text }) => text).join("")]), [[0, false, "Call "], [1, true, "a_name(b, c)"], [6, false, " now."]]);

console.log("simple text: code is one run, additions and edits keep their spaces, words have their strengths: PASS");
