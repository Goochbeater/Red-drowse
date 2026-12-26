import { expect, test } from "@playwright/test";
import { resolve } from "node:path";
import { chatsHeading, downloadButton, composer, devUrl, returnToChats } from "./workbench-navigation";
import { dashboardSource } from "../scripts/drowse-package.mjs";

const hostedHomeModule = `/@fs/${resolve("src/hosted/ui/HostedHome.svelte")}`;

test("first use chooses a model and later visits open the chat home", async ({ page }) => {
  await page.goto(`${devUrl}/app?fixture=1`);

  await expect(page.getByRole("heading", { name: "This device is ready" })).toHaveCount(0);
  await downloadButton(page).click();
  await expect(composer(page)).toBeVisible();
  await expect.poll(() => new URL(page.url()).searchParams.get("reopen")).toBe("1");

  await returnToChats(page);

  await page.goto(`${devUrl}/app?fixture=1`);
  await expect(chatsHeading(page)).toHaveText("Chats");
  await expect(page.getByRole("button", { name: "New chat", exact: true })).toBeEnabled();
  await expect(page.getByRole("main")).toContainText("Qwen3 1.7B fixture");
  await expect(page.getByRole("heading", { name: "This device is ready" })).toHaveCount(0);

  await page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Models", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Models", exact: true })).toBeVisible();
  await page.locator('.page-route[data-route="models"]').getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Chats", exact: true }).click();
  await expect(chatsHeading(page)).toHaveText("Chats");
});

test("missing model files preserve saved chats and offer a matching re-download", async ({ page }) => {
  await page.goto(`${devUrl}/outside-the-workbench`);
  await page.evaluate(async () => {
    localStorage.setItem("drowse.entry.v1", JSON.stringify({
      version: 1,
      completedAt: Date.now() - 60_000,
      lastModelVariantId: "qwen3-1.7b-fixture",
    }));
    const samplingState = {
      temperature: 0.7,
      top_p: 0.95,
      top_k: null,
      max_tokens: 256,
      seed: null,
      system_prompt: "",
      stop_sequences: "",
      logit_bias_text: "",
      presence_penalty: 0,
      frequency_penalty: 0,
      thinking: false,
      return_top_k: 8,
      user_role: "user",
      assistant_role: "assistant",
    };
    const nodeFields = {
      role_label: null, thinking_text: null, aggregate_readings: {}, applied_steering: null,
      finish_reason: null, starred: false, notes: "", created_at: Date.now(), edited_at: null,
      edit_count: 0, mean_logprob: null, mean_surprise: null, tokens: null,
      thinking_tokens: null, raw_token_ids: null, aggregate_measurements: null, prompt_capture: null,
    };
    const snapshot = {
      version: 8,
      savedAt: "2026-09-04T12:00:00.000Z",
      model_id: "qwen3-1.7b-fixture",
      session_id: "default",
      tree: {
        tree_format: 2,
        drowse_version: "fixture",
        model_id: "qwen3-1.7b-fixture",
        session_id: "default",
        name: null,
        root_id: "root",
        active_node_id: "user-1",
        rev: 1,
        nodes: [
          { ...nodeFields, id: "root", parent_id: null, role: "system", text: "", recipe: null },
          { ...nodeFields, id: "user-1", parent_id: "root", role: "user", text: "Saved prompt", recipe: null },
        ],
        children_of: { root: ["user-1"], "user-1": [] },
        cast: {},
      },
      steerRack: [],
      subspaceAlong: 0.5,
      readOnlyRecipe: null,
      probeRack: { sortMode: "name", active: [], entries: [] },
      highlightState: { target: null, compareTarget: null, compareTwo: false, smoothBlend: false },
      samplingState,
    };
    const record = {
      schemaVersion: 1,
      id: "saved-chat",
      name: "Still here",
      avatarSeed: "saved-avatar",
      modelId: "qwen3-1.7b-fixture",
      createdAt: Date.now() - 60_000,
      updatedAt: Date.now(),
      snapshot,
    };
    await new Promise<void>((resolve, reject) => {
      const request = indexedDB.open("drowse-saved-conversations", 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains("conversations")) {
          request.result.createObjectStore("conversations", { keyPath: "id" });
        }
      };
      request.onerror = () => reject(request.error);
      request.onsuccess = () => {
        const database = request.result;
        const transaction = database.transaction("conversations", "readwrite");
        transaction.objectStore("conversations").put(record);
        transaction.oncomplete = () => {
          database.close();
          resolve();
        };
        transaction.onerror = () => reject(transaction.error);
      };
    });
  });

  await page.goto(`${devUrl}/app?fixture=1`);
  await expect(chatsHeading(page)).toHaveText("Chats");
  await expect(page.getByText("There is no model on this device.")).toBeVisible();
  await expect(page.getByText("Your chats are kept either way.")).toBeVisible();
  const card = page.locator('[data-saved-conversation="saved-chat"]');
  await expect(card).toContainText("Still here");
  await expect(card).toContainText(/needs \d/);
  await card.locator("button").filter({ hasText: "Still here" }).click();
  await expect(page.getByText("“Still here” opens as soon as it's here.")).toBeVisible();
  await downloadButton(page).click();
  await expect(composer(page)).toBeVisible();
  await expect(page.getByRole("heading", { name: "Models", exact: true })).toHaveCount(0);
  await expect(page.locator(".msg").filter({ hasText: "Saved prompt" })).toBeVisible();
});

test("returning home explains unprotected storage with an actionable control", async ({ page }) => {
  await page.goto(`${devUrl}/outside-the-workbench`);
  await page.evaluate(async ({ hostedHomeModule, libraryModule }) => {
    const [{ default: HostedHome }, { mount }, { conversationLibrary }] = await Promise.all([
      import(hostedHomeModule),
      import("/e2e/svelte-runtime.ts"),
      import(libraryModule),
    ]);
    // The page speaks of storage once there is a chat to lose.
    conversationLibrary.listSummaries = async () => ({ conversations: [{
      id: "kept-chat", name: "Kept chat", avatarSeed: "kept", modelId: "kept-model", messageCount: 2, threadCount: 1,
      createdAt: Date.now(), updatedAt: Date.now(),
    }], issues: [] });
    const snapshot = {
      phase: "supported",
      headline: "This device is ready",
      detail: "Ready",
      checks: [],
      models: [],
      download: { available: true, phase: "idle", reason: "Ready" },
      runtime: { available: true, phase: "unloaded", reason: "Ready" },
      storage: { availableBytes: 2_000_000_000, persisted: false },
    };
    const controller = {
      capabilities: () => ({ signals: { appleMobile: false } }),
      retryPersistence: async () => { document.body.dataset.protect = "asked"; return false; },
      check: async () => {},
      open: async () => {},
    };
    document.body.replaceChildren();
    const target = document.createElement("div");
    document.body.append(target);
    mount(HostedHome, {
      target,
      props: {
        controller,
        snapshot,
        onChooseModels() {},
      },
    });
  }, { hostedHomeModule, libraryModule: `/@fs${dashboardSource}/lib/stores/savedConversations.svelte.ts` });

  await expect(page.getByText(/Your chats are only in this browser, which may clear them/)).toBeVisible();
  await expect(page.getByRole("button", { name: "Back up now", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "More for all chats", exact: true }).click();
  await page.getByRole("menuitem", { name: "Protect storage", exact: true }).click();
  await expect(page.locator("body")).toHaveAttribute("data-protect", "asked");
  await expect(page.getByText(/It said no to protecting them for now/)).toBeVisible();
});

test("returning home remains usable at narrow phone widths", async ({ page }) => {
  await page.goto(`${devUrl}/outside-the-workbench`);
  await page.evaluate(() => {
    localStorage.setItem("drowse.entry.v1", JSON.stringify({
      version: 1,
      completedAt: Date.now(),
      lastModelVariantId: "qwen3-1.7b-fixture",
    }));
  });

  for (const width of [390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto(`${devUrl}/app?fixture=1`);
    await expect(chatsHeading(page)).toHaveText("Chats");
    await expect(page.getByRole("button", { name: "Choose a model", exact: true })).toBeVisible();
    await expect(page.getByRole("navigation", { name: "Primary navigation" }).getByRole("link", { name: "Models", exact: true })).toBeVisible();
    expect(await page.evaluate(() =>
      document.documentElement.scrollWidth <= window.innerWidth + 1
    )).toBe(true);
  }
});
