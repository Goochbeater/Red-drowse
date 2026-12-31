import { expect, test, type Page } from "@playwright/test";
import { arrived, devUrl, downloadButton, preferView } from "./workbench-navigation";

// A page loaded again with a chat open (issue 16): from its first moment it says what is being opened, its river shows
// how far that is, and then the chat is back.

test.skip(({ browserName }) => browserName === "webkit", "The worker fixture needs OPFS, which headless WebKit rejects.");

const message = (page: Page) => page.getByRole("textbox", { name: "Message", exact: true });
const away = (page: Page) => expect(page.locator(".page-route, .app-route.under")).toHaveCount(0, { timeout: 30_000 });

async function openSlow(page: Page): Promise<void> {
  await preferView(page, "simple");
  await page.goto(`${devUrl}/app?fixture=1&fixtureLoad=slow&view=simple`);
  await downloadButton(page).click();
  await away(page);
  await expect(message(page)).toBeVisible();
}

/** Everything the opening screen said and showed, from its first moment to its last. */
async function watched(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const seen: { title: string; line: string; now: number | null }[] = (window as any).__seen = [];
    const look = () => {
      const room = document.querySelector(".reopening");
      if (room) seen.push({ title: room.querySelector("h1, h2")?.textContent?.trim() ?? "", line: room.querySelector(".line")?.textContent?.trim() ?? "", now: room.querySelector("[role=progressbar]") ? Number(room.querySelector("[role=progressbar]")!.getAttribute("aria-valuenow")) : null });
      requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
}

test("a reload names the model and what it opens, shows how far it is, and brings the chat back", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await openSlow(page);
  await message(page).fill("Why does ice float?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ask again", exact: true })).toHaveCount(1, { timeout: 15_000 });
  await page.waitForTimeout(800);

  await watched(page);
  await page.reload();
  const bar = page.getByRole("progressbar", { name: /^How much of .+ is loaded$/ });
  await expect(bar).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText("Opening your chat.", { exact: true })).toBeVisible();
  await away(page);
  await expect(page.getByRole("region", { name: "Conversation", exact: true })).toContainText("Why does ice float?");

  const seen: { title: string; line: string; now: number | null }[] = await page.evaluate(() => (window as any).__seen);
  expect(seen.length).toBeGreaterThan(20);
  expect(seen.filter(({ title, line }) => !title || !line), "never a name with nothing under it").toEqual([]);
  expect(new Set(seen.map(({ title }) => title)).size).toBe(1);
  const shares = seen.flatMap(({ now }) => now === null ? [] : [now]);
  expect(shares).toEqual([...shares].sort((a, b) => a - b));
  expect(new Set(shares).size).toBeGreaterThan(5);
  expect(errors).toEqual([]);
});

test("what is typed while a new chat comes back is in its field afterwards", async ({ page }) => {
  await openSlow(page);
  await page.reload();
  const first = page.getByRole("textbox", { name: "First message", exact: true });
  await first.fill("What is a tide?", { timeout: 15_000 });
  await away(page);
  await expect(message(page)).toHaveValue("What is a tide?");
});

test("the page of chats shows how far the one it opens is", async ({ page }) => {
  await openSlow(page);
  await page.goto(`${devUrl}/app?fixture=1&fixtureLoad=slow&view=simple`);
  await page.getByRole("button", { name: "New chat", exact: true }).click();
  const bar = page.getByRole("progressbar", { name: "How much of the model is loaded", exact: true });
  await expect(bar).toBeVisible();
  await expect.poll(async () => Number(await bar.getAttribute("aria-valuenow"))).toBeGreaterThan(30);
  await away(page);
  await expect(message(page)).toBeVisible();
});

test("the technical view comes back the same way", async ({ page }) => {
  await preferView(page);
  await page.goto(`${devUrl}/app?fixture=1&fixtureLoad=slow`);
  await downloadButton(page).click();
  await arrived(page);
  await page.reload();
  await expect(page.getByRole("progressbar", { name: /^How much of .+ is loaded$/ })).toBeVisible({ timeout: 15_000 });
  await arrived(page);
});
