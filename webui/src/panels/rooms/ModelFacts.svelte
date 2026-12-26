<script lang="ts">
  // The Model room's own section, under the room's facts line: what the model can be read with, layer by layer (a column a
  // layer, L0 at the left): the two lens families, faded by how much each reads there (S early, R late: the crossover band),
  // the unit labels and the SAE's one layer. Each row says what it comes from and leads to its Artifacts section. The shape
  // is the server's (session info's ``architecture``, read from the config at load); a runtime that does not describe its
  // model keeps the rows without their columns.
  import { onMount } from "svelte";
  import { Icon } from "@stdlogits/logprob";
  import { depthTint } from "../../lib/charts/depth";
  import { documentsText, familyWeights, lensKindName, originText, rangeText, siteSeries, unloaded, type LensFamily } from "../../lib/lensRoom";
  import { goto, sectionShown, ROOM_SECTIONS } from "../../lib/stores/rooms.svelte";
  import { instrumentFamily, lensSourceState, refreshLensSources } from "../../lib/stores.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { loadCatalog, unitsState } from "../../lib/stores/units.svelte";
  import { runtimeClient } from "../../lib/runtime/client";

  const shape = $derived(sessionState.info?.architecture ?? null), n = $derived(shape?.layers ?? 0);
  const canFit = $derived(instrumentFamily("lens")?.capabilities.preparations.includes("fit") === true);
  const unitsShown = (ROOM_SECTIONS.artifacts ?? []).some((row) => row.value === "units" && sectionShown(row));
  const catalogReadable = typeof runtimeClient.instruments.unitCatalog === "function";
  const catalog = $derived(unitsState.catalog), saeFamily = $derived(instrumentFamily("sae")), sae = $derived(saeFamily?.source ?? null);
  const saeLayer = $derived(saeFamily?.live && "layer" in saeFamily.live ? saeFamily.live.layer : null);

  interface Row { key: string; name: string; what: string; cells: number[]; tip: (layer: number) => string; section: string; action: string }
  function lensRow(family: LensFamily): Row {
    const own = lensSourceState.sources.filter((row) => row.family === family), row = own.find((r) => r.active) ?? own.find((r) => !unloaded(r)) ?? own[0] ?? null, weights = familyWeights(lensSourceState.band, family);
    const out = siteSeries(row, "out", n), mid = siteSeries(row, "mid", n), split = rangeText([...out.split, ...mid.split]);
    return {
      key: family, name: `${family} lens`, section: "lenses", action: row ? "Lenses" : canFit ? "Fit a lens here" : "Lenses",
      what: row ? [row.source, lensKindName(row.lens ?? row.family), documentsText(row.n_prompts), split ? `split-half ${split}` : "", originText(row, lensSourceState.providers.find((p) => p.source === row.source) ?? null), unloaded(row) ? "not loaded for this model" : row.active ? "" : "not in use"].filter(Boolean).join(" · ") : lensSourceState.loading ? "Looking for lenses" : "None prepared",
      cells: Array.from({ length: n }, (_, l) => (out.covered[l] || mid.covered[l] ? Math.max(0.14, weights?.[l] ?? 1) : 0)),
      tip: (l) => out.covered[l] || mid.covered[l] ? [`L${l}`, out.covered[l] && mid.covered[l] ? "out and mid" : out.covered[l] ? "out" : "mid", weights ? `weight ${weights[l].toFixed(2)}` : "", out.split[l] !== null ? `split-half ${out.split[l]!.toFixed(3)}` : ""].filter(Boolean).join(" · ") : `L${l} · not covered`,
    };
  }
  const rows = $derived<Row[]>([
    lensRow("S"), lensRow("R"),
    ...(unitsShown ? [{
      key: "units", name: "Unit labels", section: "units", action: catalog?.available && !catalog.bound ? "Fetch labels" : "Unit catalog",
      what: catalog?.bound ? [catalog.slug ?? catalog.repo, catalog.credit].filter(Boolean).join(" · ") : catalog?.available ? "To fetch" : unitsState.catalogRead ? catalog?.reason ?? "None for this model" : "",
      cells: Array.from({ length: n }, () => (catalog?.bound ? 1 : 0)), tip: (l: number) => (catalog?.bound ? `L${l} · labelled` : `L${l} · no labels`),
    }] : []),
    ...(saeFamily ? [{
      key: "sae", name: "SAE", section: "saes", action: sae ? "SAEs" : "Choose an SAE", what: sae ?? "None in use",
      cells: Array.from({ length: n }, (_, l) => (sae && l === saeLayer ? 1 : 0)), tip: (l: number) => (sae && l === saeLayer ? `L${l} · read by the SAE` : `L${l}`),
    }] : []),
  ]);

  onMount(() => {
    if (lensSourceState.sources.length === 0) void refreshLensSources();
    if (unitsShown && catalogReadable && !unitsState.catalogRead) void loadCatalog();
  });
</script>

<section class="dw-sec cover" aria-labelledby="model-read-head">
  <div class="dw-sec-head"><span class="head" id="model-read-head">What it can be read with</span>{#if n > 0}<span class="meta">by layer</span>{/if}</div>
  <div class="rows">
    {#each rows as row (row.key)}
      <div class="row">
        <span class="name"><b>{row.name}</b><button type="button" class="dw-text" onclick={() => goto("artifacts", row.section)}>{row.action}<Icon name="right" size={14} /></button></span>
        {#if n > 0}
          <span class="cells" style:--n={n} role="img" aria-label="{row.name}: {row.cells.filter((c) => c > 0).length} of {n} layers">
            {#each row.cells as much, layer (layer)}<i class:none={much === 0} data-tip={row.tip(layer)} style:--tint={depthTint(n > 1 ? layer / (n - 1) : 0)} style:--much="{Math.round(much * 100)}%"></i>{/each}
          </span>
        {/if}
        <span class="meta what">{row.what}</span>
      </div>
    {/each}
    {#if n > 0}<div class="row axis" aria-hidden="true"><span></span><span class="ends meta"><span>L0</span><span>L{n - 1}</span></span></div>{/if}
  </div>
  <div class="dw-row">
    <button type="button" class="dw-quiet" onclick={() => goto("lens")}>Lens grid</button>
    {#if unitsShown}<button type="button" class="dw-quiet" onclick={() => goto("units")}>Read units</button>{/if}
  </div>
</section>

<style>
  .cover { gap: var(--s4); }
  .rows { display: grid; gap: var(--s4); }
  .row { display: grid; grid-template-columns: 200px minmax(0, 1fr); gap: 6px var(--s5); align-items: center; min-width: 0; }
  .name { display: flex; align-items: baseline; justify-content: space-between; gap: var(--s3); }
  .name b { color: var(--ink); font: var(--type-control); }
  .name .dw-text { display: inline-flex; align-items: center; gap: 2px; padding: 0; white-space: nowrap; }
  .cells { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); gap: 2px; height: 28px; }
  .cells i { border-radius: 3px; background: color-mix(in oklab, var(--tint) var(--much), var(--wash)); }
  .cells i.none { background: var(--wash); }
  .what { grid-column: 2; margin: 0; color: var(--ink3); overflow-wrap: anywhere; }
  .axis { margin-top: calc(-1 * var(--s3)); }
  .ends { display: flex; justify-content: space-between; }
  @media (max-width: 720px) {
    .row { grid-template-columns: minmax(0, 1fr); }
    .what { grid-column: 1; }
    .axis > span:first-child { display: none; }
    .cells { gap: 1px; }
  }
</style>
