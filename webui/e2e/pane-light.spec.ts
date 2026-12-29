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
