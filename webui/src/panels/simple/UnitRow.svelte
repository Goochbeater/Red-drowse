<script lang="ts">
  // A neuron or a head as one line of a list: its mark in the color of its layer, what it is about, its address, and how
  // much of something there is of it.
  import type { Snippet } from "svelte";
  import type { UnitKind } from "../../lib/unitTerms";
  import { unitShort } from "../../drawers/token/anatomy";
  import UnitMark from "../../lib/ui/UnitMark.svelte";

  let { unit, kind, fitted = false, late = 0, text, sure = true, awaited = false, tint, at = null, share = null, told = undefined, amount = null, over = false, held = null, onover, onclick, children }: {
    unit: string;
    kind: UnitKind;
    /** It was made for the model. */
    fitted?: boolean;
    late?: number;
    text: string;
    /** Its name is on its way: it comes to light once it is here. */
    awaited?: boolean;
    /** It has a name of its own, and one that can be relied on. */
    sure?: boolean;
    tint: string;
    /** The word it fired at, where that isn't the one that is spoken of. */
    at?: string | null;
    /** How long its bar is, from 0 to 1. */
    share?: number | null;
    /** The bar in words. */
    told?: string;
    /** How it is being steered. */
    amount?: string | null;
    over?: boolean;
    /** Whether it is opened out, where it can be. */
    held?: boolean | null;
    onover?: (on: boolean) => void;
    onclick: () => void;
    children?: Snippet;
  } = $props();
</script>

<button type="button" class="unit" class:over class:held data-unit={unit} style:--own={tint} aria-expanded={held ?? undefined} onpointerenter={(event) => { if (event.pointerType !== "touch") onover?.(true); }} onpointerleave={() => onover?.(false)} {onclick}>
  <span class="mark"><UnitMark {kind} {tint} {fitted} {late} {unit} size={12} /></span>
  <span class="what" class:quiet={!sure} class:awaited>{text}</span>
  <span class="which">{#if at}<em>{at}</em>{/if}{unitShort(unit)}{#if amount}<b>{amount}</b>{/if}</span>
  {#if share !== null}<span class="bar" role="img" aria-label={told}><i style:width="{Math.max(4, share * 100)}%"></i></span>{/if}
</button>
{#if held && children}{@render children()}{/if}

<style>
  .unit { display: grid; grid-template-columns: 18px minmax(0, 1fr) auto auto; align-items: center; column-gap: 10px; width: 100%; min-height: 56px; padding: 6px 10px; border: 0; border-radius: var(--r-box); background: none; color: var(--ink); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .over { background: color-mix(in oklab, var(--own) 13%, transparent); }
  .mark { display: grid; justify-self: center; transition: opacity var(--glide) var(--ease); }
  .what, .which { transition: color var(--glide) var(--ease); }
  .what { overflow-wrap: anywhere; font: 600 16px/22px var(--text); text-wrap: pretty; transition: opacity var(--glide) var(--ease); }
  .awaited { opacity: 0; transition: none; }
  .quiet { color: var(--ink2); font-weight: 500; }
  .which { display: flex; gap: 8px; color: var(--ink3); font: 500 13.5px/18px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .which b { color: var(--ink); font-weight: 600; }
  .which em { max-width: 90px; overflow: hidden; color: var(--ink2); font-style: normal; text-overflow: ellipsis; }
  .bar { display: block; width: 64px; height: 6px; transition: opacity var(--glide) var(--ease); }
  .bar i { display: block; height: 100%; border-radius: 3px; background: var(--own); transition: width var(--glide) var(--ease); }
  /* (As tall with a short label, or none yet, as with one of two lines: nothing under it moves when it comes.) */
  @container (max-width: 540px) { .unit { grid-template-columns: 18px minmax(0, 1fr) auto; align-content: center; min-height: 76px; row-gap: 1px; } .which { grid-column: 2; grid-row: 2; } .bar { grid-column: 3; grid-row: 1 / span 2; width: 56px; } .mark { grid-row: 1 / span 2; } }
</style>
