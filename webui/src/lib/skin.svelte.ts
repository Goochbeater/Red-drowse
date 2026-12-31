// Which colour scheme the app is in. public-hosted/theme-init.js gives the page the kept one before it is painted; this
// keeps it, and changes it. The Android app is Red Drowse and opens in its own colour.
import { inNativeApp } from "./nativeApp";
import { isSkin, type Skin } from "./skinColours";

export const SKIN_STORAGE_KEY = "drowse.skin";

class Skins {
  now = $state<Skin>("drowse");

  start(): void {
    let kept: string | null = null;
    try { kept = localStorage.getItem(SKIN_STORAGE_KEY); } catch { /* (Nothing was kept.) */ }
    this.#show(isSkin(kept) ? kept : inNativeApp() ? "cos" : "drowse");
  }

  set(next: Skin): void {
    try { localStorage.setItem(SKIN_STORAGE_KEY, next); } catch { /* (It is kept for this visit only.) */ }
    this.#show(next);
  }

  #show(next: Skin): void {
    this.now = next;
    const root = document.documentElement;
    if (next === "drowse") delete root.dataset.skin;
    else root.dataset.skin = next;
  }
}
export const skin = new Skins();
