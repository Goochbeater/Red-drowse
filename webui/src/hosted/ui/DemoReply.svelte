<script lang="ts">
  // A recorded reply that turns into another as its strength is changed: what both say stays, and the rest runs from the
  // one into the other.
  import { untrack } from "svelte";
  import { sheet, type Taken } from "@stdlogits/drowse/webui/lib/ink/change";

  let { text }: { text: string } = $props();
  const words = $derived(text.trim().match(/\S+/g) ?? []);
  let host: HTMLElement, was: string | null = null, from: Taken | null = null;
  $effect.pre(() => { const now = text; untrack(() => { if (was !== null && now !== was && host) from = sheet.take(host); was = now; }); });
  $effect(() => { void text; if (from) { const before = from; from = null; untrack(() => sheet.become(before, host, { pace: 0.32 })); } });
</script>

<span bind:this={host}>{#each words as word, i (i)}{#if i}{" "}{/if}<span data-w>{word}</span>{/each}</span>

<style>
  [data-w] { display: inline-block; }
</style>
