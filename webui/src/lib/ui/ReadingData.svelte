<script lang="ts">
  // The files a look inside a word needs, offered where one is asked for: how much there is to fetch and one button, then how
  // far it is. Nothing shows once they are here (lib/stores/readingData).
  import { onMount } from "svelte";
  import { MorphText, expand } from "@stdlogits/logprob";
  import { bytesText } from "../bytes";
  import { checkReadingData, fetchReadingData, pauseReadingData, readingData } from "../stores/readingData.svelte";

  let { what = "Looking inside a word" }: { /** What needs them, as the sentence begins. */ what?: string } = $props();
  onMount(() => void checkReadingData());
  const running = $derived(readingData.state === "running"), had = $derived(Math.max(0, readingData.total - readingData.missing));
  const share = $derived(readingData.loaded !== null ? 1 : readingData.total > 0 ? had / readingData.total : 0);
</script>

{#if readingData.state === "missing" || running}
  <div class="offer" role="group" aria-label="Files for looking inside" transition:expand>
    <p>{#if running}{readingData.loaded !== null ? "Nearly there. It is being put to use." : "Coming down. You can keep chatting."}{:else}{what} needs {bytesText(readingData.missing)} more. It stays on this device, and you can keep chatting while it comes.{/if}</p>
    {#if running}
      <div class="bar" role="progressbar" aria-label="Downloaded" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)}><i style:scale="{share} 1"></i></div>
      <div class="line"><span class="meta">{#if readingData.waiting}Waiting for the reply to finish{:else}{bytesText(had)} of {bytesText(readingData.total)}{/if}</span><button type="button" class="dw-text" onclick={() => void pauseReadingData()}>Pause</button></div>
    {:else}
      <div class="line"><button type="button" class="dw-button" onclick={() => void fetchReadingData()}><MorphText text={had > 0 ? `Get the last ${bytesText(readingData.missing)}` : `Get ${bytesText(readingData.missing)}`} /></button></div>
    {/if}
    {#if readingData.error}<p class="meta" role="status">{readingData.error}</p>{/if}
  </div>
{/if}

<style>
  .offer { display: grid; gap: 24px; min-width: 0; max-width: 440px; }
  p { margin: 0; color: var(--ink2); font: 400 17px/28px var(--text); text-wrap: pretty; }
  .meta { color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .bar { overflow: hidden; height: 6px; border-radius: 3px; background: var(--wash2); }
  .bar i { display: block; height: 100%; border-radius: 3px; background: var(--deep); transform-origin: left; transition: scale 400ms linear; }
  .line { display: flex; align-items: center; justify-content: space-between; gap: var(--s3); }
  @media (max-width: 720px), (pointer: coarse) { .dw-text { min-height: 44px; } }
</style>
