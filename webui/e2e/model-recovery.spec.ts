import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { resolve } from "node:path";
import { dashboardSource } from "../scripts/repository.mjs";
import { settle } from "./workbench-navigation";

// A saved chat whose model is no longer on the device: pressing it goes to the Models page, which
// fetches the model and opens it, with the chat waiting.

const appModule = `/@fs${resolve("src/hosted/ui/HostedApp.svelte")}`;
const homeModule = `/@fs${resolve("src/hosted/ui/HostedHome.svelte")}`;
const libraryModule = `/@fs${dashboardSource}/lib/stores/savedConversations.svelte.ts`;

async function mountRecovery(page: Page, fits = ["recommended"]) {
  await page.goto("http://127.0.0.1:4176/outside-the-workbench");
  await page.evaluate(async ({ appModule, homeModule, libraryModule, fits }) => {
    const [{ default: App }, { default: Home }, { mount, unmount }, { SvelteMap }, { conversationLibrary }] = await Promise.all([
      import(appModule), import(homeModule), import("/e2e/svelte-runtime.ts"), import("/e2e/svelte-runtime.ts"), import(libraryModule),
    ]);
    localStorage.setItem("drowse.entry.v1", JSON.stringify({ version: 1, completedAt: Date.now(), lastModelVariantId: "model-1" }));
    const models = fits.map((fit, index) => ({
      id: `model-${index + 1}`, modelId: `model-${index + 1}`, name: `Model ${index + 1}`,
      tier: "fastest", fit, installed: false, setupComplete: false,
      reason: fit === "blocked" ? "Not supported on this device" : "This model may exceed available memory",
      size: "1 GB", context: "2K", contextTokens: 2048, language: "English",
      sourceUrl: "https://huggingface.co/a9lim/polythetic", license: { name: "Apache-2.0", url: "https://huggingface.co/a9lim/drowse-web-fixture/blob/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/LICENSE.model", notice: null },
      modelDownloadBytes: 100, firstRunBytes: 100, remainingDownloadBytes: 100, firstRunPacks: [],
    }));
    const records = models.map((model, index) => ({
      id: `chat-${index + 1}`, name: `Saved chat ${index + 1}`, modelId: model.id,
      avatarSeed: model.id, messageCount: 4, threadCount: 2, updatedAt: Date.now() - index * 1_000, createdAt: Date.now(),
    }));
    conversationLibrary.listSummaries = async () => ({ conversations: records, issues: [] });
    conversationLibrary.get = async (id: string) => records.find(record => record.id === id) as any;
    const state = new SvelteMap([["snapshot", {
      phase: "supported", headline: "Ready", detail: "Ready", models, checks: [],
      download: { available: true, phase: "idle", reason: "Ready" },
      runtime: { available: true, phase: "unloaded", reason: "Ready" },
      storage: { availableBytes: 10_000_000_000, persisted: true },
    }]]);
    const current = () => state.get("snapshot");
    const listeners = new Set<(value: unknown) => void>();
    const patch = (next: any) => {
      state.set("snapshot", { ...current(), ...next });
      for (const listener of listeners) listener(current());
    };
    let resolveDownload: (() => void) | null = null;
    let rejectDownload: ((error: Error) => void) | null = null;
    const calls: Array<{ id: string; options: unknown }> = [];
    const opened: string[] = [];
    let redirects = 0;
    const controller = {
      current,
      subscribe(listener: (value: unknown) => void) { listeners.add(listener); listener(current()); return () => listeners.delete(listener); },
      setOptionalPackSelected() {},
      async deleteModel() {},
      capabilities: () => ({ signals: { appleMobile: false } }),
      async check() {},
      async retryPersistence() { return true; },
      async open(id: string) { opened.push(id); },
      async download(id: string, options: unknown) {
        calls.push({ id, options });
        patch({ download: { available: true, phase: "downloading", modelVariantId: id, reason: "Downloading" } });
        await new Promise<void>((resolve, reject) => { resolveDownload = resolve; rejectDownload = reject; });
      },
      async cancelDownload() {
        patch({ download: { ...current().download, phase: "paused" } });
        resolveDownload?.();
      },
    };
    (window as any).__recovery = {
      calls, opened, records,
      redirects: () => redirects,
      chats: () => showHome(),
      progress(percent: number) {
        patch({ download: { ...current().download, progress: {
          bytesReceived: percent, bytesTotal: 100, files: [], etaSeconds: [10, 20], calculatingEta: false,
        } } });
      },
      finish() {
        const id = current().download.modelVariantId;
        patch({
          models: current().models.map((model: any) => model.id === id ? { ...model, installed: true, setupComplete: true, remainingDownloadBytes: 0 } : model),
          download: { ...current().download, phase: "installed", progress: undefined },
        });
        resolveDownload?.();
      },
      fail() {
        patch({ download: { ...current().download, phase: "failed", reason: "Connection interrupted" } });
        rejectDownload?.(new Error("Connection interrupted"));
      },
      lock() { patch({ download: { available: false, phase: "locked", reason: "Connect to download models" } }); },
    };
    document.body.replaceChildren();
    const target = document.createElement("div");
    document.body.append(target);
    let shown: any;
    const show = (component: any, props: any) => { if (shown) void unmount(shown); target.replaceChildren(); shown = mount(component, { target, props }); };
    const showHome = () => {
      window.history.replaceState(null, "", "/app");
      show(Home, { controller, get snapshot() { return current(); }, onChooseModels(id: string) {
        redirects++;
        window.history.replaceState(null, "", `/app?choose=1&model=${id}`);
        show(App, { controller, firstRun: false });
      } });
    };
    showHome();
  }, { appModule, homeModule, libraryModule, fits });
  await expect(page.locator("[data-saved-conversation]")).toHaveCount(fits.length);
}

const calls = (page: Page) => page.evaluate(() => (window as any).__recovery.calls);
const opened = (page: Page) => page.evaluate(() => (window as any).__recovery.opened);
const chat = (page: Page, number: number) => page.locator(`[data-saved-conversation="chat-${number}"]`);
const press = (page: Page, number: number) => chat(page, number).locator("button").filter({ hasText: `Saved chat ${number}` }).click();
const arrival = (page: Page, model: number) => page.getByRole("region", { name: `Model ${model}`, exact: true });

test("a missing model downloads with visible progress and then opens for its chat", async ({ page }, testInfo) => {
  await mountRecovery(page);
  await expect(chat(page, 1)).toContainText("needs 100 B");
  await press(page, 1);
  expect(await page.evaluate(() => (window as any).__recovery.redirects())).toBe(1);
  const model = arrival(page, 1);
  await expect(model).toContainText("“Saved chat 1” opens as soon as it's here.");
  await model.getByRole("button", { name: /^Download 100/ }).click();
  await expect.poll(() => calls(page)).toEqual([{ id: "model-1", options: { explicitUnsafeOverride: false } }]);
  const bar = page.getByRole("progressbar", { name: "How much of Model 1 has come" });
  await expect(bar).toBeVisible();
  await page.evaluate(() => (window as any).__recovery.progress(50));
  await expect(bar).toHaveAttribute("aria-valuenow", "50");
  for (const theme of ["light", "dark"]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    for (const width of [1440, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      await expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await model.screenshot({ path: testInfo.outputPath(`recovery-${theme}-${width}.png`) });
    }
    await settle(page);
    expect((await new AxeBuilder({ page }).include('section[aria-labelledby="models-title"]').analyze()).violations).toEqual([]);
  }
  expect(await opened(page)).toEqual([]);
  await page.evaluate(() => (window as any).__recovery.finish());
  await expect.poll(() => opened(page)).toEqual(["model-1"]);
});

test("each chat whose model is missing says so, and fetching one leaves the others", async ({ page }) => {
  await mountRecovery(page, ["recommended", "eligible", "eligible", "blocked"]);
  for (const number of [1, 2, 3]) await expect(chat(page, number)).toContainText("needs 100 B");
  await expect(chat(page, 4)).toContainText("its model can't run here");
  await press(page, 3);
  const model = arrival(page, 3);
  await model.getByRole("button", { name: /^Download 100/ }).click();
  await model.getByRole("button", { name: "Pause", exact: true }).click();
  await expect(model).toContainText("Paused. Nothing is lost.");
  await model.getByRole("button", { name: "Go on", exact: true }).click();
  await expect.poll(async () => (await calls(page)).map((call: any) => call.id)).toEqual(["model-3", "model-3"]);
  await page.evaluate(() => (window as any).__recovery.finish());
  await expect.poll(() => opened(page)).toEqual(["model-3"]);
  await page.evaluate(() => (window as any).__recovery.chats());
  await expect(chat(page, 3)).not.toContainText("needs");
  for (const number of [1, 2]) await expect(chat(page, number)).toContainText("needs 100 B");
});

test("saved chat recovery retries in place and opens only after success", async ({ page }) => {
  await mountRecovery(page);
  await press(page, 1);
  const model = arrival(page, 1);
  await model.getByRole("button", { name: /^Download 100/ }).click();
  await expect.poll(() => calls(page)).toHaveLength(1);
  await page.evaluate(() => (window as any).__recovery.fail());
  await expect(model.getByRole("alert").filter({ hasText: "Connection interrupted" })).toHaveText("Connection interrupted");
  expect(await opened(page)).toEqual([]);
  await model.getByRole("button", { name: "Go on", exact: true }).click();
  await expect.poll(() => calls(page)).toHaveLength(2);
  await page.evaluate(() => (window as any).__recovery.finish());
  await expect.poll(() => opened(page)).toEqual(["model-1"]);
  expect(await page.evaluate(() => (window as any).__recovery.records.map((record: any) => record.id))).toEqual(["chat-1"]);
  expect(await page.evaluate(() => JSON.parse(sessionStorage.getItem("drowse.pending-conversation.v1") ?? "null"))).toMatchObject({ id: "chat-1", modelId: "model-1" });
});

test("recovery preserves memory warnings and download availability gates", async ({ page }) => {
  await mountRecovery(page, ["eligible", "uncertain"]);
  await press(page, 2);
  const model = arrival(page, 2);
  const download = model.getByRole("button", { name: /^Download 100/ });
  await download.click();
  const warning = model.getByRole("alert");
  await expect(warning).toContainText("This model may exceed available memory");
  expect(await calls(page)).toEqual([]);
  await warning.getByRole("button", { name: "Other models", exact: true }).click();
  await expect(page.getByRole("list", { name: "Chat models", exact: true })).toBeVisible();
  await page.goBack();
  await expect(warning).toHaveCount(0);
  expect(await calls(page)).toEqual([]);
  await download.click();
  await warning.getByRole("button", { name: "Try it anyway", exact: true }).click();
  await expect.poll(() => calls(page)).toEqual([{ id: "model-2", options: { explicitUnsafeOverride: true } }]);
  await page.evaluate(() => (window as any).__recovery.lock());
  await expect(model).toContainText("Connect to download models");
  await expect(download).toBeDisabled();
});
