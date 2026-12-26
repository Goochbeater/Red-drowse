import { expect, test, type Page } from "@playwright/test";
import { openLayoutWorkbench, openLoom, storesUrl } from "./workbench-navigation";

const passages = (page: Page) => page.locator(".loom-page .loom[role=application]").getByRole("treeitem");
const passage = (page: Page, begins: string) => passages(page).and(page.locator(`[aria-label*=": ${begins}"]`));
const found = (page: Page) => page.locator("#loom-search-status .morph-source");
const activeNode = (page: Page) => page.evaluate(async url => (await import(url)).loomTree.active_node_id, storesUrl);

async function openSearch(page: Page) {
  await page.getByRole("button", { name: "Search every branch (/)", exact: true }).click();
}

async function seed(page: Page) {
  await openLayoutWorkbench(page);
  await openLoom(page, "Map");
  await page.evaluate(async url => {
    const { applyTreeSnapshot, loomTree, loomUiState } = await import(url);
    const make = (id: string, parent_id: string | null, text: string, role = "assistant", starred = false) => ({
      // 6.0: a generated node carries its recipe with its token rows; an authored one has no rows.
      id, parent_id, text, role, starred, role_label: null, recipe: role === "assistant" ? { steering: null, sampling: null, thinking: null, seed: null, probes: [], probe_hashes: {} } : null,
      finish_reason: "stop", aggregate_readings: {}, thinking_tokens: [],
      tokens: role === "assistant" ? (text.match(/\S+\s*/g) ?? []).map((text, raw_index) => ({ text, raw_index, token_id: id.charCodeAt(0) * 1000 + raw_index, logprob: -0.2 })) : [],
    });
    applyTreeSnapshot({
      tree_format: 2, drowse_version: "test", session_id: loomTree.session_id, model_id: loomTree.modelId,
      root_id: "search-root", active_node_id: "short", rev: loomTree.rev + 100,
      nodes: [make("search-root", null, "", "system"), make("prompt", "search-root", "Explore these paths", "user"),
        make("long", "prompt", "A long message has room to breathe and retains every token. ".repeat(12) + "The amber fox appears near the end.", "assistant", true),
        make("child", "long", "AMBER\nfox, moon"), make("short", "prompt", "A short reply.")],
      children_of: { "search-root": ["prompt"], prompt: ["long", "short"], long: ["child"], child: [], short: [] }, cast: {},
    });
    loomUiState.view = "map";
  }, storesUrl);
  await page.locator(".loom-page .loom[role=application]").getByRole("button", { name: "See all of it (0)", exact: true })
    .or(page.locator(".loom-page .ways").getByRole("button", { name: "See all of it", exact: true })).first().click();
  // (On a phone, whose map runs down the page, what follows a way not taken is a line of its own: "1 more after it".)
  await expect(passages(page)).toHaveCount(await page.evaluate(() => innerWidth < innerHeight && innerWidth < 720) ? 3 : 4);
}

test("long passages keep every word without crossing others; search navigates all branches without switching paths", async ({ page, isMobile }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await seed(page);
  const long = passage(page, "A long message");
  const child = passage(page, "AMBER");
  const more = long.getByText(/^\d+ more words$/);
  if (await more.isVisible()) { const at = (await more.boundingBox())!; await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2); }
  await expect(long).toContainText(/near\s*the\s*end/); // (Each line is a box of its own, with no space where it breaks.)
  expect((await long.boundingBox())!.height).toBeGreaterThan((await passage(page, "A short reply").boundingBox())!.height);
  await expect.poll(() => passages(page).evaluateAll(all => {
    const boxes = all.map(el => el.getBoundingClientRect());
    return boxes.some((a, i) => boxes.slice(i + 1).some(b =>
      a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1));
  })).toBe(false);
  await openSearch(page);
  const search = page.getByRole("searchbox", { name: "Search messages" });
  await expect(search).toBeFocused();
  await search.pressSequentially("amber fox", { delay: 20 });
  await expect(search).toHaveValue("amber fox");
  await expect(found(page)).toHaveText("1 of 2");
  // (A phone shows one way at a time, and goes the way a match is on; this conversation is only drawn, and can't be gone along.)
  if (isMobile) return;
  await search.press("Shift+Enter");
  await expect(found(page)).toHaveText("2 of 2");
  await expect(child).toHaveAttribute("aria-selected", "true");
  await search.press("Enter");
  await expect(found(page)).toHaveText("1 of 2");
  await expect(long).toHaveAttribute("aria-selected", "true");
  await expect(long).toBeInViewport();
  expect(await activeNode(page)).toBe("short");
  await page.getByRole("button", { name: "Next match", exact: true }).click();
  await expect(child).toHaveAttribute("aria-selected", "true");
  await expect(child).toBeInViewport();
  await search.fill("fox, moon");
  await expect(found(page)).toHaveText("1 of 1");
  await search.fill("not present anywhere");
  await expect(page.locator("#loom-search-status")).toContainText("No messages match");
  await search.fill("");
  await expect(search).toBeFocused();
  await expect(page.locator(".loom-page .passage.dim")).toHaveCount(0);
  expect(await activeNode(page)).toBe("short");
  expect(errors).toEqual([]);
});

test("search unfolds what holds a match and leaves the match in sight", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seed(page);
  const box = (await passage(page, "A long message").boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 12, { button: "right" });
  await page.getByRole("menuitem", { name: "Fold what follows", exact: true }).click();
  await expect(passages(page)).toHaveCount(3);
  await openSearch(page);
  const search = page.getByRole("searchbox", { name: "Search messages" });
  await search.fill("fox, moon");
  await expect(found(page)).toHaveText("1 of 1");
  await search.press("Enter");
  await expect(passages(page)).toHaveCount(4);
  await expect(passage(page, "AMBER")).toHaveAttribute("aria-selected", "true");
  await search.press("Escape");
  await expect(passages(page)).toHaveCount(4);
  await expect(passage(page, "AMBER")).toHaveAttribute("aria-selected", "true");
});

test("search among starred messages finds only those with a star", async ({ page }) => {
  await seed(page);
  await page.getByRole("group", { name: "Loom views", exact: true }).getByRole("button", { name: /^Starred/ }).click();
  await openSearch(page);
  const search = page.getByRole("searchbox", { name: "Search messages" });
  await search.fill("amber fox");
  await expect(found(page)).toHaveText("1 of 1");
  await search.fill("unmatched");
  await expect(page.getByRole("list", { name: "Starred conversation points" })).toContainText("No starred messages match.");
});

test("advanced filters stay explicit and the search bar fits a narrow viewport", async ({ page }) => {
  await seed(page);
  await page.setViewportSize({ width: 320, height: 900 });
  await openSearch(page);
  await page.getByRole("group", { name: "Search mode", exact: true }).getByRole("button", { name: "Filter", exact: true }).click();
  const search = page.getByRole("searchbox", { name: "Advanced filters" });
  await search.fill("starred, text:amber");
  await search.press("Enter");
  await expect(found(page)).toHaveText("1 of 1");
  await search.fill("text:");
  await search.press("Enter");
  await expect(search).toHaveAttribute("aria-invalid", "true");
  const fits = await page.locator(".loom-page .search").evaluate(element => element.scrollWidth <= element.clientWidth + 2);
  expect(fits).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
});
