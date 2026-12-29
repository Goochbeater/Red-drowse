// The pages that open before a model does must not load, by whatever way, what asks for the engine as it loads: it would throw,
// and the app would not open. (Followed through the static imports; what is imported when it is needed may do so.)
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), ".."), client = resolve(root, "src/lib/runtime/client.ts");
const file = (path) => [path, `${path}.ts`, `${path}.svelte.ts`, `${path}/index.ts`].find((one) => /\.(ts|svelte)$/.test(one) && existsSync(one));
function wayTo(from, to) {
  const before = new Map([[from, null]]), line = [from];
  for (let at = line.shift(); at; at = line.shift()) {
    if (at === to) { const way = []; for (let one = at; one; one = before.get(one)) way.unshift(relative(root, one)); return way; }
    for (const [whole, address] of readFileSync(at, "utf8").matchAll(/^\s*(?:import|export)\s+(?!type\b)[^;"']*?["']([^"']+)["']/gm)) {
      const named = /^\s*(?:import|export)\s*\{([^}]*)\}/.exec(whole)?.[1];
      if (!address.startsWith(".") || named?.split(",").filter((one) => one.trim()).every((one) => /^\s*type\s/.test(one))) continue;
      const next = file(resolve(dirname(at), address));
      if (next && !before.has(next)) { before.set(next, at); line.push(next); }
    }
  }
  return null;
}
const pages = [...readFileSync(resolve(root, "hosted/main.ts"), "utf8").matchAll(/import\("(\.\.\/src\/hosted\/[^"]+\.svelte)"\)/g)].map(([, path]) => resolve(root, "hosted", path));
assert.ok(pages.some((page) => page.endsWith("HostedRoot.svelte")) && pages.length > 6);
for (const page of pages) assert.equal(wayTo(page, client)?.join(" -> ") ?? null, null, `${relative(root, page)} loads the engine's client before there is an engine`);
assert.ok(wayTo(resolve(root, "src/App.svelte"), client), "(and the way is found where there is one)");
console.log(`what opens first asks for no engine: ${pages.length} pages`);
