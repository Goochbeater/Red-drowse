// A page whose own script is gone, as it can be for a few seconds after a release, asks for itself again and then says so.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../public-hosted/theme-init.js", import.meta.url), "utf8");
function page(href, { online = true, filled = false } = {}) {
  const listeners = {}, went = [], waits = [], app = { firstElementChild: filled ? {} : null, textContent: "", style: {} };
  const location = new URL(href);
  const window = { addEventListener: (type, run) => { listeners[type] = run; } };
  vm.runInNewContext(source, {
    window, URL, navigator: { onLine: online }, localStorage: { getItem: () => null }, setTimeout: (run, ms) => { waits.push(ms); run(); },
    location: { href, replace: (to) => went.push(to) },
    document: { currentScript: { getAttribute: () => "dark" }, documentElement: { dataset: {} }, querySelector: () => null, getElementById: () => app },
  });
  const lose = (src, tagName = "SCRIPT", type = "module") => listeners.error({ target: { tagName, type, src: new URL(src, location).href } });
  return { lose, went, waits, app };
}

const first = page("https://drowse.ai/app?model=gemma#x");
first.lose("/assets/index-old.js");
assert.deepEqual(first.went, ["https://drowse.ai/app?model=gemma&app-recovery=entry%3A1#x"]);
assert.deepEqual(first.waits, [1500]);
assert.equal(first.app.textContent, "", "nothing is said where the first time helps");

const later = page("https://drowse.ai/app?app-recovery=entry%3A5");
later.lose("/assets/index-old.js");
assert.deepEqual(later.went, ["https://drowse.ai/app?app-recovery=entry%3A6"]);
assert.match(later.app.textContent, /just been updated/);

const given = page("https://drowse.ai/app?app-recovery=entry%3A6");
given.lose("/assets/index-old.js");
assert.deepEqual(given.went, []);
assert.match(given.app.textContent, /could not load/);

const offline = page("https://drowse.ai/", { online: false, filled: true });
offline.lose("/assets/index-old.js");
assert.deepEqual(offline.went, []);
assert.equal(offline.app.textContent, "", "a page that has its text keeps it");

const others = page("https://drowse.ai/app");
others.lose("https://static.cloudflareinsights.com/beacon.min.js");
others.lose("/assets/picture.png", "IMG", "");
assert.deepEqual(others.went, []);
console.log("Entry: a page whose script is gone asks for itself again, six times at most, and then says so");
