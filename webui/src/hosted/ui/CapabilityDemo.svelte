<script lang="ts">
  import { recoverFromChunkLoadError } from "../runtime/chunkRecovery";

  let { onready }: { onready?: () => void } = $props();
  let here = $state(false);
  const load = () => import("./RecordedDemo.svelte").then((module) => { here = true; queueMicrotask(() => onready?.()); return module; });
  let example = $state(load());
  let retrying = $state(false);

  // Chromium caches a failed dynamic import for the page's lifetime, so a plain retry
  // re-reads the same failure. Refresh the app files once; otherwise retry in place.
  // The landing demo is part of the bootstrap bundle, so it shares that recovery stage.
  async function retry(error: unknown) {
    retrying = true;
    try {
      if (await recoverFromChunkLoadError(error, "bootstrap")) return;
      example = load();
    } finally {
      retrying = false;
    }
  }
</script>

<div class="place"><div class="held" class:here>
  {#await example}
    <p role="status">Loading the recorded example…</p>
  {:then { default: Example }}
    <Example />
  {:catch error}
    <p role="status">The recorded example could not load.</p>
    <button type="button" disabled={retrying} onclick={() => void retry(error)}>Try again</button>
  {/await}
</div></div>

<style>
  /* Its place is kept until it is here, as tall as it is going to be at that width, so nothing under it moves: what is
     fixed in it, what grows with the window, and the lines its longest answer takes. */
  .place { container-type: inline-size; }
  .held { --grows: calc(clamp(22px, 3.4vh, 40px) + clamp(26px, 4vh, 44px) + var(--finger, 0px)); min-height: calc(660.5px + var(--grows)); }
  .held.here { min-height: 0; }
  /* (Under a finger the dial's rows are taller: Dial.svelte. It has two of them in a narrow window.) */
  @media (pointer: coarse) { .held { --finger: 4px; } }
  @media (pointer: coarse) and (max-width: 560px) { .held { --finger: 8px; } }
  @container (min-width: 255px) { .held:not(.here) { min-height: calc(640.5px + var(--grows)); } }
  @container (min-width: 271px) { .held:not(.here) { min-height: calc(609.7px + var(--grows)); } }
  @container (min-width: 295px) { .held:not(.here) { min-height: calc(589.7px + var(--grows)); } }
  @container (min-width: 310px) { .held:not(.here) { min-height: calc(558.9px + var(--grows)); } }
  @container (min-width: 312px) { .held:not(.here) { min-height: calc(532.9px + var(--grows)); } }
  @container (min-width: 354px) { .held:not(.here) { min-height: calc(502.1px + var(--grows)); } }
  @container (min-width: 400px) { .held:not(.here) { min-height: calc(474.1px + var(--grows)); } }
  @container (min-width: 437px) { .held:not(.here) { min-height: calc(443.2px + var(--grows)); } }
  @container (min-width: 457px) { .held:not(.here) { min-height: calc(423.2px + var(--grows)); } }
  @media (min-width: 560.5px) {
    .held:not(.here) { min-height: calc(391.2px + var(--grows)); }
    @container (min-width: 578px) { .held:not(.here) { min-height: calc(365.2px + var(--grows)); } }
    @container (min-width: 579px) { .held:not(.here) { min-height: calc(334.4px + var(--grows)); } }
    @container (min-width: 758px) { .held:not(.here) { min-height: calc(188px + 4.02 * clamp(23px, 2.7vw, 42px) + var(--grows)); } }
  }
</style>
