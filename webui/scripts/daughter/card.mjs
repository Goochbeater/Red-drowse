// Paints the pictures that stand for Daughter's page elsewhere, from the page itself: what a link to it shows (1200 x 630), and its
// icon for a document that has no script yet. With the dev server up:
//   node scripts/daughter/card.mjs http://localhost:5173 [folder]
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const [base = "http://localhost:5173", into = fileURLToPath(new URL("../../public-hosted", import.meta.url))] = process.argv.slice(2);
/** Which of the suggested lines it is asked, and the seeds of the verses it answers with. (The last of them has the red edge.) */
const LINE = Number(process.env.LINE ?? 1), SEEDS = (process.env.SEEDS ?? "734,1864,2275,1370,2814,1031").split(",");
const WIDE = 1200, HIGH = 630, SHARP = 2, source = (name) => `/@fs${fileURLToPath(new URL(`../../src/hosted/daughter/${name}`, import.meta.url))}`;
const browser = await chromium.launch(), page = await browser.newPage({ viewport: { width: WIDE, height: HIGH }, deviceScaleFactor: SHARP, colorScheme: "dark", reducedMotion: "reduce" }), wait = (ms) => page.waitForTimeout(ms);
const tool = (name) => page.locator(".tool").filter({ hasText: name }).evaluate((one) => one.click());

await page.goto(`${base}/daughter`);
await page.waitForSelector(".daughter.resting", { timeout: 40000 });
// (One verse at a time, each from a seed of its own.)
const from = async (seed) => {
  await tool("Settings");
  await page.locator(".twig input").last().evaluate((one) => { one.value = one.min; one.dispatchEvent(new Event("input", { bubbles: true })); });
  await page.locator(".seed input").fill(seed);
  await page.locator(".look .close").first().evaluate((one) => one.click());
}, done = async () => { await wait(400); await page.waitForFunction(() => { const foot = document.querySelector(".exchange:last-child .foot"); return foot && !foot.classList.contains("off"); }); };
for (const [n, seed] of SEEDS.entries()) {
  await from(seed);
  await (n ? page.locator(".exchange:last-child .foot button").filter({ hasText: "Again" }) : page.locator(".openings button").nth(LINE)).evaluate((one) => one.click());
  await done();
}
await wait(1500);
await tool("Immersive");
await wait(5000);
// The lantern to the right, and the page's name where the site's card has its own.
await page.addStyleTag({ content: `
  .daughter > header, .daughter .composer, .daughter .bar, .daughter .lens { display: none !important; }
  .daughter .loom canvas { mask-image: none !important; }
  .card { position: absolute; z-index: 9; left: 64px; top: 208px; color: var(--ink); }
  .card h1 { display: flex; align-items: center; gap: 20px; margin: 0 0 18px; font: 400 104px/1 var(--serif); letter-spacing: -.02em; }
  .card .seal { margin-top: 10px; zoom: 1.4; }
  .card i { margin: 0 -.07em; font-style: normal; }
  .card p { margin: 0; max-width: 11em; color: var(--ink2); font: 400 33px/44px var(--serif); }
  .card p + p { margin-top: 30px; color: var(--ink); font-size: 28px; line-height: 34px; }
` });
await page.evaluate(() => {
  const card = document.createElement("div"), seal = document.querySelector(".daughter .words .seal, .daughter h1 svg, .daughter .words .stamp");
  card.className = "card";
  card.append(...[["h1", "Daughter"], ["p", "Write it a line, and it answers in verse."], ["p", "drowse.ai"]].map(([kind, textContent]) => Object.assign(document.createElement(kind), { textContent })));
  // (The typeface keeps a slash far from what is on either side of it.)
  card.lastChild.append(Object.assign(document.createElement("i"), { textContent: "/" }), "daughter");
  if (seal) card.firstChild.append(seal.cloneNode(true));
  document.querySelector(".daughter").append(card);
  // (Nothing is in the way of its words here.)
  const loom = window.__loom, { all } = loom.lantern(null), k = 536 / (all.b - all.t);
  loom.room = { l: 0, t: 0, r: innerWidth, b: innerHeight };
  loom.look(878 - ((all.l + all.r) / 2) * k, 74 - all.t * k, k, true);
});
await wait(9000);
const shot = await page.screenshot({ type: "png" });
/** Half as large again as it was painted, which smooths it. */
const card = await page.evaluate(async ([from, wide, high]) => {
  const image = new Image();
  image.src = from;
  await image.decode();
  const canvas = Object.assign(document.createElement("canvas"), { width: wide, height: high }), ctx = canvas.getContext("2d");
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(image, 0, 0, wide, high);
  return canvas.toDataURL("image/png");
}, [`data:image/png;base64,${shot.toString("base64")}`, WIDE, HIGH]);
const icons = await page.evaluate(async (from) => {
  const { painted } = await import(from), flower = (size) => painted({ lantern: false, night: false, kinds: [0, 0, 0, 0, 0], open: [1, 1, 1, 1, 1] }, size), touch = Object.assign(document.createElement("canvas"), { width: 180, height: 180 }), ctx = touch.getContext("2d");
  ctx.fillStyle = "#f8f6f0";
  ctx.fillRect(0, 0, 180, 180);
  ctx.drawImage(flower(140), 20, 20);
  return { 64: flower(64).toDataURL("image/png"), 180: touch.toDataURL("image/png") };
}, source("favicon.ts"));
const save = (name, url) => writeFile(`${into}/${name}`, Buffer.from(url.split(",")[1], "base64"));
await mkdir(`${into}/social`, { recursive: true });
await mkdir(`${into}/icons`, { recursive: true });
await save("social/daughter.png", card);
for (const [size, url] of Object.entries(icons)) await save(`icons/daughter-${size}.png`, url);
await browser.close();
