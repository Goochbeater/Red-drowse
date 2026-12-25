import { expect, test } from "@playwright/test";
import { devUrl } from "./workbench-navigation";

test.describe("Simple mode, Word Reading, Tidy Loom, and 3D Globe", () => {
  test("chat, word reading tabs, word replacement fork, steer, share, loom, globe, and Simple/Technical shared state", async ({
    page,
  }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));

    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto(`${devUrl}/app?layoutFixture=instruments&view=simple`);
    await expect(page.locator(".simple-shell")).toBeVisible();

    // Opening screen shows prompt starters and composer
    const starters = page.locator(".prompt-chip");
    expect(await starters.count()).toBeGreaterThanOrEqual(3);
    await starters.first().click();

    // Wait for assistant reply with clickable tokens and turn bar
    await expect(page.locator(".model-turn .tok").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".model-turn .turn-bar").first()).toBeVisible({ timeout: 15_000 });

    // Record chat column width before opening Word Reading (desktop zero-reflow check)
    const widthBefore = await page.locator(".track").evaluate((el) => el.getBoundingClientRect().width);

    // Click a word to open Word Reading
    await page.locator(".model-turn .tok").nth(1).click();
    await expect(page.locator(".reading-pane")).toBeVisible();

    // Column width must not change when Word Reading slides beside it on desktop
    const widthAfter = await page.locator(".track").evaluate((el) => el.getBoundingClientRect().width);
    expect(Math.abs(widthAfter - widthBefore)).toBeLessThan(2);

    // Check all 4 reading views in Word Reading
    const reading = page.locator(".reading-pane");
    await expect(reading.getByRole("button", { name: "Instead", exact: true })).toHaveAttribute("aria-pressed", "true");
    await reading.getByRole("button", { name: "Layers", exact: true }).click();
    await expect(reading.getByRole("button", { name: "Layers", exact: true })).toHaveAttribute("aria-pressed", "true");
    await reading.getByRole("button", { name: "Neurons", exact: true }).click();
    await expect(reading.getByRole("button", { name: "Neurons", exact: true })).toHaveAttribute("aria-pressed", "true");
    await reading.getByRole("button", { name: "Attention", exact: true }).click();
    await expect(reading.getByRole("button", { name: "Attention", exact: true })).toHaveAttribute("aria-pressed", "true");

    // Return to Instead and close via Escape
    await reading.getByRole("button", { name: "Instead", exact: true }).click();
    await page.keyboard.press("Escape");
    await expect(page.locator(".reading-pane")).toHaveCount(0);

    // Open Steer popover and verify controls + dismiss
    await page.locator(".steer-btn").click();
    await expect(page.locator(".steer-pane")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".steer-pane")).toHaveCount(0);

    // Open Share dialog and verify copy/image controls
    await page.locator(".model-turn .turn-bar button", { hasText: "Share" }).first().click();
    await expect(page.locator(".share-pane")).toBeVisible();
    await expect(page.locator(".share-pane canvas")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".share-pane")).toHaveCount(0);

    // Switch to Tidy Loom view and verify nodes render
    await page.locator("header .top-pill", { hasText: "Loom" }).click();
    await expect(page.locator(".loom-stage")).toBeVisible();
    await expect(page.locator(".loom-stage .node-card").first()).toBeVisible();

    // Switch to 3D Immersive Globe and back to Chat
    await page.locator(".loom-stage button", { hasText: "Globe" }).click();
    await expect(page.locator(".globe-stage")).toBeVisible();
    await expect(page.locator(".globe-stage .g-card").first()).toBeVisible();
    await page.locator(".globe-stage button", { hasText: "Open in chat" }).click();
    await expect(page.locator(".chat-scroll")).toBeVisible();

    // Switch to Technical mode and verify conversation is preserved
    await page.locator('.mode-switch button', { hasText: "Technical" }).click();
    await expect(page.locator(".dw-main")).toBeVisible();
    await expect(page.locator(".dw-turn").first()).toBeVisible();

    // Switch back to Simple mode
    await page.locator('.mode-switch button', { hasText: "Simple" }).click();
    await expect(page.locator(".simple-shell")).toBeVisible();
    await expect(page.locator(".model-turn").first()).toBeVisible();

    expect(errors).toEqual([]);
  });

  test("phone viewport renders Word Reading as bottom sheet without horizontal overflow", async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(`${devUrl}/app?layoutFixture=instruments&view=simple`);
    await expect(page.locator(".simple-shell")).toBeVisible();
    await page.locator(".prompt-chip").first().click();
    await expect(page.locator(".model-turn .tok").first()).toBeVisible({ timeout: 15_000 });
    await expect(page.locator(".model-turn .turn-bar").first()).toBeVisible({ timeout: 15_000 });

    await page.locator(".model-turn .tok").first().click();
    await expect(page.locator(".reading-sheet .reading-pane")).toBeVisible();

    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    expect(overflow).toBeLessThanOrEqual(1);
  });
});
