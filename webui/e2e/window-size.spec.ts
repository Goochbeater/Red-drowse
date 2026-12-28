import { expect, test, type Page } from "@playwright/test";
import { devUrl, preferView } from "./workbench-navigation";

// What a window of another size does to the page: a zoom, a phone that is turned, a tablet, a phone that unfolds. What
// stands where it does because of the window is there at once, and nothing lies on anything else.

async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await preferView(page, "simple");
  await page.goto(`${devUrl}/app?layoutFixture=instruments&view=simple`);
  await expect(page.getByRole("heading", { name: "Drowse Simple", exact: true })).toBeAttached({ timeout: 30_000 });
  await expect(page.locator(".page-route, .app-route.under")).toHaveCount(0, { timeout: 30_000 });
  await page.waitForTimeout(1200);
}

/** Where some things stand in each of the first frames after the window gets another size. */
async function turned(page: Page, selectors: string[], size: { width: number; height: number }): Promise<number[][]> {
  await page.evaluate((selectors) => {
    const seen: number[][] = [];
    (window as unknown as { seen: number[][] }).seen = seen;
    addEventListener("resize", () => requestAnimationFrame(function step() {
      seen.push(selectors.flatMap((selector) => { const at = document.querySelector(selector)!.getBoundingClientRect(); return [at.left, at.top, at.width].map(Math.round); }));
      if (seen.length < 40) requestAnimationFrame(step);
    }), { once: true });
  }, selectors);
  await page.setViewportSize(size);
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: number[][] }).seen.length)).toBe(40);
  return page.evaluate(() => (window as unknown as { seen: number[][] }).seen);
}
const still = (frames: number[][]) => {
  const last = frames.at(-1)!;
  // (Two frames to measure and lay out in.)
  for (const [i, frame] of frames.entries()) if (i > 2) expect(frame, `frame ${i}`).toEqual(last);
};

test("the field of an empty chat is at its place at once in a window of another size", async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  const field = page.locator(".dock");
  const before = (await field.boundingBox())!;
  still(await turned(page, [".dock", ".simple textarea"], { width: 760, height: 980 }));
  const after = (await field.boundingBox())!;
  expect(after.width).not.toBe(before.width);
  still(await turned(page, [".dock", ".simple textarea"], { width: 1280, height: 720 }));
});

test("the word that is read stays in sight, and nothing slides after the window", async ({ page }) => {
  test.slow();
  await open(page, { width: 1440, height: 900 });
  const conversation = page.getByRole("region", { name: "Conversation", exact: true }), replies = conversation.getByRole("group", { name: /^Reply\./ });
  for (const [i, question] of ["Why does ice float?", "And why is the sky blue?", "What is a lighthouse for?", "How deep is the sea?", "Who paints at night?"].entries()) {
    await page.getByRole("textbox", { name: "Message", exact: true }).fill(question);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(replies.nth(i)).toContainText("runtime fixture.", { timeout: 15_000 });
    await expect(conversation.getByRole("button", { name: "Ask again", exact: true })).toHaveCount(i + 1);
  }
  const word = replies.nth(2).locator(".w").nth(2), reading = '[aria-label^="Reading of"]';
  await word.click();
  await expect(page.locator(reading)).toBeVisible();
  await page.waitForTimeout(900);
  for (const [width, height, over] of [[1000, 760, ".dock"], [402, 874, reading], [1280, 800, ".dock"], [900, 640, ".dock"], [360, 740, reading]] as const) {
    still(await turned(page, [".dock", ".column", `${reading} .glide-thumb`], { width, height }));
    const [at, under, head] = await Promise.all([word.boundingBox(), page.locator(over).first().boundingBox(), page.locator(".dw-top").boundingBox()]);
    expect(at!.y, `${width}x${height}`).toBeGreaterThan(head!.y + head!.height + 20);
    expect(at!.y + at!.height, `${width}x${height}`).toBeLessThan(under!.y);
  }
});

test("the header's parts keep apart from a small tablet's width up", async ({ page }) => {
  await open(page, { width: 1280, height: 900 });
  const view = page.getByRole("group", { name: "View", exact: true }), kind = page.getByRole("group", { name: "Interface", exact: true }), chats = page.getByRole("button", { name: "Chats", exact: true });
  for (const width of [721, 744, 768, 799, 800, 834, 960, 1024, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const [a, b, c] = await Promise.all([chats, view, kind].map((part) => part.boundingBox()));
      return Math.min(b!.x - a!.x - a!.width, c!.x - b!.x - b!.width);
    }, { message: `${width} px wide` }).toBeGreaterThanOrEqual(14);
  }
});
