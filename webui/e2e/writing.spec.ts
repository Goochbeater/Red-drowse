import { expect, test, type Page } from "@playwright/test";
import { devUrl } from "./workbench-navigation";

// The page of a base model in Simple, over the in-page fixture model: a text that the model goes on with, and nothing of a chat.

const BEGINNING = "The lighthouse keeper had not slept";
const text = (page: Page) => page.getByRole("textbox", { name: "Text", exact: true });
const press = (page: Page, name: string) => page.getByRole("button", { name, exact: true }).click();
const written = (page: Page) => page.getByRole("button", { name: "Another way", exact: true });

async function open(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto(`${devUrl}/app?layoutFixture=base&view=simple`);
  await expect(text(page)).toBeAttached({ timeout: 30_000 });
}
async function goOn(page: Page) {
  const before = await text(page).inputValue();
  await press(page, "Continue");
  await expect(written(page)).toBeVisible({ timeout: 15_000 });
  await expect(text(page)).not.toHaveValue(before);
  const now = await text(page).inputValue();
  expect(now.startsWith(before)).toBe(true);
  return now;
}

test("a base model goes on with the text, which can be taken back and written another way", async ({ page }) => {
  await open(page);
  await expect(page.getByRole("button", { name: "Continue", exact: true })).toBeDisabled();
  await expect(page.getByRole("textbox")).toHaveCount(1);

  await text(page).fill(BEGINNING);
  const first = await goOn(page);
  await press(page, "Take back");
  await expect(text(page)).toHaveValue(BEGINNING);
  await press(page, "Bring back");
  await expect(text(page)).toHaveValue(first);

  await press(page, "Another way");
  await expect(page.getByRole("button", { name: "2 of 2", exact: true })).toBeVisible({ timeout: 15_000 });
  await press(page, "The way before");
  await expect(text(page)).toHaveValue(first);

  // What is written in the middle takes the readings after it along, for they were of another text.
  const read = page.locator(".writing [data-r]");
  expect(await read.count()).toBeGreaterThan(0);
  await text(page).evaluate((field: HTMLTextAreaElement) => { field.focus(); field.setSelectionRange(3, 3); });
  await page.keyboard.type(" old");
  await expect(text(page)).toHaveValue(first.replace("The", "The old"));
  await expect(read).toHaveCount(0);
});

test("three ways on are written to choose from, and one of them joins the text", async ({ page }) => {
  await open(page);
  await text(page).fill(BEGINNING);
  await press(page, "3 ways");
  const ways = page.getByRole("group", { name: "Ways on", exact: true });
  await expect(ways.getByRole("button", { name: "None of these", exact: true })).toBeInViewport({ timeout: 20_000 });
  await expect(ways.getByRole("button")).toHaveCount(4);
  await expect(text(page)).toHaveValue(BEGINNING);
  const second = ways.getByRole("button").nth(1), said = (await second.getAttribute("aria-label"))!;
  await second.click();
  await expect(ways).toHaveCount(0);
  await expect.poll(async () => (await text(page).inputValue()).replace(/\s+/g, " ")).toContain(said.replace(/\s+/g, " "));
});

test("what is steered can be held against the same without it", async ({ page }) => {
  await open(page);
  await text(page).fill(BEGINNING);
  await press(page, "Steer");
  await page.getByRole("textbox", { name: "Find something to turn", exact: true }).fill("L0n20");
  const dial = page.getByRole("region", { name: "Steer what it writes next", exact: true }).getByRole("slider", { name: "Less or more of this", exact: true });
  await dial.focus();
  await dial.press("ArrowRight");
  await dial.press("ArrowRight");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Stop steering by L0n20", exact: true })).toBeVisible();
  const steered = await goOn(page);
  await press(page, "More");
  await page.getByRole("menuitem", { name: "Compare without steering", exact: true }).click();
  const which = page.getByRole("group", { name: "Which text", exact: true });
  await expect(which).toBeVisible({ timeout: 20_000 });
  await which.getByRole("button", { name: "Steered", exact: true }).click();
  await expect(text(page)).toHaveValue(steered);
});

test("its words go to the loom and back, and it is written on from a word there", async ({ page }) => {
  await open(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await text(page).fill(BEGINNING);
  await goOn(page);
  const flies = page.locator(".crossing > span"), passage = page.locator(".loom .passage.on").last();
  await press(page, "Loom");
  await expect(flies.first()).toBeAttached();
  await expect(flies).toHaveCount(0);
  await expect(passage.locator(".lines")).toBeVisible();
  // A word of what the model wrote: what is written from here on comes after it.
  const at = await passage.locator(".column > div").first().evaluate((line) => { const range = document.createRange(), node = line.firstChild!, { index, 0: word } = [...node.nodeValue!.matchAll(/\S+/g)][2]; range.setStart(node, index); range.setEnd(node, index + word.length); const box = range.getBoundingClientRect(); return { x: box.left + box.width / 2, y: box.top + box.height / 2, before: node.nodeValue!.slice(0, index + word.length).trim() }; });
  await page.mouse.click(at.x, at.y);
  await expect(page.locator(".fork")).toBeVisible();
  await press(page, "Write here");
  await expect(flies).toHaveCount(0);
  await expect(text(page)).toHaveValue(new RegExp(`${at.before.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  await expect(text(page)).toBeFocused();
  await expect(page.getByRole("button", { name: "Bring back", exact: true })).toBeVisible();
});

test("by keys alone the text is written, gone on with, stopped and taken back", async ({ page }) => {
  await open(page);
  await page.locator("body").press("T");
  await expect(text(page)).toBeFocused();
  await page.keyboard.type(BEGINNING.slice(1));
  await expect(text(page)).toHaveValue(BEGINNING);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(written(page)).toBeVisible({ timeout: 15_000 });
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text(page)).toHaveValue(BEGINNING);
  await page.getByRole("button", { name: "Bring back", exact: true }).press("Enter");
  await expect(text(page)).not.toHaveValue(BEGINNING);
  await expect(text(page)).toBeFocused();
});

test("nothing on a base model's page or in its lists is a chat, and on a phone its row is one row", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 812 });
  await open(page);
  await text(page).fill(BEGINNING);
  await goOn(page);
  await press(page, "Another way");
  await expect(page.getByRole("button", { name: "2 of 2", exact: true })).toBeVisible({ timeout: 15_000 });
  const middles = await page.locator(".writing .acts > *").evaluateAll((all) => all.map((one) => { const { top, height } = one.getBoundingClientRect(); return Math.round(top + height / 2); }));
  expect(Math.max(...middles) - Math.min(...middles)).toBeLessThanOrEqual(2);
  await expect(page.locator("body")).not.toContainText(/\bchats?\b|\bmessage\b|\banswer/i);
  await page.getByRole("button", { name: "Saved", exact: true }).click();
  const saved = page.getByRole("dialog", { name: "Saved", exact: true });
  await expect(saved.getByRole("button", { name: "New text", exact: true })).toBeVisible();
  await expect(saved).not.toContainText(/\bchats?\b/i);
});
