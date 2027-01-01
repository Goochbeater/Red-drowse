<script lang="ts">
  // How Drowse looks, and whatever else the place it stands in can set: one list, a row a setting.
  import type { Snippet } from "svelte";
  import { Segmented, expand } from "@stdlogits/logprob";
  import Brightness from "./Brightness.svelte";
  import SkinPicker from "./SkinPicker.svelte";
  import { LOOKS, look } from "../look.svelte";
  import { LOOM_WAYS, loomWay } from "../stores/loomWay.svelte";
  import { theme } from "../theme";

  let { children }: { children?: Snippet } = $props();
  const THEMES: { value: "dark" | "light"; label: string }[] = [{ value: "dark", label: "Dark" }, { value: "light", label: "Light" }];
</script>

<div class="settings">
  <section aria-labelledby="settings-look">
    <h3 id="settings-look">Look</h3>
    <div class="row"><span class="what"><b>Theme</b></span><Segmented label="Theme" options={THEMES} value={theme.mode} onchange={(next) => theme.set(next)} /></div>
    <div class="colours"><span class="what"><b>Colours</b></span><SkinPicker /></div>
    <div class="row"><span class="what"><b>Loom</b><small>Which way its stream runs.</small></span><Segmented label="Loom" options={LOOM_WAYS} value={loomWay.now} onchange={(next) => loomWay.set(next)} /></div>
    <div class="row"><span class="what"><b>Graphics</b><small>{look.safe ? "Plain lines for now: the graphics card gave up more than once." : look.plain ? "Plain lines. Nothing moves on its own." : "Drawn in light. Minimal uses plain lines instead."}</small></span><Segmented label="Graphics" options={LOOKS} value={look.now} onchange={(next) => look.set(next)} /></div>
    {#if look.safe && look.now === "light"}<button class="row" type="button" onclick={() => look.retry()}><span class="what"><b>Try light again</b><small>It goes back to plain lines if the card gives up again.</small></span></button>{/if}
    {#if !look.plain}<div in:expand out:expand><Brightness /></div>{/if}
  </section>
  {@render children?.()}
</div>

<style>
  .settings { display: grid; gap: 30px; min-width: 0; }
  .colours { display: grid; gap: 8px; padding-block: 7px; }
  .settings :global(section) { display: grid; gap: 2px; min-width: 0; }
  .settings :global(h3) { margin: 0 0 4px; color: var(--ink3); font: 500 14.5px/20px var(--text); }
  .settings :global(.row) { display: flex; align-items: center; justify-content: space-between; gap: 10px 20px; min-height: 56px; padding-block: 7px; }
  .settings :global(.what) { display: grid; gap: 1px; min-width: 0; }
  .settings :global(b) { color: var(--ink); font: 600 16px/23px var(--text); overflow-wrap: anywhere; }
  .settings :global(small) { color: var(--ink2); font: 500 14.5px/21px var(--text); text-wrap: pretty; font-variant-numeric: tabular-nums; }
  .settings :global(.row > :last-child:not(.what)) { flex: none; }
  /* A setting that opens a page of its own. */
  .settings :global(button.row) { width: calc(100% + 24px); margin: 0 -12px; padding: 0 12px; border: 0; border-radius: 18px; background: none; color: var(--ink3); text-align: start; cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .settings :global(button.row:active) { scale: 0.99; }
  @media (hover: hover) { .settings :global(button.row:hover) { background: var(--wash); } }
  @media (max-width: 420px) { .settings :global(.row) { gap: 10px 14px; } .settings :global(.seg button) { padding: 0 12px; } }
</style>
