import { resolve } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { dashboardSource } from "../scripts/repository.mjs";

// Shared steps for drowse's workbench (the Technical view) under the hosted shell. The dashboard is
// webui/src: a header with the rooms as tabs (their own row on a narrow screen), the workbench
// (Thread | Conversation | Inspector), and tools that open as one dialog over the page.

export const devUrl = "http://127.0.0.1:4176";

/** A module of the shared dashboard, importable from a dev-server page. */
export const sourceUrl = (path: string) => `/@fs${resolve(dashboardSource, path)}`;
export const storesUrl = sourceUrl("lib/stores.svelte.ts");

export const composer = (page: Page): Locator => page.getByRole("textbox", { name: /^Compose as / });

/** The chat's live region: it names lifecycle changes only (Chat.svelte's streamAnnouncement). */
export const chatStatus = (page: Page): Locator => page.locator('.chat > [role="status"]');

/** The app is open, and the page it opened from, which stands over it until it is ready, has gone. */
export async function arrived(page: Page): Promise<void> {
  await expect(composer(page)).toBeVisible({ timeout: 30_000 });
  await expect(page.locator(".page-route, .app-route.under")).toHaveCount(0, { timeout: 30_000 });
}

/** Keeps the choice of view, as someone who had made it: the workbench's tests drive Technical unless they say otherwise. */
export async function preferView(page: Page, view: "simple" | "technical" = "technical"): Promise<void> {
  await page.addInitScript((own) => { try { if (!localStorage.getItem("drowse.mode")) localStorage.setItem("drowse.mode", own); } catch { /* (A page without storage.) */ } }, view);
}

/** The first visit's one button: it downloads the model that suits the device, and the app opens when it is ready. */
export const downloadButton = (page: Page): Locator => page.getByRole("main").getByRole("button", { name: /^Download \d/ });

/** All the models: a page of its own where one model has the first page to itself (its address ends in #all). */
export async function everyModel(page: Page): Promise<void> {
  await expect(page.locator("#models-title")).toBeVisible();
  await page.evaluate(() => { location.hash = "#all"; });
  await expect(page.getByRole("list", { name: "Chat models", exact: true })).toBeVisible();
}

/** What the models page says of the device: its room, its storage, its checks. */
export async function thisDevice(page: Page): Promise<Locator> {
  const device = page.getByRole("region", { name: "This device", exact: true });
  const more = device.getByRole("button", { name: /^This device/ }).first();
  await expect(more).toBeVisible();
  if (await more.getAttribute("aria-expanded") === "false") await more.click();
  return device;
}

/** Opens the worker fixture runtime's first page, installs the fixture model and waits for the
 *  workbench's composer. `query` is appended to `/app?fixture=1`. */
export async function openFixtureWorkbench(page: Page, query = "", view: "simple" | "technical" = "technical"): Promise<void> {
  await preferView(page, view);
  await page.goto(`${devUrl}/app?fixture=1${query}`);
  await downloadButton(page).click();
  await arrived(page);
}

/** Waits until no reply is being written: the live region names an ending and Stop is gone (a
 *  held Stop slot is aria-hidden, so the role query skips it). */
export async function waitForReply(page: Page): Promise<void> {
  await expect(chatStatus(page))
    .toHaveText(/^(Response complete|Generation stopped|Generation ended|Completion finished|Token limit reached|Edit saved)\.$/);
  await expect(page.getByRole("button", { name: "Stop", exact: true })).toHaveCount(0);
}

/** Sends a chat message and waits for the reply to end. */
export async function sendMessage(page: Page, text: string): Promise<void> {
  const turns = page.locator(".chat .msg");
  const before = await turns.count();
  await composer(page).fill(text);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(turns).toHaveCount(before + 2);
  await waitForReply(page);
}

/** Opens the workbench on the deterministic in-page runtime (`?layoutFixture=1`, dev only). It
 *  needs no OPFS, so it also runs in headless WebKit, where the worker fixture cannot. */
export async function openLayoutWorkbench(page: Page, fixture = "1"): Promise<void> {
  await preferView(page);
  await page.goto(`${devUrl}/app?layoutFixture=${fixture}`);
  await arrived(page);
}

/** A composer action; a compact composer (phones, coarse pointers) folds them under More. */
export async function composerAction(page: Page, name: string): Promise<Locator> {
  const action = page.locator("#conversation-composer").getByRole("button", { name, exact: true });
  if (!await action.isVisible()) {
    const more = page.locator("#conversation-composer").getByRole("button", { name: "More", exact: true });
    if (await more.isVisible() && await more.getAttribute("aria-expanded") !== "true") await more.click();
  }
  await expect(action).toBeVisible();
  return action;
}

/** Opens the Loom page on a view from the Thread (folded under its toggle on a narrower screen). */
export async function openLoom(page: Page, view: "Map" | "Weave"): Promise<void> {
  const entry = page.getByRole("complementary", { name: "Thread", exact: true }).getByRole("button", { name: view, exact: true });
  if (!await entry.isVisible()) await page.getByRole("button", { name: "Thread", exact: true }).click();
  await entry.click();
  await expect(page.locator("section.loom-page")).toBeVisible();
}

/** Opens a room from the header's room tabs (a row of their own under the header on a narrow screen). */
export async function selectRoom(page: Page, name: string): Promise<void> {
  const rooms = page.getByRole("navigation", { name: "Rooms", exact: true });
  // (The page the workbench opened from has a heading of its own until it has faded.)
  await expect(page.locator("#models-title")).toHaveCount(0);
  await rooms.getByRole("button", { name, exact: true }).click();
  await expect(page.locator("main h1")).toHaveText(name);
}

/** Runs one item of the header's Menu (Save chat, Saved chats, Transcript, System prompt, …). */
export async function openMenuItem(page: Page, name: string): Promise<void> {
  const menu = page.getByRole("menu", { name: "Menu", exact: true });
  if (!await menu.isVisible()) await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(menu).toBeVisible();
  await menu.getByRole("menuitem", { name, exact: true }).click();
}

/** The page of chats: its heading, whatever stands on it. */
export const chatsHeading = (page: Page): Locator => page.locator("#home-title");

/** Leaves the workbench for the hosted shell's Your chats (the Menu's Settings group). */
export async function returnToChats(page: Page): Promise<void> {
  await openMenuItem(page, "Your chats");
  await expect(chatsHeading(page)).toBeVisible();
}

/** The one dialog tools open in, by its label (App.svelte's DIALOG_LABELS). */
export const toolDialog = (page: Page, name: string): Locator =>
  page.getByRole("dialog", { name, exact: true });

/** The Inspector: a column beside the page, or a sheet (a region) on a phone. */
export const inspector = (page: Page): Locator => page.getByRole("complementary", { name: "Inspector", exact: true })
  .or(page.getByRole("region", { name: "Inspector", exact: true }));

/** Selects a generated token and returns the Inspector's Token region. */
export async function inspectToken(page: Page, text: string): Promise<Locator> {
  const word = page.getByRole("button", { name: `Inspect token ${text}`, exact: true }).first();
  // Centre it: scrolled to the top edge, a phone's sticky Thread toggle sits over it.
  await word.evaluate(element => element.scrollIntoView({ block: "center" }));
  await word.click();
  const token = inspector(page).getByRole("region", { name: "Token", exact: true });
  await expect(token).toBeVisible();
  return token;
}

/** Waits for running animations and transitions to finish (Logprob fades surfaces in even under
 *  reduced motion), so a contrast check reads the settled colours, not a mid-fade blend. */
export async function settle(page: Page): Promise<void> {
  await page.evaluate(async () => {
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    // A looping animation never finishes; wait only for the ones with an end.
    const finite = document.getAnimations().filter(animation =>
      Number.isFinite(Number(animation.effect?.getComputedTiming().endTime)));
    await Promise.race([
      Promise.all(finite.map(animation => animation.finished.catch(() => undefined))),
      new Promise(resolve => setTimeout(resolve, 3_000)),
    ]);
  });
}

/** The homepage's example is fetched when it is nearly in sight, and fades in. */
export async function exampleShown(page: Page): Promise<void> {
  await page.getByRole("region", { name: "Recorded Drowse example" }).scrollIntoViewIfNeeded();
  await expect(page.getByLabel(/^Reply\. Arrow keys/).first()).toBeVisible();
}

/** Sets the light or the dark theme with the one theme button, in the header or, on a phone, in its menu. */
export async function setAppearance(page: Page, name: string): Promise<void> {
  const choice = name.toLowerCase();
  const html = page.locator("html");
  const button = page.getByRole("button", { name: /^Use the (light|dark) theme$/ }).first();
  const trigger = page.getByRole("button", { name: "Menu", exact: true }).first();
  if (await html.getAttribute("data-theme") !== choice) {
    // (A page set before its script has run doesn't answer yet. And right after a change of the window's size the menu
    // may have been opened for a button that stands in the header a moment later, under the open menu.)
    await expect(async () => {
      if (await html.getAttribute("data-theme") === choice) return;
      if (!await button.isVisible()) await trigger.click();
      await button.click({ timeout: 1_500 }).catch(async (error) => { await page.keyboard.press("Escape"); throw error; });
      await expect(html).toHaveAttribute("data-theme", choice, { timeout: 1_500 });
    }).toPass();
  }
  await expect(html).toHaveAttribute("data-theme", choice);
  if (await trigger.isVisible() && await trigger.getAttribute("aria-expanded") === "true") await page.keyboard.press("Escape");
  // Leave nothing transient behind: a focused button keeps its tip up.
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.mouse.move(0, 0);
  await expect(page.locator("#tip.shown")).toHaveCount(0);
}
