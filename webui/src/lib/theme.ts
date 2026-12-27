import { createTheme, type Choice } from "@stdlogits/logprob";
import { migrateLegacyStorageItem } from "./brandMigration";
import { look } from "./look.svelte";

// Drowse opens dark, whatever the system has, until someone turns it light. theme-preflight.js (served from
// the package, see vite.config.ts) does the same before first paint, under the same key.
export const THEME_STORAGE_KEY = "drowse.theme";

export const theme = createTheme({ key: THEME_STORAGE_KEY, home: "dark" });

/** Carries a choice stored under the earlier brand names over; and starts how the pictures are drawn. */
export function startTheme(): () => void {
  look.start();
  try {
    migrateLegacyStorageItem(window.localStorage, THEME_STORAGE_KEY);
  } catch {
    // Storage blocked: it opens dark.
  }
  return theme.start();
}

export function setTheme(choice: Choice): void {
  theme.set(choice);
}
