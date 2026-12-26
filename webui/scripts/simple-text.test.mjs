import assert from "node:assert/strict";
import { joined, kept } from "../src/lib/simple/joined.ts";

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
console.log("simple text: additions to a text and edits in place keep their spaces: PASS");
