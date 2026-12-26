import { expect, test, type Page } from "@playwright/test";
import { openLayoutWorkbench, openLoom, storesUrl } from "./workbench-navigation";

// The loom's camera. A tall phone reads one column of the way being read; a wider window sees a map,
// which stays at the zoom it was left at until all of it is asked for again.

test.use({ hasTouch: true });

const openMap = (page: Page) => openLoom(page, "Map");
const loom = (page: Page) => page.locator(".loom-page .loom[role=application]");
const passages = (page: Page) => loom(page).getByRole("treeitem");
const reading = (page: Page) => passages(page).and(page.locator('[aria-label*=": Alternative 0."]'));
const zoomOf = (page: Page) => loom(page).locator(".ground").evaluate(el => Number((el as HTMLElement).style.getPropertyValue("--z")));

async function leaveLoom(page: Page) {
  await page.getByRole("button", { name: "Back to the conversation", exact: true }).click();
  await expect(loom(page)).toHaveCount(0);
}

async function seeAll(page: Page) {
  await loom(page).getByRole("button", { name: "See all of it (0)", exact: true }).click();
}

async function seed(page: Page, count = 3) {
  await openLayoutWorkbench(page);
  await page.evaluate(async ({ url, count }) => {
    const { applyTreeSnapshot, loomTree, loomUiState } = await import(url);
    const make = (id: string, parent_id: string | null, text: string, role = "assistant") => ({
      // 6.0: a generated node carries its recipe with its token rows; an authored one has no rows.
      id, parent_id, text, role, starred: false, role_label: null, recipe: role === "assistant" ? { steering: null, sampling: null, thinking: null, seed: null, probes: [], probe_hashes: {} } : null,
      finish_reason: "stop", aggregate_readings: {}, thinking_tokens: [],
      tokens: role === "assistant" ? (text.match(/\S+\s*/g) ?? []).map((text, raw_index) => ({ text, raw_index, token_id: (Number(id.split("-")[1]) || 0) * 1000 + raw_index, logprob: -0.2 })) : [],
    });
    const replies = Array.from({ length: count }, (_, i) => make(`reply-${i}`, "prompt",
      `Alternative ${i}. ` + "Long replies should fit comfortably on a phone without losing branch context. ".repeat(8)));
    applyTreeSnapshot({
      tree_format: 2, drowse_version: "test", session_id: loomTree.session_id, model_id: loomTree.modelId,
      root_id: "root", active_node_id: "reply-0", rev: loomTree.rev + 100,
      nodes: [make("root", null, "", "system"), make("prompt", "root", "Explore the possibilities.", "user"), ...replies],
      children_of: { root: ["prompt"], prompt: replies.map(node => node.id), ...Object.fromEntries(replies.map(node => [node.id, []])) }, cast: {},
    });
    loomUiState.view = "map";
  }, { url: storesUrl, count });
  await openMap(page);
  await expect(loom(page)).toBeVisible();
}

/** The passage being read is on the screen, and not cut at either side. */
async function expectReading(page: Page) {
  await expect.poll(() => reading(page).evaluate((el) => {
    const box = el.getBoundingClientRect(), view = el.closest(".loom")!.getBoundingClientRect();
    return box.left >= view.left - 1 && box.right <= view.right + 1 && box.top < view.bottom && box.bottom > view.top;
  })).toBe(true);
}

/** All of it: every passage of the tree inside the loom. */
async function expectAll(page: Page, count: number) {
  await expect(passages(page)).toHaveCount(count);
  await expect.poll(() => loom(page).evaluate((host) => {
    const view = host.getBoundingClientRect();
    return [...host.querySelectorAll('[role="treeitem"]')].every((el) => {
      const box = el.getBoundingClientRect();
      return box.left >= view.left - 1 && box.right <= view.right + 1 && box.top >= view.top - 1 && box.bottom <= view.bottom + 1;
    });
  })).toBe(true);
}

test("Loom opens on what is being read and keeps it through phone rotation", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 440, height: 796 });
  await seed(page);
  await expectReading(page);
  for (const viewport of [{ width: 844, height: 390 }, { width: 440, height: 796 }]) {
    await page.setViewportSize(viewport);
    await expectReading(page);
  }
  await leaveLoom(page);
  await openMap(page);
  await expectReading(page);
});

test("a tall phone's column follows the window when it narrows", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 440, height: 796 });
  await seed(page);
  await expectReading(page);
  await page.setViewportSize({ width: 320, height: 568 });
  await expectReading(page);
});

test("manual zoom survives resizing and See all frames the whole loom on a phone on its side", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 844, height: 390 });
  await seed(page, 1);
  await seeAll(page);
  await expectAll(page, 2);
  const fitted = await zoomOf(page);
  await loom(page).focus();
  await page.keyboard.press("+");
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(fitted * 1.2);
  const zoom = await zoomOf(page);
  await page.setViewportSize({ width: 932, height: 430 });
  await expect.poll(() => zoomOf(page)).toBeCloseTo(zoom, 2);
  await seeAll(page);
  await expectAll(page, 2);
});

test("on a wide screen manual zoom survives resizing and See all restores the framing", async ({ page }) => {
  // The desktop half of the phone test above.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await seed(page, 3);
  await seeAll(page);
  await expectAll(page, 4);
  const fitted = await zoomOf(page);
  await loom(page).getByRole("button", { name: "Nearer (+)", exact: true }).click();
  await expect.poll(() => zoomOf(page)).toBeGreaterThan(fitted * 1.2);
  const zoom = await zoomOf(page);
  for (const viewport of [{ width: 1024, height: 700 }, { width: 1440, height: 900 }]) {
    await page.setViewportSize(viewport);
    await expect.poll(() => zoomOf(page)).toBeCloseTo(zoom, 2);
  }
  await seeAll(page);
  await expectAll(page, 4);
});

test("large Loom releases its passages while hidden and restores every branch", async ({ page }) => {
  test.setTimeout(90_000);
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
  await seed(page, 60);
  // Only what is near the screen is drawn.
  await expect.poll(() => passages(page).count()).toBeGreaterThan(0);
  expect(await passages(page).count()).toBeLessThan(61);
  for (let i = 0; i < 4; i++) {
    await leaveLoom(page);
    await expect(passages(page)).toHaveCount(0);
    await openMap(page);
    await expect(reading(page)).toBeInViewport();
  }
  await seeAll(page);
  await expect(passages(page)).toHaveCount(61);
  const snapshot = await page.evaluate(async url => (await import(url)).currentLoomTreeSnapshot(), storesUrl);
  expect(snapshot.nodes).toHaveLength(62);
  expect(snapshot.nodes.find((node: { id: string }) => node.id === "reply-59").tokens).toHaveLength(98);
  expect(errors).toEqual([]);
});
