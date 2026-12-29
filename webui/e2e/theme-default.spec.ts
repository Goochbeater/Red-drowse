import { expect, test, type Page } from "@playwright/test";
import { arrived, downloadButton, setAppearance } from "./workbench-navigation";
import { dashboardSource } from "../scripts/repository.mjs";

// Every page opens dark, whatever the system has, until someone turns it light with the one theme button.
// theme-init.js does so before first paint; createTheme owns it after. The browser's theme colour follows
// the page's paper.
const devUrl = "http://127.0.0.1:4176";
const paper = (page: Page) => page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--paper").trim().toLowerCase());
const themeColor = (page: Page) => page.locator('meta[name="theme-color"]').evaluateAll(metas => metas.map(meta => (meta as HTMLMetaElement).content.toLowerCase()));
const root = (page: Page) => page.locator("html");

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ colorScheme: "light", reducedMotion: "reduce" });
});

test("fresh pages open dark on a light system and store nothing", async ({ page }) => {
  for (const path of ["/", "/credits", "/app?layoutFixture=base"]) {
    await page.goto(`${devUrl}${path}`);
    await expect(root(page)).toHaveAttribute("data-theme", "dark");
    await expect(root(page)).toHaveAttribute("data-look", "light");
    expect(await paper(page)).toBe("#0b0d12");
    expect(await page.evaluate(() => localStorage.getItem("drowse.theme"))).toBeNull();
  }
  await expect.poll(() => themeColor(page)).toEqual(["#0b0d12"]);
});

test("the theme button turns the page light and back, and each look holds through reloads", async ({ page }) => {
  // (In the header, and on a phone in its menu.)
  await page.goto(devUrl);
  await setAppearance(page, "Light");
  expect(await page.evaluate(() => localStorage.getItem("drowse.theme"))).toBe("light");
  await expect.poll(() => themeColor(page)).toEqual(["#ffffff"]);
  await page.reload();
  await expect(root(page)).toHaveAttribute("data-theme", "light");
  await page.goto(`${devUrl}/app?layoutFixture=base`);
  await expect(root(page)).toHaveAttribute("data-theme", "light");
  await page.emulateMedia({ colorScheme: "dark" });
  await expect(root(page)).toHaveAttribute("data-theme", "light");
  await page.goto(devUrl);
  await setAppearance(page, "Dark");
  await expect.poll(() => themeColor(page)).toEqual(["#0b0d12"]);
});

test("the runtime opens dark when storage is unavailable", async ({ page }) => {
  await page.goto(`${devUrl}/outside-the-workbench`);
  const mode = await page.evaluate(async url => {
    delete document.documentElement.dataset.theme;
    Object.defineProperty(window, "localStorage", { configurable: true, get() { throw new Error("Storage unavailable"); } });
    const { startTheme, theme } = await import(url);
    startTheme();
    return { choice: theme.choice, mode: theme.mode };
  }, `/@fs${dashboardSource}/lib/theme.ts?bootstrap-test`);
  expect(mode).toEqual({ choice: "dark", mode: "dark" });
  await expect(root(page)).toHaveAttribute("data-theme", "dark");
});

test("a chosen theme holds across the landing, the model chooser and the workbench", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "The worker fixture needs OPFS, which headless WebKit rejects.");
  await page.goto(devUrl);
  await page.getByRole("button", { name: "Use the light theme" }).first().click();
  await page.goto(`${devUrl}/app?fixture=1`);
  await expect(root(page)).toHaveAttribute("data-theme", "light");
  await downloadButton(page).click();
  await arrived(page);
  await expect(root(page)).toHaveAttribute("data-theme", "light");
  await page.getByRole("button", { name: "Use the dark theme" }).first().click();
  await expect(root(page)).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.getByRole("textbox", { name: /^Compose as / })).toBeVisible();
  await expect(root(page)).toHaveAttribute("data-theme", "dark");
  await page.goto(`${devUrl}/credits`);
  await expect(root(page)).toHaveAttribute("data-theme", "dark");
});

test("after a change of theme something new comes to the window's edges and goes, so that Safari takes the color behind its bars again", async ({ page }) => {
  await page.goto(devUrl);
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { seen: string[] }).seen = seen;
    new MutationObserver((changes) => { for (const { addedNodes, removedNodes } of changes) for (const [nodes, what] of [[addedNodes, "came"], [removedNodes, "went"]] as const) for (const node of nodes) if (node instanceof HTMLElement && node.style.position === "fixed" && node.style.maskImage) seen.push(`${node.style.top === "0px" ? "top" : "foot"} ${what}`); }).observe(document.body, { childList: true });
  });
  await setAppearance(page, "Light");
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: string[] }).seen)).toEqual(["top came", "foot came", "top went", "foot went"]);
});
