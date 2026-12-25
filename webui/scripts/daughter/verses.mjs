// Verses of Daughter's in number, for the small translators to learn from:
//   node scripts/daughter/verses.mjs <work> <how many> [seed]
// The page's own engine writes them, to the lines of <work>/lines.jsonl (teacher.py) where that is there, to a few that it is
// often given, and to nothing. Each row of <work>/verses.jsonl has the line in English, where it had any, and in Daughter's
// characters, then the verse and its temperature.
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { availableParallelism } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url));
const OFTEN = ["今夜的月", "我愛你", "春風又來", "你還記得嗎？", "花兒", "夢裏有我嗎？", "今夜的月是誰的？", "你還記得我嗎？", "我想回家", "媽", "月兒", "你是誰？"];

if (isMainThread) {
  const [work, many, seed = "1"] = process.argv.slice(2), threads = Math.max(1, Math.min(6, availableParallelism() - 3));
  const parts = await Promise.all(Array.from({ length: threads }, (_, n) => new Promise((done, failed) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { work, many: Math.ceil(+many / threads), seed: +seed * 1000 + n } });
    worker.on("message", done);
    worker.on("error", failed);
  })));
  const all = parts.flat().slice(0, +many);
  writeFileSync(join(work, "verses.jsonl"), all.map((one) => `${JSON.stringify(one)}\n`).join(""));
  console.log(`${all.length} verses, ${new Set(all.map(({ verse }) => verse)).size} of them different`);
  process.exit(0);
}

const server = await createServer({ root, configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });
const load = (name) => server.ssrLoadModule(`/src/hosted/daughter/mind/${name}.ts`);
const { Mind } = await load("mind"), { START, UNKNOWN, numbered, spelled } = await load("letters"), { reply, seeded } = await load("writer");
const { buffer, byteOffset, byteLength } = readFileSync(join(root, "src/hosted/daughter/data/daughter.mind"));
const mind = new Mind(buffer.slice(byteOffset, byteOffset + byteLength)), random = seeded(workerData.seed), pick = (list) => list[Math.floor(random() * list.length)];
const given = join(workerData.work, "lines.jsonl"), lines = existsSync(given) ? readFileSync(given, "utf8").trim().split("\n").map((line) => JSON.parse(line)) : [], out = [];
const marked = ({ en, zh }) => (/[。？！]$/.test(zh) ? zh : zh + (en.trim().endsWith("?") ? "？" : en.trim().endsWith("!") ? "！" : "。"));

while (out.length < workerData.many) {
  const which = random(), line = which >= 0.16 && lines.length ? pick(lines) : null, en = line?.en ?? "", zh = line ? marked(line) : which < 0.08 ? "" : pick(OFTEN);
  const ids = [START, ...numbered(zh)];
  if (ids.includes(UNKNOWN)) continue;
  const wind = random() < 0.7 ? 0.85 : Math.round((0.5 + 0.75 * random()) * 100) / 100, own = () => Math.floor(random() * 2 ** 32);
  const [one] = reply(mind, { ids, begun: 0, wind, seed: own(), count: 1 });
  if (!one) continue;
  // (Some go on from there, as they do when they are asked to.)
  const [more] = random() < 0.08 ? reply(mind, { ids: [...ids, ...one.ids], begun: one.ids.length, wind, seed: own(), count: 1 }) : [];
  out.push({ en, zh, verse: spelled([...one.ids, ...(more?.ids ?? [])]), wind });
}
parentPort.postMessage(out);
