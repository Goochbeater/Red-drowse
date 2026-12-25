// How hard each of Daughter's neurons can be pushed before what it writes suffers, for neurons.mjs to set down beside it:
//   node scripts/daughter/strengths.mjs <neuron-lens.com>/src/daughter <strengths.json> [threads]
// With a neuron pushed by so many times the hardest it fires by itself, twelve verses are drawn, and judged by how likely the
// model finds them when nothing is pushed. A neuron "bears" the strength at which that falls by half a nat a character. The
// numbers move a little from run to run, as the verses do. Takes a minute or two on eight threads.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Worker, isMainThread, parentPort, workerData } from "node:worker_threads";
import { createServer } from "vite";

const root = fileURLToPath(new URL("../..", import.meta.url)), data = join(root, "src/hosted/daughter/data");
const TIMES = [0.25, 0.5, 1, 1.5, 2, 3, 4, 6, 9, 13], LOSES = 0.5, LONG = 24, WIND = 0.85, SIZE = 384;
const LINES = ["你在哪裏？", "今夜的月是誰的？", "你還記得我嗎？", "我想回家", "你的名字是什麼？", "夢裏有我嗎？"];

if (isMainThread) {
  const [from, to, threads = "8"] = process.argv.slice(2), read = (name) => JSON.parse(readFileSync(join(from, name), "utf8"));
  const all = [...read("neurons.json").flat().map(({ act }, n) => ({ n, max: act.max })), ...read("attention.json").ov.flatMap((layer, l) => layer.map(({ n, act }) => ({ n: 256 + l * 256 + n, max: act.max })))];
  const parts = await Promise.all(Array.from({ length: +threads }, (_, part) => new Promise((done, failed) => {
    const worker = new Worker(fileURLToPath(import.meta.url), { workerData: { neurons: all.filter((_, i) => i % +threads === part), seed: part + 1 } });
    worker.on("message", done);
    worker.on("error", failed);
  })));
  const out = parts.flat().sort((a, b) => a.n - b.n);
  writeFileSync(to, JSON.stringify(out));
  for (const [name, own] of [["layers' neurons", ({ n }) => n < 256], ["attention's", ({ n }) => n >= 256]]) {
    const sorted = out.filter(own).map(({ bears }) => bears).sort((a, b) => a - b);
    console.log(`${sorted.length} of its ${name} bear ${[0.1, 0.5, 0.9].map((at) => sorted[Math.floor(sorted.length * at)].toFixed(1)).join(", ")} times their hardest (a tenth, half and nine tenths of them, at most)`);
  }
} else {
  const server = await createServer({ root, configFile: false, optimizeDeps: { noDiscovery: true, include: [] }, appType: "custom", logLevel: "silent", server: { middlewareMode: true, watch: null } });
  const { Mind } = await server.ssrLoadModule("/src/hosted/daughter/mind/mind.ts"), { numbered, START, UNKNOWN } = await server.ssrLoadModule("/src/hosted/daughter/mind/letters.ts");
  const file = (name) => { const { buffer, byteOffset, byteLength } = readFileSync(join(data, name)); return buffer.slice(byteOffset, byteOffset + byteLength); };
  const wake = () => { const mind = new Mind(file("daughter.mind")); mind.leaf(file("attention.mind")); return mind; };
  const pushed = wake(), plain = wake(), lines = LINES.map((line) => numbered(`~${line}\n`)), weights = new Float64Array(SIZE);
  let { seed } = workerData;
  const random = () => { seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff; return seed / 0x7fffffff; };
  const draw = (p) => {
    let sum = 0;
    for (let c = 0; c < SIZE; c += 1) sum += weights[c] = c === START || c === UNKNOWN ? 0 : p[c] ** (1 / WIND);
    let at = random() * sum;
    for (let c = 0; c < SIZE; c += 1) { at -= weights[c]; if (at < 0) return c; }
    return 2;
  };
  /** How likely a character of its verses is, on the whole, to the model by itself. */
  const likely = (ties) => {
    let sum = 0;
    pushed.tie(ties);
    for (const line of [...lines, ...lines]) {
      pushed.hold(line);
      plain.hold(line);
      for (let i = 0; i < LONG; i += 1) { const c = draw(pushed.p); sum += Math.log(plain.p[c]); pushed.step(c); plain.step(c); }
    }
    return sum / (lines.length * 2 * LONG);
  };
  const base = Array.from({ length: 12 }, () => likely([])).reduce((sum, one) => sum + one, 0) / 12;
  // What it loses grows about as the strength to the power 0.85. The small losses tell more of where half a nat is.
  parentPort.postMessage(workerData.neurons.map(({ n, max }) => {
    let a = 0, b = 0;
    for (const times of TIMES) { const loss = Math.max(0, base - likely([{ n, hold: 0, push: times * max }])), counts = 1 / (0.15 + loss); a += counts * loss * times ** 0.85; b += counts * times ** 1.7; }
    return { n, max, bears: Math.min(14, Math.max(1, (LOSES / (a / b)) ** (1 / 0.85))) };
  }));
  await server.close();
}
