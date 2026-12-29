import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";
import { pendingRuntimeModel } from "./runtime-lock-document.mjs";

// The landing roster, sizes, and requirement copy are hand-maintained in Landing.svelte so the
// landing chunk does not bundle the runtime lock. This test keeps them in step with the lock.
const lock = JSON.parse(await readFile(new URL("../../browser-runtime/runtime-lock.json", import.meta.url), "utf8"));
const landingSource = await readFile(new URL("../src/hosted/ui/Landing.svelte", import.meta.url), "utf8");
const recording = JSON.parse(await readFile(new URL("../src/hosted/data/neighbor-example.json", import.meta.url), "utf8"));

const server = await createServer({
  appType: "custom", logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});
try {
  const { render } = await server.ssrLoadModule("svelte/server");
  const { default: Landing } = await server.ssrLoadModule("/src/hosted/ui/Landing.svelte");
  const html = render(Landing).body;

  // Every published model of the lock is listed once, in the right group, linking to its catalog variant.
  const groups = Object.fromEntries([...html.matchAll(/<section class="model-group[^"]*" aria-labelledby="([^"]+)-title"[\s\S]*?<\/section>/g)]
    .map(([section, id]) => [id, [...section.matchAll(/href="\/app\?choose=1&amp;model=([^"]+)"/g)].map(match => decodeURIComponent(match[1]))]));
  const expected = { "chat-models": [], "base-models": [] };
  // A catalog variant is named for its model and weight format.
  const formatSuffix = { "safetensors-f16": "f16", "mlc-q4f32_1": "q4f32_1" };
  for (const model of lock.models.filter((entry) => !pendingRuntimeModel(entry))) expected[model.modelType === "base" ? "base-models" : "chat-models"].push(`${model.id}-${formatSuffix[model.weightFormat]}`);
  for (const [group, ids] of Object.entries(expected)) {
    assert.deepEqual([...groups[group]].sort(), [...ids].sort(), `${group} matches browser-runtime/runtime-lock.json`);
  }
  assert.ok(html.includes("Gemma 3 270M"), "the smallest locked chat model is listed");

  // One storage range (the published models' downloads; the lock has no sizes) is used everywhere it appears.
  const range = landingSource.match(/const storageRange = "(\d\.\d to \d\.\d GB)"/)?.[1];
  assert.ok(range, "the storage range is declared once");
  assert.ok(html.includes(`A model takes ${range}. Its neurons take`), `requirements state ${range}`);
  assert.ok(html.includes(`A model takes ${range} and its neurons`), `FAQ states ${range}`);
  const modelsSection = html.match(/<section class="models[\s\S]*?<\/section>\s*<section class="guide/)[0];
  assert.doesNotMatch(modelsSection, /GB/, "the model roster stays free of download sizes");
  assert.match(html, /Gemma 3 270M and Olmicro 275M keep 16-bit weights where the larger models use 4-bit\. Each download is nearly the size of Gemma 3 1B(?:’|&#39;|')s\./);

  // The prerendered requirement is neutral and visible; the WebGPU probe only adds whether this browser meets it.
  assert.match(html, /<h3[^>]*>A browser with WebGPU<\/h3> *<p[^>]*>Up-to-date Chrome, Edge, Brave or Arc\. Safari from version 26\. Firefox support is a preview\.(?:<!--[^>]*-->| )*<span class="requirement[^"]*" data-webgpu="unknown">(?:<!--[^>]*-->)*<\/span>/);
  assert.doesNotMatch(html, /Chrome or Safari · compatible device required/);
  assert.match(landingSource, /gpu\.requestAdapter\(\)/);
  assert.doesNotMatch(landingSource, /import[^;]*runtime\/capabilities/, "the landing probe does not pull in the app's capability checker");

  // Visible guide sections, with native disclosure for questions.
  for (const heading of ["What you need.", "Words you&#39;ll see.", "Common questions."]) {
    assert.ok(html.includes(heading) || html.includes(heading.replace("&#39;", "'")), `${heading} section is visible`);
  }
  for (const term of ["Steering", "Strength (α)", "Neuron", "Attention neuron", "R lens", "S lens", "Feature (SAE)", "Loom", "Base model"]) {
    assert.ok(new RegExp(`<dt[^>]*>${RegExp.escape(term)}</dt>`).test(html), `${term} is defined`);
  }
  assert.ok((html.match(/<details[\s>]/g) ?? []).length >= 8, "questions use native details elements");
  assert.doesNotMatch(html, /application\/ld\+json|FAQPage/, "structured data is not added by the landing component");
  assert.match(html, /href="\/privacy"[^>]*>What leaves your device/);
  assert.doesNotMatch(html, /pip install|Install with pip|Python edition/, "the site is the browser app alone");
  assert.match(html, /<main id="main" tabindex="-1"[\s>]/);
  // The top is the name and the way in, and no other words; what it is about comes under it.
  const hero = html.match(/<section class="hero[\s\S]*?<\/section>/)[0];
  assert.equal(hero.replace(/<!--[\s\S]*?-->|<[^>]+>/g, " ").replace(/\s+/g, " ").trim(), "drowse Open drowse");
  assert.match(html, /<h2 id="example-title"[^>]*>See inside your model\.<\/h2>/);
  assert.doesNotMatch(landingSource, /scrollbar-width: none|::-webkit-scrollbar\) \{\s*display: none/);

  // The hero's words are the page's own, before and without its light, which is fetched after them.
  assert.doesNotMatch(landingSource, /<canvas|<video|import HeroLight from|import Top from|river\/engine/);
  assert.match(landingSource, /void import\("\.\.\/landing\/Top\.svelte"\)/);
  assert.match(landingSource, /void import\("\.\.\/landing\/HeroLight\.svelte"\)/);
  assert.doesNotMatch(landingSource, /animation:[^;]*infinite/, "nothing on the landing loops");
  // Every number in the hero's reading is the recording's: the run steered toward welcoming at 0.10,
  // token 22, its five likeliest next tokens and the one it wrote.
  const run = recording.runs.find((candidate) => candidate.alpha === 0.1);
  const written = run.tokens[22];
  const context = run.tokens.slice(14, 22).map((token) => token.text).join("").replaceAll("'", "’");
  assert.match(landingSource, new RegExp(`const heroContext = "${RegExp.escape(context)}";`));
  assert.match(landingSource, /const heroModel = "Gemma 3 4B";/);
  assert.equal(recording.modelId, "gemma3-4b-instruct");
  assert.match(landingSource, /const heroSteering = "steered toward welcoming, 0\.10";/);
  const heroNext = [...landingSource.matchAll(/\{ token: "([^"]+)", p: ([\d.]+)(, wrote: true)? \}/g)]
    .map(([, token, p, wrote]) => ({ token, p: Number(p), wrote: Boolean(wrote) }));
  assert.deepEqual(heroNext.map((next) => next.token), written.topAlts.map((alt) => alt.text));
  for (const [i, next] of heroNext.entries()) {
    assert.ok(Math.abs(next.p - Math.exp(written.topAlts[i].logprob)) < 5e-5, `${next.token} is ${Math.exp(written.topAlts[i].logprob)}`);
    assert.equal(next.wrote, next.token === written.text, `${next.token} ${next.wrote ? "is" : "is not"} the token written`);
  }
  assert.match(html, /<figure class="reading[^"]*"/);
  assert.match(html, /We’d love for you to feel <span class="slot[^"]*"[^>]*>at<\/span><\/p>/);
  assert.equal((html.match(/<button type="button" class="row[^"]*" aria-pressed="true"/g) ?? []).length, 1, "the written token starts chosen");
} finally {
  await server.close();
}
console.log("Landing: model roster matches the runtime lock, sizes and requirements agree, guide sections render, and the hero reading matches its recording");
