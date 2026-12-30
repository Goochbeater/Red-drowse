import { expect, test, type Page } from "@playwright/test";
import { devUrl, preferView } from "./workbench-navigation";

// What a window of another size does to the page: a zoom, a phone that is turned, a tablet, a phone that unfolds. What
// stands where it does because of the window is there at once, and nothing lies on anything else.

async function open(page: Page, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await preferView(page, "simple");
  await page.goto(`${devUrl}/app?layoutFixture=instruments&view=simple`);
  await expect(page.getByRole("heading", { name: "Drowse Simple", exact: true })).toBeAttached({ timeout: 30_000 });
  await expect(page.locator(".page-route, .app-route.under")).toHaveCount(0, { timeout: 30_000 });
  await page.waitForTimeout(1200);
}

/** Where some things stand in each of the first frames after the window gets another size. */
async function turned(page: Page, selectors: string[], size: { width: number; height: number }): Promise<number[][]> {
  await page.evaluate((selectors) => {
    const seen: number[][] = [];
    (window as unknown as { seen: number[][] }).seen = seen;
    addEventListener("resize", () => requestAnimationFrame(function step() {
      seen.push(selectors.flatMap((selector) => { const at = document.querySelector(selector)!.getBoundingClientRect(); return [at.left, at.top, at.width].map(Math.round); }));
      if (seen.length < 40) requestAnimationFrame(step);
    }), { once: true });
  }, selectors);
  await page.setViewportSize(size);
  await expect.poll(() => page.evaluate(() => (window as unknown as { seen: number[][] }).seen.length)).toBe(40);
  return page.evaluate(() => (window as unknown as { seen: number[][] }).seen);
}
const still = (frames: number[][]) => {
  const last = frames.at(-1)!;
  // (Two frames to measure and lay out in.)
  for (const [i, frame] of frames.entries()) if (i > 2) expect(frame, `frame ${i}`).toEqual(last);
};

test("the field of an empty chat is at its place at once in a window of another size", async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  const field = page.locator(".dock");
  const before = (await field.boundingBox())!;
  still(await turned(page, [".dock", ".simple textarea"], { width: 760, height: 980 }));
  const after = (await field.boundingBox())!;
  expect(after.width).not.toBe(before.width);
  still(await turned(page, [".dock", ".simple textarea"], { width: 1280, height: 720 }));
});

test("the word that is read stays in sight, and nothing slides after the window", async ({ page }) => {
  test.slow();
  await open(page, { width: 1440, height: 900 });
  const conversation = page.getByRole("region", { name: "Conversation", exact: true }), replies = conversation.getByRole("group", { name: /^Reply\./ });
  for (const [i, question] of ["Why does ice float?", "And why is the sky blue?", "What is a lighthouse for?", "How deep is the sea?", "Who paints at night?"].entries()) {
    await page.getByRole("textbox", { name: "Message", exact: true }).fill(question);
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(replies.nth(i)).toContainText("runtime fixture.", { timeout: 15_000 });
    await expect(conversation.getByRole("button", { name: "Ask again", exact: true })).toHaveCount(i + 1);
  }
  // With no word open, the reply at the reading line stays there.
  const middle = async () => { const [box, room] = await Promise.all([replies.nth(1).boundingBox(), conversation.boundingBox()]); return (box!.y - room!.y) / room!.height; };
  await page.setViewportSize({ width: 402, height: 874 });
  await page.waitForTimeout(900);
  // (Someone's own scrolling ends the page's way to the end of the answer.)
  await conversation.hover();
  await page.mouse.wheel(0, -4);
  await replies.nth(1).evaluate((element) => { const scroller = element.closest(".scroller")!; scroller.scrollTop += element.getBoundingClientRect().top - scroller.getBoundingClientRect().top - scroller.clientHeight * 0.38; });
  await page.waitForTimeout(1100);
  const before = await middle();
  await page.setViewportSize({ width: 874, height: 402 });
  await expect.poll(middle).toBeGreaterThan(0.1);
  await expect.poll(middle).toBeLessThan(0.5);
  await page.setViewportSize({ width: 402, height: 874 });
  await expect.poll(async () => Math.abs(await middle() - before)).toBeLessThan(0.03);
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.waitForTimeout(900);
  const word = replies.nth(2).locator(".w").nth(2), reading = '[aria-label^="Reading of"]';
  await word.click();
  await expect(page.locator(reading)).toBeVisible();
  await page.waitForTimeout(900);
  for (const [width, height, over] of [[1000, 760, ".dock"], [402, 874, reading], [1280, 800, ".dock"], [900, 640, ".dock"], [360, 740, reading]] as const) {
    still(await turned(page, [".dock", ".column", `${reading} .glide-thumb`], { width, height }));
    const [at, under, head] = await Promise.all([word.boundingBox(), page.locator(over).first().boundingBox(), page.locator(".dw-top").boundingBox()]);
    expect(at!.y, `${width}x${height}`).toBeGreaterThan(head!.y + head!.height + 20);
    expect(at!.y + at!.height, `${width}x${height}`).toBeLessThan(under!.y);
  }
});

test("the header's parts keep apart from a small tablet's width up", async ({ page }) => {
  await open(page, { width: 1280, height: 900 });
  const view = page.getByRole("group", { name: "View", exact: true }), kind = page.getByRole("group", { name: "Interface", exact: true }), chats = page.getByRole("button", { name: "Chats", exact: true });
  for (const width of [721, 744, 768, 799, 800, 834, 960, 1024, 1100]) {
    await page.setViewportSize({ width, height: 900 });
    await expect.poll(async () => {
      const [a, b, c] = await Promise.all([chats, view, kind].map((part) => part.boundingBox()));
      return Math.min(b!.x - a!.x - a!.width, c!.x - b!.x - b!.width);
    }, { message: `${width} px wide` }).toBeGreaterThanOrEqual(14);
  }
});

test("a name that was cut short is whole again once there is room for it", async ({ page }) => {
  await open(page, { width: 1440, height: 900 });
  await page.getByRole("textbox", { name: "Message", exact: true }).fill("Why does ice float on water in winter?");
  await page.getByRole("button", { name: "Send", exact: true }).click();
  await expect(page.getByRole("button", { name: "Ask again", exact: true })).toBeVisible({ timeout: 15_000 });
  const name = page.getByRole("button", { name: /^Rename “/ }), whole = (await name.innerText()).trim();
  expect(whole).not.toMatch(/…$/);
  // (By and by, as a window is dragged: each step has to be told of.)
  const drag = async (from: number, to: number) => { for (let i = 1; i <= 8; i += 1) { await page.setViewportSize({ width: Math.round(from + ((to - from) * i) / 8), height: 900 }); await page.waitForTimeout(30); } };
  await drag(1440, 1120);
  await expect(name).toHaveText(/…$/);
  await drag(1120, 1440);
  await expect(name).toHaveText(whole);
});

test.describe("a phone", () => {
  test.use({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  test("that is turned and turned back has the page it had", async ({ page }) => {
    await open(page, { width: 390, height: 844 });
    await page.getByRole("textbox", { name: "Message", exact: true }).fill("Why does ice float?");
    await page.getByRole("button", { name: "Send", exact: true }).click();
    await expect(page.getByRole("button", { name: "Ask again", exact: true })).toBeVisible({ timeout: 15_000 });
    const all = () => page.evaluate(() => ({ window: innerWidth, page: document.documentElement.scrollWidth, parts: [".dock", ".column", ".dw-top"].map((one) => { const at = document.querySelector(one)?.getBoundingClientRect(); return at && [Math.round(at.left), Math.round(at.width)]; }) }));
    const before = await all();
    expect(before.window).toBe(390);
    for (const surface of ["Chat", "Loom", "Neurons", "Chat"]) {
      await page.getByRole("button", { name: surface, exact: true }).or(page.getByRole("tab", { name: surface, exact: true })).first().click();
      await page.waitForTimeout(700);
      await page.setViewportSize({ width: 844, height: 390 });
      await page.waitForTimeout(400);
      await page.setViewportSize({ width: 390, height: 844 });
      // (Where anything stuck out of the page, a phone would show all of it smaller, and wider than itself.)
      await expect.poll(async () => { const { window: own, page: wide } = await all(); return [own, wide]; }, { message: surface }).toEqual([390, 390]);
    }
    await expect.poll(all).toEqual(before);
  });
});

test("the homepage's loom keeps to its columns however wide the window gets", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 900 });
  await page.goto(devUrl);
  const ways = page.getByRole("group", { name: /^Ways one reply could have gone/ });
  await expect(async () => { await page.mouse.wheel(0, 700); await expect(ways).toBeVisible({ timeout: 250 }); }).toPass({ timeout: 30_000 });
  await ways.scrollIntoViewIfNeeded();
  const places = () => ways.evaluate((host) => { const own = host.getBoundingClientRect(); return [...host.querySelectorAll(".text")].map((one) => { const { left, right, top } = one.getBoundingClientRect(); return [left - own.left, own.right - right, top - own.top].map(Math.round); }); });
  await page.waitForTimeout(400);
  // (From a certain width on only the letters and the page's margins grow.)
  for (const width of [1240, 1300, 1380, 1460, 1600]) { await page.setViewportSize({ width, height: 900 }); await page.waitForTimeout(80); }
  const dragged = await places();
  for (const [, room] of dragged) expect(room).toBeGreaterThanOrEqual(-1);
  await page.setViewportSize({ width: 1601, height: 900 });
  await page.setViewportSize({ width: 1600, height: 900 });
  await page.waitForTimeout(200);
  expect(await places()).toEqual(dragged);
});

test("whoever reads the homepage stays at their passage when a phone is turned and turned back", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const heading = page.getByRole("heading", { name: "Steer what it writes" });
  await heading.scrollIntoViewIfNeeded();
  await heading.evaluate((element) => scrollBy({ top: element.getBoundingClientRect().top - innerHeight * 0.4 + 10, behavior: "instant" }));
  const place = () => heading.evaluate((element) => element.getBoundingClientRect().top / innerHeight);
  await page.waitForTimeout(1200);
  const before = await place();
  expect(before).toBeGreaterThan(0.3);
  expect(before).toBeLessThan(0.45);
  await page.setViewportSize({ width: 844, height: 390 });
  await expect.poll(place).toBeGreaterThan(0.25);
  await expect.poll(place).toBeLessThan(0.5);
  await page.setViewportSize({ width: 390, height: 844 });
  await expect.poll(async () => Math.abs(await place() - before)).toBeLessThan(0.02);
});

test("a page scrolled under a still pointer tells the picture that the pointer is somewhere else on it", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto("/");
  await page.mouse.move(500, 300);
  await page.evaluate(() => {
    const told: number[] = [];
    Object.assign(window, { told });
    addEventListener("pointermove", (event) => { if (!event.isTrusted) told.push(event.clientX, event.clientY); });
  });
  await page.evaluate(() => scrollTo({ top: 600, behavior: "instant" }));
  await expect.poll(() => page.evaluate(() => (window as unknown as { told: number[] }).told.slice(0, 2))).toEqual([500, 300]);
});
