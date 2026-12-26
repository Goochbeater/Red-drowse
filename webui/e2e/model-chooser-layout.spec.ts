import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { everyModel } from "./workbench-navigation";

test("the Models page separates all model types without clipping and downloads in place", async ({ page }) => {
  test.setTimeout(60_000);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://127.0.0.1:4176/outside-the-workbench");
  await expect(page.getByRole("region", { name: "Page not found", exact: true })).toBeVisible();
  await page.evaluate(async moduleUrl => {
    const [{ default: HostedApp }, { mount }] = await Promise.all([
      import(moduleUrl), import("/e2e/svelte-runtime.ts"),
    ]);
    document.body.replaceChildren();
    const target = document.createElement("div");
    document.body.append(target);
    const models = [
      ["gemma-chat", "Gemma 3 1B", "chat", false],
      ["gemma-large", "Gemma 3 4B", "chat", false],
      ["qwen-chat", "Qwen3 1.7B", "chat", false],
      ["qwen-large", "Qwen3 4B", "chat", false],
      ["gemma-base", "Gemma 3 1B PT", "base", true],
      ["pythia-base", "Pythia 70M Deduped Base", "base", true],
      ["gpt-base", "GPT-2 Base (124M)", "base", true],
      ["qwen-base", "Qwen 3.5 2B Base", "base", true],
    ].map(([id, name, modelType, setupComplete]) => ({
      id, modelId: id, name, modelType, setupComplete, installed: setupComplete, catalogAvailable: true, fit: "eligible", tier: "fastest",
      sourceUrl: "https://example.com", contextTokens: 4096, language: "English", license: { name: "Apache-2.0", url: "https://example.com/license" },
      reason: "Ready", requiresOomRetry: false, updateAvailable: false,
      firstRunPacks: [], firstRunBytes: 1_000_000_000, remainingDownloadBytes: setupComplete ? 0 : 1_000_000_000,
    }));
    const snapshot = {
      phase: "supported", headline: "Ready", detail: "Ready", checks: [], models,
      download: { available: true, phase: "idle", reason: "Ready" },
      runtime: { available: true, phase: "unloaded", reason: "Ready" },
      storage: { availableBytes: 2_000_000_000, persisted: false },
    };
    mount(HostedApp, { target, props: { firstRun: false, controller: {
      current: () => snapshot,
      subscribe(listener: (value: unknown) => void) { listener(snapshot); return () => {}; },
      capabilities: () => ({ signals: { appleMobile: false } }),
      setOptionalPackSelected() {}, cancelDownload: async () => {}, deleteModel: async () => {},
      retryPersistence: async () => false,
      check: async () => {},
      download: async (id: string) => { document.body.dataset.downloaded = id; await new Promise(() => {}); },
      open: async (id: string, options: unknown) => { document.body.dataset.opened = JSON.stringify({ id, options }); },
    } } });
  }, `/@fs/${resolve("src/hosted/ui/HostedApp.svelte")}`);
  const chat = page.getByRole("list", { name: "Chat models", exact: true });
  const base = page.getByRole("list", { name: "Base models", exact: true });
  await expect(chat.getByRole("listitem")).toHaveCount(4);
  await expect(base.getByRole("listitem")).toHaveCount(4);
  await expect(page.getByRole("heading", { name: /^Base models/ })).toContainText("They go on with a text and don't answer questions.");
  for (const theme of ["dark", "light"]) {
    await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
    for (const width of [320, 390, 760, 960, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await expect.poll(() => page.evaluate(() => {
        const clipped = Array.from(document.querySelectorAll('section[aria-labelledby="models-title"] :is(li, .line, .name, .about, .size, .does button, h2, h3)'))
          .filter(el => el.scrollWidth > el.clientWidth + 1)
          .map(el => el.className || el.tagName);
        const [chatList, baseList] = Array.from(document.querySelectorAll("ul.models"));
        const heading = document.querySelector("#models-title")!.getBoundingClientRect();
        const baseHeading = document.querySelector('section[aria-labelledby="models-title"] h2')!.getBoundingClientRect();
        return { clipped, overflow: document.documentElement.scrollWidth > innerWidth + 1,
          headingsAboveChoices: heading.bottom <= chatList.getBoundingClientRect().top && baseHeading.bottom <= baseList.getBoundingClientRect().top };
      })).toEqual({ clipped: [], overflow: false, headingsAboveChoices: true });
    }
  }
  expect(await page.locator("body").getAttribute("data-downloaded")).toBeNull();
  await chat.getByRole("listitem").filter({ hasText: "Gemma 3 1B" }).getByRole("button", { name: "Download", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-downloaded", "gemma-chat");
  await everyModel(page);
  await base.getByRole("button", { name: "Gemma 3 1B PT: more about it", exact: true }).click();
  await base.getByRole("button", { name: "New chat", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-opened", JSON.stringify({ id: "gemma-base", options: { resetSession: true } }));
});
