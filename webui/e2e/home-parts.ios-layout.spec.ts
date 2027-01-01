import { expect, test } from "@playwright/test";

test("the homepage's parts come when they are scrolled to and nothing on the page moves for it", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".to-come").first()).toBeAttached();
  const title = page.getByRole("heading", { name: "Choose a model." }), tall = await page.evaluate(() => document.documentElement.scrollHeight);
  await expect(title).toHaveCSS("opacity", "0");
  await title.scrollIntoViewIfNeeded();
  await expect(title).toHaveCSS("opacity", "1");
  await expect(page.locator("#models .model-row").first()).toBeVisible();
  expect(Math.abs((await page.evaluate(() => document.documentElement.scrollHeight)) - tall)).toBeLessThanOrEqual(1);
  // What the jump went past is there on the way back up.
  await expect(page.getByRole("heading", { name: "See inside your model." })).toHaveCSS("opacity", "1");
  await page.evaluate(() => { scrollTo(0, document.documentElement.scrollHeight); });
  await expect(page.locator(".to-come")).toHaveCount(0);
});

test("with less motion asked for, all of the homepage is there at once", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce" }), page = await context.newPage();
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Choose a model." })).toHaveCSS("opacity", "1");
  await expect(page.locator(".to-come")).toHaveCount(0);
  await context.close();
});

test("the name goes home as one name", async ({ page }) => {
  await page.goto("/credits");
  // (The name goes home in one piece only once the page's script has it; until then it is a link like any other.)
  await page.waitForLoadState("networkidle");
  // (It is under way for less than a second, and a slow machine may look only when the page has gone: the page notes it itself.)
  await page.evaluate(() => {
    new MutationObserver((_, self) => {
      const drawn = document.querySelectorAll("svg.name-on-its-way").length;
      if (!drawn) return;
      self.disconnect();
      sessionStorage.setItem("names", `${drawn} drawn, the page's own ${getComputedStyle(document.querySelector(".page-brand")!).visibility}`);
    }).observe(document.body, { childList: true });
  });
  await page.getByRole("banner").getByRole("link", { name: "Drowse home" }).click();
  await page.waitForURL("**/");
  expect(await page.evaluate(() => sessionStorage.getItem("names"))).toBe("1 drawn, the page's own hidden");
  await expect(page.locator("#hero-title")).toBeVisible();
  await expect(page.locator("svg.name-on-its-way")).toHaveCount(0);
  // The page it left is whole when the browser goes back to it.
  await page.goBack();
  await expect(page.locator(".page-brand")).toBeVisible();
  await expect(page.locator("svg.name-on-its-way")).toHaveCount(0);
});

test("with less motion asked for, the sea stays as it was drawn", async ({ browser }) => {
  const context = await browser.newContext({ reducedMotion: "reduce", viewport: { width: 900, height: 700 } }), page = await context.newPage();
  await page.goto("/");
  await expect(page.locator(".hero > canvas")).toBeVisible();
  const sea = () => page.screenshot({ clip: { x: 20, y: 600, width: 400, height: 80 } });
  await page.waitForTimeout(1_500);
  const drawn = await sea();
  // (By then what "Open drowse" needs has been made ready, in the same canvas.)
  await page.waitForTimeout(3_500);
  expect(drawn.equals(await sea())).toBe(true);
  await context.close();
});

test("the name goes to Daughter's page and back as one name", async ({ page }) => {
  // (Where the processor draws it, as on GitHub, a second of this takes ten: so the window is small, and what is waited for is the name.)
  test.setTimeout(150_000);
  await page.setViewportSize({ width: 800, height: 520 });
  await page.goto("/");
  const large = page.locator("#hero-title .page-brand"), small = page.locator(".daughter .mark");
  await expect(large).toBeVisible();
  await expect(page.locator(".hero > canvas")).toBeVisible();
  // Every frame of the way: which of the three stand there, and whether the home page's menu does where the name is small.
  await page.evaluate(() => {
    const seen = { both: 0, none: 0, menu: 0, drawn: 0, sizes: [] as number[] };
    Object.assign(window, { seen });
    const step = () => {
      requestAnimationFrame(step);
      const own = document.querySelector<HTMLElement>("#hero-title .page-brand"), mark = document.querySelector<HTMLElement>(".daughter .mark"), page = document.querySelector(".daughter");
      if (!own || !mark || !page || page.classList.contains("resting") || document.documentElement.dataset.way !== "on") return;
      const drawn = document.querySelector<SVGElement>(".name-on-its-way"), is = { own: own.style.visibility !== "hidden", mark: Number(mark.style.opacity || 1) > 0.02 && !/^circle\(0(px)?[ )]/.test(getComputedStyle(page).clipPath), drawn: drawn !== null && Number(drawn.style.opacity) > 0.02 && drawn.style.visibility !== "hidden" };
      if (is.own && is.mark) seen.both += 1;
      if (!is.own && !is.mark && !is.drawn) seen.none += 1;
      if (!is.drawn) return;
      seen.drawn += 1;
      const wide = drawn!.getBoundingClientRect.call(drawn!.firstElementChild!).width * 6;
      seen.sizes.push(wide);
      if (wide < own.offsetWidth * 0.12 && Number(document.querySelector<HTMLElement>(".page-header")!.style.opacity || 1) > 0.02) seen.menu += 1;
    };
    requestAnimationFrame(step);
  });
  // (Pressed from within, or a machine that draws all of this with its processor would take too long between two of them.)
  await large.evaluate(async (name: HTMLElement) => {
    document.documentElement.dataset.way = "on";
    for (let i = 0; i < 8; i += 1) { name.click(); await new Promise((done) => setTimeout(done, 60)); }
  });
  await expect(page).toHaveURL(/\/daughter$/);
  await expect.poll(() => page.evaluate(() => {
    const { seen } = window as unknown as { seen: { drawn: number } };
    return document.querySelector("svg.name-on-its-way") === null && (seen.drawn > 0 || document.querySelector(".daughter.resting") !== null);
  }), { timeout: 60_000 }).toBe(true);
  // A fast machine goes back once the tree is in bloom, a slow one from wherever it is.
  await page.locator(".daughter.resting").waitFor({ timeout: 8_000 }).catch(() => {});
  const seen = () => page.evaluate(() => { const { seen } = window as unknown as { seen: { both: number; none: number; menu: number; drawn: number; sizes: number[] } }; const { sizes, ...rest } = seen; return { ...rest, largest: Math.max(0, ...sizes), smallest: Math.min(1e4, ...sizes) }; });
  const there = await seen();
  test.info().annotations.push({ type: "way there", description: JSON.stringify(there) });
  expect({ both: there.both, none: there.none, menu: there.menu }).toEqual({ both: 0, none: 0, menu: 0 });
  // (Without the graphics for it there is no way to be seen: the one page is there, and then the other.)
  if (there.drawn) expect(there.largest).toBeGreaterThan(there.smallest * 5);
  await expect(page.locator("svg.name-on-its-way")).toHaveCount(0);
  await expect(small).toHaveCSS("opacity", "1");
  await page.goBack();
  await expect(page.locator(".daughter")).toHaveCount(0, { timeout: 60_000 });
  const home = await seen();
  expect({ both: home.both, none: home.none, menu: home.menu }).toEqual({ both: 0, none: 0, menu: 0 });
  await expect(large).toBeVisible();
  await expect(page.locator(".page-header")).toHaveCSS("opacity", "1");
  await expect(page.locator("svg.name-on-its-way")).toHaveCount(0);
});
