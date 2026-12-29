// keep-live-engine.mjs <dist> <origin> …: what the versions that are out now run a model with, kept beside the new one's.
// A browser that has the site from before shows that version's page until it is told of the new one. The page asks for its
// engine only when Drowse is opened, and without these files the engine would be gone by then.
import { existsSync } from "node:fs";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

const OWN = /^\/assets\/[A-Za-z0-9_.-]+-[A-Za-z0-9_-]+\.(?:css|js|wasm)$/u;

export async function keepLiveEngine(dist, origins, get = fetch) {
  const root = resolve(dist), kept = [], own = new Set(JSON.parse(await readFile(join(root, "runtime-assets.json"), "utf8")).assets);
  for (const origin of origins) {
    const list = await get(new URL("/runtime-assets.json", origin), { cache: "no-store" });
    if (!list.ok) throw new Error(`${origin} has no list of its engine's files (${list.status})`);
    const { assets } = await list.json();
    for (const path of assets) {
      if (!OWN.test(path)) throw new Error(`${origin} names a file that isn't one of the app's: ${path}`);
      const to = join(root, path);
      if (own.has(path) || existsSync(to)) continue;
      const file = await get(new URL(path, origin)), type = file.headers.get("content-type") ?? "";
      // (A site answers a file it doesn't have with a page.)
      if (!file.ok || /^text\/html/iu.test(type)) throw new Error(`${origin}${path} is not there`);
      await mkdir(dirname(to), { recursive: true });
      await writeFile(to, Buffer.from(await file.arrayBuffer()));
      kept.push(path);
    }
  }
  return kept;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  const [dist, ...origins] = process.argv.slice(2);
  if (!dist || !origins.length) { console.error("keep-live-engine.mjs <dist> <origin> …"); process.exit(2); }
  const kept = await keepLiveEngine(dist, origins);
  console.log(`kept ${kept.length} files of the versions that are out: ${kept.join(" ") || "all are the new one's too"}`);
}
