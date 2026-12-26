// Which parts of the Technical view stand open: a line each until opened, remembered from visit to visit.
const KEY = "drowse.folds";

function kept(): Record<string, boolean> {
  try {
    const value: unknown = JSON.parse(localStorage.getItem(KEY) ?? "{}");
    return value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, boolean> : {};
  } catch { return {}; }
}

let state = $state.raw<Record<string, boolean>>(typeof localStorage === "undefined" ? {} : kept());

export const folds = {
  open: (id: string, otherwise = false): boolean => state[id] ?? otherwise,
  set(id: string, open: boolean): void {
    state = { ...state, [id]: open };
    try { localStorage.setItem(KEY, JSON.stringify(state)); } catch { /* A browser that keeps nothing still folds. */ }
  },
};
