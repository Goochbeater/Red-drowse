<script lang="ts">
  // The layers under a picture of the model, by their numbers, and the one that is looked at.
  import { clamp } from "../../lib/river/courses";

  let { n, w, x, at = null, pad = 0 }: { n: number; w: number; /** Where a layer stands. */ x: (layer: number) => number; at?: number | null; /** How far its words keep from the edges. */ pad?: number } = $props();
  const here = $derived(at === null ? null : clamp(x(at), pad + 28, w - pad - 28)), step = $derived(n > 1 ? (x(n - 1) - x(0)) / (n - 1) : w), every = $derived([1, 2, 4, 5, 10, 20].find((by) => by * step >= 28) ?? 20);
</script>

<div class="scale" aria-hidden="true">
  {#each { length: n } as _, layer (layer)}<i class:on={layer === at} style:left="{x(layer)}px"></i>{#if layer % every === 0}<span style:left="{clamp(x(layer), pad + 5, w - pad - 9)}px" class:away={here !== null && Math.abs(here - x(layer)) < 42}>{layer}</span>{/if}{/each}
  {#if here !== null}<b style:left="{here}px">Layer {at}</b>{/if}
</div>

<style>
  .scale { position: absolute; left: 0; right: 0; height: 30px; pointer-events: none; }
  i { position: absolute; top: 0; width: 1.5px; height: 6px; margin-left: -0.75px; border-radius: 1px; background: color-mix(in oklab, var(--ink) 36%, transparent); transition: height var(--glide) var(--ease), background-color var(--glide) var(--ease); }
  .on { height: 10px; background: var(--ink); }
  span, b { position: absolute; bottom: 0; translate: -50% 0; font: 500 14px/18px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  span { color: var(--ink3); transition: opacity var(--glide) var(--ease); }
  .away { opacity: 0; }
  b { color: var(--ink); font-weight: 600; transition: left 90ms linear; }
</style>
