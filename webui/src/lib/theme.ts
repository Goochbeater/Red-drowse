import { createTheme, type Choice } from "@stdlogits/logprob";
import { migrateLegacyStorageItem } from "./brandMigration";
import { look } from "./look.svelte";
import { skin } from "./skin.svelte";

// Drowse opens dark, whatever the system has, until someone turns it light. theme-preflight.js (served from
// the package, see vite.config.ts) does the same before first paint, under the same key.
export const THEME_STORAGE_KEY = "drowse.theme";

export const theme = createTheme({ key: THEME_STORAGE_KEY, home: "dark" });

/** Where the window gets another size, everything on it is at its new place at once: what glides from place to place otherwise doesn't then (global.css). */
function keepStill(): void {
  const root = document.documentElement;
  let over: ReturnType<typeof setTimeout> | undefined, wide = innerWidth;
  // (Only its width counts: a phone's address bar comes and goes while someone scrolls.)
  addEventListener("resize", () => { if (innerWidth === wide) return; wide = innerWidth; root.dataset.resized = ""; clearTimeout(over); over = setTimeout(() => { delete root.dataset.resized; }, 180); });
}

/** Carries a choice stored under the earlier brand names over; and starts how the pictures are drawn. */
export function startTheme(): () => void {
  look.start();
  skin.start();
  keepStill();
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
