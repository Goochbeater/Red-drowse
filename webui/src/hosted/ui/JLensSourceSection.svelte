<script lang="ts">
  // The browser runtime's lens sources, in #/artifacts/lenses under the Artifacts room's Lenses head:
  // the four lenses (LensQuad: S and R at out and mid) over the installed packs, the R pack in use
  // chosen among those installed, and the way to a pack for a family with none loaded.
  import LensQuad from "../../panels/rooms/lens/LensQuad.svelte";
  import { lensSourceState, sessionState } from "../../lib/stores.svelte";
  import InstrumentPackRecovery from "./InstrumentPackRecovery.svelte";

  const rLoaded = $derived(sessionState.info?.jlens_fitted === true);
  const sLoaded = $derived(lensSourceState.sources.some((row) => row.family === "S" && row.active === true));
</script>

<LensQuad />
{#if !rLoaded}<InstrumentPackRecovery kind="jlens" />{/if}
{#if !sLoaded && sessionState.info?.is_base_model !== true}<InstrumentPackRecovery kind="slens" />{/if}
