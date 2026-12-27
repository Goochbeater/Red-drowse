// Looking inside a word goes through files that are as large as the model itself (its lenses and its units). They come with
// every model, beside the first chat, unless somebody said they don't want them here: with the switch at the model's
// download, or by removing them in Settings.
const KEY = "drowse.neurons.off";

function kept(): string[] {
  try { const own: unknown = JSON.parse(localStorage.getItem(KEY) ?? "[]"); return Array.isArray(own) ? own.filter((id): id is string => typeof id === "string") : []; }
  catch { return []; }
}
export const neuronsWanted = (modelVariantId: string): boolean => !kept().includes(modelVariantId);
export function wantNeurons(modelVariantId: string, wanted: boolean): void {
  const rest = kept().filter((id) => id !== modelVariantId);
  try { if (wanted && !rest.length) localStorage.removeItem(KEY); else localStorage.setItem(KEY, JSON.stringify(wanted ? rest : [...rest, modelVariantId])); }
  catch { /* (It is kept for this visit only.) */ }
}
