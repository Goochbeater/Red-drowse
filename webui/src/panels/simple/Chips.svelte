<script lang="ts">
  // What is steering the next words, over the field: a chip each, so nobody is surprised by one.
  import { Icon, expand } from "@stdlogits/logprob";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { chips as chipsOf } from "../../lib/simple/recipe";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { removeSteerEntry, steerRack } from "../../lib/stores/steering.svelte";
  import { simpleUi } from "../../lib/stores/mode.svelte";

  let { onsteer }: { onsteer: () => void } = $props();
  const chips = $derived(chipsOf(steerRack.entries, steerRack.subspaceAlong, sessionState.info?.architecture ?? null)), steering = $derived(chips.length + (steerRack.readOnlyRecipe ? 1 : 0));
</script>

{#if steering && !simpleUi.steerOpen}
  <div class="chips" transition:expand={{ duration: 200 }}>
    {#each chips as chip (chip.key)}
      <span class="chip" data-catch style:--own={(chip.second ? depthTint2(chip.depth) : depthTint(chip.depth)) ?? "var(--tint)"}>
        <button type="button" class="name" onclick={onsteer}>{chip.name} <span>{chip.amount}</span></button>
        <button type="button" class="off" aria-label="Stop steering by {chip.name}" onclick={() => removeSteerEntry(chip.key)}><Icon name="close" size={12} /></button>
      </span>
    {/each}
    {#if steerRack.readOnlyRecipe}<span class="chip" data-catch><button type="button" class="name" onclick={onsteer}>{steerRack.readOnlyRecipe}</button></span>{/if}
  </div>
{/if}

<style>
  .chips { display: flex; flex-wrap: wrap; gap: 6px; padding: 6px 6px 2px; }
  .chip { display: inline-flex; align-items: center; height: 32px; border-radius: 16px; background: color-mix(in oklab, var(--own, var(--tint)) 20%, transparent); color: var(--ink); font: var(--type-control); }
  .name { height: 32px; max-width: 260px; padding: 0 2px 0 12px; overflow: hidden; border: 0; background: none; color: inherit; font: inherit; white-space: nowrap; text-overflow: ellipsis; cursor: pointer; }
  .name:last-child { padding-right: 12px; }
  .name::first-letter { text-transform: uppercase; }
  .name span { color: var(--ink2); font-variant-numeric: tabular-nums; }
  .off { display: grid; place-items: center; width: 28px; height: 28px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
  @media (pointer: coarse) { .chip, .name { height: 38px; } .chip { border-radius: 19px; } .off { width: 38px; height: 38px; } }
  @media (hover: hover) { .off:hover { background: color-mix(in oklab, var(--tint) 13%, transparent); } }
</style>
