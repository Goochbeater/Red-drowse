// What the page says of Daughter's neurons, cut down from Neuron Lens's own catalog of them:
//   node scripts/daughter/neurons.mjs <neuron-lens.com>/src/daughter <strengths.json> src/hosted/daughter/data/neurons.json
// First the 256 of its layers of neurons, each as [the character it fires on most, its kind (kinds.ts), what it fires on, what
// it writes, the characters it writes for most, how sure the first is, how hard it can fire, how many times that it can be
// pushed before a verse suffers]. Then those of its attention, each with its number before the rest, and what it carries
// forward in place of what it fires on. The labels are stdlogits/neuron-lens-daughter's (CC BY 4.0); the strengths are
// strengths.mjs's.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const [from, strengths, to] = process.argv.slice(2);
const read = (file) => JSON.parse(readFileSync(file, "utf8"));
const catalog = read(join(from, "neurons.json")), attended = read(join(from, "attention.json")).ov, bears = new Map(read(strengths).map((one) => [one.n, one.bears]));
const holds = [...readFileSync(join(from, "kinds.ts"), "utf8").matchAll(/holds: "([^"]+)"/g)].map(([, list]) => list);
if (holds.length !== 6 || catalog.flat().length !== 256) throw new Error("Not the catalog this was written for");
const kind = new Map();
holds.forEach((list, at) => { for (const letter of list) if (!kind.has(letter)) kind.set(letter, at); });
/** The kind that most of a neuron's firing goes to: of its 64 strongest firings, and of the characters that drive it. */
function kindOf({ peaks, drivers }) {
  const share = holds.map(() => 0);
  for (const list of [peaks, drivers]) {
    const total = list.reduce((sum, [, much]) => sum + Math.max(0, much), 0) || 1;
    for (const [letter, much] of list) if (kind.has(letter)) share[kind.get(letter)] += Math.max(0, much) / total;
  }
  return share.indexOf(Math.max(...share));
}
/** An attention neuron's: the character on it counts for as much as the rest that it carries. */
function kindOfLeaf({ token, meets }) {
  const share = holds.map(() => 0), total = meets.reduce((sum, [, much]) => sum + much, 0) || 1;
  if (kind.has(token)) share[kind.get(token)] += 1;
  for (const [letter, much] of meets) if (kind.has(letter)) share[kind.get(letter)] += much / total;
  return share.indexOf(Math.max(...share));
}
const leans = (writes = []) => writes.map(([letter]) => letter).filter((letter) => /\p{Script=Han}/u.test(letter)).slice(0, 6).join("");
const strength = (n) => { if (!bears.has(n)) throw new Error(`No strength for neuron ${n}`); return Number(bears.get(n).toFixed(1)); };
const blossoms = catalog.flat().map((one, n) => [one.peaks[0][0], kindOf(one), one.label.fires, one.label.writes, leans(one.writes), one.label.fc, one.act.max, strength(n)]);
const leaves = attended.flatMap((layer, l) => layer.map((one) => {
  if (one.head !== one.n >> 7) throw new Error("A leaf's number doesn't say which head it is of");
  const n = 256 + l * 256 + one.n;
  return [n, one.token, kindOfLeaf(one), one.label.meets, one.label.writes ?? "", leans(one.writes), one.label.mc, one.act.max, strength(n)];
}));
const rows = (list) => list.map((one) => JSON.stringify(one)).join(",\n"), out = `[[\n${rows(blossoms)}\n], [\n${rows(leaves)}\n]]\n`;
writeFileSync(to, out);
console.log(blossoms.length, "neurons and", leaves.length, "of its attention,", out.length, "characters");
