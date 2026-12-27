<script lang="ts">
  // Something on its way, said and drawn the same wherever it is: what is being done, how much of it is, the thread of
  // light, and under it what can be done about it.
  import type { Snippet } from "svelte";
  import { MorphText } from "@stdlogits/logprob";
  import LightBar from "./LightBar.svelte";

  let { what, share, much = "", note = "", small = false, children }: {
    /** What is being done, in a few words: "Downloading the neurons". */
    what: string;
    /** From 0 to 1; null while nobody knows. */
    share: number | null;
    /** How much of how much. */
    much?: string;
    note?: string;
    /** Beside other things, on one line's room. */
    small?: boolean;
    /** What can be done about it. */
    children?: Snippet;
  } = $props();
</script>

<div class="loading" class:small>
  <div class="says"><span class="what"><MorphText text={what} numbers={false} /></span>{#if much}<span class="much">{much}</span>{/if}</div>
  <LightBar {share} label={what} says={much} high={small ? 18 : 26} />
  {#if note || children}<div class="foot"><span class="note">{note}</span>{@render children?.()}</div>{/if}
</div>

<style>
  .loading { display: grid; gap: 6px; min-width: 0; }
  .says, .foot { display: flex; align-items: center; justify-content: space-between; gap: 4px 16px; min-width: 0; }
  .what { min-width: 0; color: var(--ink); font: 500 16px/24px var(--text); }
  .much, .note { color: var(--ink2); font: 500 14px/20px var(--text); font-variant-numeric: tabular-nums; }
  .much { flex: none; }
  .note { min-width: 0; text-wrap: pretty; }
  .foot > :global(button) { flex: none; margin-left: auto; }
  .small { gap: 2px; }
  .small .what { font-size: 14.5px; line-height: 20px; }
  .small .much { font-size: 13.5px; }
</style>
