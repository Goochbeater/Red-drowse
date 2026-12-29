<script lang="ts">
  // A model on its way while something else is looked at: how much of it has come, and the way back to it.
  import { Pane, fadeOut, fadeIn } from "@stdlogits/logprob";
  import LightBar from "../../lib/ui/LightBar.svelte";
  import { ends } from "../../lib/ends";

  let { what, much, share, onpress }: { /** "Downloading Gemma 3 1B". */ what: string; much: string; /** From 0 to 1; null while nobody knows. */ share: number | null; onpress: () => void } = $props();
</script>

<div class="dock" in:fadeIn out:fadeOut>
  <Pane radius="28px" pad="0">
    <button type="button" onclick={onpress}><span class="said"><b use:ends={what}>{what}</b><span>{much}</span></span><LightBar {share} label={what} high={16} /></button>
  </Pane>
</div>

<style>
  .dock { position: fixed; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom)); z-index: 40; translate: -50% 0; }
  button { display: grid; align-content: center; gap: 2px; width: min(380px, calc(100vw - 32px)); height: 60px; padding: 0 24px; border: 0; background: none; color: var(--ink2); font: 500 15px/22px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; }
  .said { display: flex; align-items: baseline; justify-content: space-between; gap: 20px; }
  b { min-width: 0; overflow: hidden; color: var(--ink); font: 600 15px/22px var(--text); text-overflow: ellipsis; }
  .said > span { flex: none; }
</style>
