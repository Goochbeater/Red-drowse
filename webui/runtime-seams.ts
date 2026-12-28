import { fileURLToPath, URL } from "node:url";

const source = (path: string) => fileURLToPath(new URL(`./src/${path}`, import.meta.url));

/** The browser implementation of each seam the dashboard imports by name (tsconfig.json's `paths` agree). */
export const runtimeSeams = {
  "@runtime-device-settings": source("hosted/ui/DeviceSettings.svelte"),
  "@runtime-jlens-source": source("hosted/ui/JLensSourceSection.svelte"),
  "@runtime-jlens-missing": source("hosted/ui/JLensMissingState.svelte"),
  "@runtime-local-drawer": source("drawers/LocalRuntimeDrawer.svelte"),
  "@runtime-sae-source": source("hosted/ui/SaeSourceSection.svelte"),
  "@runtime-session-drawer": source("drawers/UnavailableRuntimeDrawer.svelte"),
};
