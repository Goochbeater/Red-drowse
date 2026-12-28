<script module lang="ts">
  /** Where a word stands, px of what the glows lie in, and how strongly it is lit. */
  export interface Glow { left: number; top: number; right: number; bottom: number; weight: number; gold?: boolean }
</script>

<script lang="ts">
  // The words that another word drew on, lit where they stand: each as strongly as it was looked at.
  import { fadeOut, fadeIn } from "@stdlogits/logprob";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";

  let { list, depth }: { list: readonly Glow[]; /** The layer whose color it is, 0 to 1. */ depth: number } = $props();
</script>

{#each list as { left, top, right, bottom, weight, gold } (`${left}:${top}`)}<i aria-hidden="true" style:left="{left - 2}px" style:top="{top}px" style:width="{right - left + 4}px" style:height="{bottom - top}px" style:background-color="color-mix(in oklab, {(gold ? depthTint2 : depthTint)(depth)} {Math.round(14 + 30 * Math.min(1, weight * 1.4))}%, transparent)" in:fadeIn={{ duration: 260, delay: 120 * (1 - weight) }} out:fadeOut></i>{/each}

<style>
  i { position: absolute; border-radius: 6px; pointer-events: none; transition: background-color var(--glide) var(--ease); }
  /* (Until the words have their places in a window of another size.) */
  :global(.sizing) i { visibility: hidden; }
</style>
