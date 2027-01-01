// A system prompt the app was told to keep: every new chat opens with it, where it would open with the model's own.
const KEY = "drowse.system.kept";

export function keptPrompt(): string | null {
  try { return localStorage.getItem(KEY); } catch { return null; }
}
/** `null` or an empty prompt keeps none. */
export function keepPrompt(text: string | null): void {
  try {
    if (text?.trim()) localStorage.setItem(KEY, text);
    else localStorage.removeItem(KEY);
  } catch { /* (Nothing can be kept here.) */ }
}
