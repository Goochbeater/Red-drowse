import { resolve } from "node:path";
import { expect, test, type Page } from "@playwright/test";

const dev = `http://127.0.0.1:${process.env.E2E_DEV_PORT ?? 4176}`, river = `${dev}/@fs${resolve("src/lib/river")}`;

/** A page that scrolls, with a notice that stays where it is and something that shines, as the homepage has them. (The pictures themselves need a graphics card.) */
async function lay(page: Page) {
  await page.route(`${dev}/pane-light`, route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html data-theme="dark"><body style="margin:0;height:5000px">
      <div id="picture" style="position:absolute;left:0;top:300px;width:100%;height:400px"></div>
      <div id="notice" class="notice" data-catch style="position:fixed;right:24px;bottom:24px;width:360px;height:96px;border-radius:30px"></div></body></html>`,
  }));
  await page.setViewportSize({ width: 1000, height: 800 });
  await page.goto(`${dev}/pane-light`);
}
/** How strong the light on the notice's edge is, at the most. */
const most = (page: Page) => page.evaluate(() => {
  const el = document.getElementById("notice")!, all = [...el.style.getPropertyValue("--shed").matchAll(/\/([\d.]+)\)/g)].map(m => Number(m[1]));
  return "shed" in el.dataset ? Math.max(0, ...all) : 0;
});
const scrollTo = (page: Page, top: number) => page.evaluate(top => window.scrollTo({ top, behavior: "instant" }), top);

test("the edge of a notice has only the light that is beside it now, and none once that has gone", async ({ page }) => {
  await lay(page);
  await page.evaluate(async url => {
    const { shed, standing, dim } = await import(url), picture = document.getElementById("picture")!, by = {};
    const cols = 63, rows = 25, light = new Float32Array(cols * rows * 4);
    for (let i = 0; i < light.length; i += 4) light.set([0.3, 0.6, 1, 1], i);
    const shine = () => shed(by, { cell: 16, cols, rows, light }, standing(picture));
    Object.assign(window, { shine, gone: () => dim(by) });
    shine();
  }, `${river}/shed.ts`);
  await expect.poll(() => most(page)).toBeGreaterThan(0.5);
  await scrollTo(page, 3000);
  await page.waitForTimeout(500);
  expect(await most(page)).toBe(0);
  expect(await page.evaluate(() => document.getElementById("notice")!.style.getPropertyValue("--shed"))).toBe("");
  // The picture hasn't been told anew: it is only beside the notice again.
  await scrollTo(page, 0);
  await expect.poll(() => most(page)).toBeGreaterThan(0.5);
  await page.evaluate(() => (window as unknown as { gone(): void }).gone());
  await page.waitForTimeout(500);
  expect(await most(page)).toBe(0);
});

test("nothing is asked of the page or told to it while light and notice stay where they are", async ({ page }) => {
  await lay(page);
  const work = await page.evaluate(async url => {
    const { shed, standing } = await import(url), picture = document.getElementById("picture")!, by = {};
    const cols = 63, rows = 25, light = new Float32Array(cols * rows * 4);
    for (let i = 0; i < light.length; i += 4) light.set([0.3, 0.6, 1, 1], i);
    const shine = () => shed(by, { cell: 16, cols, rows, light }, standing(picture)), rest = (ms: number) => new Promise(done => setTimeout(done, ms));
    shine();
    await rest(1500);
    const notice = document.getElementById("notice")!, own = notice.getBoundingClientRect;
    let asked = 0, told = 0;
    notice.getBoundingClientRect = function () { asked += 1; return own.call(this); };
    const heard = new MutationObserver(list => { told += list.length; });
    heard.observe(notice, { attributes: true });
    for (let i = 0; i < 10; i += 1) { shine(); await rest(100); }
    return { asked, told };
  }, `${river}/shed.ts`);
  expect(work.told).toBe(0);
  expect(work.asked).toBeLessThan(8);
});

test("a picture at rest gives a notice its own glass back when the page goes by", async ({ page }) => {
  await lay(page);
  await page.evaluate(async url => {
    const { glazed, standsOver } = await import(url), picture = document.getElementById("picture")!, notice = document.getElementById("notice")!, scene = {};
    glazed(30, { stays: true })(notice);
    let frame = 0, last = performance.now();
    const step = (now: number) => {
      frame = 0;
      const all = picture.getBoundingClientRect(), { on } = standsOver(lamp, scene, new DOMRect(0, all.top, innerWidth, 900), 0, now, Math.min(0.05, (now - last) / 1000));
      last = now;
      if (on) frame = requestAnimationFrame(step);
    };
    // It draws only while there is something to see change.
    const lamp = { wake: () => { if (!frame) { last = performance.now(); frame = requestAnimationFrame(step); } }, stir: () => {} };
    lamp.wake();
  }, `${river}/panes.ts`);
  const notice = page.locator("#notice");
  await scrollTo(page, 100);
  await expect(notice).toHaveAttribute("data-lit", "");
  await page.waitForTimeout(1200);
  await scrollTo(page, 1200);
  await expect(notice).not.toHaveAttribute("data-lit", { timeout: 1000 });
  await page.waitForTimeout(400);
  expect(await notice.getAttribute("data-lit")).toBeNull();
});

/** One tall light at the left edge, and equal buttons farther and farther away from it. */
async function row(page: Page, theme: "dark" | "light" = "dark") {
  await page.route(`${dev}/pane-light`, route => route.fulfill({
    contentType: "text/html",
    body: `<!doctype html><html data-theme="${theme}"><body style="margin:0;overflow:hidden">
      <div><div id="picture" style="position:absolute;left:0;top:0;width:6.25%;height:100vh"></div></div>
      ${[10, 25, 40, 60, 80].map(x => `<button data-catch style="position:absolute;left:${x}%;top:45%;width:100px;height:40px;border:0;border-radius:20px"></button>`).join("")}</body></html>`,
  }));
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto(`${dev}/pane-light`);
  await page.evaluate(async url => {
    const { shed, standing, dim } = await import(url), night = document.documentElement.dataset.theme === "dark", first = {}, picture = document.getElementById("picture")!;
    const tell = (by: object, color = night ? [0.1, 0.3, 0.8, 0] : [0.05, 0.15, 0.4, 0.4]) => {
      const cols = 5, rows = 50, light = new Float32Array(4 * cols * rows);
      for (let i = 0; i < cols * rows; i += 1) if (i % cols > 0 && i % cols < 4) light.set(color, 4 * i);
      shed(by, { cell: 16, cols, rows, light }, standing(picture));
    };
    // How strong each button's edge is on the left and on the right, as it is told to the style sheet.
    const edges = () => [...document.querySelectorAll("button")].map(el => {
      const all = "shed" in el.dataset ? [...el.style.getPropertyValue("--shed").matchAll(/\/([\d.]+)\) (-?[\d.]+)deg/g)].map(m => [Number(m[1]), (Number(m[2]) + 360) % 360]) : [];
      return { left: Math.max(0, ...all.filter(([, deg]) => Math.abs(deg! - 270) < 30).map(([a]) => a!)), right: Math.max(0, ...all.filter(([, deg]) => Math.abs(deg! - 90) < 30).map(([a]) => a!)) };
    });
    Object.assign(window, { tell, dim, first, edges });
    tell(first);
  }, `${river}/shed.ts`);
}
interface Row { tell(by: object, color?: number[]): void; dim(by: object): void; first: object; edges(): { left: number; right: number }[]; }
const edges = (page: Page) => page.evaluate(() => (window as unknown as Row).edges());

for (const theme of ["dark", "light"] as const) test(`what faces a light is lit, less the farther away it is, and dark on the other side (${theme})`, async ({ page }) => {
  await row(page, theme);
  await expect.poll(async () => (await edges(page))[0]!.left).toBeGreaterThan(0.4);
  await page.waitForTimeout(500);
  const all = await edges(page);
  for (let i = 1; i < all.length; i += 1) expect(all[i]!.left).toBeLessThan(all[i - 1]!.left);
  expect(all.at(-1)!.left).toBeGreaterThan(0.05);
  expect(all.at(-1)!.left).toBeLessThan(0.5 * all[0]!.left);
  for (const { left, right } of all) expect(right).toBeLessThan(0.15 * left);
  await page.evaluate(() => { const { dim, first } = window as unknown as Row; dim(first); });
  await expect.poll(async () => Math.max(...(await edges(page)).flatMap(one => [one.left, one.right]))).toBe(0);
  await expect(page.locator("[data-shed]")).toHaveCount(0);
});

test("Minimal has no light on anything", async ({ page }) => {
  await row(page);
  await expect(page.locator("[data-shed]")).toHaveCount(5);
  await page.evaluate(async url => { const { look } = await import(url); look.set("plain"); }, `${dev}/@fs${resolve("src/lib/look.svelte.ts")}`);
  await expect(page.locator("[data-shed]")).toHaveCount(0);
});

test("one scene gives way to another without a jump, and a window that is resized takes the light along", async ({ page }) => {
  await row(page);
  await page.waitForTimeout(1000);
  // The largest change of any edge between two frames, and the least that any had.
  const watch = (act: string) => page.evaluate(async act => {
    const { tell, dim, first, edges } = window as unknown as Row, rest = (ms: number) => new Promise(done => setTimeout(done, ms));
    let was = edges(), most = 0, least = 1, on = true;
    const step = () => { const now = edges(); now.forEach(({ left }, i) => { most = Math.max(most, Math.abs(left - was[i]!.left)); }); least = Math.min(least, now[0]!.left); was = now; if (on) requestAnimationFrame(step); };
    requestAnimationFrame(step);
    if (act === "scene") { dim(first); tell({}, [0.8, 0.5, 0.1, 0]); await rest(900); }
    else for (let i = 0; i < 50; i += 1) { document.body.style.width = `${1280 - 6 * i}px`; document.body.style.position = "relative"; window.dispatchEvent(new Event("resize")); await new Promise(requestAnimationFrame); }
    on = false;
    return { most, least };
  }, act);
  expect((await watch("scene")).most).toBeLessThan(0.2);
  const { most: change, least } = await watch("resize");
  expect(change).toBeLessThan(0.08);
  expect(least).toBeGreaterThan(0.4);
});
