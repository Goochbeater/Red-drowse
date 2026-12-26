<script lang="ts">
  // One part of the inspector: a line with its name and what it reads now, opened for the rest. Which ones stand open is
  // remembered (lib/stores/folds).
  import type { Snippet } from "svelte";
  import { Icon, MorphText, expand } from "@stdlogits/logprob";
  import { folds } from "../../lib/stores/folds.svelte";

  let { id, title, value = "", open = false, children }: {
    id: string; title: string;
    /** What it reads or holds now, said beside its name. */
    value?: string;
    /** Whether it stands open before anyone has folded or opened it. */
    open?: boolean;
    children: Snippet;
  } = $props();
  const shown = $derived(folds.open(id, open));
</script>

<section class="fold" id="instrument-{id}" aria-labelledby="instrument-{id}-head">
  <h3 id="instrument-{id}-head">
    <button type="button" aria-expanded={shown} onclick={() => folds.set(id, !shown)}>
      <span class="name">{title}</span><span class="value"><MorphText text={value} /></span><span class="chev" class:open={shown}><Icon name="down" size={16} /></span>
    </button>
  </h3>
  {#if shown}<div class="body" transition:expand>{@render children()}</div>{/if}
</section>

<style>
  .fold { min-width: 0; scroll-margin-top: var(--s4); }
  h3 { margin: 0; }
  button { display: grid; grid-template-columns: auto minmax(0, 1fr) 16px; gap: var(--s3); align-items: center; width: 100%; min-height: 40px; padding: 0; border: 0; border-radius: var(--r-box); background: transparent; color: var(--ink); font: var(--type-control); text-align: left; cursor: pointer; }
  @media (hover: hover) { button:hover :is(.value, .chev) { color: var(--ink); } }
  button:focus-visible { outline-offset: -2px; }
  .value, .chev { transition: color var(--fast) var(--ease); }
  .value { overflow: hidden; color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; text-overflow: ellipsis; }
  .chev { display: grid; color: var(--ink3); transition: rotate var(--glide) var(--ease), color var(--fast) var(--ease); }
  .chev.open { rotate: 180deg; }
  /* (A little wider than its text: a row lights up past it.) */
  .body { margin-inline: calc(-1 * var(--s3)); padding: var(--s2) var(--s3) var(--s5); }
  @media (max-width: 720px), (pointer: coarse) { button { min-height: 44px; } }
</style>
