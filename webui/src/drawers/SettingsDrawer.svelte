<script lang="ts">
  // Settings: how it looks, how the model answers, and what is kept on this device.
  import { Icon, IconButton } from "@stdlogits/logprob";
  import DeviceSettings from "@runtime-device-settings";
  import Settings from "../lib/ui/Settings.svelte";
  import { sessionState } from "../lib/stores/session.svelte";
  import { samplingState } from "../lib/stores/sampling.svelte";
  import { closeDrawer, openDrawer } from "../lib/stores/drawers.svelte";

  const told = $derived(sessionState.info?.config.system_prompt?.trim() || "None yet");
</script>

<section class="settings-drawer" aria-label="Settings">
  <header class="dlg-head"><h2>Settings</h2><IconButton icon="close" label="Close" onclick={closeDrawer} /></header>
  <div class="body">
    <Settings>
      <section aria-labelledby="settings-answers">
        <h3 id="settings-answers">Answers</h3>
        <button type="button" class="row" onclick={() => openDrawer("system_prompt")}><span class="what"><b>Instructions for the model</b><small class="told">{told}</small></span><Icon name="right" size={17} /></button>
        <button type="button" class="row" onclick={() => openDrawer("advanced_sampling")}><span class="what"><b>How it picks words</b><small>Temperature {samplingState.temperature}</small></span><Icon name="right" size={17} /></button>
      </section>
      <DeviceSettings />
    </Settings>
  </div>
</section>

<style>
  .settings-drawer { display: flex; flex-direction: column; min-height: 0; }
  .dlg-head { display: flex; align-items: center; justify-content: space-between; gap: var(--s4); padding: 20px 20px 8px 28px; }
  .body { padding: 10px 28px 28px; overflow-y: auto; overscroll-behavior: contain; -webkit-mask-image: linear-gradient(transparent, #000 10px calc(100% - 20px), transparent); mask-image: linear-gradient(transparent, #000 10px calc(100% - 20px), transparent); }
  .told { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  @media (max-width: 720px) { .dlg-head { padding: 16px 14px 6px 20px; } .body { padding: 10px 20px max(24px, env(safe-area-inset-bottom)); } }
</style>
