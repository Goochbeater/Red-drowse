// Paints the icon that Daughter's page has before its script is there, with what the page itself draws its icon with. With the dev
// server up:
//   node scripts/daughter/icons.mjs http://localhost:5173 [folder]
import { writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";

const [base = "http://localhost:5173", into = fileURLToPath(new URL("../../public-hosted/icons", import.meta.url))] = process.argv.slice(2);
const source = `/@fs${fileURLToPath(new URL("../../src/hosted/daughter/favicon.ts", import.meta.url))}`;
const browser = await chromium.launch(), page = await browser.newPage();
await page.goto(`${base}/daughter`);
const icons = await page.evaluate(async (from) => {
  const { painted } = await import(from), flower = (size) => painted({ lantern: false, night: false, kinds: [0, 0, 0, 0, 0], open: [1, 1, 1, 1, 1] }, size), touch = Object.assign(document.createElement("canvas"), { width: 180, height: 180 }), ctx = touch.getContext("2d");
  ctx.fillStyle = "#f8f6f0";
  ctx.fillRect(0, 0, 180, 180);
  ctx.drawImage(flower(140), 20, 20);
  return { 64: flower(64).toDataURL("image/png"), 180: touch.toDataURL("image/png") };
}, source);
for (const [size, url] of Object.entries(icons)) await writeFile(`${into}/daughter-${size}.png`, Buffer.from(url.split(",")[1], "base64"));
await browser.close();
