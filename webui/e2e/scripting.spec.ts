import { expect, test } from "@playwright/test";

// `window.drowse` (lib/webmcp/loader.ts, script.ts) in a browser that has no WebMCP, over the fixture runtime.
type Drowse = Record<string, (...args: unknown[]) => Promise<any>>;

test("a script runs the page: models, answers, activations, a direction of its own, and every tool", async ({ page }) => {
  await page.goto("http://127.0.0.1:4176/app?layoutFixture=setup&fixtureInstruments=1");
  await page.waitForFunction(() => "drowse" in window);
  expect(await page.evaluate(() => "modelContext" in document)).toBe(false);
  const refused = (what: (drowse: Drowse) => Promise<unknown>) => page.evaluate(`(${what})(window.drowse).then(() => null, (error) => error.message)`);

  expect(await refused((drowse) => drowse.generate("Hi"))).toContain("No model is open");
  const [first] = await page.evaluate(() => (window as unknown as { drowse: Drowse }).drowse.models());
  expect(first).toMatchObject({ type: "chat", downloaded: false });
  expect(await refused((drowse) => drowse.open("nothing"))).toContain(first.id);
  expect(await refused(async (drowse) => drowse.open((await drowse.models())[0].id))).toContain("isn't on this device");
  expect(await page.evaluate((id) => (window as unknown as { drowse: Drowse }).drowse.open(id, { download: true }), first.id)).toMatchObject({ id: first.id });

  const answer = await page.evaluate(() => (window as unknown as { drowse: Drowse }).drowse.generate("Tell me about the sea.", { temperature: 0, max_tokens: 20 }));
  expect(answer.text.length).toBeGreaterThan(0);
  expect(answer.node_id).toBeTruthy();
  await expect(page.getByText(answer.text).first()).toBeVisible();
  // Each run starts afresh, so two of them stand beside each other.
  const parents = await page.evaluate(async () => {
    const { drowse } = window as unknown as { drowse: Drowse }, ids = [(await drowse.generate("One")).node_id, (await drowse.generate("Two")).node_id];
    return Promise.all(ids.map(async (node_id) => { const { node } = await drowse.call("drowse_read_tree", { node_id }); return (await drowse.call("drowse_read_tree", { node_id: node.parent_id })).node.parent_id; }));
  });
  expect(parents[0]).toBe(parents[1]);
  expect(await refused((drowse) => drowse.generate("Hi", { temprature: 1 }))).toContain("temprature");

  const read = await page.evaluate(async () => {
    const a = await (window as unknown as { drowse: Drowse }).drowse.activations("the sea", { layers: [0, 1], start: 1, stop: 4 });
    let outside = ""; try { a.at(2, 1); } catch (error) { outside = (error as Error).message; }
    return { layers: a.layers, start: a.start, stop: a.stop, tokens: a.tokens.length, numbers: a.data.length, width: a.width, same: a.at(1, 3)[5] === a.data[(1 * 3 + 2) * a.width + 5], outside };
  });
  expect(read).toMatchObject({ layers: [0, 1], start: 1, stop: 4, tokens: 3, numbers: 2 * 3 * read.width, same: true });
  expect(read.outside).toContain("layers 0, 1");
  const vector = await page.evaluate(() => (window as unknown as { drowse: Drowse }).drowse.vector("sea", { toward: ["the sea"], away: ["a desk"], layers: [1] }));
  expect(vector).toMatch(/^vec\/sea_[0-9a-f]{8}$/);
  expect(await page.evaluate(() => (window as unknown as { drowse: Drowse }).drowse.vectors())).toMatchObject([{ selector: vector, layers: [1] }]);

  // A job is waited for, a long result comes whole, and what goes wrong is thrown.
  const ranked = await page.evaluate(() => (window as unknown as { drowse: Drowse }).drowse.call("drowse_top_units", { token: "e", k: 2 }));
  expect(ranked.hits).toHaveLength(2);
  expect(await page.evaluate(async () => JSON.stringify(await (window as unknown as { drowse: Drowse }).drowse.call("drowse_get_state")).length)).toBeGreaterThan(12_000);
  expect(await refused((drowse) => drowse.call("drowse_set_steering", { expression: "0.5 ???" }))).toBeTruthy();
  expect(await page.evaluate(async () => { const { drowse } = window as unknown as { drowse: Drowse }; return (await drowse.describe("drowse_top_units")).input_schema.required; })).toEqual(["token"]);
});
