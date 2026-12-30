import { everyModel, setAppearance, settle } from "./workbench-navigation";
import AxeBuilder from "@axe-core/playwright";
import { expect, test, type Page } from "@playwright/test";
import { resolve } from "node:path";

async function home(page: Page, installed = true) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://127.0.0.1:4176/outside-the-workbench");
  await page.evaluate(async ({ moduleUrl, installed }) => {
    const [{ default: HostedApp }, { mount, unmount }] = await Promise.all([import(moduleUrl), import("/e2e/svelte-runtime.ts")]);
    const models = ["Gemma 3 1B", "Gemma 3 4B", "Qwen3 0.6B", "Qwen3 1.7B", "GPT-2", "Pythia 410M", "Pythia 1.4B", "Qwen3 0.6B Base"].map((name, index) => ({
      id: `model-${index}`, modelId: name.toLowerCase().replaceAll(" ", "-"), modelType: index < 4 ? "chat" : "base",
      name, catalogAvailable: true, tier: "fastest", sourceUrl: "https://example.com",
      license: name.startsWith("Gemma")
        ? { name: "Gemma", url: `https://huggingface.co/stdlogits/drowse-web-gemma3-${index}/blob/${"a".repeat(40)}/GEMMA-TERMS.html`, notice: "Gemma is provided under and subject to the Gemma Terms of Use found at ai.google.dev/gemma/terms" }
        : { name: "Apache-2.0", url: `https://huggingface.co/stdlogits/drowse-web-fixture/blob/${"a".repeat(40)}/LICENSE.model`, notice: null },
      size: "2.28 GB", context: "Short conversations", contextTokens: 2048, fit: "eligible", reason: "Device memory is uncertain.", language: "English",
      installed: installed && [0, 3, 4].includes(index), setupComplete: installed && [0, 3, 4].includes(index),
      modelDownloadBytes: 2_000_000_000, firstRunBytes: 2_280_000_000, remainingDownloadBytes: installed && [0, 3, 4].includes(index) ? 0 : 2_280_000_000,
      firstRunPacks: [],
    }));
    let snapshot = {
      phase: "supported", headline: "Ready", detail: "Ready", checks: [], models,
      download: { available: true, phase: "idle", reason: "Ready" },
      runtime: { available: true, phase: "unloaded", reason: "Ready" }, storage: { persisted: true },
    };
    const listeners = new Set<(snapshot: unknown) => void>();
    let settle: () => void;
    let reject: (error: Error) => void;
    const calls: Array<{ id: string; options: unknown }> = [];
    const opens: Array<{ id: string; options: unknown }> = [];
    const emit = (patch: object) => { snapshot = { ...snapshot, ...patch }; listeners.forEach(listener => listener(snapshot)); };
    const fixture = {
      calls, opens, get snapshot() { return snapshot; }, emit,
      model: (index: number, patch: object) => emit({ models: snapshot.models.map((model, i) => i === index ? { ...model, ...patch } : model) }),
      progress: (bytesReceived: number, extra = {}) => emit({ download: { ...snapshot.download, phase: "downloading", progress: {
        modelVariantId: calls.at(-1)!.id, bytesTotal: 2_280_000_000, bytesReceived,
        files: [], throughputBytesPerSecond: 10_000_000, etaSeconds: null, calculatingEta: false,
        stalled: false, offline: false, resumable: true, ...extra,
      } } }),
      finish: () => {
        fixture.model(Number(calls.at(-1)!.id.split("-")[1]), { installed: true, setupComplete: true, remainingDownloadBytes: 0 });
        emit({ download: { ...snapshot.download, phase: "installed" } }); settle();
      },
      fail: () => { emit({ download: { ...snapshot.download, phase: "failed", reason: "Connection lost. Try again." } }); reject(new Error("Connection lost. Try again.")); },
    };
    (window as any).downloads = fixture;
    const controller = {
      current: () => snapshot,
      subscribe: (listener: (snapshot: unknown) => void) => { listeners.add(listener); listener(snapshot); return () => listeners.delete(listener); },
      capabilities: () => ({ signals: { appleMobile: false } }), check: async () => {}, retryPersistence: async () => true,
      download: (id: string, options: unknown) => {
        calls.push({ id, options });
        emit({ download: { available: true, phase: "requesting_persistence", reason: "Preparing", modelVariantId: id } });
        return new Promise<void>((resolve, fail) => { settle = resolve; reject = fail; });
      },
      setOptionalPackSelected() {}, deleteModel: async () => {},
      cancelDownload: async () => { emit({ download: { ...snapshot.download, phase: "paused" } }); settle(); },
      open: async (id: string, options: unknown) => { opens.push({ id, options }); },
    };
    document.body.replaceChildren();
    const target = document.createElement("div"); document.body.append(target);
    // The Models page: a first visit where nothing is installed, a later one otherwise.
    const show = () => mount(HostedApp, { target, props: { controller, firstRun: !installed } });
    let shown = show();
    Object.assign(fixture, { reopen: () => { void unmount(shown); shown = show(); } });
  }, { moduleUrl: `/@fs/${resolve("src/hosted/ui/HostedApp.svelte")}`, installed });
  await everyModel(page);
}

const row = (page: Page, name: string) => page.getByRole("listitem").filter({ has: page.getByRole("button", { name: new RegExp(`^${name}: `) }) });
const get = (page: Page, name: string) => row(page, name).getByRole("button", { name: "Download", exact: true });
/** The chosen model's own part at the head of the page. */
const arrival = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const progress = (page: Page, name: string) => page.getByRole("progressbar", { name: `How much of ${name} has come` });
const log = (page: Page) => page.evaluate(() => ({ calls: (window as any).downloads.calls, opens: (window as any).downloads.opens }));

test("one press downloads in place, verifies before ready, and opens the model when it is here", async ({ page }, testInfo) => {
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await home(page);
  await expect(row(page, "Gemma 3 4B")).toContainText("2.3 GB");
  await get(page, "Gemma 3 4B").click();
  await expect(progress(page, "Gemma 3 4B")).toBeVisible();
  await expect(arrival(page, "Gemma 3 4B")).toContainText("Starting");
  await everyModel(page);
  await expect(row(page, "Gemma 3 4B").getByRole("button", { name: "Pause", exact: true })).toBeDisabled();
  await expect(get(page, "Qwen3 0.6B")).toBeDisabled();
  await page.evaluate(() => (window as any).downloads.progress(570_000_000));
  await expect(row(page, "Gemma 3 4B")).toContainText("25% of 2.3 GB");
  await row(page, "Gemma 3 4B").screenshot({ path: testInfo.outputPath("inline-progress.png") });
  // Its row says so while it is in sight. The way back to its page stands over the list.
  await page.getByRole("button", { name: "Gemma 3 4B", exact: true }).click();
  await expect(progress(page, "Gemma 3 4B")).toHaveAttribute("aria-valuenow", "25");
  await page.evaluate(() => (window as any).downloads.progress(570_000_000, { offline: true }));
  await expect(arrival(page, "Gemma 3 4B")).toContainText("Waiting for a connection");
  await page.evaluate(() => (window as any).downloads.progress(2_280_000_000));
  await expect(arrival(page, "Gemma 3 4B")).toContainText("Checking the files");
  await expect(arrival(page, "Gemma 3 4B").getByRole("button", { name: "Open", exact: true })).toHaveCount(0);
  expect((await log(page)).opens).toEqual([]);
  await page.evaluate(() => (window as any).downloads.finish());
  await expect.poll(() => log(page)).toEqual({
    calls: [{ id: "model-1", options: { explicitUnsafeOverride: false } }],
    opens: [{ id: "model-1", options: { resetSession: false } }],
  });
  await expect(progress(page, "Gemma 3 4B")).toHaveCount(0);
  expect(errors).toEqual([]);
});

test("the page of a download is never wider than a small phone", async ({ page }) => {
  await home(page);
  await get(page, "Gemma 3 4B").click();
  await page.evaluate(() => (window as any).downloads.progress(570_000_000));
  await expect(progress(page, "Gemma 3 4B")).toBeVisible();
  for (const width of [320, 344, 360, 390]) {
    await page.setViewportSize({ width, height: 640 });
    await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  }
});

test("pause, resume, retry, and reopening the page retain download state", async ({ page }) => {
  await home(page);
  await get(page, "Gemma 3 4B").click();
  await page.evaluate(() => (window as any).downloads.progress(570_000_000));
  await expect(progress(page, "Gemma 3 4B")).toHaveAttribute("aria-valuenow", "25");
  await page.evaluate(() => (window as any).downloads.reopen());
  await expect(progress(page, "Gemma 3 4B")).toHaveAttribute("aria-valuenow", "25");
  const chosen = arrival(page, "Gemma 3 4B");
  await chosen.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(chosen).toContainText("Paused. Nothing is lost.");
  await chosen.getByRole("button", { name: "Go on", exact: true }).click();
  await page.evaluate(() => (window as any).downloads.fail());
  await expect(chosen.getByRole("alert").filter({ hasText: "Connection lost." })).toHaveText("Connection lost. Try again.");
  await expect(chosen).toContainText("It stopped.");
  await chosen.getByRole("button", { name: "Go on", exact: true }).click();
  await page.evaluate(() => (window as any).downloads.finish());
  await expect.poll(async () => (await log(page)).opens.length).toBe(1);
  expect((await log(page)).calls.map((call: any) => call.id)).toEqual(["model-1", "model-1", "model-1"]);
});

test("keyboard warnings, unavailable models, and first download", async ({ page }) => {
  await home(page, false);
  await page.evaluate(() => {
    (window as any).downloads.model(1, { fit: "blocked" });
    (window as any).downloads.model(3, { catalogAvailable: false });
    (window as any).downloads.model(2, { fit: "uncertain", requiresOomRetry: true });
  });
  for (const name of ["Gemma 3 4B", "Qwen3 1.7B"]) {
    await expect(row(page, name)).toContainText("Incompatible with device");
    await expect(get(page, name)).toHaveCount(0);
  }
  await get(page, "Qwen3 0.6B").focus(); await page.keyboard.press("Enter");
  const warning = arrival(page, "Qwen3 0.6B").getByRole("alert");
  await expect(warning).toContainText("It ran out of memory here before.");
  expect((await log(page)).calls).toEqual([]);
  await warning.getByRole("button", { name: "Try it anyway", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect.poll(async () => (await log(page)).calls).toEqual([{ id: "model-2", options: { explicitUnsafeOverride: true } }]);
  await page.evaluate(() => (window as any).downloads.finish());
  await expect.poll(async () => (await log(page)).opens).toEqual([{ id: "model-2", options: { resetSession: false } }]);
});

test("both model groups list every choice and fit narrow layouts in both themes", async ({ page }) => {
  await home(page);
  for (const theme of ["light", "dark"]) {
    await setAppearance(page, theme);
    for (const width of [1440, 768, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      for (const name of ["Chat models", "Base models"]) {
        await expect(page.getByRole("list", { name, exact: true }).getByRole("listitem")).toHaveCount(4);
      }
      await expect(page.getByRole("main").getByRole("button", { name: "Open", exact: true })).toHaveCount(3);
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    }
  }
  expect(await page.getByRole("main").innerText()).not.toContain("\u2014");
});

test("model choices pass axe in both themes", async ({ page }) => {
  await home(page);
  const models = 'section[aria-labelledby="models-title"]';
  await page.getByRole("button", { name: "Gemma 3 4B: more about it", exact: true }).click();
  for (const theme of ["light", "dark"]) {
    await setAppearance(page, theme);
    await settle(page);
    expect((await new AxeBuilder({ page }).include(models).analyze()).violations).toEqual([]);
  }
});

test("a Gemma model carries its terms notice and link before it is downloaded", async ({ page }) => {
  await home(page);
  const notice = "Gemma is provided under and subject to the Gemma Terms of Use found at ai.google.dev/gemma/terms";
  // Gemma 3 4B is offered: its notice and a link to the terms in its repository at the locked revision.
  await page.getByRole("button", { name: "Gemma 3 4B: more about it", exact: true }).click();
  await expect(row(page, "Gemma 3 4B")).toContainText(notice);
  await expect(row(page, "Gemma 3 4B").getByRole("link", { name: "Gemma license" }))
    .toHaveAttribute("href", `https://huggingface.co/stdlogits/drowse-web-gemma3-1/blob/${"a".repeat(40)}/GEMMA-TERMS.html`);
  // Other models carry no notice.
  await page.getByRole("button", { name: "Qwen3 1.7B: more about it", exact: true }).click();
  await expect(row(page, "Qwen3 1.7B").getByRole("link", { name: "Apache-2.0 license" })).toBeVisible();
  await expect(row(page, "Qwen3 1.7B")).not.toContainText("Gemma Terms");
});
