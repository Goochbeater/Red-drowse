import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { resolve } from "node:path";
import { settle } from "./workbench-navigation";
import { dashboardSource } from "../scripts/repository.mjs";

const modules = {
  home: `/@fs${resolve("src/hosted/ui/HostedHome.svelte")}`,
  saved: `/@fs${dashboardSource}/lib/stores/savedConversations.svelte.ts`,
};

async function mountHome(page: Page) {
  await page.goto("http://127.0.0.1:4176/outside-the-workbench");
  await page.evaluate(async modules => {
    const [{ default: Home }, { mount }, { conversationLibrary, registerConversationAutosave }] = await Promise.all([
      import(modules.home), import("/e2e/svelte-runtime.ts"), import(modules.saved),
    ]);
    const now = Date.now(), records = ["Chat 9", "A longer research conversation with several descriptive words"].map((name, index) => ({
      id: `chat-${index}`, schemaVersion: 1, name, avatarSeed: `avatar-${index}`, accent: "purple",
      modelId: "test-model", messageCount: 2, threadCount: 1, updatedAt: now - index, createdAt: now - index,
      snapshot: { tree: { root_id: "root", nodes: [{ id: "root", role: "system", text: "" }, { id: "user", role: "user", text: "Hello" }, { id: "assistant", role: "assistant", text: "Hi" }], children_of: { root: ["user"], user: ["assistant"] } } },
    }));
    const state = { records, duplicates: [] as string[], deletions: [] as string[], failDuplicate: false, failDelete: false, holdDuplicate: false, release: () => {} };
    (window as any).__chatMenu = state;
    conversationLibrary.listSummaries = async () => ({ conversations: records, issues: [] });
    conversationLibrary.duplicate = async (id: string) => {
      state.duplicates.push(id);
      if (state.holdDuplicate) await new Promise<void>(resolve => { state.release = resolve; });
      if (state.failDuplicate) throw new Error("Duplicate unavailable");
      const record = records.find(record => record.id === id)!;
      return { ...record, id: `${id}-copy`, name: `${record.name} (copy)` };
    };
    conversationLibrary.delete = async (id: string) => {
      state.deletions.push(id);
      if (state.failDelete) throw new Error("Delete unavailable");
      return true;
    };
    registerConversationAutosave(async () => {});
    document.body.replaceChildren();
    mount(Home, { target: document.body, props: {
      controller: { capabilities: () => ({ signals: { appleMobile: false } }), open: async () => {}, check: async () => {} },
      snapshot: { phase: "supported", models: [{ id: "test-model", modelId: "test-model", name: "Gemma 3 1B", setupComplete: true, fit: "recommended" }],
        download: { available: true, phase: "idle", reason: "Ready" }, runtime: { available: true }, storage: { persisted: true } },
      onChooseModels() {},
    } });
  }, modules);
  await expect(page.locator("[data-saved-conversation]")).toHaveCount(2);
}

const firstCard = (page: Page) => page.locator('[data-saved-conversation="chat-0"]');
const trigger = (page: Page) => page.getByRole("button", { name: "More for “Chat 9”", exact: true });
const menu = (page: Page) => page.getByRole("menu", { name: "More for “Chat 9”", exact: true });
const item = (page: Page, name: string) => menu(page).getByRole("menuitem", { name, exact: true });
const ITEMS = ["Rename", "Color", "Make a copy", "Download", "Delete"];
const pick = async (page: Page, name: string) => { await trigger(page).click(); await item(page, name).click(); };
const confirm = (page: Page) => firstCard(page).getByRole("button", { name: "Delete", exact: true });
const deletions = (page: Page) => page.evaluate(() => (window as any).__chatMenu.deletions);
const inside = async (page: Page, width: number, height: number) => expect.poll(async () => {
  const box = (await menu(page).boundingBox())!;
  return box.x >= 7 && box.x + box.width <= width - 7 && box.y >= 7 && box.y + box.height <= height - 7;
}).toBe(true);

test("chat options fit phone, desktop, and enlarged text layouts", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mountHome(page);
  for (const theme of ["dark", "light"]) {
    await page.evaluate(theme => document.documentElement.dataset.theme = theme, theme);
    for (const width of [320, 390, 768, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await trigger(page).scrollIntoViewIfNeeded();
      await expect(confirm(page)).toHaveCount(0);
      expect(await firstCard(page).evaluate(card => card.scrollWidth <= card.clientWidth)).toBe(true);
      await trigger(page).click();
      await expect(menu(page).getByRole("menuitem")).toHaveText(ITEMS);
      await inside(page, width, 900);
      await page.keyboard.press("Escape");
      await expect(trigger(page)).toBeFocused();
    }
  }
  await page.setViewportSize({ width: 390, height: 900 });
  await page.evaluate(() => document.documentElement.style.fontSize = "200%");
  await trigger(page).click();
  await expect(item(page, "Delete")).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await settle(page);
  expect((await new AxeBuilder({ page }).include("#saved-chats").analyze()).violations).toEqual([]);
  expect(errors).toEqual([]);
});

test("options support keyboard, outside dismissal, one open menu, and viewport-edge placement", async ({ page, isMobile, browserName }) => {
  await mountHome(page);
  await trigger(page).focus();
  await page.keyboard.press("Enter");
  await expect(item(page, "Rename")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Color")).toBeFocused();
  await page.keyboard.press("Home");
  await expect(item(page, "Rename")).toBeFocused();
  await page.keyboard.press("End");
  await expect(item(page, "Delete")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(item(page, "Rename")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.press(browserName === "webkit" ? "Alt+Tab" : "Tab");
  await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
  await expect(page.getByRole("menu")).toHaveCount(0);
  if (isMobile) await trigger(page).tap();
  else await trigger(page).click();
  await page.mouse.click(5, 400);
  await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
  // A press on another row's button first puts this menu away, so there is only ever one. (With room for it the menu
  // hangs below its own button, so the button of the row above can be pressed.)
  await page.setViewportSize({ ...page.viewportSize()!, height: 1000 });
  const second = page.locator('[data-saved-conversation="chat-1"]').getByRole("button", { name: /^More for / });
  const at = (await trigger(page).boundingBox())!;
  await second.click();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect.poll(() => page.getByRole("menu").count()).toBeLessThanOrEqual(1);
  await expect(second).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("Escape");
  // A row at the foot of a small window still gets its whole menu on screen.
  await page.setViewportSize({ width: 320, height: 640 });
  await trigger(page).evaluate(button => window.scrollBy(0, button.getBoundingClientRect().bottom - (innerHeight - 8)));
  await trigger(page).click();
  await settle(page);
  await inside(page, 320, 640);
  // A window that changes its size under an open menu puts it away.
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 360, height: 700 });
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(trigger(page)).toHaveAttribute("aria-expanded", "false");
  expect(errors).toEqual([]);
});

test("duplicate stays single-flight and delete requires a separate confirmation", async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mountHome(page);
  await page.evaluate(() => (window as any).__chatMenu.holdDuplicate = true);
  await pick(page, "Make a copy");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await pick(page, "Make a copy");
  expect(await page.evaluate(() => (window as any).__chatMenu.duplicates)).toEqual(["chat-0"]);
  await page.evaluate(() => (window as any).__chatMenu.release());
  await expect(page.locator("[data-saved-conversation]")).toHaveCount(3);
  await expect(page.getByRole("status").filter({ hasText: "The first one is as it was." })).toBeVisible();
  await pick(page, "Delete");
  await expect(firstCard(page)).toContainText("Delete “Chat 9”?");
  expect(await deletions(page)).toEqual([]);
  await firstCard(page).getByRole("button", { name: "Keep it", exact: true }).click();
  await expect(trigger(page)).toBeVisible();
  await pick(page, "Delete");
  await confirm(page).click();
  await expect(firstCard(page)).toHaveCount(0);
  expect(await deletions(page)).toEqual([]);
  await expect(page.locator("#home-title")).toBeFocused();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(firstCard(page)).toBeVisible();
  await page.clock.fastForward(10_001);
  expect(await deletions(page)).toEqual([]);
  await pick(page, "Delete");
  await confirm(page).click();
  await expect(firstCard(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo", exact: true })).toBeVisible();
  await page.clock.fastForward(10_001);
  await expect.poll(() => deletions(page)).toEqual(["chat-0"]);
  await expect(firstCard(page)).toHaveCount(0);
});

test("a row's questions take the keyboard with them and give it back", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mountHome(page);
  const choose = async (name: string) => { await trigger(page).focus(); await page.keyboard.press("Enter"); await item(page, name).press("Enter"); };
  await choose("Delete");
  await expect(firstCard(page).getByRole("button", { name: "Keep it", exact: true })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(trigger(page)).toBeFocused();
  await choose("Rename");
  await expect(firstCard(page).getByRole("textbox", { name: "A name for this chat" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(trigger(page)).toBeFocused();
});

test("failed duplicate and delete retain the chat and allow retry", async ({ page }) => {
  await page.clock.install();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await mountHome(page);
  await page.evaluate(() => (window as any).__chatMenu.failDuplicate = true);
  await pick(page, "Make a copy");
  await expect(page.getByRole("alert").filter({ hasText: "Duplicate unavailable" })).toBeVisible();
  await expect(page.locator("[data-saved-conversation]")).toHaveCount(2);
  await expect(trigger(page)).toBeEnabled();
  await page.evaluate(() => (window as any).__chatMenu.failDelete = true);
  await pick(page, "Delete");
  await confirm(page).click();
  await expect(firstCard(page)).toHaveCount(0);
  await page.clock.fastForward(10_001);
  await expect(page.getByRole("alert").filter({ hasText: "Delete unavailable" })).toBeVisible();
  await expect(trigger(page)).toBeEnabled();
  await expect(page.locator("[data-saved-conversation]")).toHaveCount(2);
  await page.evaluate(() => (window as any).__chatMenu.failDelete = false);
  await pick(page, "Delete");
  await confirm(page).click();
  await page.clock.fastForward(10_001);
  await expect.poll(() => deletions(page)).toEqual(["chat-0", "chat-0"]);
  await expect(firstCard(page)).toHaveCount(0);
});
