// Names end where a phrase does (lib/brief).
import assert from "node:assert/strict";
import { createServer } from "vite";

const server = await createServer({ appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });

try {
  const { brief, whole } = await server.ssrLoadModule("/src/lib/brief.ts");
  for (const [cut, told] of [
    ["competitive-programming and algorithm problem terms (leetcode, shortest, Fibonacci…", "competitive-programming and algorithm problem terms (leetcode, shortest)"],
    ["Legal and technical terms around laws, solvers, and rules (Birkenake-Lange, solver…", "Legal and technical terms around laws, solvers, and rules (Birkenake-Lange)"],
    ["patterns and behaviour in nature/science (periodic…", "patterns and behaviour in nature/science"],
    ['relative "that" or "you" introducing a clause about an item or experience being…', 'relative "that" or "you" introducing a clause about an item or experience'],
    ['copies "but/however/or" continuations, suppresses adjectives like…', 'copies "but/however/or" continuations'],
    ['end of a code/chat delimiter, the token after a quoted line or "⏎" before the…', "end of a code/chat delimiter"],
    ["the token after a quoted line or a break before the...", "the token after a quoted line or a break"],
    ["Fires on names", "Fires on names"], ["…", "…"], ["the…", "the…"], ["", ""],
  ]) assert.equal(whole(cut), told);
  assert.equal(whole(whole("a (b, c, d…")), "a (b, c)");

  const heat = "Heat and temperature words (heated, hot, cooled, monthly)";
  assert.equal(brief(heat, 100), heat);
  assert.equal(brief(heat, 40), "Heat and temperature words");
  assert.equal(brief(heat, 3), null);
  assert.equal(brief("The 'co' or 'coo' start of cool words, as in cool, cooler, coolant", 40), "The 'co' or 'coo' start of cool words");
  assert.equal(brief("Adverbs of manner ending in -ly", 24), "Adverbs of manner");
  assert.equal(brief("Dimensional and mathematical terms", 24), null);
  assert.equal(brief("Evil, Satan and demonic terms", 14), "Evil, Satan");
  assert.equal(brief("Carries numbers, the, A, we", 20), "Carries numbers");
  assert.equal(brief('The word "cache" and code-import context ("from django.core.cache import")', 60), 'The word "cache" and code-import context');
  assert.equal(brief('Says "one, two" and more, or less', 13), null);
  console.log("names end where a phrase does");
} finally { await server.close(); }
