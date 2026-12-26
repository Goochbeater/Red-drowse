import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { createServer } from "vite";

const server = await createServer({
  appType: "custom", logLevel: "silent",
  server: { middlewareMode: true, watch: null },
});
try {
  const { render } = await server.ssrLoadModule("svelte/server");
  const { default: HostedHome } = await server.ssrLoadModule("/src/hosted/ui/HostedHome.svelte");
  const model = {
    id: "gemma", modelId: "google/gemma", tier: "fastest", name: "Gemma 3 1B", sourceUrl: "", license: null, size: "1 GB",
    context: "2K", contextTokens: 2048, fit: "recommended", installed: true, reason: "", language: "", modelDownloadBytes: 1,
    firstRunBytes: 1, remainingDownloadBytes: 0, firstRunPacks: [], setupComplete: true,
  };
  const snapshot = (phase, models) => ({
    phase, headline: "", detail: "", checks: [], models,
    download: { available: true, phase: "idle", reason: "" },
    runtime: { available: phase === "supported", phase: "unloaded", reason: "" },
  });
  const controller = { current: () => snapshot("supported", [model]) };
  const props = (state) => ({ controller, snapshot: state, onChooseModels() {}, onChats() {} });

  const page = (state) => render(HostedHome, { props: props(state) }).body;
  const field = (body) => /<textarea[^>]*>/.exec(body)[0];
  const checking = page(snapshot("checking", [{ ...model, setupComplete: false, installed: false }]));
  assert.match(field(checking), /placeholder="Checking this device"[^>]*disabled|disabled[^>]*placeholder="Checking this device"/, "the chats page renders before the device check finishes");
  assert.doesNotMatch(checking, /no longer|isn't here|fetch it/, "no word about missing models while install state is unknown");

  const ready = page(snapshot("supported", [model]));
  assert.match(field(ready), /placeholder="Ask something new"/);
  assert.doesNotMatch(field(ready), /\sdisabled/);
  assert.match(ready, />New chat<\/button>/, "the primary action says New chat");
  assert.match(ready, /Gemma 3 1B/, "a new chat names the model it begins with");
  assert.match(field(page(snapshot("supported", [{ ...model, modelType: "base" }]))), /placeholder="Write the beginning of something"/, "a base model isn't asked, it goes on");

  const [home, root, prompt] = await Promise.all([
    readFile("src/hosted/ui/HostedHome.svelte", "utf8"),
    readFile("src/hosted/ui/HostedRoot.svelte", "utf8"),
    readFile("src/hosted/ui/PwaUpdatePrompt.svelte", "utf8"),
  ]);
  assert.match(home, /<input[^>]*type="file"[^>]*multiple/, "several backups can be imported at once");
  assert.match(home, /UNDO_MS = 10_000/, "deleted chats can be restored for 10 seconds");
  assert.match(home, /setInterval\(\(\) => \{ if \(!document\.hidden\) now = Date\.now\(\); \}, 30_000\)/, "relative times refresh");
  assert.match(root, /window\.history\.pushState/, "Chats and Models moves add history entries");
  assert.match(root, /addEventListener\("popstate", onPopState\)/);
  assert.match(root, /removeEventListener\("popstate", onPopState\)/);
  assert.match(root, /addEventListener\("beforeunload", onBeforeUnload\)/);
  assert.match(root, /onBack=\{\(\) => showHome\(\)\}/, "first run can reach the Chats page without reloading");
  assert.match(prompt, /Updating will pause your download/);
  console.log("hosted home: early render, checking state, copy, undo, history, and update guards passed");
} finally { await server.close(); }
