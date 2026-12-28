<script lang="ts">
  // A room of tools: Artifacts (the unit catalog, lenses, build, packs, combine, templates, roles, SAEs) and Model (its facts
  // and what it can be read with, then health or the local runtime, API access). Artifacts lists its sections at the left with
  // what each one holds now, the chosen one beside them; on a narrow screen, and in Model, they are tabs. A drawer section is
  // a tool that used to open as a drawer, shown in place (``openDrawer`` of one of these lands here); a panel section
  // (``drawer: null``) is the component the room passes in ``panels`` under the section's value (lib/stores/rooms.svelte.ts).
  import { onMount, type Component } from "svelte";
  import { Swap, Tabs } from "@stdlogits/logprob";
  import DrawerOutlet from "../../drawers/DrawerOutlet.svelte";
  import ModelFacts from "./ModelFacts.svelte";
  import { drawerParams } from "../../drawers";
  import { ROOMS, goto, route, shownSections, type Room, type RoomSection } from "../../lib/stores/rooms.svelte";
  import { instrumentFamily, lensSourceState, refreshLensSources } from "../../lib/stores.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { refreshManifoldList, steerRack } from "../../lib/stores/steering.svelte";
  import { loadCatalog, unitsAvailable, unitsState } from "../../lib/stores/units.svelte";
  import { loomTree } from "../../lib/stores/loom.svelte";
  import { DROWSE_UI_VERSION } from "../../lib/version";

  let { room, panels = {} }: { room: Room; panels?: Readonly<Record<string, Component>> } = $props();

  const sections = $derived(shownSections(room).filter((row) => row.drawer !== null || row.value in panels));
  const section = $derived(sections.find((row) => row.value === route.section) ?? sections[0]);
  const listed = $derived(room === "artifacts");
  const title = $derived(room === "model" ? (sessionState.info?.model_id.split("/").at(-1) ?? "Model") : ROOMS.find((row) => row.value === room)?.label ?? room);
  const params = $derived(section?.drawer ? drawerParams(section.drawer, { ...(route.params as Record<string, unknown> | null ?? {}), embedded: true }) : null);
  const Panel = $derived(section && section.drawer === null ? panels[section.value] : undefined);
  const count = (value: number) => value.toLocaleString("en-US");

  onMount(() => {
    if (!listed) return;
    if (lensSourceState.sources.length === 0) void refreshLensSources();
    if (steerRack.catalog.length === 0 && !steerRack.loading) void refreshManifoldList();
    if (unitsAvailable() && !unitsState.catalogRead) void loadCatalog();
  });
  /** What a section holds now, or what it is for. */
  function holds(row: RoomSection): string {
    if (row.value === "units") { const { catalog } = unitsState; return catalog?.bound ? "Labelled" : catalog?.available ? "Labels to fetch" : unitsState.catalogRead ? "No labels for this model" : row.does; }
    if (row.value === "lenses") { const on = [...new Set(lensSourceState.sources.filter((s) => s.active).map((s) => s.family))].filter(Boolean).sort(); return on.length ? `${on.join(" and ")} in use` : "None in use"; }
    if (row.value === "packs") return steerRack.catalog.length ? `${steerRack.catalog.length} installed` : row.does;
    if (row.value === "saes") return instrumentFamily("sae")?.source ?? "None in use";
    return row.does;
  }
</script>

<div class="dw-room" class:listed>
  {#if !listed}
    <div class="head-block">
      <h2 class="dw-title">{title}</h2>
      {#if sessionState.info}
        {@const { architecture: shape, model_id: id } = sessionState.info}
        <div class="dw-facts">
          {#if id !== title}<span><b>{id}</b></span>{/if}
          {#if shape}
            <span><b>{count(shape.layers)}</b> layers</span>
            <span><b>{count(shape.hidden_size)}</b> wide</span>
            {#if shape.neurons_per_layer !== null}<span><b>{count(shape.neurons_per_layer)}</b> neurons a layer</span>{/if}
            {#if shape.heads_per_layer !== null}<span><b>{count(shape.heads_per_layer)}</b> heads a layer</span>{/if}
            {#if shape.parameters !== undefined}<span><b>{new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 }).format(shape.parameters)}</b> parameters</span>{/if}
          {/if}
          <span>on <b>{sessionState.info.device.split(":")[0].toUpperCase()}</b></span>
          <span><b>{sessionState.info.dtype}</b></span>
          {#if sessionState.info.is_base_model}<span>base model</span>{/if}
          {#if sessionState.info.supports_thinking}<span>thinks</span>{/if}
          {#if loomTree.drowse_version}<span>drowse <b>{loomTree.drowse_version}</b></span>{/if}
          <span>dashboard <b>{DROWSE_UI_VERSION}</b></span>
        </div>
      {/if}
    </div>
    <ModelFacts />
  {/if}

  {#if sections.length > 1}
    {#if listed}
      <nav class="list" aria-label="{title} sections">
        {#each sections as row (row.value)}
          <button type="button" aria-current={row === section ? "page" : undefined} onclick={() => goto(room, row.value)}><b>{row.label}</b><span>{holds(row)}</span></button>
        {/each}
      </nav>
    {/if}
    <div class="tabs"><Tabs scroll label={`${title} sections`} value={section?.value ?? ""} onchange={(value) => goto(room, value)} options={sections.map((row) => ({ value: row.value, label: row.label }))} /></div>
  {/if}

  {#if section && (section.drawer || Panel)}
    <div class="body">
      <Swap key={section.value}>
        {#if section.drawer}<div class="tool"><DrawerOutlet name={section.drawer} {params} /></div>{:else}<Panel />{/if}
      </Swap>
    </div>
  {:else}
    <div class="dw-empty">
      <p>Nothing here in this runtime</p>
      <button type="button" class="dw-quiet" onclick={() => goto("workbench")}>Workbench</button>
    </div>
  {/if}
</div>

<style>
  .head-block { display: grid; gap: var(--s2); }
  .tool { display: flex; flex-direction: column; min-width: 0; border-radius: var(--r-row); }
  .body { min-width: 0; }
  .listed { display: grid; grid-template-columns: 220px minmax(0, 1fr); align-items: start; gap: var(--s6) var(--s7); }
  .listed .tabs { display: none; }
  .list { position: sticky; top: var(--s4); display: grid; gap: 2px; margin-left: calc(-1 * var(--s3)); }
  .list button { display: grid; gap: 2px; padding: 10px var(--s3); border: 0; border-radius: var(--r-box); background: transparent; text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .list b { color: var(--ink); font: var(--type-control); }
  .list span { overflow: hidden; color: var(--ink3); font: var(--type-meta); white-space: nowrap; text-overflow: ellipsis; }
  .list button[aria-current] { background: var(--wash); }
  @media (hover: hover) { .list button:hover { background: var(--wash); } }
  @media (max-width: 860px) {
    .listed { grid-template-columns: minmax(0, 1fr); }
    .list { display: none; }
    .listed .tabs { display: block; }
  }
</style>
