import { expect, test, type Page } from "@playwright/test";
import { composer, devUrl, openMenuItem, preferView, sourceUrl, storesUrl } from "./workbench-navigation";

// The Simple view over the in-page fixture model: a chat, the reading of a word, the loom, Steer,
// the Chats panel, and the way to Technical and back.

async function openSimple(page: Page) {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await preferView(page, "simple");
  await page.goto(`${devUrl}/app?layoutFixture=instruments&view=simple`);
  await expect(page.getByRole("heading", { name: "Drowse Simple", exact: true })).toBeAttached({ timeout: 30_000 });
}

const conversation = (page: Page) => page.getByRole("region", { name: "Conversation", exact: true });
const reply = (page: Page) => conversation(page).getByRole("group", { name: /^Reply\./ }).last();
// (Beside the chat on a wide screen, a sheet on a phone.)
const reading = (page: Page) => page.getByRole("region", { name: /^Reading of / }).or(page.getByRole("dialog", { name: /^Reading of / }));
const settled = (page: Page) => page.evaluate(() => Promise.all(document.getAnimations().filter((one) => one.effect?.getComputedTiming().iterations !== Infinity).map((one) => one.finished.catch(() => undefined))));
const steerPanel = (page: Page) => page.getByRole("region", { name: "Steer the next answer", exact: true });
const view = (page: Page, name: string) => page.getByRole("group", { name: "View", exact: true }).getByRole("button", { name, exact: true }).click();
const noOverflow = (page: Page) => expect.poll(() => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);

async function ask(page: Page, question: string) {
  const replies = conversation(page).getByRole("group", { name: /^Reply\./ });
  const before = await replies.count();
  await page.getByRole("textbox", { name: "Message", exact: true }).fill(question);
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(replies).toHaveCount(before + 1, { timeout: 15_000 });
  await expect(reply(page)).toContainText("runtime fixture.", { timeout: 15_000 });
  await expect(conversation(page).getByRole("button", { name: "Ask again", exact: true })).toHaveCount(before + 1);
}

test("chat, the reading of a word, another word, steering, the loom, Chats and Technical", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSimple(page);

  await ask(page, "Why does ice float?");
  await expect(reply(page)).toContainText("This is a deterministic local Drowse runtime fixture.");
  const column = async () => (await reply(page).boundingBox())!.width;
  const widthBefore = await column();

  // A word opens its reading beside the chat, which keeps its column.
  await reply(page).locator(".w").nth(2).click();
  await expect(reading(page)).toBeVisible();
  await expect.poll(async () => Math.abs(await column() - widthBefore)).toBeLessThan(2);
  const ways = reading(page).getByRole("group", { name: "Ways to read this word", exact: true });
  const way = (name: string) => ways.getByRole("button", { name, exact: true });
  await expect(way("Instead")).toHaveAttribute("aria-pressed", "true");
  const instead = reading(page).getByRole("list", { name: "Words that could have stood here", exact: true });
  await expect(instead.getByRole("button", { name: /what it wrote$/ })).toHaveCount(1);
  expect(await instead.getByRole("button", { name: /%/ }).count()).toBeGreaterThan(1);

  await way("Layers").click();
  await expect(way("Layers")).toHaveAttribute("aria-pressed", "true");
  await expect(reading(page).getByRole("slider", { name: "Layer", exact: true })).toBeVisible();
  await expect(reading(page).getByRole("listitem").first()).toContainText("%");

  await way("Neurons").click();
  await expect(way("Neurons")).toHaveAttribute("aria-pressed", "true");
  await expect(reading(page).getByRole("button", { name: /L\d+(n|ov)\d+ .*of the hardest push/ }).first()).toBeVisible();

  await way("Attention").click();
  await expect(way("Attention")).toHaveAttribute("aria-pressed", "true");
  const drew = reading(page).getByRole("list", { name: "The earlier words it drew on, the strongest first", exact: true }).getByRole("button");
  await expect(drew.first()).toHaveAttribute("aria-pressed", "true");
  await expect(drew.first()).toContainText("%");
  // What it looked for, what that was found by and what it brought back, each with the neuron that did the most. They are
  // fitted here, so the page says why they are gold.
  const told = (name: string) => reading(page).getByRole("button", { name: new RegExp(`^${name}`) });
  await expect(told("It looked for words like")).toContainText(/L\dq\d+/);
  await expect(told("It was marked as one like")).toContainText(/L\dk\d+/);
  await expect(told("And brought back")).toContainText(/L\dov\d+/);
  await reading(page).getByRole("button", { name: "Why these are gold", exact: true }).click();
  await expect(reading(page)).toContainText("The gold ones are synthetic.");
  await drew.nth(1).click();
  await expect(drew.nth(1)).toHaveAttribute("aria-pressed", "true");
  await expect(drew.first()).toHaveAttribute("aria-pressed", "false");
  await expect(told("It looked for words like")).toBeVisible();

  // Another word of one's own: the reply goes on from there, and the first way is kept.
  await way("Instead").click();
  await reading(page).getByRole("textbox", { name: "Put in a word of your own", exact: true }).fill("steam");
  await reading(page).getByRole("button", { name: "Go on", exact: true }).click();
  await expect(reply(page)).toContainText("This is steam", { timeout: 15_000 });
  await expect(reply(page)).toContainText("runtime fixture.");
  await expect(conversation(page)).toContainText("2 of 2");
  await conversation(page).getByRole("button", { name: "The way before", exact: true }).click();
  await expect(reply(page)).toContainText("This is a deterministic");
  await conversation(page).getByRole("button", { name: "The way after", exact: true }).click();
  await expect(reply(page)).toContainText("This is steam");
  await page.keyboard.press("Escape");
  await expect(reading(page)).toHaveCount(0);

  // The share card of an answer.
  await conversation(page).getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Share as a picture" }).click();
  const share = page.getByRole("dialog", { name: "Share this answer", exact: true });
  await expect(share.getByLabel("A picture of the question and the answer")).toBeVisible();
  await expect(share.getByRole("button", { name: "Copy text", exact: true })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(share).toHaveCount(0);

  // The loom has both ways; one press takes the chat down another.
  await view(page, "Loom");
  const passages = page.getByRole("tree", { name: "Passages", exact: true }).getByRole("treeitem");
  const first = passages.filter({ hasText: "a deterministic local Drowse" }).filter({ hasNotText: "steam" });
  await expect(passages.filter({ hasText: "steamdeterministic" })).toHaveAttribute("aria-selected", "true");
  await expect(first).toHaveCount(1);
  await page.getByRole("button", { name: "See it on a globe", exact: true }).click();
  await page.getByRole("button", { name: "Back to the map", exact: true }).click();
  // The drawing takes the press for the passage under it, once it has flown back to the map.
  await expect(async () => {
    const box = (await first.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect(first).toHaveAttribute("aria-selected", "true", { timeout: 1_000 });
  }).toPass();
  await view(page, "Chat");
  await expect(reply(page)).toContainText("This is a deterministic");

  // Steer: find a neuron, turn it up, and the next answer is asked with it.
  const steer = page.getByRole("button", { name: /^Steer( \d+)?$/ });
  await steer.click();
  await expect(steerPanel(page)).toBeVisible();
  await steerPanel(page).getByRole("textbox", { name: "Find something to turn", exact: true }).fill("L0n20");
  const dial = steerPanel(page).getByRole("slider", { name: "Less or more of this", exact: true });
  await dial.focus();
  await dial.press("ArrowRight");
  await dial.press("ArrowRight");
  await expect(dial).toHaveValue("1");
  await page.keyboard.press("Escape");
  await expect(steerPanel(page)).toHaveCount(0);
  // The composer then says what is turned up.
  await expect(page.getByRole("button", { name: "Stop steering by L0n20", exact: true })).toBeVisible();
  await ask(page, "Say it again.");
  const steering = () => page.evaluate(async url => {
    const { loomTree } = await import(url);
    return [...loomTree.nodes.values()].filter((node: any) => node.role === "assistant").map((node: any) => JSON.stringify(node.recipe?.steering ?? null));
  }, storesUrl);
  const sent: string[] = await steering();
  expect(sent.at(-1)).toMatch(/L0\D*20/);
  expect(sent.slice(0, -1).join()).not.toMatch(/L0\D*20/);
  await page.getByRole("button", { name: "Stop steering by L0n20", exact: true }).click();
  await expect(steer).toHaveAccessibleName("Steer");

  // The Chats panel lists this chat.
  await page.getByRole("button", { name: "Chats", exact: true }).click();
  const chats = page.getByRole("dialog", { name: "Chats", exact: true });
  await expect(chats.getByRole("button", { name: "New chat", exact: true })).toBeVisible();
  await expect(chats.getByRole("button", { name: /^Why does ice float\? / })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(chats).toHaveCount(0);

  // Technical and back: the same conversation in both, and the choice is kept.
  const face = (name: string) => page.getByRole("group", { name: "Interface", exact: true }).getByRole("button", { name, exact: true }).click();
  await face("Technical");
  await expect(composer(page)).toBeVisible();
  await expect(page.locator("main h1")).toHaveText("Workbench");
  await expect(page.locator(".chat .msg:not(.user)")).toHaveCount(2);
  await expect(page.locator(".chat")).toContainText("Say it again.");
  expect(await page.evaluate(() => localStorage.getItem("drowse.mode"))).toBe("technical");
  await face("Simple");
  await expect(conversation(page).getByRole("article").filter({ hasText: "Say it again." })).toBeVisible();
  await expect(conversation(page).getByRole("group", { name: /^Reply\./ })).toHaveCount(2);
  expect(await page.evaluate(() => localStorage.getItem("drowse.mode"))).toBe("simple");

  expect(errors).toEqual([]);
});

test("Circuits: the words of an answer, what led to one of them, and every way in", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSimple(page);

  // Without an answer it says what comes here, and leads back.
  await view(page, "Circuits");
  await expect(page.getByRole("heading", { name: "Nothing to follow yet", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Ask something", exact: true }).click();
  await ask(page, "Why does ice float?");

  // All of the answer's words, and the neurons that did the most over all of them.
  await view(page, "Circuits");
  const map = page.getByRole("application", { name: /^The words of the answer and what led to each/ }), title = (name: string) => page.getByRole("heading", { level: 2, name, exact: true });
  await expect(page.getByRole("heading", { name: /^Did the most in this answer/ })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("button", { name: /L\d+(n|ov)\d+ .*of what raised its words/ }).first()).toBeVisible();

  // The arrow keys go from word to word, and through the layers of one.
  await map.focus();
  await map.press("ArrowRight");
  await expect(title("This")).toBeVisible();
  await expect(page.getByText(/^The word it wrote/)).toBeVisible();
  await map.press("ArrowRight");
  await expect(title("is")).toBeVisible();
  await expect(page.getByRole("heading", { name: "What led to it", exact: true })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText(/came from neurons and .* from earlier words\./)).toBeVisible({ timeout: 30_000 });
  await map.press("ArrowDown");
  await expect(page.getByText(/^(At|Already there at) layer \d+/)).toBeVisible();
  await map.press("ArrowUp");
  await expect(page.getByText(/^The word it wrote/)).toBeVisible();

  // One that led to it can be taken in hand: said what it read, turned down, silenced.
  const led = page.locator(".circuits .row").getByRole("button", { name: /^.*L\d+(n|ov)\d+/ }).first();
  await led.click();
  await expect(page.getByText(/of what raised it\./)).toBeVisible();
  const silence = page.getByRole("button", { name: "Silence it", exact: true });
  await silence.click();
  await expect(page.getByRole("button", { name: "Silenced", exact: true })).toHaveAttribute("aria-pressed", "true");
  await page.getByRole("button", { name: "Silenced", exact: true }).click();
  await expect(silence).toBeVisible();

  // Escape lets go of the word, and the whole answer is there again.
  await page.keyboard.press("Escape");
  await expect(page.getByRole("heading", { name: /^Did the most in this answer/ })).toBeVisible();

  // From the chat: the word that is being read there is the one it opens at.
  await view(page, "Chat");
  await reply(page).locator(".w").nth(3).click();
  await expect(reading(page)).toBeVisible();
  const word = (await reply(page).locator(".w").nth(3).innerText()).trim();
  await view(page, "Circuits");
  await expect(title(word)).toBeVisible();
  await expect(page.getByText(/^The word it wrote/)).toBeVisible();

  // And from what the lens read of it at a layer: the word that is pressed is the one that is followed, also where another was written.
  await view(page, "Chat");
  await reply(page).locator(".w").nth(3).click();
  const ways = reading(page).getByRole("group", { name: "Ways to read this word", exact: true });
  await ways.getByRole("button", { name: "Layers", exact: true }).click();
  const read = reading(page).getByRole("listitem").first().getByRole("button");
  const said = (await read.locator("b").innerText()).trim();
  await read.click();
  await expect(title(said)).toBeVisible();
  await expect(page.getByText(said === word ? /^The word it wrote/ : `In place of “${word}”`)).toBeVisible();

  // With a second answer there is a way from one to the other.
  await view(page, "Chat");
  await page.keyboard.press("Escape");
  await ask(page, "Say it again.");
  await view(page, "Circuits");
  await expect(title("Answer 2 of 2")).toBeVisible();
  await page.getByRole("button", { name: "The answer before", exact: true }).click();
  await expect(title("Answer 1 of 2")).toBeVisible();
  await noOverflow(page);
  expect(errors).toEqual([]);
});

test("from one neuron to the next the card changes once, and nothing at its top moves", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSimple(page);
  await ask(page, "Why does ice float?");
  // (The test model doesn't tell its shape, which the picture of all its neurons is drawn from.)
  await page.evaluate(async (url) => {
    const { sessionState } = await import(url);
    sessionState.info = { ...sessionState.info, architecture: { model_type: "fixture", layers: 4, hidden_size: 64, neurons_per_layer: 256, heads_per_layer: 4, attention_channels: Array.from({ length: 4 }, () => ({ ov: 256, q: 256, k: 256 })) } };
  }, sourceUrl("lib/stores/session.svelte.ts"));
  // (And it answers at once, where a real one takes a tenth of a second.)
  await page.evaluate(async (url) => {
    const { runtimeClient } = await import(url), own = runtimeClient.instruments;
    for (const name of ["unitRead", "unitLabels", "unitActivity"]) { const ask = own[name]?.bind(own); if (ask) own[name] = async (...what: unknown[]) => { await new Promise((done) => setTimeout(done, 110)); return ask(...what); }; }
  }, sourceUrl("lib/runtime/client.ts"));
  await view(page, "Neurons");
  await page.getByRole("button", { name: "Attention neurons", exact: true }).click();
  const field = page.getByRole("application", { name: /^All neurons, layer by layer/ }), title = page.locator(".neurons article h2");
  await expect(page.getByRole("heading", { level: 2, name: "Every attention neuron", exact: true })).toBeVisible();
  const box = (await field.boundingBox())!, press = (x: number, y: number) => page.mouse.click(box.x + box.width * x, box.y + box.height * y);
  await press(0.3, 0.3);
  await expect(title).toHaveAttribute("aria-label", /\S/);
  await settled(page);
  for (const [x, y] of [[0.6, 0.32], [0.45, 0.5], [0.7, 0.55]]) {
    const before = await title.getAttribute("aria-label");
    await page.evaluate(() => {
      const own = window as unknown as { seen: string[]; look: number }, told = () => {
        const top = (query: string) => { const one = document.querySelector(query); return one ? Math.round(one.getBoundingClientRect().top) : "gone"; };
        own.seen.push(`${top(".neurons article h2")} ${top(".neurons article .hand")} ${document.querySelector(".neurons .map .card") ? "told" : "gone"} ${document.querySelector(".neurons article h2")?.getAttribute("aria-label") ?? "unnamed"}`);
        own.look = requestAnimationFrame(told);
      };
      own.seen = []; told();
    });
    await press(x, y);
    await expect(title).not.toHaveAttribute("aria-label", before!);
    await page.waitForTimeout(400);
    const seen = await page.evaluate(() => { const own = window as unknown as { seen: string[]; look: number }; cancelAnimationFrame(own.look); return own.seen; });
    const stood = [...new Set(seen.map((one) => one.split(" ").slice(0, 3).join(" ")))], named = seen.map((one) => one.split(" ").slice(3).join(" ")).filter((one, i, all) => one !== all[i - 1]);
    expect(stood).toHaveLength(1);
    expect(stood[0]).not.toContain("gone");
    expect(named).toHaveLength(2);
    expect(named).not.toContain("unnamed");
  }
});

test("a dial's thumb stays under the pointer, and what it is set to goes in steps", async ({ page }) => {
  await openSimple(page);
  await page.getByRole("button", { name: /^Steer( \d+)?$/ }).click();
  await steerPanel(page).getByRole("textbox", { name: "Find something to turn", exact: true }).fill("L0n20");
  const dial = steerPanel(page).getByRole("slider", { name: "Less or more of this", exact: true }), thumb = steerPanel(page).locator(".dial .thumb");
  await expect(dial).toBeVisible();
  await settled(page);
  const box = (await dial.boundingBox())!, y = box.y + box.height / 2, at = (share: number) => box.x + 10 + (box.width - 20) * share;
  const [min, max, step] = await Promise.all(["min", "max", "step"].map(async (what) => Number(await dial.getAttribute(what)))), stepped = async () => Number(await dial.inputValue()) / step;
  const middle = () => thumb.evaluate((el) => { const b = el.getBoundingClientRect(); return b.left + b.width / 2; });
  await page.mouse.move(at(0.6), y);
  await page.mouse.down();
  for (const share of [0.623, 0.6313, 0.744, 0.7486]) {
    await page.mouse.move(at(share), y);
    await expect.poll(async () => Math.abs((await middle()) - at(share)), { timeout: 2_000 }).toBeLessThan(0.6);
    expect(await stepped()).toBeCloseTo(Math.round(await stepped()), 6);
  }
  // Out of the dial's own height the pointer still has it; let go of, the thumb stands where its strength is.
  await page.mouse.move(at(0.8), y + 90);
  await expect.poll(async () => Math.abs((await middle()) - at(0.8)), { timeout: 2_000 }).toBeLessThan(0.6);
  await page.mouse.up();
  const value = Number(await dial.inputValue());
  await expect.poll(async () => Math.abs((await middle()) - at((value - min) / (max - min))), { timeout: 2_000 }).toBeLessThan(0.6);
  // And without a pointer it goes a step at a time, as before.
  await dial.focus();
  await dial.press("ArrowRight");
  await expect.poll(async () => Number(await dial.inputValue())).toBeCloseTo(value + step, 6);
});

test("on a phone the reading of a word comes up without horizontal overflow", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSimple(page);
  await ask(page, "Why does ice float?");
  await noOverflow(page);
  await reply(page).locator(".w").first().click();
  await expect(reading(page)).toBeInViewport();
  const box = (await reading(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual(391);
  await noOverflow(page);
});

test("a word that was only pointed at doesn't stay in the answer once its reading is closed", async ({ page }) => {
  await openSimple(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await ask(page, "Why does ice float?");
  const said = await reply(page).textContent();
  await reply(page).locator(".w").nth(2).click();
  const other = reading(page).getByRole("button", { name: /, \d+(\.\d+)?%$/ }).nth(1), box = (await other.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2 - 12, box.y + box.height / 2);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
  await expect(reply(page)).not.toHaveText(said!);
  await page.keyboard.press("Escape");
  await expect(reading(page)).toHaveCount(0);
  await expect(reply(page)).toHaveText(said!);
  await expect(reply(page).locator(".w.later")).toHaveCount(0);
});

test("in a window as low as a phone's on its side the field for a word of one's own is whole", async ({ page }) => {
  await page.setViewportSize({ width: 874, height: 291 });
  await openSimple(page);
  await ask(page, "Why does ice float?");
  await reply(page).locator(".w").nth(2).click();
  // (The sheet is still on its way up when the field is first there.)
  await expect.poll(async () => { const field = await reading(page).locator("form").boundingBox(); return field ? field.y + field.height : null; }).toBeLessThanOrEqual(291 - 8);
});

test("the menu of an answer stays in a small window and clear of the header", async ({ page }) => {
  await page.setViewportSize({ width: 360, height: 640 });
  await openSimple(page);
  await ask(page, "Why does ice float?");
  await page.getByRole("button", { name: "More", exact: true }).last().click();
  const menu = page.getByRole("menu", { name: "More for this reply", exact: true }), [box, header] = [(await menu.boundingBox())!, (await page.getByRole("group", { name: "View", exact: true }).boundingBox())!];
  expect(box.x + box.width).toBeLessThanOrEqual(352);
  expect(box.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(box.y + box.height).toBeLessThanOrEqual(640);
});

test("on a phone a word at the end of a long chat comes above the sheet when it is pressed", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSimple(page);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.evaluate(async (url) => {
    const { applyTreeSnapshot, loomTree } = await import(url), text = "Ice floats on water because it takes more room for the same weight. ".repeat(24).trim();
    const tokens = (text.match(/\S+\s*/g) ?? []).map((text, raw_index) => ({ text, raw_index, token_id: raw_index + 1, logprob: -0.2 }));
    const make = (id: string, parent_id: string | null, role: string, text: string, more = {}) => ({ id, parent_id, role, text, starred: false, role_label: null, recipe: null, finish_reason: "stop", aggregate_readings: {}, thinking_tokens: [], tokens: [], ...more });
    applyTreeSnapshot({
      tree_format: 2, drowse_version: "test", session_id: loomTree.session_id, model_id: loomTree.modelId, root_id: "root", active_node_id: "said", rev: loomTree.rev + 100, cast: {},
      nodes: [make("root", null, "system", ""), make("asked", "root", "user", "Why does ice float?"), make("said", "asked", "assistant", text, { tokens, recipe: { steering: null, sampling: null, thinking: null, seed: null, probes: [], probe_hashes: {} } })],
      children_of: { root: ["asked"], asked: ["said"], said: [] },
    });
  }, storesUrl);
  await expect(reply(page)).toContainText("same weight.");
  await page.waitForTimeout(600);
  const last = reply(page).locator(".w").last();
  await page.locator(".scroller").evaluate(el => { el.scrollTop = el.scrollHeight; });
  await last.click();
  await expect(reading(page)).toBeInViewport();
  await page.waitForTimeout(1200);
  const [word, sheet] = [(await last.boundingBox())!, (await reading(page).boundingBox())!];
  expect(word.y + word.height).toBeLessThan(sheet.y);
});

test("on a phone an answer beside the one that is read comes to the left of the window when it is taken up", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSimple(page);
  await ask(page, "Why does ice float?");
  await reply(page).locator(".w").nth(2).click();
  await reading(page).getByRole("textbox", { name: "Put in a word of your own", exact: true }).fill("steam");
  await reading(page).getByRole("button", { name: "Go on", exact: true }).click();
  await expect(reply(page)).toContainText("This is steam", { timeout: 15_000 });
  await expect(reply(page)).toContainText("runtime fixture.");
  await page.keyboard.press("Escape");
  await view(page, "Loom");
  const passages = page.getByRole("tree", { name: "Passages", exact: true }).getByRole("treeitem"), left = (one: ReturnType<Page["locator"]>) => one.evaluate(el => Math.round(el.getBoundingClientRect().left));
  const read = passages.filter({ hasText: "steam" }), other = passages.filter({ hasText: "a deterministic local Drowse" }).filter({ hasNotText: "steam" });
  await expect(other).toHaveCount(1);
  await page.waitForTimeout(1200);
  const from = await left(read);
  const at = (await other.boundingBox())!;
  await page.mouse.click(at.x + 90, at.y + at.height / 2);
  await page.waitForTimeout(1600);
  await expect(other).toHaveAttribute("aria-selected", "true");
  expect(Math.abs(await left(other) - from)).toBeLessThan(6);
});

test("a message that is being written goes along to Technical and back", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const interfaceTo = (name: string) => page.getByRole("group", { name: "Interface", exact: true }).getByRole("button", { name, exact: true }).click();

  await openSimple(page);
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("How cold does it have");
  await interfaceTo("Technical");
  await expect(composer(page)).toHaveValue("How cold does it have");
  await composer(page).fill("How cold does it have to be?");
  await interfaceTo("Simple");
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toHaveValue("How cold does it have to be?");

  // A base model's text is one text, in Simple as in Technical.
  await page.goto(`${devUrl}/app?layoutFixture=base&view=simple`);
  const beginning = page.getByRole("textbox", { name: "Text", exact: true });
  await beginning.fill("Once upon a time");
  await interfaceTo("Technical");
  const text = page.getByRole("textbox", { name: "Editable completion buffer", exact: true });
  await expect(text).toHaveValue(/Once upon a time$/);
  await text.press("End");
  await text.pressSequentially(" there was");
  await interfaceTo("Simple");
  await expect(beginning).toHaveValue("Once upon a time there was");
});

test("a chat model told to go on with raw text in Technical chats again from Simple", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  const interfaceTo = (name: string) => page.getByRole("group", { name: "Interface", exact: true }).getByRole("button", { name, exact: true }).click();

  await openSimple(page);
  await expect(page.getByRole("button", { name: "Raw text", exact: true })).toHaveCount(0);
  await interfaceTo("Technical");
  await page.getByRole("group", { name: "Format", exact: true }).getByRole("button", { name: "Raw", exact: true }).click();
  await interfaceTo("Simple");
  await expect(page.getByRole("textbox", { name: "Text", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Raw text", exact: true }).click();
  await expect(page.getByRole("textbox", { name: "Message", exact: true })).toBeFocused();
  await expect(page.getByRole("button", { name: "Raw text", exact: true })).toHaveCount(0);
});

test("in Simple the browser keeps its own keys, and Help speaks of what is there", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openSimple(page);
  await ask(page, "Why does ice float?");
  await page.evaluate(() => { (window as unknown as { taken: boolean[] }).taken = []; window.addEventListener("keydown", (event) => { if (event.ctrlKey && event.key.length === 1) (window as unknown as { taken: boolean[] }).taken.push(event.defaultPrevented); }); });
  const taken = () => page.evaluate(() => (window as unknown as { taken: boolean[] }).taken.splice(0));
  for (const key of ["r", "e", "d"]) await page.keyboard.press(`Control+${key}`);
  expect(await taken()).toEqual([false, false, false]);
  await expect(conversation(page).getByRole("group", { name: /^Reply\./ })).toHaveCount(1);

  await openMenuItem(page, "Help and shortcuts");
  const help = page.getByRole("region", { name: "Help reference", exact: true });
  await expect(help.getByRole("term").first()).toHaveText("Chat");
  await help.getByRole("button", { name: "Keyboard shortcuts", exact: true }).click();
  await expect(help).toContainText("Moves between passages");
  await expect(help).not.toContainText("Generates another answer");
  await page.keyboard.press("Escape");

  await page.getByRole("group", { name: "Interface", exact: true }).getByRole("button", { name: "Technical", exact: true }).click();
  await expect(composer(page)).toBeVisible();
  // There they are the workbench's: each opens its dialog over the conversation, and Escape is free again after it.
  for (const [key, title] of [["e", "Edit turn"], ["b", "Start a branch"], ["d", "Delete branch"]]) {
    await page.keyboard.press(`Control+${key}`);
    await expect(page.getByRole("dialog", { name: title, exact: true })).toBeVisible();
    expect(await taken()).toEqual([true]);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  await openMenuItem(page, "Help and shortcuts");
  await expect(help.getByRole("term").first()).toHaveText("Workbench");
  await expect(help).toContainText("Generates another answer");
  await page.keyboard.press("Escape");
  await expect(help).toHaveCount(0);
});
