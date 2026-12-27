import { theme } from "@stdlogits/drowse/webui/lib/theme";

// The browser's theme colour follows the page's paper. theme-init.js sets it before first paint; this keeps
// it on the paper the page has as the theme button changes it.
export function followThemeColor(): () => void {
  return $effect.root(() => {
    $effect(() => {
      void theme.mode;
      const paper = getComputedStyle(document.documentElement).getPropertyValue("--paper").trim();
      if (!paper) return;
      for (const meta of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) meta.content = paper;
    });
  });
}
