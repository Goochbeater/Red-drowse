// Where this repository's files are, for code that reads them rather than importing them: configs,
// tests, release tools.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const repositoryRoot = resolve(import.meta.dirname, "../..");

/** A path inside the repository, e.g. `repositoryPath("tests/fixtures/recipe_chips.json")`. */
export const repositoryPath = (...segments) => resolve(repositoryRoot, ...segments);

/** The dashboard and site source. */
export const dashboardSource = repositoryPath("webui", "src");

/** Drowse's one version, the root package.json's. */
export const drowseVersion = JSON.parse(readFileSync(repositoryPath("package.json"), "utf8")).version;
