#!/usr/bin/env node
// Real-model checks of the melatonin runtime in headless Chromium (WebGPU):
//
//   --reference ID=DIR
//                     DIR is what browser-runtime/browser_reference.py wrote for the model: a
//                     greedy reply of Transformers' on the same weights, and core's own reads of
//                     it. Checks the prompt's ids, the reply, every forward's logits, the reply
//                     replayed forced and scored teacher-forced, and the residuals fitting
//                     captures; and where the reference has them, the live R lens, `slens/` probe
//                     and SAE readouts, on the reference's own block outputs and in a generation.
//   --perf ID=DIR     prefill and decode tokens per second and peak GPU memory, unsteered and under a
//                     vector-plus-ablation program on every layer.
//   --reuse ID=DIR    prefix reuse: a three-turn conversation's later turns with the session's
//                     prefix kept and fresh, at each prefill chunk of --reuse-chunks (default
//                     16,lock: "lock" is the runtime lock's), and turn 2 under the naive
//                     longest-prefix rule (a finding); tokens and every forward's logits are
//                     compared with the fresh run, bit for bit.
//   --out FILE        the report as JSON (it is printed either way).
//   --runtime-lock FILE, --gpu-arg ARG (repeatable)
//                     another lock than the app's; more flags for the browser.
//
// ID names the runtime-lock model whose context and prefill chunk the run uses, DIR a converted
// model's directory (a reference links one). The checkpoint is served over HTTP Range requests and
// loads through MelatoninRuntime, as the app's does.

import { createReadStream } from "node:fs";
import { readFile, stat, writeFile } from "node:fs/promises";
import { createServer as createHttpServer } from "node:http";
import { extname, resolve } from "node:path";
import { createServer as createViteServer } from "vite";
import { launchReleaseToolContext, releaseToolGpuArgs } from "./release-tool-storage-quota.mjs";

const webuiRoot = resolve(import.meta.dirname, "..");
const options = parseArguments(process.argv.slice(2));
const lock = JSON.parse(await readFile(options.runtimeLock, "utf8"));

const vite = await createViteServer({
  root: webuiRoot,
  configFile: false,
  appType: "custom",
  logLevel: "warn",
  server: { middlewareMode: true, hmr: false, watch: null },
  // Both packages find their wasm beside their module (`new URL(…, import.meta.url)`), which a
  // prebundle would move away from.
  optimizeDeps: { exclude: ["@stdlogits/drowse-core", "@stdlogits/melatonin"] },
});
const directories = [...options.reference, ...options.perf, ...options.reuse].map((entry) => entry.directory);
const server = createHttpServer(async (request, response) => {
  try {
    const url = new URL(request.url ?? "/", "http://127.0.0.1");
    if (url.pathname === "/") {
      response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
      response.end("<!doctype html><meta charset=utf-8><link rel=icon href=data:,><title>melatonin model check</title>");
      return;
    }
    const match = /^\/m\/(\d+)\/([^/]+)$/u.exec(url.pathname);
    if (match) return await serveFile(request, response, resolve(directories[Number(match[1])], match[2]));
    vite.middlewares(request, response);
  } catch (error) {
    console.error(error);
    response.writeHead(500).end();
  }
});
await new Promise((done, fail) => {
  server.once("error", fail);
  server.listen(0, "127.0.0.1", done);
});
const origin = `http://127.0.0.1:${server.address().port}`;
const browser = await launchReleaseToolContext({
  headless: true,
  channel: options.channel,
  args: [...releaseToolGpuArgs(), ...options.gpuArgs],
});
const report = { browser: browser.version(), reference: [], perf: [], reuse: [] };
let failed = false;
try {
  const page = browser.page;
  page.setDefaultTimeout(options.timeoutMs);
  page.on("console", (message) => {
    if (message.type() === "error" || message.type() === "warning") process.stderr.write(`browser ${message.type()}: ${message.text()}\n`);
  });
  page.on("pageerror", (error) => process.stderr.write(`pageerror: ${error.message}\n`));
  await page.goto(origin, { waitUntil: "load" });
  const run = (kind, index, settings) => page.evaluate(async ({ kind, base, settings }) => {
    const module = await import("/scripts/melatonin-model-check.page.ts");
    return module[kind](base, settings);
  }, { kind, base: `${origin}/m/${index}`, settings });
  for (const [index, entry] of options.reference.entries()) {
    const result = await run("reference", index, profile(entry.id));
    report.reference.push({ id: entry.id, ...result });
    printReference(entry.id, result);
    const { readouts } = result;
    if (
      !result.promptIdsMatch || !result.tokensMatch || !result.forced.tokensMatch ||
      !(result.forced.logprobErr <= 2e-5) || !(result.teacherForcedErr <= 2e-5) || !(result.capture.err <= 1e-3) ||
      (readouts !== null && (!(readouts.math.atoms <= 1e-3) || [readouts.math, readouts.e2e].some((tally) =>
        tally.misplaced > 0 || tally.text > 0 ||
        ["probability", "strength", "depth", "z", "activation"].some((kind) => !(tally[kind] <= 1e-3)))))
    ) failed = true;
  }
  for (const [index, entry] of options.perf.entries()) {
    const result = await run("perf", options.reference.length + index, {
      ...profile(entry.id),
      decodeTokens: options.decodeTokens,
      prefillTokens: options.prefillTokens,
      repeats: options.repeats,
    });
    report.perf.push({ id: entry.id, ...result });
    printPerf(entry.id, result);
  }
  for (const [index, entry] of options.reuse.entries()) {
    const result = await run("reuse", options.reference.length + options.perf.length + index, {
      contextTokens: profile(entry.id).contextTokens,
      chunks: options.reuseChunks.map((chunk) => (chunk === "lock" ? profile(entry.id).prefillChunk : Number(chunk))),
      maxTokens: options.reuseTokens,
    });
    report.reuse.push({ id: entry.id, ...result });
    printReuse(entry.id, result);
    if (result.variants.some((item) => item.turns.some((turn) => !turn.tokensMatch || !turn.logitsBitwise || turn.reuseStart <= 0))) failed = true;
  }
} finally {
  await browser.close();
  await vite.close();
  server.close();
}
if (options.out) await writeFile(options.out, `${JSON.stringify(report, null, 2)}\n`);
if (failed) {
  console.error("melatonin model check: FAILED");
  process.exit(1);
}
console.log("melatonin model check: ok");

function profile(id) {
  const model = lock.models.find((entry) => entry.id === id);
  if (!model) throw new Error(`unknown runtime-lock model ${id}`);
  return { contextTokens: model.contextProfiles[0], prefillChunk: model.prefillChunkSize };
}

function printReference(id, result) {
  const e = (value) => value.toExponential(1);
  console.log(
    `${id} against Transformers (${result.adapter}): prompt ids ${result.promptIdsMatch ? "=" : "≠"}, tokens ` +
    `${result.tokensMatch ? "=" : `≠ at ${result.firstDivergence}`} (${result.tokens}), logits rel ≤ ${e(result.logitErr)}; forced ` +
    `${result.forced.tokensMatch ? "=" : "≠"}, log-probabilities ≤ ${e(result.forced.logprobErr)}, teacher-forced ≤ ${e(result.teacherForcedErr)}; ` +
    `${result.capture.rows} captured rows rel ≤ ${e(result.capture.err)}`,
  );
  if (result.readouts === null) return;
  const { math, e2e, decodeTokPerS } = result.readouts;
  const line = ({ rows, ...tally }) => [
    rows.r && `R of ${rows.r} forwards: p ≤ ${e(tally.probability)}, strength ≤ ${e(tally.strength)}, depth ≤ ${e(tally.depth)}`,
    rows.s && `S of ${rows.s}: z ≤ ${e(tally.z)}`,
    rows.sae && `SAE of ${rows.sae}: activation ≤ ${e(tally.activation)}`,
    `ids misplaced ${tally.misplaced}, token text ≠ ${tally.text}`,
  ].filter(Boolean).join("; ");
  console.log(`  readouts on its rows: ${line(math)}; S atoms ≤ ${e(math.atoms)}`);
  console.log(`  readouts live: ${line(e2e)}; ${e2e.agreeing} of ${e2e.tokens} tokens agree`);
  console.log(`  decode ${decodeTokPerS.plain?.toFixed(1)} → ${decodeTokPerS.live?.toFixed(1)} tok/s with the readouts live`);
}

function printPerf(id, result) {
  const line = (label, entry) =>
    `  ${label.padEnd(9)} prefill-${options.prefillTokens} ${entry.prefillTokPerS.toFixed(0)} tok/s, decode ` +
    `${entry.decodeTokPerS.toFixed(1)} tok/s, peak GPU ${entry.peakGpuMiB.toFixed(0)} MiB ` +
    `(weights ${entry.weightsMiB.toFixed(0)} + cache ${entry.sessionCacheMiB.toFixed(0)} + pool ${entry.poolPeakMiB.toFixed(0)})`;
  console.log(`${id} perf (${result.adapter}, load ${result.loadMs.toFixed(0)} ms)`);
  console.log(line("unsteered", result.unsteered));
  console.log(line("steered", result.steered));
}

async function serveFile(request, response, path) {
  let size;
  try {
    size = (await stat(path)).size;
  } catch {
    response.writeHead(404).end();
    return;
  }
  const type = extname(path) === ".json" ? "application/json" : "application/octet-stream";
  const range = /^bytes=(\d+)-(\d*)$/u.exec(request.headers.range ?? "");
  if (range) {
    const start = Number(range[1]);
    const end = range[2] === "" ? size - 1 : Math.min(Number(range[2]), size - 1);
    response.writeHead(206, {
      "Content-Type": type,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Accept-Ranges": "bytes",
    });
    createReadStream(path, { start, end }).pipe(response);
    return;
  }
  response.writeHead(200, { "Content-Type": type, "Content-Length": size, "Accept-Ranges": "bytes" });
  createReadStream(path).pipe(response);
}

function printReuse(id, result) {
  console.log(`${id} prefix reuse (${result.adapter})`);
  const logits = (item) => (item.logitsBitwise ? "bitwise =" : `rel ≤ ${item.maxLogitRel.toExponential(1)}`);
  for (const item of result.variants) {
    const turns = item.turns.map((turn) =>
      `turn ${turn.turn} ${turn.prompt} (shares ${turn.sharedWithLast}, holds ${turn.held}) reused ${turn.reuseStart} → tokens ` +
      `${turn.tokensMatch ? "=" : "≠"} (${turn.tokens}), logits ${logits(turn)}`).join("; ");
    console.log(`  ${item.label.padEnd(9)} chunk ${item.chunk}: turn 1 ${item.turn1.prompt}+${item.turn1.tokens}; ${turns}`);
    console.log(
      `  ${"".padEnd(9)} naive turn 2 reused ${item.naive.reuseStart} (${item.naive.decodePositions} decode) → tokens ` +
      `${item.naive.tokensMatch ? "=" : `≠ at ${item.naive.firstDivergence}`}, logits ${logits(item.naive)}`,
    );
  }
}

function parseArguments(argv) {
  const parsed = {
    reference: [], perf: [], reuse: [], out: null, channel: "chromium", timeoutMs: 600_000,
    runtimeLock: resolve(webuiRoot, "../browser-runtime/runtime-lock.json"), gpuArgs: [],
    reuseChunks: ["16", "lock"], reuseTokens: 24,
    decodeTokens: 128, prefillTokens: 512, repeats: 3,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    const value = argv[index + 1];
    if (flag === "--reference" || flag === "--perf" || flag === "--reuse") {
      const [id, directory] = (value ?? "").split("=");
      if (!id || !directory) throw new Error(`${flag} takes ID=DIRECTORY`);
      parsed[flag.slice(2)].push({ id, directory: resolve(directory) });
    } else if (flag === "--out") parsed.out = resolve(value);
    else if (flag === "--runtime-lock") parsed.runtimeLock = resolve(value);
    else if (flag === "--gpu-arg") parsed.gpuArgs.push(value);
    else if (flag === "--channel") parsed.channel = value;
    else if (flag === "--decode-tokens") parsed.decodeTokens = Number(value);
    else if (flag === "--prefill-tokens") parsed.prefillTokens = Number(value);
    else if (flag === "--repeats") parsed.repeats = Number(value);
    else if (flag === "--reuse-chunks") parsed.reuseChunks = value.split(",");
    else if (flag === "--reuse-tokens") parsed.reuseTokens = Number(value);
    else throw new Error(`unknown argument ${flag}`);
    index += 1;
  }
  if (parsed.reference.length + parsed.perf.length + parsed.reuse.length === 0) {
    throw new Error("nothing to check: pass --reference, --perf or --reuse");
  }
  return parsed;
}
