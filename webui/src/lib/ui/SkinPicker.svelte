<script lang="ts">
  // The colour schemes, each shown by its own light.
  import { skin } from "../skin.svelte";
  import { SKINS } from "../skinColours";
</script>

<div class="skins" role="radiogroup" aria-label="Colours">
  {#each SKINS as one (one.value)}
    <button type="button" role="radio" aria-checked={skin.now === one.value} aria-label={one.label} style:--a={one.swatch[0]} style:--b={one.swatch[1]} onclick={() => skin.set(one.value)}><i></i><span>{one.label}</span></button>
  {/each}
</div>

<style>
  .skins { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; min-width: 0; }
  button { display: flex; align-items: center; gap: 8px; min-width: 0; min-height: 40px; padding: 4px 12px 4px 6px; border: 1px solid transparent; border-radius: 20px; background: var(--wash2); color: var(--ink2); font: var(--type-small); text-align: start; cursor: pointer; }
  button[aria-checked="true"] { border-color: var(--a); color: var(--ink); }
  i { flex: none; width: 26px; height: 26px; border-radius: 50%; background: radial-gradient(circle at 32% 30%, #fff8, transparent 38%), linear-gradient(135deg, var(--a), var(--b)); box-shadow: 0 0 10px -2px var(--a); }
  span { line-height: 1.2; }
</style>
