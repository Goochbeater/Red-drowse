import { downloadButton, everyModel, thisDevice } from "./workbench-navigation";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { resolve } from "node:path";
import type {
  HostedModelOption,
  HostedShellSnapshot,
} from "../src/lib/shell";
import { dashboardSource } from "../scripts/repository.mjs";

const devUrl = "http://127.0.0.1:4176";
const hostedAppModuleUrl = `/@fs/${resolve("src/hosted/ui/HostedApp.svelte")}`;

function model(
  fit: HostedModelOption["fit"],
  overrides: Partial<HostedModelOption> = {},
): HostedModelOption {
  return {
    id: `model-${fit}`,
    modelId: `model-${fit}`,
    tier: fit === "recommended" ? "fastest" : fit === "eligible" ? "balanced" : "quality",
    name: `${fit} model`,
    sourceUrl: "https://huggingface.co/a9lim/polythetic",
    license: { name: "Apache-2.0", url: "https://huggingface.co/a9lim/drowse-web-fixture/blob/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa/LICENSE.model", notice: null },
    size: "1 GB",
    context: "2K context",
    contextTokens: 2048,
    fit,
    installed: false,
    reason: `${fit} device fit`,
    language: "English",
    modelDownloadBytes: 1_000_000_000,
    firstRunBytes: 1_100_000_000,
    remainingDownloadBytes: 1_100_000_000,
    firstRunPacks: [],
    setupComplete: false,
    ...overrides,
  };
}

const models = [
  model("recommended"),
  model("eligible"),
  model("uncertain"),
  model("blocked"),
];

const arrival = (page: Page, name: string) => page.getByRole("region", { name, exact: true });
const rows = (page: Page, list = "Chat models") => page.getByRole("list", { name: list, exact: true }).getByRole("listitem");
const row = (page: Page, name: string) => rows(page).filter({ hasText: name });
const about = (page: Page, name: string) => page.getByRole("button", { name: `${name}: more about it`, exact: true });
const title = (page: Page) => page.getByRole("heading", { level: 1 });
const downloads = (page: Page) => page.evaluate(() => (globalThis as any).__hostedOnboardingHarness.downloads);

test("base models are listed apart and explain text completion before selection", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "idle" },
    models: [...models, model("eligible", {
      id: "base-fixture", modelType: "base", name: "Base model fixture",
      firstRunPacks: ["jlens", "sae"].map((kind) => ({
        id: `base-${kind}`, kind: kind as "jlens" | "sae", name: kind,
        bytes: 100, requiredForSetup: true, selected: true, installed: false,
      })),
    })],
  });
  await everyModel(page);
  const heading = page.getByRole("heading", { name: /^Base models/ });
  await expect(heading).toContainText("They continue a text and aren't trained to chat.");
  const list = page.getByRole("list", { name: "Base models", exact: true });
  await expect(list).toContainText("Base model fixture");
  await expect(page.getByRole("list", { name: "Chat models", exact: true })).not.toContainText("Base model fixture");
  const summary = list.getByRole("button", { name: /^Base model fixture: / });
  await expect(summary).toHaveAttribute("aria-expanded", "false");
  await summary.focus();
  await page.keyboard.press("Enter");
  await expect(summary).toHaveAttribute("aria-expanded", "true");
  await expect(list).toContainText("It isn't trained to chat or answer questions");
  await expect(list).toContainText("Learned features to read and steer by");
  for (const width of [320, 390, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    await list.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const bounds = (await list.boundingBox())!;
    expect(bounds.x).toBeGreaterThanOrEqual(0);
    expect(bounds.x + bounds.width).toBeLessThanOrEqual(width);
  }
  await updateSnapshot(page, { models });
  await expect(heading).toHaveCount(0);
  await expect(list).toHaveCount(0);
});

test("model deletion requires confirmation and allows a new download", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, { models: [model("recommended", { installed: true, setupComplete: true })] });
  await everyModel(page);
  await about(page, "recommended model").click();
  const remove = page.getByRole("button", { name: "Remove it", exact: true });
  await expect(remove).toBeDisabled();
  await updateSnapshot(page, { download: { ...initialSnapshot.download, phase: "idle" } });
  await remove.click();
  await expect(row(page, "recommended model")).toContainText("Remove recommended model from this device? Its chats are kept.");
  await page.getByRole("button", { name: "Keep it", exact: true }).click();
  await expect(remove).toBeVisible();
  await remove.click();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("button", { name: "Remove", exact: true }).click();
  await expect(remove).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "recommended model is off this device. Its chats are kept." })).toBeVisible();
  await page.goBack();
  await expect(downloadButton(page)).toBeEnabled();
});

const initialSnapshot: HostedShellSnapshot = {
  phase: "supported",
  headline: "This device is ready",
  detail: "Choose a local model.",
  checks: [],
  models,
  selectedModelVariantId: "model-recommended",
  download: {
    available: true,
    phase: "downloading",
    modelVariantId: "model-recommended",
    reason: "Downloading verified files.",
  },
  runtime: {
    available: true,
    phase: "unloaded",
    reason: "Ready to load after setup.",
  },
  storage: { availableBytes: 4_000_000_000, persisted: true },
};

async function mountHostedApp(
  page: Page,
  retryPersistenceResults: boolean[] = [true],
  startingSnapshot: HostedShellSnapshot = initialSnapshot,
): Promise<void> {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route("**/main.ts*", route => route.fulfill({
    contentType: "application/javascript",
    body: `
      import "/@fs/${resolve("../node_modules/@stdlogits/logprob/src/styles/logprob.css")}";
      import "/@fs/${dashboardSource}/lib/style/global.css";
      import "/@fs/${resolve("hosted/site.css")}";
      import { startTheme } from "/@fs/${dashboardSource}/lib/theme.ts";
      import { initializeInputModality } from "/@fs/${dashboardSource}/lib/inputModality.ts";
      startTheme();
      initializeInputModality();
    `,
  }));
  await page.goto(`${devUrl}/outside-the-workbench`);
  await page.evaluate(async ({ componentUrl, snapshot, retryResults }) => {
    if (!navigator.storage) {
      Object.defineProperty(navigator, "storage", { configurable: true, value: { persist: async () => false } });
    }
    const [{ default: HostedApp }, { mount }] = await Promise.all([
      import(componentUrl),
      import("/e2e/svelte-runtime.ts"),
    ]);
    let current = structuredClone(snapshot);
    const listeners = new Set<(next: typeof current) => void>();
    const downloads: Array<{ id: string; options: unknown }> = [];
    const controller = {
      current: () => current,
      subscribe(listener: (next: typeof current) => void) {
        listeners.add(listener);
        listener(current);
        return () => listeners.delete(listener);
      },
      async check() {},
      capabilities: () => ({ signals: { appleMobile: false } }),
      async download(id: string, options: unknown) {
        downloads.push({ id, options });
        current = { ...current, download: { ...current.download, phase: "requesting_persistence", modelVariantId: id } };
        for (const listener of listeners) listener(current);
        await new Promise(() => {});
      },
      async retryPersistence() {
        const protectedStorage = retryResults.shift() ?? false;
        if (protectedStorage) {
          current = {
            ...current,
            download: { ...current.download, persistenceDenied: false },
            storage: { ...current.storage, persisted: true },
          };
          for (const listener of listeners) listener(current);
        }
        return protectedStorage;
      },
      setOptionalPackSelected() {},
      async cancelDownload() {},
      async deleteModel(id: string) {
        current = {
          ...current,
          models: current.models.map(model => model.id === id ? { ...model, installed: false, setupComplete: false } : model),
          download: { ...current.download, phase: "idle" },
        };
        for (const listener of listeners) listener(current);
      },
      async open() {},
    };
    document.body.replaceChildren();
    const target = document.createElement("div");
    document.body.append(target);
    mount(HostedApp, { target, props: { controller } });
    (globalThis as typeof globalThis & {
      __hostedOnboardingHarness: {
        downloads: typeof downloads;
        update(patch: Partial<typeof current>): void;
      };
    }).__hostedOnboardingHarness = {
      downloads,
      update(patch) {
        current = {
          ...current,
          ...patch,
          download: patch.download
            ? { ...current.download, ...patch.download }
            : current.download,
          runtime: patch.runtime
            ? { ...current.runtime, ...patch.runtime }
            : current.runtime,
        };
        for (const listener of listeners) listener(current);
      },
    };
  }, {
    componentUrl: hostedAppModuleUrl,
    snapshot: startingSnapshot,
    retryResults: retryPersistenceResults,
  });
}

async function updateSnapshot(
  page: Page,
  patch: Partial<HostedShellSnapshot>,
): Promise<void> {
  await page.evaluate((next) => {
    (globalThis as typeof globalThis & {
      __hostedOnboardingHarness: {
        update(patch: Partial<HostedShellSnapshot>): void;
      };
    }).__hostedOnboardingHarness.update(next);
  }, patch);
}

async function expectSafeActionFirst(
  page: Page,
  actions: Locator,
  labels: [string, string],
): Promise<void> {
  await expect(actions).toHaveCount(2);
  await expect(actions.nth(0)).toHaveText(labels[0]);
  await expect(actions.nth(1)).toHaveText(labels[1]);
  const boxes = await actions.evaluateAll((buttons) =>
    buttons.map((button) => button.getBoundingClientRect().toJSON())
  );
  // Read in order: the first is above the second, or before it on the same line.
  expect(boxes[0].y < boxes[1].y || (boxes[0].y === boxes[1].y && boxes[0].x < boxes[1].x)).toBe(true);
  await actions.nth(0).focus();
  await page.keyboard.press(page.context().browser()?.browserType().name() === "webkit" ? "Alt+Tab" : "Tab");
  await expect(actions.nth(1)).toBeFocused();
}

test("first run preselects the recommended model, says it suits the device, and names the model chosen", async ({ page }) => {
  await mountHostedApp(page, [true], {
    ...initialSnapshot,
    download: { ...initialSnapshot.download, phase: "idle", modelVariantId: undefined },
  });
  await expect(title(page)).toHaveAccessibleName("recommended model");
  await everyModel(page);
  await expect(row(page, "recommended model")).toContainText("Suits this device");
  await expect(row(page, "eligible model")).not.toContainText("Suits this device");
  await page.goBack();
  await expect(downloadButton(page)).toBeVisible();
  await updateSnapshot(page, { headline: "Device check complete" });
  await expect(title(page)).toHaveAccessibleName("recommended model");
  await everyModel(page);
  const second = row(page, "eligible model").getByRole("button", { name: "Download", exact: true });
  await second.focus();
  await second.press("Enter");
  await expect(title(page)).toHaveAccessibleName("eligible model");
  expect(await downloads(page)).toEqual([{ id: "model-eligible", options: { explicitUnsafeOverride: false } }]);
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  }
});

test("hosted onboarding uses truthful download actions", async ({ page }) => {
  await mountHostedApp(page);
  const first = arrival(page, "recommended model");

  await expect(first.getByRole("button", { name: "Pause", exact: true })).toBeEnabled();
  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "cancelling" },
  });
  await expect(first.getByRole("button", { name: "Pause", exact: true })).toBeDisabled();
  await expect(first).toContainText("Pausing");
  await expect(page.getByRole("status").filter({ hasText: "Pausing the download." })).toHaveCount(1);

  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "paused" },
  });
  await expect(first).toContainText("Paused. Nothing is lost.");
  await expect(first.getByRole("button", { name: "Go on", exact: true })).toBeVisible();

  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "failed", reason: "The connection was lost." },
  });
  await expect(first).toContainText("It stopped.");
  await expect(first.getByRole("alert")).toContainText("The connection was lost.");
  await expect(first.getByRole("button", { name: "Go on", exact: true })).toBeVisible();

  await everyModel(page);
  await expect(row(page, "blocked model")).toContainText("Incompatible with device");
  await expect(row(page, "blocked model").getByRole("button", { name: "Download", exact: true })).toHaveCount(0);
});

test("model rows show catalog-backed SAE availability", async ({ page }) => {
  await mountHostedApp(page);
  const jlensPack: HostedModelOption["firstRunPacks"][number] = {
    id: "gemma-jlens",
    kind: "jlens",
    name: "Gemma J-lens",
    bytes: 40_000_000,
    requiredForSetup: true,
    selected: true,
    installed: false,
  };
  const saePack: HostedModelOption["firstRunPacks"][number] = {
    id: "gemma-scope-sae",
    kind: "sae",
    name: "Gemma Scope SAE",
    bytes: 100_000_000,
    requiredForSetup: true,
    selected: true,
    installed: false,
  };
  const catalogModels = [
    model("recommended", {
      id: "qwen3-1.7b-q4f16",
      name: "Qwen3 1.7B",
    }),
    model("eligible", {
      id: "gemma3-1b-instruct-q4f16_1",
      name: "Gemma 3 1B",
      firstRunPacks: [jlensPack, saePack],
    }),
  ];
  await updateSnapshot(page, {
    models: catalogModels,
    download: { ...initialSnapshot.download, phase: "idle" },
  });

  await everyModel(page);
  await about(page, "Qwen3 1.7B").click();
  await expect(row(page, "Qwen3 1.7B")).toContainText("Reads at most");
  await expect(row(page, "Qwen3 1.7B")).not.toContainText("Learned features");
  await about(page, "Gemma 3 1B").click();
  await expect(row(page, "Gemma 3 1B")).toContainText("Learned features to read and steer by");
  // Required packs come with the model: nothing to choose.
  await expect(row(page, "Gemma 3 1B").getByRole("switch")).toHaveCount(0);

  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "requesting_persistence", modelVariantId: "gemma3-1b-instruct-q4f16_1", reason: "Ready to download." },
  });
  await expect(row(page, "Gemma 3 1B").getByRole("button", { name: "Pause", exact: true })).toBeDisabled();
  // One download at a time.
  for (const button of await downloadButton(page).all()) await expect(button).toBeDisabled();

  await updateSnapshot(page, {
    models: catalogModels.map((candidate) => ({ ...candidate, firstRunPacks: [] })),
  });
  await expect(row(page, "Gemma 3 1B")).not.toContainText("Learned features");
});

test("hosted onboarding keeps technical file progress hidden and formats ETA once", async ({ page }) => {
  await mountHostedApp(page);
  const progress: NonNullable<HostedShellSnapshot["download"]["progress"]> = {
    modelVariantId: "model-recommended",
    files: [{
      path: "weights/params_shard_17.bin",
      bytesReceived: 500,
      bytesTotal: 1_000,
      resumable: true,
      verification: "hashing",
    }],
    bytesReceived: 500,
    bytesTotal: 1_000,
    throughputBytesPerSecond: 50,
    etaSeconds: [1_080, 1_620],
    calculatingEta: false,
    stalled: false,
    offline: false,
    resumable: true,
  };
  await updateSnapshot(page, { download: { ...initialSnapshot.download, progress } });

  await expect(page.getByRole("progressbar", { name: "How much of recommended model has come" }))
    .toHaveAttribute("aria-valuenow", "50");
  const first = arrival(page, "recommended model");
  await expect(first.getByText("50%", { exact: true })).toBeVisible();
  // How long it takes is told from what came over the last seconds, once.
  await page.waitForTimeout(4_200);
  await updateSnapshot(page, { download: { ...initialSnapshot.download, progress: { ...progress, bytesReceived: 520 } } });
  await expect(first.getByText(/^About .+ left$/)).toHaveCount(1);
  await expect(page.getByText(/params_shard/i)).toHaveCount(0);
  await expect(page.getByRole("list", { name: "Local setup files" })).toHaveCount(0);
});

test("a model smaller than one that runs here is not warned about, and a larger one is", async ({ page }) => {
  await mountHostedApp(page);
  const reason = "It hasn't run on this iPhone or iPad yet.";
  await updateSnapshot(page, {
    models: [
      model("eligible", { installed: true, setupComplete: true, remainingDownloadBytes: 0 }),
      model("uncertain", { id: "model-smaller", modelId: "model-smaller", name: "smaller model", reason, modelDownloadBytes: 300_000_000 }),
      model("uncertain", { id: "model-larger", modelId: "model-larger", name: "larger model", reason, modelDownloadBytes: 3_000_000_000 }),
    ],
    download: { ...initialSnapshot.download, phase: "idle" },
  });
  await everyModel(page);
  await row(page, "larger model").getByRole("button", { name: "Download", exact: true }).click();
  await expect(arrival(page, "larger model").getByRole("alert").filter({ hasText: reason })).toBeVisible();
  expect(await downloads(page)).toEqual([]);
  await everyModel(page);
  await row(page, "smaller model").getByRole("button", { name: "Download", exact: true }).click();
  await expect(arrival(page, "smaller model").getByRole("alert")).toHaveCount(0);
  await expect.poll(() => downloads(page)).toEqual([{ id: "model-smaller", options: { explicitUnsafeOverride: true } }]);
});

test("an unverified iPhone model starts one download with storage protection declined", async ({ page }) => {
  await mountHostedApp(page);
  const reason = "It hasn't run on this iPhone or iPad yet.";
  await updateSnapshot(page, {
    models: [model("eligible"), model("uncertain", { reason })],
    download: { ...initialSnapshot.download, phase: "idle" },
    storage: { ...initialSnapshot.storage, persisted: false },
  });
  await everyModel(page);
  await row(page, "uncertain model").getByRole("button", { name: "Download", exact: true }).click();
  const first = arrival(page, "uncertain model");
  const warning = first.getByRole("alert").filter({ hasText: reason });
  await expect(warning).toBeVisible();
  await expect(warning).not.toContainText("may not have enough memory");
  expect(await downloads(page)).toEqual([]);
  await warning.getByRole("button", { name: "Try it anyway", exact: true }).click();
  await expect(warning).toHaveCount(0);
  await expect(first).toContainText("Starting");
  await expect(first.getByRole("button", { name: "Pause", exact: true })).toBeDisabled();
  await everyModel(page);
  await expect(row(page, "uncertain model").getByRole("button", { name: "Pause", exact: true })).toBeDisabled();
  await expect(await thisDevice(page)).toContainText("The browser may clear models and chats when it runs low on room.");
  await updateSnapshot(page, { download: { ...initialSnapshot.download, phase: "downloading", modelVariantId: "model-uncertain" } });
  await expect(page.getByRole("status").filter({ hasText: "uncertain model is downloading." })).toHaveCount(1);
  expect(await downloads(page)).toEqual([
    { id: "model-uncertain", options: { explicitUnsafeOverride: true } },
  ]);
});

test("hosted onboarding explains storage protection without repeating the download", async ({ page }) => {
  await mountHostedApp(page, [false]);
  await updateSnapshot(page, {
    download: {
      ...initialSnapshot.download,
      phase: "installed",
      persistenceDenied: true,
    },
    models: models.map((candidate) =>
      candidate.fit === "recommended"
        ? { ...candidate, installed: true, setupComplete: true, remainingDownloadBytes: 0 }
        : candidate
    ),
    storage: { ...initialSnapshot.storage, persisted: false },
  });

  await everyModel(page);
  const device = await thisDevice(page);
  await expect(device).toContainText("The browser may clear models and chats when it runs low on room.");
  await device.getByRole("button", { name: "Protect it", exact: true }).click();
  await expect(device).toContainText("The browser said no for now.");
  await expect(device).toContainText("Keep a backup of your chats.");
  expect(await device.innerText()).not.toContain("\u2014");
  await expect(device.getByRole("button", { name: "Protect it", exact: true })).toHaveCount(0);
  await updateSnapshot(page, { download: { ...initialSnapshot.download, phase: "installed", persistenceDenied: false }, storage: { ...initialSnapshot.storage, persisted: true } });
  await expect(device).toContainText("Protected. The browser won't clear it by itself.");
  expect(await downloads(page)).toEqual([]);
  await page.goBack();
  await expect(arrival(page, "recommended model").getByRole("button", { name: "Open", exact: true })).toBeEnabled();
});

test("the first page is one screen, and everything else opens from it and closes again", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, { download: { ...initialSnapshot.download, phase: "idle" } });
  const fits = () => page.evaluate(() => document.documentElement.scrollHeight <= innerHeight);
  for (const [width, height] of [[1440, 900], [390, 844], [390, 664], [382, 580], [1194, 834]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(fits, { message: `${width} by ${height}` }).toBe(true);
  }
  await expect(page.getByRole("list", { name: "Chat models", exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Other models", exact: true }).click();
  await expect(title(page)).toHaveText("Models");
  await expect(rows(page)).toHaveCount(4);
  await page.getByRole("button", { name: "recommended model", exact: true }).click();
  await expect(title(page)).toHaveAccessibleName("recommended model");
  // While it comes in there is a reply to read, over the page.
  await updateSnapshot(page, { download: { ...initialSnapshot.download, phase: "downloading", modelVariantId: "model-recommended" } });
  for (const [width, height] of [[1440, 900], [390, 844], [390, 664], [382, 580], [1194, 834]]) {
    await page.setViewportSize({ width, height });
    await expect.poll(fits, { message: `coming in, ${width} by ${height}` }).toBe(true);
  }
  for (const [open, name] of [["Read a recorded reply", "A recorded reply"]]) {
    const button = page.getByRole("button", { name: open, exact: true });
    await button.click();
    const over = page.getByRole("dialog", { name, exact: true });
    await expect(over).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(over).toHaveCount(0);
    await expect(button).toBeFocused();
  }
});

// A module that fails while it loads stays failed until the page is loaded anew, and the app shares these: Settings opened
// before a model once kept every model from opening.
test("a model's page folds up into its row and opens out of it again", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, { download: { ...initialSnapshot.download, phase: "idle" } });
  // Presses (`gaps` ms apart), and what there is of the model's name in every frame until all is still.
  const press = (gaps: number[], name: string) => page.evaluate(async ([gaps, name]) => {
    const seen = (el: Element | null) => { for (let one = el; one; one = one.parentElement) if (Number(getComputedStyle(one).opacity) < 0.02) return false; return el !== null; };
    const go = () => [...document.querySelectorAll<HTMLElement>("#models > .page:not([inert]) button")].find((one) => ["Other models", name].includes(one.textContent!.trim()))!.click();
    let none = 0, moving = 0, frames = 0;
    go();
    for (const gap of gaps as number[]) { await new Promise((done) => setTimeout(done, gap)); go(); }
    const began = performance.now();
    while (performance.now() - began < 1500) {
      await new Promise(requestAnimationFrame);
      frames += 1;
      const goes = document.querySelectorAll(".name-folding").length > 0, stands = [...document.querySelectorAll("#models .who h1 > span, #models .models .name")].some((one) => one.textContent === name && seen(one));
      if (goes) moving += 1; else if (!stands) none += 1;
    }
    const pages = [...document.querySelectorAll<HTMLElement>("#models > .page")], light = document.querySelector(".arrival .light");
    return { none, moved: moving > 0 && moving < frames, pages: pages.length, held: pages.some((one) => one.inert || one.style.position !== ""), left: document.querySelectorAll(".name-folding").length, dark: light !== null && getComputedStyle(light).opacity !== "1" };
  }, [gaps, name] as const);
  const whole = { none: 0, moved: true, pages: 1, held: false, left: 0, dark: false };
  expect(await press([], "recommended model")).toEqual(whole);
  await expect(title(page)).toHaveText("Models");
  await expect(title(page)).toBeFocused();
  expect(await press([], "recommended model")).toEqual(whole);
  await expect(title(page)).toHaveAccessibleName("recommended model");
  // Whoever turns round on the way finds the same.
  expect(await press([150], "recommended model")).toEqual(whole);
  await expect(title(page)).toHaveAccessibleName("recommended model");
  expect(await press([120, 200, 90], "recommended model")).toEqual(whole);
  await expect(title(page)).toHaveAccessibleName("recommended model");
  // The browser's own way back is the same one.
  await page.getByRole("button", { name: "Other models", exact: true }).click();
  await expect(title(page)).toHaveText("Models");
  await page.goBack();
  await expect(title(page)).toHaveAccessibleName("recommended model");
  await expect(page.locator("#models > .page")).toHaveCount(1);
});

test("what the first page opens loads without a runtime", async ({ page }) => {
  await page.goto(`${devUrl}/outside-the-workbench`);
  for (const part of ["SettingsOver", "DeviceSettings"]) {
    const url = `/@fs/${resolve(`src/hosted/ui/${part}.svelte`)}`;
    expect(await page.evaluate(async (from) => import(/* @vite-ignore */ from).then(() => "loaded", (error) => String(error)), url), part).toBe("loaded");
  }
});

test("hosted onboarding presents model load failures as retryable failures", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "installed" },
    models: models.map((candidate) =>
      candidate.fit === "recommended"
        ? { ...candidate, installed: true, setupComplete: true, remainingDownloadBytes: 0 }
        : candidate
    ),
    runtime: {
      ...initialSnapshot.runtime,
      phase: "failed",
      reason: "The verified model configuration is incomplete.",
    },
  });

  const first = arrival(page, "recommended model");
  await expect(first).toContainText("The verified model configuration is incomplete.");
  await expect(page.getByRole("alert").filter({ hasText: "The verified model configuration is incomplete." }).first()).toBeAttached();
  await expect(first.getByRole("button", { name: "Try again", exact: true })).toBeEnabled();
  await expect(first).not.toContainText("already on this device");
});

test("the model an unproven browser is given first is fetched without a question", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, {
    models: [model("uncertain", { reason: "It hasn't run in Safari on this Mac yet." })],
    download: { ...initialSnapshot.download, phase: "idle" },
  });
  await arrival(page, "uncertain model").getByRole("button", { name: /^Download/ }).click();
  await expect.poll(() => downloads(page)).toEqual([{ id: "model-uncertain", options: { explicitUnsafeOverride: true } }]);
});

test("mobile warning actions keep safe choices first visually and in focus order", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "idle" },
  });

  await everyModel(page);
  await row(page, "uncertain model").getByRole("button", { name: "Download", exact: true }).click();
  const actions = arrival(page, "uncertain model").getByRole("alert").getByRole("button");
  await expectSafeActionFirst(page, actions, [
    "Other models",
    "Try it anyway",
  ]);
});

test("a saved conversation that cannot open offers another try, then a new chat", async ({ page }) => {
  await mountHostedApp(page);
  await updateSnapshot(page, {
    download: { ...initialSnapshot.download, phase: "installed" },
    models: models.map((candidate) =>
      candidate.fit === "recommended"
        ? { ...candidate, installed: true, setupComplete: true, remainingDownloadBytes: 0 }
        : candidate
    ),
    runtime: {
      ...initialSnapshot.runtime,
      phase: "failed",
      reason: "The saved conversation cannot open.",
      resetSessionAvailable: true,
    },
  });
  const first = arrival(page, "recommended model");
  await expect(first).toContainText("The saved conversation cannot open.");
  await expectSafeActionFirst(page, first.getByRole("button", { name: /^(Try again|Start a new chat)$/ }), ["Try again", "Start a new chat"]);
});
