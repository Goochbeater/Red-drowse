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
  await page.getByRole("banner").getByRole("link", { name: "Drowse home" }).click();
  await expect(page.locator("svg.name-on-its-way")).toHaveCount(1);
  await expect(page.locator(".page-brand")).toBeHidden();
  await page.waitForURL("**/");
  await expect(page.locator("#hero-title")).toBeVisible();
  await expect(page.locator("svg.name-on-its-way")).toHaveCount(0);
  // The page it left is whole when the browser goes back to it.
  await page.goBack();
  await expect(page.locator(".page-brand")).toBeVisible();
  await expect(page.locator("svg.name-on-its-way")).toHaveCount(0);
});
