// Is what the ink writes set as the browser sets it? A verse is drawn on a canvas (ink.ts, hand.ts) and turns into the page's own text once it is
// dry, so the two have to be alike. Here both draw the same words, and how much ink there is in each strip of a word, half a letter wide, is
// compared: no strip may have 0.2% more or less of the word's ink. Words set a letter at a time by the width of what comes before each, which
// drops what a face takes out between two of them, are drawn too, for that to be seen to fail.
//
// Run: node scripts/daughter/setting.mjs [chromium] [webkit] [firefox]
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import * as playwright from "@playwright/test";
import { createServer } from "vite";

const HERE = fileURLToPath(new URL("../../src/hosted/daughter/", import.meta.url)), engines = process.argv.slice(2).length ? process.argv.slice(2) : ["chromium", "webkit", "firefox"];
const WORDS = ["Vogel’s You To Tell Yu’er’s We", "Ty Te Pa Fo AV LT. Ways", "“Water” “You’re Key fly fluff", "office Why? Yes, every Tower.", "Ta Va P. y. r, “A” Fjord effort", "waffle offline Aye! singing I’ll wait."], LETTERS = [..."我愛你月夢花誰聽還一"], TIGHT = /^(Vo|Yo|To|Te|We|Ty|Ta|Va|AV|LT)/;
const css = (file) => readFileSync(HERE + file, "utf8").match(/<style>([\s\S]*)<\/style>/)[1].replace(/:global\(((?:[^()]|\([^()]*\))*)\)/g, "$1"), faces = readFileSync(HERE + "daughter.css", "utf8").match(/--serif:[^;]*;\s*--chinese:[^;]*;/)[0];
const page_ = (across) => `<!doctype html><meta charset="utf-8"><style>html { -webkit-font-smoothing: antialiased; -moz-osx-font-smoothing: grayscale; } body { margin: 0; background: #f8f6f0; ${faces} --ink: #322f29; } ${css(across ? "Lines.svelte" : "Sheet.svelte")} * { transition: none !important; }</style>`;

const server = await createServer({ configFile: false, root: fileURLToPath(new URL("../../", import.meta.url)), logLevel: "error", server: { port: 0, host: "127.0.0.1", hmr: false, watch: null }, optimizeDeps: { noDiscovery: true } });
await server.listen();
const base = `http://127.0.0.1:${server.httpServer.address().port}`;
let failed = false;

/** Draw some of both in a page, at a place that isn't a whole px, and say where. */
async function lay(words, letters, [left, top], size) {
  const { Ink, BLEED, FORMS, soaked } = await import("/src/hosted/daughter/ink.ts"), { set, sits } = await import("/src/hosted/daughter/hand.ts");
  document.querySelector(".sheet")?.remove();
  const sheet = document.createElement("div"), out = [];
  sheet.style.cssText = `position:absolute;left:${left}px;top:${top}px;width:640px;--big:${size}px`;
  if (words) {
    sheet.className = "sheet across";
    sheet.innerHTML = words.map((line) => `<div class="line"><p class="en">${line.split(" ").map((word) => `<span class="word">${word}</span>`).join(" ")}</p></div>`).join("");
  } else {
    sheet.className = "sheet";
    const [wide, high] = [52, 43], font = Math.min(wide * 0.65, high * 0.74);
    sheet.style.height = `${letters.length * high + 20}px`;
    for (const [name, value] of Object.entries({ font: `${font}px`, wide: `${wide}px`, high: `${high}px`, off: "0px" })) sheet.style.setProperty(`--${name}`, value);
    sheet.innerHTML = `<span class="zi line">我<i></i></span><p class="its">${letters.map((letter, i) => `<span class="zi" style="left:${wide / 2}px;top:${10 + (i + 0.5) * high}px">${letter}</span>`).join("")}</p>`;
  }
  document.body.append(sheet);
  await document.fonts.ready;
  if (!words) { const line = sheet.querySelector(".line i"), own = line.parentElement.getBoundingClientRect(), font = parseFloat(sheet.style.getPropertyValue("--font")); sheet.style.setProperty("--off", `${font * sits() - (line.getBoundingClientRect().bottom - (own.top + own.bottom) / 2)}px`); }
  const corner = sheet.getBoundingClientRect(), border = sheet.clientTop, sharp = Math.min(devicePixelRatio, 3), canvas = (name) => { const one = document.createElement("canvas"); one.dataset.by = name; one.style.cssText = `position:absolute;visibility:hidden;left:${-BLEED}px;top:${-BLEED}px`; sheet.append(one); return one; };
  const own = [...sheet.querySelectorAll(words ? ".word" : ".its .zi")], ink = canvas("ink"), wrong = canvas("wrong"), wide = sheet.offsetWidth, high = sheet.offsetHeight;
  if (words) {
    const soaks = own.map((word) => { const box = word.getBoundingClientRect(); return { x: box.left - corner.left, y: box.top - corner.top - border, set: set(word), kind: 0, from: [0], at: 1, takes: 0.5 }; });
    new Ink(ink, wide, high, size, [], soaks).draw(soaked(soaks[0]) - 1e-6, false);
    wrong.width = (wide + BLEED * 2) * sharp; wrong.height = (high + BLEED * 2) * sharp; wrong.style.width = `${wide + BLEED * 2}px`;
    const pen = wrong.getContext("2d");
    soaks.forEach(({ x, y, set: { text, base, size, apart } }, k) => { pen.font = `400 ${size * sharp}px ${getComputedStyle(own[k]).fontFamily}`; pen.fillStyle = "#322f29"; [...text].forEach((letter, i) => pen.fillText(letter, (x + BLEED + apart * i) * sharp + pen.measureText(text.slice(0, i)).width, (y + BLEED + base) * sharp)); });
  } else new Ink(ink, wide, high, Math.min(52 * 0.65, 43 * 0.74), letters.map((letter, i) => ({ x: 26, y: 10 + (i + 0.5) * 43, kind: 0, at: 1, letter, plain: false, dry: true }))).draw(1 + FORMS - 1e-6, false);
  for (const one of own) { const { left, top, width, height } = one.getBoundingClientRect(); out.push({ text: one.textContent, box: [left, top, width, height], size: parseFloat(getComputedStyle(one).fontSize) }); }
  return out;
}
/** Show one of them, and not the others. */
function show(by) { for (const one of document.querySelectorAll(".sheet .word, .sheet .its .zi")) one.style.color = by ? "transparent" : ""; for (const one of document.querySelectorAll(".sheet canvas")) one.style.visibility = one.dataset.by === by ? "visible" : "hidden"; return new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))); }
/** How much ink there is in each strip of each, and where the middle of it is. */
async function measured(shot, all) {
  const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${shot}`)).blob()), canvas = new OffscreenCanvas(image.width, image.height), pen = canvas.getContext("2d"), by = image.width / innerWidth;
  pen.drawImage(image, 0, 0);
  return all.map(({ box: [left, top, wide, high], size }) => {
    const x = Math.floor((left - size * 0.15) * by), y = Math.floor(top * by), w = Math.ceil((wide + size * 0.3) * by), h = Math.ceil(high * by), { data } = pen.getImageData(x, y, w, h), strips = Array(Math.ceil(w / (size * 0.5 * by))).fill(0);
    let ink = 0, across = 0, down = 0;
    for (let i = 0; i < w * h; i += 1) { const much = Math.max(0, (246 - data[i * 4 + 1]) / 199); if (much < 0.02) continue; const at = i % w; ink += much; across += much * at; down += much * Math.floor(i / w); strips[Math.floor(at / (size * 0.5 * by))] += much; }
    return { ink, across: across / ink / by, down: down / ink / by, strips: strips.map((much) => much / ink) };
  });
}

await Promise.all(engines.flatMap((engine) => (engine === "chromium" ? [1, 1.5, 2, 3] : engine === "webkit" ? [1, 2, 3] : [1, 2]).map(async (sharp) => {
  // (Firefox sets the letters of a page and those of a canvas each to its own quarter of a px. WebKit only plays at another screen here, and then sets what stands at a part of a px to whole ones. Chromium can be told to be on one. Up
  // or down, a px of the screen is allowed where that isn't to be had, or its px aren't whole parts of the page's.)
  const real = engine === "chromium", browser = await playwright[engine].launch(real ? { args: [`--force-device-scale-factor=${sharp}`, "--window-size=900,1000"] } : engine === "firefox" ? { firefoxUserPrefs: { "layout.css.devPixelsPerPx": String(sharp) } } : {}), context = await browser.newContext(real || engine === "firefox" ? { viewport: real ? null : { width: 900, height: 1000 } } : { viewport: { width: 900, height: 1000 }, deviceScaleFactor: sharp }), page = await context.newPage();
  await page.route(`${base}/blank`, (route) => route.fulfill({ contentType: "text/html", body: page_(true) }));
  await page.route(`${base}/columns`, (route) => route.fulfill({ contentType: "text/html", body: page_(false) }));
  const worst = { words: { off: 0 }, letters: { off: 0 }, wrong: Infinity, ink: [9, 0], across: 0, down: 0 };
  for (const [path, words, letters] of [["blank", WORDS], ["columns", null, LETTERS]]) {
    await page.goto(`${base}/${path}`);
    for (const [at, size] of engine === "webkit" ? [[[60, 40], 46], [[60, 40], 40], [[61, 41], 33]] : [[[60, 40], 46], [[60.5, 40.25], 40], [[60.3, 40.7], 33]]) {
      const all = await page.evaluate(`(${lay})(${JSON.stringify(words)}, ${JSON.stringify(letters ?? null)}, ${JSON.stringify(at)}, ${size})`), see = async (by) => { await page.evaluate(`(${show})(${JSON.stringify(by)})`); return page.evaluate(`(${measured})(${JSON.stringify((await page.screenshot({ scale: "device" })).toString("base64"))}, ${JSON.stringify(all)})`); };
      const own = await see(null), ours = await see("ink"), wrong = words && (await see("wrong")), kind = words ? "words" : "letters";
      all.forEach(({ text }, k) => {
        const apart = (other) => Math.max(...own[k].strips.map((much, i) => Math.abs(much - other[k].strips[i]))), off = apart(ours);
        if (off > worst[kind].off) worst[kind] = { off, text, size, at };
        worst.across = Math.max(worst.across, Math.abs(ours[k].across - own[k].across));
        worst.down = Math.max(worst.down, Math.abs(ours[k].down - own[k].down));
        worst.ink = [Math.min(worst.ink[0], ours[k].ink / own[k].ink), Math.max(worst.ink[1], ours[k].ink / own[k].ink)];
        if (wrong && TIGHT.test(text)) worst.wrong = Math.min(worst.wrong, apart(wrong));
      });
    }
  }
  const share = (much) => `${(much * 100).toFixed(2)}%`, [most, far] = engine === "firefox" ? [0.007, 0.26] : [0.002, 0.1], good = worst.words.off <= most && worst.letters.off <= (engine === "firefox" ? 0.022 : most) && worst.across < far && worst.down < (real && Number.isInteger(sharp) ? 0.1 : 1.05 / Math.min(sharp, engine === "firefox" ? 1 : sharp)) && worst.wrong > 0.01;
  failed ||= !good;
  console.log(`${good ? "ok  " : "FAIL"} ${engine} ×${sharp}: words ${share(worst.words.off)} (${worst.words.text}), characters ${share(worst.letters.off)} (${worst.letters.text ?? "all"}), at most ${worst.across.toFixed(2)} px off across and ${worst.down.toFixed(2)} down, ${worst.ink.map((much) => much.toFixed(2)).join(" to ")} of the browser's ink; the wrong way at least ${share(worst.wrong)}`);
  await browser.close();
})));
await server.close();
if (failed) { console.error("What the ink writes isn't set as the browser sets it."); process.exitCode = 1; }
