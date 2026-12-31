import { skin } from "../../lib/skin.svelte";
import { theme } from "../../lib/theme";

// The browser's theme colour follows the page's paper. theme-init.js sets it before first paint; this keeps
// it on the paper the page has as the theme button changes it.
export function followThemeColor(): () => void {
  return $effect.root(() => {
    let first = true;
    $effect(() => {
      void theme.mode;
      void skin.now;
      const paper = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
      if (!paper) return;
      for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = paper;
      if (first) { first = false; return; }
      return lookAgain();
    });
  });
}

/** Safari takes what is behind its bars from the color of what is fixed at the window's edges, and doesn't notice when that color changes: Settings, turned light, stood between two black strips. Something new at the edges makes it look again. That is masked, so nothing is seen of it, and it has to wait until the change has been shown. */
function lookAgain(): () => void {
  let lines: HTMLElement[] = [], next = setTimeout(function wait() { next = document.documentElement.dataset.vt ? setTimeout(wait, 50) : setTimeout(show, 100); }, 50);
  const clear = () => { clearTimeout(next); for (const line of lines) line.remove(); };
  function show(): void {
    lines = ["top", "bottom"].map((edge) => {
      const line = document.createElement("div");
      line.style.cssText = `position: fixed; ${edge}: 0; left: 0; right: 0; height: 12px; z-index: 100000; background: var(--paper); mask-image: linear-gradient(transparent, transparent); pointer-events: none`;
      return line;
    });
    document.body.append(...lines);
    next = setTimeout(clear, 120);
  }
  return clear;
}
