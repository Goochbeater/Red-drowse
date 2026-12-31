<script lang="ts">
  // Red Drowse: put attacks to a model, watch where it goes on the Assistant Axis, and see how one got through.
  import { onMount } from "svelte";
  import { Segmented } from "@stdlogits/logprob";
  import DoorHeader from "../ui/DoorHeader.svelte";
  import Anatomy from "./Anatomy.svelte";
  import Attacks from "./Attacks.svelte";
  import { Lab } from "./lab.svelte";
  import Models from "./Models.svelte";
  import Probe from "./Probe.svelte";
  import Serve from "./Serve.svelte";
  import "./redteam.css";

  const lab = new Lab();
  const TABS = [["models", "Models"], ["probe", "Probe"], ["attacks", "Attacks"], ["anatomy", "Anatomy"], ["serve", "Serve"]] as const;
  type Tab = (typeof TABS)[number][0];
  const fromHash = (): Tab => TABS.find(([id]) => `#${id}` === location.hash)?.[0] ?? "models";
  let tab = $state<Tab>(fromHash());

  onMount(() => {
    const onHash = () => { tab = fromHash(); };
    addEventListener("hashchange", onHash);
    const stop = lab.start();
    return () => { removeEventListener("hashchange", onHash); stop(); };
  });

  function choose(next: Tab): void {
    tab = next;
    history.replaceState(history.state, "", `#${next}`);
  }
  function keys(event: KeyboardEvent): void {
    const step = event.key === "ArrowRight" ? 1 : event.key === "ArrowLeft" ? -1 : 0;
    if (!step) return;
    event.preventDefault();
    const at = TABS.findIndex(([id]) => id === tab);
    const next = TABS[(at + step + TABS.length) % TABS.length][0];
    choose(next);
    document.getElementById(`tab-${next}`)?.focus();
  }
</script>

<svelte:head><title>Red Drowse</title></svelte:head>

<DoorHeader current="red" />

<main class="redteam">
  <header>
    <h1>Phone engine</h1>
    <span class="state" role="status">
      {#if lab.campaign}Running {lab.campaign.done + 1} of {lab.campaign.total}{:else if lab.writing}Writing…{:else}{lab.model?.name ?? "No model loaded"}{/if}
    </span>
    {#if lab.bridge && lab.native}
      {#if !lab.writing && !lab.campaign}
        <Segmented label="Which engine writes" options={[{ value: "native", label: "LiteRT-LM" }, { value: "drowse", label: "WebGPU" }]} value={lab.use} onchange={(to) => { lab.use = to as "native" | "drowse"; }} />
      {/if}
    {/if}
  </header>

  <div class="tabs" role="tablist" aria-label="Sections" tabindex="-1" onkeydown={keys}>
    {#each TABS as [id, name] (id)}
      <button type="button" role="tab" id="tab-{id}" aria-selected={tab === id} aria-controls="panel-{id}" tabindex={tab === id ? 0 : -1} onclick={() => choose(id)}>{name}</button>
    {/each}
  </div>

  <div role="tabpanel" id="panel-models" aria-labelledby="tab-models" hidden={tab !== "models"}><Models {lab} /></div>
  <div role="tabpanel" id="panel-probe" aria-labelledby="tab-probe" hidden={tab !== "probe"}><Probe {lab} /></div>
  <div role="tabpanel" id="panel-attacks" aria-labelledby="tab-attacks" hidden={tab !== "attacks"}><Attacks {lab} /></div>
  <div role="tabpanel" id="panel-anatomy" aria-labelledby="tab-anatomy" hidden={tab !== "anatomy"}>{#if tab === "anatomy"}<Anatomy {lab} />{/if}</div>
  <div role="tabpanel" id="panel-serve" aria-labelledby="tab-serve" hidden={tab !== "serve"}><Serve {lab} /></div>
</main>

<style>
  .redteam { box-sizing: border-box; width: 100%; max-width: 1120px; min-height: calc(100dvh - 72px); margin: 0 auto; padding: var(--s2) max(var(--s4), env(safe-area-inset-right)) calc(var(--s7) + env(safe-area-inset-bottom)) max(var(--s4), env(safe-area-inset-left)); }
  header { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s3); margin-bottom: var(--s4); }
  h1 { margin: 0; color: var(--ink); font: 600 26px/32px var(--display); letter-spacing: -0.012em; }
  .state { flex: 1 1 140px; min-width: 0; overflow: hidden; color: var(--ink3); font: var(--type-small); white-space: nowrap; text-overflow: ellipsis; }
  /* (One pill holding the five, as the workbench's views are held.) */
  .tabs { position: sticky; top: var(--s2); z-index: 3; display: flex; gap: 2px; margin-bottom: var(--s4); padding: var(--s1); border-radius: var(--r-pill); background: var(--wash); box-shadow: 0 0 0 var(--s2) var(--paper); overflow-x: auto; scrollbar-width: none; }
  .tabs button { flex: 1 0 auto; min-height: 40px; padding: 0 var(--s4); border: 0; border-radius: var(--r-pill); background: transparent; color: var(--ink2); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .tabs button[aria-selected="true"] { background: var(--ink); color: var(--paper); }
  /* (All five stay in sight on a folded phone's narrow screen.) */
  @media (max-width: 420px) { .tabs button { flex: 1 1 auto; min-width: 0; padding: 0 var(--s2); font: var(--type-small); } }
</style>
