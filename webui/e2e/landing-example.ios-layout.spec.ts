import { expect, test, type Locator } from "@playwright/test";
import recording from "../src/hosted/data/neighbor-example.json" with { type: "json" };

async function readableText(locator: Locator) {
  return locator.evaluate(element => {
    const copy = element.cloneNode(true) as HTMLElement;
    copy.querySelectorAll('[aria-hidden="true"]').forEach(node => node.remove());
    return copy.textContent;
  });
}

// A reply is drawn a word at a time, so its spacing is the page's own.
const oneLine = (text: string) => text.trim().replace(/\s+/g, " ");

// Nothing drawn runs out of the panel. (The slider's own input, which isn't drawn, overhangs a pixel so
// that its ends meet the line's.)
const fits = (panel: Element) => [...panel.querySelectorAll("*")].every(el => el.matches('input[type="range"]') || el.closest("svg")
  || el.getBoundingClientRect().right <= panel.getBoundingClientRect().right + 0.5);

test("home example labels remain clear of the slider and its value bubble", async ({ page }, testInfo) => {
  await page.goto("http://127.0.0.1:4176/");
  const demo = page.getByRole("region", { name: "Recorded Drowse example" });
  const slider = demo.getByRole("slider");
  for (const width of [320, 641, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const reducedMotion of ["no-preference", "reduce"] as const) {
      await page.emulateMedia({ reducedMotion });
      for (const mode of ["Steer", "Inspect"]) {
        await demo.getByRole("button", { name: mode, exact: true }).click();
        await expect(slider).toHaveCount(1);
        await slider.press("Home");
        await slider.press("End");
        await expect(demo.locator(".alpha .morph-source")).toHaveText("More welcoming · Strength (α) 0.15");
        await expect.poll(() => demo.evaluate(element => {
          const label = element.querySelector(".alpha")!;
          const labelBox = label.getBoundingClientRect();
          const slider = element.querySelector(".dial")!;
          const clipped = [...label.querySelectorAll("[torph-item]")].some(item => {
            const rect = item.getBoundingClientRect();
            for (let parent = item.parentElement; parent && label.contains(parent); parent = parent.parentElement) {
              const style = getComputedStyle(parent);
              const box = parent.getBoundingClientRect();
              if (/(clip|hidden)/.test(style.overflowX) && (rect.left < box.left - 0.5 || rect.right > box.right + 0.5)) return true;
              if (/(clip|hidden)/.test(style.overflowY) && (rect.top < box.top - 0.5 || rect.bottom > box.bottom + 0.5)) return true;
            }
            return false;
          });
          return {
            unclipped: !clipped,
            fits: labelBox.left >= 0 && labelBox.right <= innerWidth,
            clearsSlider: slider.getBoundingClientRect().top - labelBox.bottom >= 8,
          };
        })).toEqual({ unclipped: true, fits: true, clearsSlider: true });
      }
    }
    await page.screenshot({ path: testInfo.outputPath(`example-label-${width}.png`) });
  }
});

test("the home example inspects tokens inside the viewport in both themes", async ({ page }, testInfo) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://127.0.0.1:4176/");
  const example = page.getByRole("region", { name: "Recorded Drowse example" });
  const panel = page.locator(".demo-panel");
  for (const width of [320, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const theme of ["dark", "light"]) {
      await page.evaluate(theme => { document.documentElement.dataset.theme = theme; }, theme);
      await panel.scrollIntoViewIfNeeded();
      expect(await panel.evaluate(fits)).toBe(true);
      await example.getByRole("button", { name: "Inspect", exact: true }).click();
      await expect.poll(() => readableText(example.locator(".recorded-tokens"))).toBe(recording.runs[3].text);
      await expect(example.getByRole("group", { name: "Example capability" }).getByRole("button")).toHaveText(["Steer", "Inspect"]);
      await expect(example).not.toContainText("Recorded preset: a new neighbor");
      for (const coloring of ["Surprisal", "Probability"]) {
        await example.getByRole("button", { name: coloring, exact: true }).click();
        await expect(example.getByRole("button", { name: coloring, exact: true })).toHaveAttribute("aria-pressed", "true");
        expect(await panel.evaluate(fits)).toBe(true);
        await example.locator(".recorded-token").nth(9).click();
        const popover = example.getByRole("dialog");
        await expect(popover).toBeVisible();
        const bounds = (await popover.boundingBox())!;
        expect(bounds.x).toBeGreaterThanOrEqual(8);
        expect(bounds.x + bounds.width).toBeLessThanOrEqual(width - 8);
        expect(bounds.y).toBeGreaterThanOrEqual(8);
        expect(bounds.y + bounds.height).toBeLessThanOrEqual(892);
        await page.screenshot({ path: testInfo.outputPath(`inspect-${width}-${theme}-${coloring.toLowerCase()}.png`), fullPage: true });
        await popover.getByRole("button", { name: "Close token probabilities" }).click();
        await expect(popover).toBeHidden();
      }
      await example.getByRole("button", { name: "Steer", exact: true }).click();
      await page.screenshot({ path: testInfo.outputPath(`example-${width}-${theme}.png`) });
    }
  }
});

test("saved settings and every inspected step retain the actual recording", async ({ page }) => {
  await page.goto("http://127.0.0.1:4176/");
  const demo = page.getByRole("region", { name: "Recorded Drowse example" });
  const slider = demo.getByRole("slider");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await slider.focus();
  await slider.press("Home");
  for (const [index, run] of recording.runs.entries()) {
    await expect.poll(() => readableText(demo.locator(".result:not(.room)"))).toBe(oneLine(run.text));
    if (index < recording.runs.length - 1) await slider.press("ArrowRight");
  }
  await demo.getByRole("button", { name: "Inspect", exact: true }).click();
  const tokens = recording.runs.at(-1)!.tokens.filter(token => token.text.length > 0);
  const buttons = demo.locator(".recorded-token");
  await expect(buttons).toHaveCount(tokens.length);
  await expect(demo.locator(".mode-content")).toHaveCount(1);
  await expect.poll(() => demo.evaluate(el => Math.abs(el.getBoundingClientRect().height - el.firstElementChild!.getBoundingClientRect().height))).toBeLessThan(1);
  for (let index = 0; index < tokens.length; index++) {
    await buttons.nth(index).click();
    await expect(buttons.nth(index)).toHaveAttribute("aria-expanded", "true");
    const selected = tokens[index];
    const probability = Math.exp(selected.logprob);
    const popover = demo.getByRole("dialog");
    await expect(popover.locator("tr.chosen td:last-child")).toHaveText(probability >= 0.001 ? probability.toFixed(3) : probability.toExponential(2));
    await expect(popover.locator("dl")).toContainText(`${(-selected.logprob / Math.LN2).toFixed(2)} bits`);
    await popover.getByRole("button", { name: "Close token probabilities" }).click();
    await expect(popover).toBeHidden();
    await expect(buttons.nth(index)).toBeFocused();
  }
  await buttons.last().press("Home");
  await expect(buttons.first()).toBeFocused();
  await expect(demo.locator(".distribution, .step-controls, .token-reading")).toHaveCount(0);
  await expect(demo).not.toContainText(/Seven saved settings|Three saved paths|Probabilities use|curated example/);
});


test("home token popovers support hover, pinning, keyboard, and setting changes", async ({ page }, testInfo) => {
  await page.clock.install();
  await page.goto("http://127.0.0.1:4176/");
  const demo = page.getByRole("region", { name: "Recorded Drowse example" });
  await demo.getByRole("button", { name: "Inspect", exact: true }).click();
  await expect(demo.locator(".mode-content")).toHaveCount(1);
  const trigger = demo.locator(".recorded-token").nth(9);
  const panel = demo.getByRole("dialog");
  if (!testInfo.project.name.includes("webkit")) {
    await page.clock.pauseAt(await page.evaluate(() => Date.now() + 1000));
    await trigger.hover();
    await page.clock.runFor(999);
    await expect(panel).toBeHidden();
    await page.clock.runFor(1);
    await expect(panel).toBeVisible();
    await page.clock.resume();
    await expect(trigger).not.toBeFocused();
    await panel.hover();
    await expect(panel).toBeVisible();
    await page.mouse.move(0, 0);
    await expect(panel).toBeHidden();
  }
  await trigger.click();
  await expect(panel).toBeVisible();
  await page.mouse.move(0, 0);
  await expect(panel).toBeVisible();
  // A closing panel goes inert at once, before its fade ends, so nothing in it can be clicked or
  // focused on the way out.
  const closing = await panel.getByRole("button", { name: "Close token probabilities" }).evaluate(async el => {
    const panel = el.closest<HTMLElement>(".recorded-token-panel")!;
    (el as HTMLButtonElement).click();
    await new Promise(resolve => setTimeout(resolve, 0));
    return { inert: panel.inert, open: panel.matches(":popover-open") };
  });
  expect(closing).toEqual({ inert: true, open: true });
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press("Enter");
  await expect(panel).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press("ArrowRight");
  await expect(demo.locator(".recorded-token").nth(10)).toBeFocused();
  await trigger.click();
  await demo.getByRole("slider").press("End");
  await expect(panel).toBeHidden();
  await expect.poll(() => readableText(demo.locator(".recorded-tokens"))).toBe(recording.runs.at(-1)!.text);
  await demo.locator(".recorded-token").first().click();
  const steer = demo.getByRole("button", { name: "Steer", exact: true });
  await steer.focus();
  await steer.press("Enter");
  await expect(panel).toHaveCount(0);
});

test("Inspect follows the steering setting and stays still under reduced motion", async ({ page }) => {
  await page.goto("http://127.0.0.1:4176/");
  await page.setViewportSize({ width: 600, height: 1000 });
  const demo = page.getByRole("region", { name: "Recorded Drowse example" });
  await demo.getByRole("button", { name: "Inspect", exact: true }).click();
  await expect(demo.locator(".mode-content")).toHaveCount(1);
  const reply = demo.locator(".recorded-tokens");
  await reply.scrollIntoViewIfNeeded();
  await demo.getByRole("slider").fill(String(recording.runs[5].alpha));
  await expect.poll(() => readableText(reply)).toBe(recording.runs[5].text);
  await reply.locator(".recorded-token").nth(9).click();
  await expect(demo.getByRole("dialog")).toBeVisible();
  await expect(demo.getByRole("dialog").locator("dl")).toContainText(String(recording.runs[5].tokens[9].tokenId));
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect.poll(() => page.evaluate(() => matchMedia("(prefers-reduced-motion: reduce)").matches)).toBe(true);
  const reducedMotion = await reply.evaluateHandle(reply => {
    const animate = Element.prototype.animate;
    const durations: number[] = [];
    Element.prototype.animate = function(...args) {
      const animation = animate.apply(this, args);
      if (reply.contains(this)) durations.push(Number(animation.effect!.getTiming().duration));
      return animation;
    };
    return { durations, restore() { Element.prototype.animate = animate; } };
  });
  await demo.getByRole("slider").fill(String(recording.runs[6].alpha));
  await expect(demo.getByRole("dialog")).toBeHidden();
  await expect.poll(() => readableText(reply)).toBe(recording.runs[6].text);
  await expect.poll(() => reply.evaluate(element => element.getAnimations({ subtree: true })
    .filter(animation => animation.playState === "running").map(animation => ({
      target: (animation.effect as KeyframeEffect).target?.className,
      duration: animation.effect!.getTiming().duration,
    })))).toEqual([]);
  expect(await reducedMotion.evaluate(({ durations }) => durations.filter(duration => duration > 0))).toEqual([]);
  await reducedMotion.evaluate(capture => capture.restore());
  await reducedMotion.dispose();
});

test("the reply panel holds its height between settings and honors reduced motion", async ({ page }, testInfo) => {
  await page.goto("http://127.0.0.1:4176/");
  await page.setViewportSize({ width: 600, height: 1000 });
  const demo = page.getByRole("region", { name: "Recorded Drowse example" });
  const panel = page.locator(".demo-panel");
  await panel.scrollIntoViewIfNeeded();
  const background = await panel.evaluate(el => getComputedStyle(el).backgroundColor);
  const reply = demo.locator(".result:not(.room)");
  const slider = demo.getByRole("slider");
  const fits = () => demo.evaluate(el => Math.abs(el.getBoundingClientRect().height - el.firstElementChild!.getBoundingClientRect().height));
  const height = () => demo.evaluate(el => el.getBoundingClientRect().height);
  await slider.focus();
  await expect.poll(fits).toBeLessThan(1);
  const held = await height();
  for (const run of recording.runs) {
    await slider.fill(String(run.alpha));
    await expect.poll(() => readableText(reply)).toBe(oneLine(run.text));
    expect(Math.abs(await height() - held)).toBeLessThan(1);
  }
  await expect(panel).toHaveCSS("background-color", background);
  await demo.getByRole("button", { name: "Inspect", exact: true }).click();
  await expect(demo.locator(".mode-content")).toHaveCount(1);
  const tones = await demo.locator(".recorded-token").evaluateAll(tokens => tokens.map(token => getComputedStyle(token).backgroundColor));
  expect(new Set(tones).size).toBeGreaterThan(1);
  const inks = await demo.locator(".recorded-token").evaluateAll(tokens => tokens.map(token => getComputedStyle(token).color));
  expect(new Set(inks).size).toBe(1);
  await expect.poll(fits).toBeLessThan(1);
  await page.screenshot({ path: testInfo.outputPath("demo-inspect.png"), fullPage: true });
  await page.emulateMedia({ reducedMotion: "reduce" });
  await demo.getByRole("button", { name: "Steer", exact: true }).click();
  await expect.poll(() => demo.evaluate(el => Number.parseFloat(getComputedStyle(el).transitionDuration))).toBeLessThan(0.001);
  await expect(panel).toHaveCSS("background-color", background);
});

test("the example announces a committed setting after a key press or a pointer drag", async ({ page, isMobile }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("http://127.0.0.1:4176/");
  const demo = page.getByRole("region", { name: "Recorded Drowse example" });
  const live = demo.locator('[aria-live="polite"]');
  const slider = demo.getByRole("slider");
  await slider.scrollIntoViewIfNeeded();
  await expect(live).toHaveText("");
  await slider.focus();
  await slider.press("End");
  await expect(live).toHaveText(`More welcoming, strength 0.15. Reply: ${recording.runs[6].text.trim()}`);
  // (The emulated phone's sliders follow a finger only, and Playwright has none that drags.)
  if (isMobile) return;
  // drowse's Slider fires change at the end of a drag that moved it: quiet while dragging, then one announcement.
  const box = (await slider.boundingBox())!;
  await page.mouse.move(box.x + box.width - 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + 2, box.y + box.height / 2, { steps: 8 });
  await expect(live).toHaveText(`More welcoming, strength 0.15. Reply: ${recording.runs[6].text.trim()}`);
  await page.mouse.up();
  await expect(live).toHaveText(`Less welcoming, strength -0.15. Reply: ${recording.runs[0].text.trim()}`);
});

for (const [width, height] of [[390, 844], [600, 900], [874, 402], [1440, 900], [1920, 1080]] as const) {
  test(`the parts that load on the way down move nothing under them at ${width}x${height}`, async ({ page }) => {
    // (The steering example is held back until its empty place has been measured.)
    let bring = () => {};
    const asked = new Promise<void>((resolve) => { bring = resolve; });
    await page.route(/RecordedDemo\.svelte/, async (route) => { await asked; await route.continue(); });
    let send = () => {};
    const wanted = new Promise<void>((resolve) => { send = resolve; });
    await page.route(/landing\/Ways\.svelte/, async (route) => { await wanted; await route.continue(); });
    // The room kept for each is measured (Landing.svelte: --sample, --ways). A change of their height has to change it too.
    await page.setViewportSize({ width, height });
    await page.goto("http://127.0.0.1:4176/");
    const part = page.locator("#what-you-can-do"), tall = () => part.evaluate((el) => el.getBoundingClientRect().height);
    await page.evaluate(() => document.fonts.ready.then(() => {}));
    // (The steering example comes by itself, and its place is as tall as it is: CapabilityDemo.svelte.)
    const before = await tall();
    await expect(page.locator(".capability-demo")).toHaveCount(0);
    bring();
    await expect(page.locator(".capability-demo")).toBeVisible();
    expect(Math.abs(await tall() - before)).toBeLessThanOrEqual(1);
    // (So does the first example, a moment after the page: whoever scrolls finds it there.)
    await expect(page.locator(".sample")).toBeVisible();
    expect(Math.abs(await tall() - before)).toBeLessThanOrEqual(1);
    // (And the last a few seconds later, held back here until the empty place has been measured.)
    await expect(page.locator(".ways")).toHaveCount(0);
    send();
    await expect(page.locator(".ways")).toBeVisible();
    expect(Math.abs(await tall() - before)).toBeLessThanOrEqual(1);
  });
}

for (const width of [320, 344, 360]) {
  test(`every way to read the example's word fits a window ${width} px wide`, async ({ page }) => {
    await page.setViewportSize({ width, height: 720 });
    await page.goto("http://127.0.0.1:4176/");
    await page.locator("#what-you-can-do").scrollIntoViewIfNeeded();
    const sample = page.locator(".sample");
    for (const way of ["Instead", "Layers", "Neurons", "Attention"]) {
      await sample.getByRole("button", { name: way, exact: true }).click();
      // (Marks that belong to the picture may stand at its edge: what is read and pressed may not.)
      await expect.poll(() => sample.evaluate((el) => [...el.querySelectorAll("button, h3, p, span, b")].filter((one) => {
        const box = one.getBoundingClientRect();
        return box.width > 1 && !one.closest(".sr-only") && (box.left < -0.5 || box.right > innerWidth + 0.5);
      }).map((one) => `${one.tagName} ${one.textContent!.trim().slice(0, 40)}`))).toEqual([]);
    }
  });
}
