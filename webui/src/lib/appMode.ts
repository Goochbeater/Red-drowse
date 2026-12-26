// Which of the app's two views someone uses, Simple or Technical, and where that is remembered. It can be chosen before
// there is a model, so nothing here needs one.
export type AppMode = "simple" | "technical";
export const APP_MODES: { value: AppMode; label: string }[] = [{ value: "simple", label: "Simple" }, { value: "technical", label: "Technical" }];
const KEY = "drowse.mode";

/** What was chosen before, or null. */
export function keptMode(): AppMode | null {
  try { const kept = localStorage.getItem(KEY); return kept === "simple" || kept === "technical" ? kept : null; } catch { return null; }
}
export function keepMode(mode: AppMode): void {
  try { localStorage.setItem(KEY, mode); } catch { /* (It is kept for this visit only.) */ }
}
