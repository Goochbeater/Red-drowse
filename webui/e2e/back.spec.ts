import { expect, test, type Page } from "@playwright/test";
import { chatsHeading, composer, devUrl, openFixtureWorkbench, openLayoutWorkbench, openMenuItem, preferView, returnToChats, selectRoom, sourceUrl } from "./workbench-navigation";

// The browser's Back and Forward inside the app (lib/viewSteps): they go through what was opened, one thing at a time, and
// only from the first of it out of the app.

test.beforeEach(async ({ page }) => { await page.emulateMedia({ reducedMotion: "reduce" }); });

const views = (page: Page) => page.getByRole("group", { name: "View", exact: true });
const view = (page: Page, name: string) => views(page).getByRole("button", { name, exact: true }).click();
const shows = (page: Page, name: string) => expect(views(page).getByRole("button", { name, exact: true })).toHaveAttribute("aria-pressed", "true");
const conversation = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const reading = (page: Page) => page.getByRole("region", { name: /^Reading of / }).or(page.getByRole("dialog", { name: /^Reading of / }));

async function openSimple(page: Page, questions = 1): Promise<void> {
  await preferView(page, "simple");
  await page.goto(`${devUrl}/app?layoutFixture=instruments&view=simple`);
  await expect(page.getByRole("heading", { name: "Drowse Simple", exact: true })).toBeAttached({ timeout: 30_000 });
  for (let i = 1; i <= questions; i += 1) {
    await page.getByRole("textbox", { name: "Message", exact: true }).fill(`Question ${i}`);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(conversation(page).getByRole("button", { name: "Ask again", exact: true })).toHaveCount(i, { timeout: 15_000 });
  }
}

test("Back returns from what led to a word to that word, as it was being read", async ({ page }) => {
  await openSimple(page, 5);
  const word = conversation(page).getByRole("group", { name: /^Reply\./ }).nth(1).locator(".w").nth(5);
  await word.scrollIntoViewIfNeeded();
  await word.click();
  await reading(page).getByRole("button", { name: "Layers", exact: true }).click();
  const name = await reading(page).getAttribute("aria-label");
  const down = () => page.locator(".scroller").first().evaluate((node) => Math.round(node.scrollTop));
  await expect.poll(async () => { const was = await down(); await page.waitForTimeout(150); return was === await down(); }).toBe(true);
  const was = await down();
  await reading(page).getByRole("listitem").first().getByRole("button").click();
  await shows(page, "Circuits");
  for (let i = 0; i < 2; i += 1) {
    await page.goBack();
    await shows(page, "Chat");
    await expect(reading(page)).toHaveAttribute("aria-label", name!);
    await expect(reading(page).getByRole("button", { name: "Layers", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(word).toBeInViewport();
    expect(Math.abs(await down() - was)).toBeLessThan(3);
    if (i) break;
    await page.goForward();
    await shows(page, "Circuits");
  }
  await page.goBack();
  await expect(reading(page)).toHaveCount(0);
  await shows(page, "Chat");
});

test("Back goes through the views, and passes over what has been closed", async ({ page }) => {
  await openSimple(page);
  await conversation(page).getByRole("group", { name: /^Reply\./ }).locator(".w").nth(2).click();
  await expect(reading(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reading(page)).toHaveCount(0);
  await view(page, "Loom");
  await shows(page, "Loom");
  await view(page, "Neurons");
  await shows(page, "Neurons");
  await page.goBack();
  await shows(page, "Loom");
  // (The word that was closed is no step of its own.)
  await page.goBack();
  await shows(page, "Chat");
  await expect(reading(page)).toHaveCount(0);
  await page.goForward();
  await shows(page, "Loom");
});

test("Back stays in the app after something was closed, and a new chat leaves no step for the list it was opened from", async ({ page }) => {
  await openSimple(page);
  await conversation(page).getByRole("group", { name: /^Reply\./ }).locator(".w").nth(2).click();
  await expect(reading(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(reading(page)).toHaveCount(0);
  await page.goBack();
  await shows(page, "Chat");
  await view(page, "Loom");
  await shows(page, "Loom");
  await page.getByRole("button", { name: "Chats", exact: true }).first().click();
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  await shows(page, "Chat");
  await page.goBack();
  await shows(page, "Loom");
  await expect(page.getByRole("dialog", { name: "Chats", exact: true })).toHaveCount(0);
  await page.goBack();
  await shows(page, "Chat");
});

test("Back goes out of a neuron to all of them", async ({ page }) => {
  await openSimple(page);
  // (The test model doesn't tell its shape, which the picture of all its neurons is drawn from.)
  await page.evaluate(async (url) => {
    const { sessionState } = await import(url);
    sessionState.info = { ...sessionState.info, architecture: { model_type: "fixture", layers: 4, hidden_size: 64, neurons_per_layer: 256, heads_per_layer: 4, attention_channels: Array.from({ length: 4 }, () => ({ ov: 256, q: 256, k: 256 })) } };
  }, sourceUrl("lib/stores/session.svelte.ts"));
  await view(page, "Neurons");
  const field = page.getByRole("application", { name: /^All neurons, layer by layer/ }), neuron = page.locator(".neurons article h2");
  const box = (await field.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.4, box.y + box.height * 0.4);
  await expect(neuron).toHaveAttribute("aria-label", /\S/);
  await page.goBack();
  await expect(neuron).toHaveCount(0);
  await shows(page, "Neurons");
  await page.goForward();
  await expect(neuron).toHaveAttribute("aria-label", /\S/);
  await page.goBack();
  await page.goBack();
  await shows(page, "Chat");
});

test("a page that the browser has slid back itself stands there at once", async ({ page }) => {
  // (As an iPhone does when somebody swipes from its edge. With motion: there is none after that.)
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.addInitScript(() => Object.defineProperty(PopStateEvent.prototype, "hasUAVisualTransition", { get: () => true }));
  await openSimple(page);
  await conversation(page).getByRole("group", { name: /^Reply\./ }).locator(".w").nth(2).click();
  await expect(reading(page)).toBeVisible();
  await view(page, "Circuits");
  await expect(reading(page)).toHaveCount(0);
  await page.evaluate(() => addEventListener("popstate", () => requestAnimationFrame(() => requestAnimationFrame(() => {
    const panel = document.querySelector("[aria-label^='Reading of']"), layers = document.querySelectorAll(".simple > .layer");
    (window as unknown as { first: unknown }).first = { layers: layers.length, chat: layers[0] && getComputedStyle(layers[0]).opacity, panel: panel && getComputedStyle(panel).opacity };
  }))));
  await page.goBack();
  await expect(reading(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { first: unknown }).first)).toEqual({ layers: 1, chat: "1", panel: "1" });
});

test("Back closes a panel and a dialog", async ({ page }) => {
  await openSimple(page);
  await page.getByRole("button", { name: "Chats", exact: true }).first().click();
  const chats = page.getByRole("dialog", { name: "Chats", exact: true }).or(page.getByRole("region", { name: "Chats", exact: true }));
  await expect(chats.first()).toBeVisible();
  await page.goBack();
  await expect(chats).toHaveCount(0);
  await openMenuItem(page, "Settings");
  const settings = page.getByRole("dialog", { name: "Settings", exact: true });
  await expect(settings).toBeVisible();
  await page.goBack();
  await expect(settings).toHaveCount(0);
  await shows(page, "Chat");
});

test("Back returns from the Technical view and its rooms to the simple one", async ({ page, isMobile }) => {
  test.skip(isMobile, "A phone has the switch in its menu.");
  await openSimple(page);
  await view(page, "Loom");
  await shows(page, "Loom");
  await page.getByRole("button", { name: "Technical", exact: true }).click();
  await expect(composer(page)).toBeVisible();
  await selectRoom(page, "Lens");
  await expect(page).toHaveURL(/#\/lens$/);
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText("Workbench");
  await page.goBack();
  await shows(page, "Loom");
  await page.goForward();
  await expect(composer(page)).toBeVisible();
  await page.goForward();
  await expect(page.locator("main h1")).toHaveText("Lens");
});

test("a room of the workbench is one step", async ({ page }) => {
  await openLayoutWorkbench(page);
  const before = await page.evaluate(() => history.length);
  await selectRoom(page, "Lens");
  await selectRoom(page, "Units");
  await page.waitForTimeout(100);
  expect(await page.evaluate(() => history.length)).toBe(before + 2);
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText("Lens");
  await page.goBack();
  await expect(page.locator("main h1")).toHaveText("Workbench");
});

test("Back and Forward open the homepage and the app, also after a reload", async ({ page }) => {
  await page.goto(`${devUrl}/`);
  const sea = page.getByRole("region", { name: "drowse", exact: true }).getByRole("link", { name: "Open drowse", exact: true });
  await sea.click();
  await expect(page).toHaveURL(/\/app$/);
  await expect(page.locator("#models-title")).toBeVisible({ timeout: 30_000 });
  await page.reload();
  await expect(page.locator("#models-title")).toBeVisible({ timeout: 30_000 });
  await page.goBack();
  await expect(sea).toBeVisible({ timeout: 30_000 });
  expect(new URL(page.url()).pathname).toBe("/");
  await page.goForward();
  await expect(page.locator("#models-title")).toBeVisible({ timeout: 30_000 });
  expect(new URL(page.url()).pathname).toBe("/app");
});

test("no view of an app that was closed is left behind the chats", async ({ page, browserName }) => {
  test.skip(browserName === "webkit", "The worker fixture needs OPFS, which headless WebKit rejects.");
  await page.goto(`${devUrl}/credits`);
  await openFixtureWorkbench(page);
  for (const room of ["Lens", "Units", "Probes"]) if (await page.getByRole("navigation", { name: "Rooms", exact: true }).getByRole("button", { name: room, exact: true }).count()) await selectRoom(page, room);
  await returnToChats(page);
  await expect(chatsHeading(page)).toHaveText("Chats");
  await page.goBack();
  await expect(page).toHaveURL(/\/credits$/);
});

test("a base model's page is found again where it was", async ({ page }) => {
  await preferView(page, "simple");
  await page.goto(`${devUrl}/app?layoutFixture=base&view=simple`);
  await expect(page.getByRole("heading", { name: "Drowse Simple", exact: true })).toBeAttached({ timeout: 30_000 });
  await view(page, "Loom");
  await shows(page, "Loom");
  await page.goBack();
  await shows(page, "Text");
  await expect(page.getByRole("region", { name: "Text", exact: true })).toBeVisible();
});
