import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { joined, kept } from "../src/lib/simple/joined.ts";
import { runs, typeset } from "../src/lib/simple/typeset.ts";
import { MEASURED, WORDS, pressed, publishedStrength, strengthOf, wordStrength } from "../src/lib/simple/strengths.ts";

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
for (const [model, traits] of Object.entries(MEASURED)) { assert.ok(ids.has(model), model); for (const [trait, { first, most }] of Object.entries(traits)) assert.ok(first > 0 && first <= most && most <= 0.7, `${model} ${trait}`); }
// A press goes as far as the model stands, however little that is; a trait made here gets what the model's weaker ones stand.
for (const model of Object.keys(MEASURED)) for (const one of Object.values(MEASURED[model])) assert.ok(pressed(one, 0) <= one.most + 0.005, model);
assert.ok(strengthOf("gemma3-270m-instruct", "local/mine", "mine").most < strengthOf("sprout-1.1-btga-bgdn-micro", "local/mine", "mine").most);
assert.equal(publishedStrength("someone/else", "default/warm.clinical", "warm"), null);
// Regression: every token of a name in code had a ground and a margin of its own, so `a_name(b)` was read as "a _ name ( b )".
const [said] = typeset(["Call `", "a", "_name", "(b,", " c", ")`", " now."].map((text) => ({ text })));
assert.deepEqual(runs(said.pieces).map(({ at, code, own }) => [at, code, own.map(({ text }) => text).join("")]), [[0, false, "Call "], [1, true, "a_name(b, c)"], [6, false, " now."]]);

// A table is set as one, and stands still while it is written: its columns keep their widths, and none of its marks is ever shown.
const table = ["So:\n", "| ", "Name", " |", " Why", " |\n", "|", "---", "|", "---:", "|\n", "|", " Ice", " |", " **", "light", "**", " |\n", "|", " a", "\\|", "b", " |", " |\n", "After"].map((text) => ({ text })), told = (blocks) => blocks.flatMap(({ rows }) => (rows ? [rows.map((row) => row.map((cell) => cell.map(({ text }) => text).join("")))] : []));
assert.deepEqual(told(typeset(table)), [[["Name", "Why"], ["Ice", "light"], ["a|b", ""]]]);
assert.deepEqual(typeset(table).map(({ kind }) => kind), ["p", "table", "p"]);
assert.ok(typeset(table)[1].rows[1][1].every(({ strong, token }) => strong && token === 15));
const widths = new Set();
for (let n = 1; n <= table.length; n += 1) for (const { kind, pieces, wide } of typeset(table.slice(0, n), true)) { if (wide) widths.add(wide.join()); assert.ok(kind === "table" || !pieces.some(({ text }) => text.includes("|")), `a mark is shown after ${n} tokens`); }
assert.equal(widths.size, 1);
assert.equal(typeset([{ text: "| only a line\nand another" }])[0].kind, "p");

console.log("simple text: tables stand still while they are written, code is one run, additions and edits keep their spaces, words have their strengths: PASS");
