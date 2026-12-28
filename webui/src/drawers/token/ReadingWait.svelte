<script lang="ts">
  // A reading on its way: wash blocks where it will land, and how far the replay is once the runtime says so.
  import Loading from "../../lib/ui/Loading.svelte";
  import type { ReadoutProgress } from "./readout.svelte";

  let { progress, label, blocks = [56] }: {
    progress: ReadoutProgress | null;
    /** What is being read, for the progress bar's name. */
    label: string;
    /** The heights of the wash blocks, in px. */
    blocks?: number[];
  } = $props();

  const share = $derived(progress && progress.progress > 0 ? progress.progress : null);
</script>

<div class="wait" role="status" aria-live="polite" aria-label={label}>
  {#each blocks as height, i (i)}<i style:height="{height}px"></i>{/each}
  {#if progress}
    <Loading small what={progress.message} {share} />
  {/if}
</div>

<style>
  .wait { display: grid; gap: var(--s2); min-width: 0; }
  .wait > i { display: block; border-radius: var(--r-box); background: var(--wash); }
</style>
