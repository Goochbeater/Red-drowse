// Draws the link card and the icons with the site's own light. The card is the homepage's sea (src/hosted/landing/sea.ts)
// with the name over it. The icon is a closed eye: from 180 px on the app's stream runs in it, below that it is flat and
// heavier, so that it can still be read in a browser's tab. With the dev server up, and WebGL2 in the browser it opens:
//   node scripts/art.mjs http://localhost:5173 [folder]
// The app's repository keeps the same files (its webui/public): copy them there.
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { constants, crc32, deflateSync, inflateSync } from "node:zlib";
import { chromium } from "@playwright/test";
import { dashboardSource } from "./drowse-package.mjs";

const [base = "http://localhost:5173", into = fileURLToPath(new URL("../public-hosted", import.meta.url))] = process.argv.slice(2);
const NIGHT = "#0b0d12", RAMP = ["#a08bff", "#86a1ff", "#69b6ff", "#52c9ff", "#4fd8f5"];

// ---- the eye, in shares of its tile -----------------------------------------------------------------------------------

/** The lid is one curve, and each lash begins in its middle and leaves it square. */
function eye({ inset, top, deep, bend = 0.15, lid, lash, long, lean = 0.1, lashes = [0.18, 0.5, 0.82] }) {
  const points = [[inset, top], [inset + bend, deep], [1 - inset - bend, deep], [1 - inset, top]];
  const at = (u) => { const m = 1 - u, by = [m ** 3, 3 * m * m * u, 3 * m * u * u, u ** 3]; return [0, 1].map((i) => points.reduce((sum, p, j) => sum + p[i] * by[j], 0)); };
  const out = (u) => { const a = at(u - 1e-4), b = at(u + 1e-4), n = Math.hypot(b[0] - a[0], b[1] - a[1]); return [-(b[1] - a[1]) / n, (b[0] - a[0]) / n]; };
  return {
    lid, lash, inset, curve: Array.from({ length: 201 }, (_, i) => at(i / 200)), points,
    lashes: lashes.map((u) => { const [x, y] = at(u), [nx, ny] = out(u); return { u, points: [[x, y], [x + nx * long * 0.4, y + ny * long * 0.4], [x + nx * long * 0.6 + (u - 0.5) * lean * 0.3, y + ny * long * 0.6], [x + nx * long + (u - 0.5) * lean, y + ny * long]] }; }),
  };
}
const LARGE = eye({ inset: 0.14, top: 0.3, deep: 0.58, lid: 0.108, lash: 0.086, long: 0.175 });
const SMALL = eye({ inset: 0.13, top: 0.285, deep: 0.585, lid: 0.12, lash: 0.1, long: 0.19 });

const round = (v, by = 100) => String(Math.round(v * by) / by);
/** Its strokes as SVG, on a tile this large. */
function strokes(one, size, more = "") {
  const curve = (points) => { const [from, ...to] = points.map((p) => p.map((v) => round(v * size)).join(" ")); return `M${from}C${to.join(" ")}`; };
  return `<g fill="none" stroke="url(#ramp)" stroke-linecap="round" stroke-linejoin="round"${more}><path d="${curve(one.points)}" stroke-width="${round(one.lid * size)}"/><path d="${one.lashes.map(({ points }) => curve(points)).join("")}" stroke-width="${round(one.lash * size)}"/></g>`;
}
const ramp = (one, size) => `<linearGradient id="ramp" gradientUnits="userSpaceOnUse" x1="${round(one.inset * size)}" x2="${round((1 - one.inset) * size)}" y1="0" y2="0">${RAMP.map((color, i) => `<stop offset="${round(i / (RAMP.length - 1))}" stop-color="${color}"/>`).join("")}</linearGradient>`;
const flat = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
  <!-- A closed eye in the app's ramp of colors, on its night. Drawn by scripts/art.mjs in stdlogits/drowse.ai. -->
  <defs>${ramp(SMALL, 64)}</defs>
  <rect width="64" height="64" rx="15" fill="${NIGHT}"/>
  ${strokes(SMALL, 64)}
</svg>
`;

// ---- drawn ----------------------------------------------------------------------------------------------------------

const browser = await chromium.launch({ channel: "chromium", args: ["--use-angle=metal", "--enable-gpu", "--ignore-gpu-blocklist"] });
const page = await browser.newPage({ viewport: { width: 700, height: 700 }, deviceScaleFactor: 2, colorScheme: "dark" });
await page.goto(`${base}/`);
await page.waitForSelector(".hero h1");
const data = (url) => Buffer.from(url.split(",")[1], "base64"), river = `/@fs${dashboardSource}/lib/river`;

const card = await page.evaluate(async ([sea, colour, night]) => {
  const { Sea } = await import(sea), { ramp } = await import(colour), W = 1200, H = 630, canvas = document.createElement("canvas"), own = new Sea(canvas), css = getComputedStyle(document.documentElement);
  const rgb = (text) => { const pen = new OffscreenCanvas(1, 1).getContext("2d"); pen.fillStyle = text; pen.fillRect(0, 0, 1, 1); return [...pen.getImageData(0, 0, 1, 1).data].slice(0, 3).map((v) => v / 255); };
  const size = 240, font = `600 ${size}px ${getComputedStyle(document.querySelector(".hero h1")).fontFamily}`, spacing = `${-0.03 * size}px`;
  await document.fonts.load(font, "drowse");
  const pen = document.createElement("canvas").getContext("2d"); pen.font = font; pen.letterSpacing = spacing; const long = pen.measureText("drowse"), wide = long.actualBoundingBoxLeft + long.actualBoundingBoxRight;
  own.colours = { night: true, paper: rgb(night), ink: rgb(css.getPropertyValue("--ink")), deep: ramp(0, true), late: ramp(1, true), star: [0.9, 0.97, 1] };
  own.count = 330_000; own.mirrors = [0.95, 0]; own.resize(W, H, 2);
  own.stand({ text: "drowse", font, spacing, x: (W - wide) / 2 + long.actualBoundingBoxLeft, base: 320 });
  own.draw(95, { horizon: 368, lens: 1250, high: 6.5, along: 160 }, 0.01);
  const out = Object.assign(document.createElement("canvas"), { width: W, height: H }), into = out.getContext("2d"); into.imageSmoothingQuality = "high"; into.drawImage(canvas, 0, 0, W, H);
  return out.toDataURL("image/jpeg", 0.93);
}, [`/@fs${fileURLToPath(new URL("../src/hosted/landing/sea.ts", import.meta.url))}`, `${river}/colour.ts`, NIGHT]);

await page.evaluate(async ([river, one, under, night]) => {
  const { onPage } = await import(`${river}/stage.svelte.ts`), { along, bezier, evenly, longOf } = await import(`${river}/courses.ts`), S = 512;
  document.getElementById("app").style.display = "none";
  const tile = document.createElement("div"), light = document.createElement("div"); tile.innerHTML = under;
  Object.assign(tile.style, { position: "fixed", inset: "0 auto auto 0", width: `${S}px`, height: `${S}px`, background: night }); Object.assign(light.style, { position: "absolute", inset: "0" }); tile.append(light); document.body.append(tile);
  const scene = onPage({ layers: 1, units: [240_000, 0, 0] }).open(light, { left: 0, top: 0, right: 0, bottom: 0 });
  /** A stroke that is full of light up to its round ends. */
  const stream = (key, points, wide, from, to, lights, begins) => {
    const half = (wide * S) / 2, line = evenly(points.map((p) => p.map((v) => v * S)), 120), on = half * 0.72, far = (a, b) => { const n = Math.hypot(a[0] - b[0], a[1] - b[1]); return [a[0] + ((a[0] - b[0]) / n) * on, a[1] + ((a[1] - b[1]) / n) * on]; };
    const all = [...(begins ? [far(line[0], line[2])] : []), ...line, far(line.at(-1), line.at(-3))], long = longOf(all);
    return { key, lights, from, to, speed: 22, loose: 0.12, light: 0.72, grain: 0.62, fade: 0, gather: 0.75, at: along(all, (s) => { const near = Math.min(begins ? s * long : Infinity, (1 - s) * long); return half * 0.86 * Math.sqrt(Math.min(1, near / (half * 1.2)) * (2 - Math.min(1, near / (half * 1.2)))); }) };
  };
  scene.lay([stream("lid", one.curve, one.lid, 0, 1, 130_000, true), ...one.lashes.map(({ u, points }, i) => stream(`lash${i}`, bezier(...points, 60), one.lash, u, u, 15_000, false))], { seconds: 0.01, swerve: 0 });
}, [river, LARGE, `<svg width="512" height="512" viewBox="0 0 512 512"><defs>${ramp(LARGE, 512)}</defs>${strokes(LARGE, 512, ' opacity="0.88"')}</svg>`, NIGHT]);
await page.waitForTimeout(4000);
const lit = `data:image/png;base64,${(await page.screenshot({ clip: { x: 0, y: 0, width: 512, height: 512 } })).toString("base64")}`;

const icons = await page.evaluate(async ([lit, flat, night]) => {
  const picture = async (src) => { const own = new Image(); own.src = src; await own.decode(); return own; }, large = await picture(lit), small = await picture(`data:image/svg+xml;base64,${btoa(flat)}`);
  /** The eye this many px large, with round corners or up to its edges, and how much of the tile it takes. */
  const icon = (from, size, round, share = 1) => {
    const own = Object.assign(document.createElement("canvas"), { width: size, height: size }), pen = own.getContext("2d"), wide = size * share; pen.imageSmoothingQuality = "high";
    if (from === large) { pen.fillStyle = night; pen.fillRect(0, 0, size, size); } pen.drawImage(from, (size - wide) / 2, (size - wide) / 2, wide, wide);
    if (round) { pen.globalCompositeOperation = "destination-in"; pen.beginPath(); pen.roundRect(0, 0, size, size, size * 0.235); pen.fill(); } return own.toDataURL("image/png");
  };
  return { apple: icon(large, 180, false, 0.94), 192: icon(large, 192, true), 512: icon(large, 512, true), maskable: icon(large, 512, false, 0.78), tabs: [16, 32, 48].map((size) => icon(small, size, false)) };
}, [lit, flat, NIGHT]);
await browser.close();

/** The same picture in fewer bytes (a browser writes its PNGs in a hurry, and these are kept for offline use). */
function lean(png) {
  const kept = [], rows = [];
  for (let at = 8; at < png.length;) { const size = png.readUInt32BE(at), chunk = png.subarray(at, at + 12 + size); if (chunk.toString("latin1", 4, 8) === "IDAT") rows.push(chunk.subarray(8, 8 + size)); else kept.push(chunk); at += 12 + size; }
  const body = deflateSync(inflateSync(Buffer.concat(rows)), { level: 9, memLevel: 9, strategy: constants.Z_FILTERED }), idat = Buffer.alloc(12 + body.length);
  idat.writeUInt32BE(body.length, 0); idat.write("IDAT", 4, "latin1"); body.copy(idat, 8); idat.writeUInt32BE(crc32(idat.subarray(4, 8 + body.length)), 8 + body.length);
  return Buffer.concat([png.subarray(0, 8), ...kept.slice(0, -1), idat, kept.at(-1)]);
}

/** An .ico is a list of pictures: here three PNGs. */
function ico(sizes, files) {
  const head = Buffer.alloc(6 + 16 * files.length); head.writeUInt16LE(1, 2); head.writeUInt16LE(files.length, 4); let from = head.length;
  files.forEach((file, i) => { const at = 6 + 16 * i; head[at] = head[at + 1] = sizes[i]; head.writeUInt16LE(1, at + 4); head.writeUInt16LE(32, at + 6); head.writeUInt32LE(file.length, at + 8); head.writeUInt32LE(from, at + 12); from += file.length; });
  return Buffer.concat([head, ...files]);
}
await mkdir(`${into}/icons`, { recursive: true }); await mkdir(`${into}/social`, { recursive: true });
await writeFile(`${into}/social/drowse.jpg`, data(card));
await writeFile(`${into}/favicon.svg`, flat);
await writeFile(`${into}/favicon.ico`, ico([16, 32, 48], icons.tabs.map((url) => lean(data(url)))));
for (const [name, url] of [["apple-touch-icon", icons.apple], ["drowse-192", icons[192]], ["drowse-512", icons[512]], ["drowse-maskable-512", icons.maskable]]) await writeFile(`${into}/icons/${name}.png`, lean(data(url)));
