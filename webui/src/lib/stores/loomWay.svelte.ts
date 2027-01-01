// Which way the loom runs: as the screen has it, or as it was chosen.
import { inNativeApp } from "../nativeApp";
import type { Run } from "../loom/delta";

export type LoomWay = "auto" | Run;
export const LOOM_WAYS: { value: LoomWay; label: string }[] = [{ value: "auto", label: "Auto" }, { value: "across", label: "Across" }, { value: "down", label: "Down" }];
const KEY = "drowse.loom.way";
const kept = (): LoomWay => {
  try { const way = localStorage.getItem(KEY); return way === "across" || way === "down" ? way : "auto"; } catch { return "auto"; }
};

class Setting {
  now = $state<LoomWay>(kept());
  set(next: LoomWay): void {
    this.now = next;
    try { localStorage.setItem(KEY, next); } catch { /* (It is kept for this visit only.) */ }
  }
}
export const loomWay = new Setting();

/** A phone held upright reads down one column. The app has the whole screen, so the Fold's open one is upright by its
 *  shape and still wide enough to run across, as the page does in a browser there, under the browser's bars. */
export function loomRun({ narrow, w, h }: { narrow: boolean; w: number; h: number }): Run {
  if (loomWay.now !== "auto") return loomWay.now;
  return narrow && h > w && !(inNativeApp() && w >= 600) ? "down" : "across";
}
