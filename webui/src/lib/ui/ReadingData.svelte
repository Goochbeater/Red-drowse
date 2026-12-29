<script lang="ts">
  // The files that looking inside a word goes through, where one is asked for before they are here: how far they are, or
  // the offer to fetch them for whoever left them out. Nothing shows once they are here (lib/stores/readingData).
  import { onMount } from "svelte";
  import { expand } from "@stdlogits/logprob";
  import { bytesText } from "../bytes";
  import { checkReadingData, fetchReadingData, pauseReadingData, readingData, readingPercent } from "../stores/readingData.svelte";
  import { chatOr } from "../stores/chat.svelte";
  import Loading from "./Loading.svelte";

  let { small = false }: { /** Beside other things: only while they are on their way, and without a button. */ small?: boolean } = $props();
  onMount(() => void checkReadingData());
  const running = $derived(readingData.state === "running"), had = $derived(Math.max(0, readingData.total - readingData.missing));
  const share = $derived(readingData.loaded !== null ? readingData.loaded : readingData.total > 0 ? had / readingData.total : 0);
</script>

{#if running}
  <div class="files" transition:expand>
    <Loading {small} what={readingData.loaded !== null ? "Getting the neurons ready" : "Downloading the neurons"} {share}
      much={readingData.total === 0 ? "" : small || readingData.loaded !== null ? readingPercent() : `${readingPercent()} · ${bytesText(had)} of ${bytesText(readingData.total)}`}
      note={small ? "" : readingData.waiting ? chatOr("Waiting for the reply to finish", "Waiting until it has written") : chatOr("You can keep chatting.", "You can keep writing.")}>
      {#if !small && readingData.loaded === null}<button type="button" class="dw-text" onclick={() => void pauseReadingData()}>Pause</button>{/if}
    </Loading>
  </div>
{:else if readingData.state === "missing" && !small}
  <div class="files" role="group" aria-label="The model's neurons" transition:expand>
    <p>{had > 0 && readingData.missing < readingData.total * 0.9 ? "Part of this model's neurons is still to come." : "This model's neurons aren't on this device yet."}</p>
    <button type="button" class="dw-button" onclick={() => void fetchReadingData()}>Download {bytesText(readingData.missing)}</button>
    {#if readingData.error}<p class="meta" role="status">{readingData.error}</p>{/if}
  </div>
{/if}

<style>
  .files { display: grid; justify-items: start; gap: 18px; min-width: 0; max-width: 460px; }
  .files > :global(.loading) { width: 100%; }
  p { margin: 0; color: var(--ink2); font: 400 17px/28px var(--text); text-wrap: pretty; }
  .meta { color: var(--ink3); font: var(--type-meta); }
  @media (max-width: 720px), (pointer: coarse) { .dw-text { min-height: 44px; } }
</style>
