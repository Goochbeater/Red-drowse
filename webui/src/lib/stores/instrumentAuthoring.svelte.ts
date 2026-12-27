// SAE training and lens fitting jobs, for a runtime that offers them. The
// browser runtime does not, so only the WebMCP tools' busy checks read them.

import { createPreparationSlice } from "./preparations.svelte";
import { refreshLensSources, refreshSaeSources } from "./instruments.svelte";
import { refreshProbeList } from "./probes.svelte";
import { refreshSession } from "./session.svelte";

export const saeTrain = createPreparationSlice("sae", "train", {
  label: "SAE train",
  intervalMs: 1500,
  successMessage: "SAE trained · live",
  onSettled: async () => {
    await refreshSession();
    await refreshSaeSources();
    await refreshProbeList();
  },
});

export const lensFit = createPreparationSlice("lens", "fit", {
  label: "Lens fit",
  intervalMs: 3000,
  successMessage: "Lens fitted",
  onSettled: async () => {
    await refreshSession();
    await refreshLensSources();
  },
});
