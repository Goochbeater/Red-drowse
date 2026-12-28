#!/usr/bin/env node
// Lists one published instrument pack in the catalog the app ships (browser-runtime/catalog.json), for a
// pack that joins models already in it: build-hosted-catalog.mjs reads every file of every model.
//
//   node add-hosted-pack.mjs MODEL_ID KIND PACK_DIRECTORY REVISION [--name NAME] [--license LICENSE]
//
// PACK_DIRECTORY is what publish-hosted-pack.mjs uploaded and REVISION the commit it printed. The pack is
// digested and validated as the catalog builder does it, and takes the place of the one with its id. The
// catalog replaces the file once the app's own parser has read it.

import { randomUUID } from "node:crypto";
import { readFile, rename, rm, writeFile } from "node:fs/promises";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { CATALOG_PATH, parseWithAppParser, preparePack, validatePackSemantics } from "./build-hosted-catalog.mjs";
import { targetRepository } from "./publish-hosted-pack.mjs";

const runtimeLockUrl = new URL("../../browser-runtime/runtime-lock.json", import.meta.url);
const NAMES = { jlens: "R lens", slens: "S lens", units: "Units", attention: "Attention neurons", sae: "Features" };
const IDS = { jlens: "rlens" };
const USAGE = "usage: node add-hosted-pack.mjs MODEL_ID jlens|slens|units|attention|sae PACK_DIRECTORY REVISION [--name NAME] [--license LICENSE]";

export function parseArguments(args) {
  const values = [];
  const named = {};
  for (let index = 0; index < args.length; index += 1) {
    if (!args[index].startsWith("--")) { values.push(args[index]); continue; }
    const name = args[index].slice(2), value = args[++index];
    if (!["name", "license"].includes(name) || !value || value.startsWith("--")) throw new Error(USAGE);
    named[name] = value;
  }
  const [modelId, kind, directory, revision] = values;
  if (values.length !== 4 || !(kind in NAMES)) throw new Error(USAGE);
  return { modelId, kind, directory: resolve(directory), revision, name: named.name ?? NAMES[kind], license: named.license ?? "NOASSERTION" };
}

/** `catalog` with the pack in it, for every context of its model. */
export async function withPack(catalog, runtimeLock, { modelId, kind, directory, revision, name, license }, validate = validatePackSemantics) {
  const lock = runtimeLock.models?.find(({ id }) => id === modelId);
  const model = catalog.models?.find(({ id }) => id === modelId);
  if (!lock || model?.variants.length !== 1) throw new Error(`the catalog has no model ${modelId}`);
  const [variant] = model.variants;
  const pack = await preparePack({
    id: `${modelId}-${IDS[kind] ?? kind}`,
    kind,
    displayName: name,
    license,
    directory: basename(directory),
    sourceRepository: targetRepository(lock, kind),
    sourceRevision: revision,
    required: false,
    compatibleContextTokens: variant.contextProfiles.map(({ contextTokens }) => contextTokens),
  }, dirname(directory), lock, variant.modelIdentitySha256, variant.contextProfiles, validate);
  const packs = variant.packs.some(({ id }) => id === pack.id)
    ? variant.packs.map((own) => (own.id === pack.id ? pack : own))
    : [...variant.packs, pack];
  return { ...catalog, models: catalog.models.map((own) => (own === model ? { ...model, variants: [{ ...variant, packs }] } : own)) };
}

async function main() {
  const options = parseArguments(process.argv.slice(2));
  const [runtimeLock, catalog] = await Promise.all([runtimeLockUrl, CATALOG_PATH].map((path) => readFile(path, "utf8").then(JSON.parse)));
  const document = await withPack(catalog, runtimeLock, options);
  await parseWithAppParser(document, runtimeLock);
  const stage = `${CATALOG_PATH}.partial-${randomUUID()}`;
  try {
    await writeFile(stage, `${JSON.stringify(document, null, 2)}\n`, { flag: "wx" });
    await rename(stage, CATALOG_PATH);
  } catch (error) {
    await rm(stage, { force: true });
    throw error;
  }
  const { packs } = document.models.find(({ id }) => id === options.modelId).variants[0];
  console.log(JSON.stringify({ output: CATALOG_PATH, model: options.modelId, packs: packs.map(({ id, bytes }) => ({ id, bytes })) }));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
