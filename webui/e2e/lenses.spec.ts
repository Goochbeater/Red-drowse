import { expect, test, type Page } from "@playwright/test";
import { arrived, downloadButton, composer, devUrl, everyModel, openLayoutWorkbench, selectRoom, sendMessage, sourceUrl } from "./workbench-navigation";

// drowse 6.0's two lenses in the browser: the S lens reads a layer as input tokens, the R lens as
// output words. The Lens room reads both at a token (the layout fixture's token anatomy, through
// the tiny gemma3 model's S lens at out {0,1} and R lens at out {0,1}, mid {1,3}); the Artifacts
// room's Lenses section is drowse's 2x2 (LensQuad, no fit form) with the hosted pack recovery rows;
// a first run offers the S lens and units beside the R lens, on the model's row.

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.setViewportSize({ width: 1280, height: 900 });
});

/** Each layer's row of the Lens room's table: [layer, S read, R say]. */
const layerRows = (page: Page) => page.getByRole("table", { name: "Each layer through both lenses", exact: true })
  .getByRole("row").filter({ has: page.getByRole("rowheader") })
  .evaluateAll(rows => rows.map(row => [...row.querySelectorAll('th, td, [role="rowheader"], [role="cell"]')].map(cell => cell.textContent!.trim())));

test("the Lens room reads each layer through the S and R lenses", async ({ page }) => {
  await openLayoutWorkbench(page, "instruments");
  await sendMessage(page, "Read me through both lenses.");
  await selectRoom(page, "Lens");
  const table = page.getByRole("table", { name: "Each layer through both lenses", exact: true });

  // Every layer at every position, with one cell chosen; both lenses side by side at its token.
  const grid = page.getByRole("grid", { name: "The lens at every layer and position", exact: true });
  const cell = page.getByRole("region", { name: "The chosen cell", exact: true });
  await expect(grid).toBeVisible();
  await expect(cell).toContainText(/L\d after /);
  await page.getByRole("button", { name: /^Both lenses at this token/ }).click();
  await expect(table.getByRole("columnheader")).toHaveText(["", "Reads S lens", "Says R lens"]);
  const check = async () => {
    await expect.poll(async () => (await layerRows(page)).map(([layer]) => layer)).toEqual(["L3", "L2", "L1", "L0"]);
    // (Deepest first.)
    const [l3, l2, l1, l0] = await layerRows(page);
    // The S lens covers L0 and L1 here; the R lens L0, L1 and L3.
    for (const read of [l0[1], l1[1], l0[2], l1[2], l3[2]]) expect(read).not.toBe("–");
    expect([l2[1], l3[1], l2[2]]).toEqual(["–", "–", "–"]);
  };
  await check();
  const last = await layerRows(page);

  // At another token: the same reads, of that token (the fixture replays a reply as bytes, so
  // another position reads differently).
  const where = cell.getByText(/^Position \d+ of \d+/);
  const before = await where.textContent();
  await grid.getByRole("gridcell", { name: /^Token: / }).nth(8).click();
  await expect(where).not.toHaveText(before!);
  await expect.poll(() => layerRows(page)).not.toEqual(last);
  await check();
});

test("a cell of the lens tells what led to it, and draws it over the grid", async ({ page }) => {
  await openLayoutWorkbench(page, "instruments");
  await sendMessage(page, "Read me through both lenses.");
  await selectRoom(page, "Lens");
  const grid = page.getByRole("grid", { name: "The lens at every layer and position", exact: true }), led = page.getByRole("region", { name: "What led to it", exact: true });
  await expect(grid).toBeVisible();
  await expect(led).toContainText("logits over an average token");

  // The parts add up to the box's logit, to a tenth of a logit for each.
  const number = (text: string): number => Number(text.replace("−", "-").replace("+", ""));
  const parts = (await led.locator("dl > div dd:last-child").allTextContents()).map(number), above = number((await led.locator("h3 .meta").textContent())!.split(" ")[0]);
  expect(Math.abs(parts.reduce((a, b) => a + b, 0) - above)).toBeLessThan(0.05 * (parts.length + 2));

  // The units of the list stand in the grid; pointing at one there marks it here.
  const units = led.getByRole("button", { expanded: false }).filter({ has: page.locator(".uid") }), stands = page.locator(".traces .stand");
  await expect.poll(() => stands.count()).toBeGreaterThan(0);
  await units.first().hover();
  await expect(page.locator(".traces .stand.on")).toHaveCount(1);
  await units.first().click();
  await expect(led.getByText(/^Fired at /)).toBeVisible();

  // Fewer steps back, another trace.
  const one = led.getByRole("group", { name: "Steps back", exact: true }).getByRole("button", { name: "1", exact: true });
  await one.click();
  await expect(led).toHaveAttribute("aria-busy", "false");
  await expect(one).toHaveAttribute("aria-pressed", "true");

  // Another cell, and from a unit to its page.
  const said = await led.locator("h3 .meta").textContent();
  await grid.getByRole("gridcell", { name: /, L1: / }).nth(4).click();
  await expect.poll(async () => (await led.getAttribute("aria-busy")) === "false" && (await led.locator("h3 .meta").textContent()) !== said).toBe(true);
  await expect(page.locator(".peek")).toHaveCount(0);
  if (await units.count()) {
    await units.first().click();
    await led.getByRole("button", { name: "Open unit" }).click();
    await expect(page).toHaveURL(/#\/units/);
  }
});

test("the four lenses show what is loaded and offer the missing packs", async ({ page }) => {
  const lenses = page.getByRole("region", { name: "Lenses", exact: true });
  const quad = lenses.getByRole("region", { name: "The four lenses", exact: true });
  const missing = (name: string) => lenses.getByText(`No ${name} pack is loaded. Open Models to download or update the compatible pack, then reopen the model. Your chats stay saved.`, { exact: true });
  const open = async (fixture: string) => {
    await page.goto(`${devUrl}/app?layoutFixture=${fixture}#/artifacts/lenses`);
    await expect(quad).toBeVisible();
    await expect(quad.getByRole("heading", { level: 2 })).toHaveText(["S-lens", "R-lens"]);
    // The hosted section draws drowse's grid without its local fit.
    await expect(page.getByRole("main")).not.toContainText(/Fit locally|Lens fit progress|Documents fitted/);
  };

  // No pack: every lens empty, and both packs offered.
  await open("1");
  await expect(lenses).toContainText("none prepared");
  await expect(quad.getByRole("img", { name: "No S-lens", exact: true })).toHaveCount(2);
  await expect(quad.getByRole("img", { name: "No R-lens", exact: true })).toHaveCount(2);
  await expect(missing("R lens")).toBeVisible();
  await expect(missing("S lens")).toBeVisible();
  await expect(lenses.getByRole("button", { name: "Open Models", exact: true })).toHaveCount(2);

  // The R pack loaded: R holds its out layers and is in use; only the S pack is offered.
  await open("instruments");
  await expect(lenses).toContainText("R in use");
  await expect(quad.getByRole("img", { name: "Holds L0–L1", exact: true })).toBeVisible();
  await expect(quad.getByRole("img", { name: "No mid site", exact: true })).toBeVisible();
  await expect(quad.getByRole("button", { name: /^fixture-jlens 64 documents/ })).toHaveAttribute("aria-pressed", "true");
  await expect(missing("R lens")).toHaveCount(0);
  await expect(missing("S lens")).toBeVisible();

  // A base model reads with the R lens alone: no S pack is offered.
  await open("base");
  await expect(missing("R lens")).toBeVisible();
  await expect(missing("S lens")).toHaveCount(0);
});

test("a first run offers the S lens and units, and units bring their lenses", async ({ page }) => {
  await page.goto(`${devUrl}/app?layoutFixture=setup&fixtureInstruments=1`);
  await expect(downloadButton(page)).toBeVisible();
  await everyModel(page);
  await page.getByRole("button", { name: "Qwen3 1.7B fixture: more about it", exact: true }).click();
  const models = page.getByRole("region", { name: "Models", exact: true });
  const tool = (name: string) => models.locator(".tool").filter({ has: page.locator("b", { hasText: new RegExp(`^${name}$`) }) });
  const sLens = models.getByRole("switch", { name: "Download early layers with it", exact: true });
  const units = models.getByRole("switch", { name: "Download neurons with it", exact: true });
  // The R lens comes with an instruct model; S and units start chosen beside it.
  await expect(tool("Layers")).toContainText("1.0 KB");
  await expect(models.getByRole("switch", { name: "Download layers with it", exact: true })).toHaveCount(0);
  await expect(tool("Early layers")).toContainText("What the first layers have read");
  await expect(tool("Early layers")).toContainText("2.0 KB");
  await expect(tool("Neurons")).toContainText("3.0 KB");
  await expect(sLens).toBeChecked();
  await expect(units).toBeChecked();

  // Units read through the S lens: dropping it drops units, and choosing units chooses it again.
  await sLens.click();
  await expect(sLens).not.toBeChecked();
  await expect(units).not.toBeChecked();
  await units.click();
  await expect(units).toBeChecked();
  await expect(sLens).toBeChecked();
  await units.click();
  await expect(units).not.toBeChecked();
  await expect(sLens).toBeChecked();
  await units.click();
  await expect(units).toBeChecked();

  await page.goBack();
  await downloadButton(page).click();
  await arrived(page);
  expect(await page.evaluate(async url => (await import(url)).getHostedController().snapshot.installedPackIds, sourceUrl("lib/runtime/registry.ts")))
    .toEqual(["fixture-jlens", "fixture-slens", "fixture-units"]);
});
