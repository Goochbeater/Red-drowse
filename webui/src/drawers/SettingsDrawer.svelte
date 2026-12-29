<script lang="ts">
  // Settings: how it looks, how the model answers, and what is kept on this device.
  import { Icon, IconButton } from "@stdlogits/logprob";
  import DeviceSettings from "@runtime-device-settings";
  import Settings from "../lib/ui/Settings.svelte";
  import { chatOr, effectiveRawMode } from "../lib/stores/chat.svelte";
  import { sessionState } from "../lib/stores/session.svelte";
  import { samplingState } from "../lib/stores/sampling.svelte";
  import { closeDrawer, openDrawer } from "../lib/stores/drawers.svelte";
  import { upTo } from "../lib/ends";

  const told = $derived(sessionState.info?.config.system_prompt?.trim().replace(/\s+/g, " ") || "None yet");
</script>

<section class="settings-drawer" aria-label="Settings">
  <header class="dlg-head"><h2>Settings</h2><IconButton icon="close" label="Close" onclick={closeDrawer} /></header>
  <div class="body">
    <Settings>
      <section aria-labelledby="settings-answers">
        <h3 id="settings-answers">{chatOr("Answers", "Writing")}</h3>
        <!-- (A model that only goes on with a text is told nothing beforehand.) -->
        {#if !effectiveRawMode()}<button type="button" class="row" onclick={() => openDrawer("system_prompt")}><span class="what"><b>Instructions for the model</b><small class="told">{upTo(told, 180)}</small></span><Icon name="right" size={17} /></button>{/if}
        <button type="button" class="row" onclick={() => openDrawer("advanced_sampling")}><span class="what"><b>How it picks words</b><small>Temperature {samplingState.temperature}</small></span><Icon name="right" size={17} /></button>
      </section>
      <DeviceSettings />
    </Settings>
  </div>
</section>

<style>
  .settings-drawer { display: flex; flex-direction: column; min-height: 0; }
  .dlg-head { display: flex; align-items: center; justify-content: space-between; gap: var(--s4); padding: var(--dlg-top) var(--dlg) 0; }
  .body { padding: 18px var(--dlg) var(--dlg); overflow-y: auto; overscroll-behavior: contain; }
  .told { overflow-wrap: anywhere; }
  @media (max-width: 720px) { .body { padding-bottom: max(24px, env(safe-area-inset-bottom)); } }
</style>
