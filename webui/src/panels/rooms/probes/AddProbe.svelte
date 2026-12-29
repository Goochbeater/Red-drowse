<script lang="ts">
  // Attaching a probe in the Probes room, in place: a fitted concept or manifold (pressed), a word a lens reads, a neuron or
  // a head by its ID, or an SAE feature by its number (typed). What this model has nothing for is left out. A wider look
  // (fits still to run, their diagnostics) stays in the concept and manifold drawers, one press away.
  import { onMount } from "svelte";
  import { Icon, Segmented } from "@stdlogits/logprob";
  import { apiInstruments } from "../../../lib/runtime/services";
  import { userFacingError } from "../../../lib/runtime/userFacingError";
  import { fitGeometry } from "../../../lib/manifolds/fitKind";
  import { manifoldSelectorOptions, selectedManifoldOption } from "../../../lib/manifolds/selectors";
  import { openDrawer } from "../../../lib/stores/drawers.svelte";
  import { lensNamespaceReady } from "../../../lib/stores/instruments.svelte";
  import { attachProbe, probeRack } from "../../../lib/stores/probes.svelte";
  import { goto } from "../../../lib/stores/rooms.svelte";
  import { saeLoaded, sessionState } from "../../../lib/stores/session.svelte";
  import { refreshManifoldList, steerRack } from "../../../lib/stores/steering.svelte";
  import { unitsAvailable } from "../../../lib/stores/units.svelte";
  import { absentUnit, parseUnit } from "../../../lib/units";

  type Kind = "concept" | "word" | "unit" | "feature";
  onMount(() => { if (steerRack.catalog.length === 0 && !steerRack.loading) void refreshManifoldList(); });
  const words = $derived(lensNamespaceReady("jlens") || lensNamespaceReady("slens")), both = $derived(lensNamespaceReady("jlens") && lensNamespaceReady("slens"));
  const kinds = $derived([
    { value: "concept" as Kind, label: "Concept" },
    ...(words ? [{ value: "word" as Kind, label: "Word" }] : []),
    ...(unitsAvailable() ? [{ value: "unit" as Kind, label: "Neuron or head" }] : []),
    ...(saeLoaded() ? [{ value: "feature" as Kind, label: "SAE feature" }] : []),
  ]);
  let picked = $state<Kind>("concept"), as = $state<"jlens" | "slens">("jlens"), said = $state(""), busy = $state<string | null>(null), wrong = $state("");
  const kind = $derived(kinds.some((k) => k.value === picked) ? picked : "concept");

  /** The fits this model has, each once, the ones attached already left out. */
  const fits = $derived(steerRack.catalog.flatMap((m) => {
    const option = m.fitted_for_session ? selectedManifoldOption(manifoldSelectorOptions(m, sessionState.info?.model_id ?? null), undefined) : null;
    if (!option?.available || probeRack.active.some((name) => { const at = probeRack.entries.get(name)?.info; return at?.family === "geometry" && at.manifold.replace(/:.*$/u, "") === `${m.namespace}/${m.name}`; })) return [];
    return [{ selector: option.selector, name: m.name, tip: [m.description, fitGeometry(m) === "flat" ? "" : "a curved fit"].filter(Boolean).join(" · ") }];
  }));

  async function attach(selector: string, what: string): Promise<boolean> {
    if (busy) return false;
    busy = selector; wrong = "";
    try { await attachProbe(selector); return true; }
    catch (error) { wrong = userFacingError(error, `${what} could not be attached.`); return false; }
    finally { busy = null; }
  }
  async function typed(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const text = said.trim();
    if (!text || busy) return;
    let selector: string | null = null;
    try {
      if (kind === "word") selector = `${both ? as : lensNamespaceReady("jlens") ? "jlens" : "slens"}/${(await apiInstruments.validateLensToken(text)).word}`;
      else if (kind === "feature") selector = `sae/${(await apiInstruments.validateSaeFeature(Number(text.replace(/^(?:sae\/|f)/iu, "")))).id}`;
      else { selector = parseUnit(text)?.id ?? null; if (!selector) wrong = "That is not a unit's ID. They read like L20n512 or L23Q13."; else if ((wrong = absentUnit(parseUnit(text)!, sessionState.info?.architecture) ?? "")) selector = null; }
    } catch (error) { wrong = userFacingError(error, kind === "word" ? `“${text}” is not one token here.` : `There is no feature ${text}.`); }
    if (selector && await attach(selector, text)) said = "";
  }
</script>

<section class="dw-sec add" aria-labelledby="add-probe-head">
  <div class="dw-sec-head"><span class="head" id="add-probe-head">Add a probe</span></div>
  {#if kinds.length > 1}<Segmented label="Kind of probe" options={kinds} value={kind} onchange={(value) => { picked = value; wrong = ""; said = ""; }} />{/if}
  {#if kind === "concept"}
    {#if fits.length}
      <div class="fits">
        {#each fits as fit (fit.selector)}
          <button type="button" class="fit" data-tip={fit.tip || undefined} disabled={busy !== null} aria-busy={busy === fit.selector} onclick={() => void attach(fit.selector, fit.name)}>{fit.name}</button>
        {/each}
      </div>
    {:else}<p class="meta">{steerRack.loading ? "Looking for concepts" : steerRack.catalog.length ? "Every fitted concept is attached." : "No concept is fitted for this model."}</p>{/if}
    <div class="dw-row">
      <button type="button" class="dw-text" onclick={() => openDrawer("subspace")}>All concepts</button>
      <button type="button" class="dw-text" onclick={() => openDrawer("manifolds")}>Manifolds</button>
      <button type="button" class="dw-text" onclick={() => goto("artifacts", "build")}>Build one</button>
    </div>
  {:else}
    <form onsubmit={typed}>
      {#if kind === "word" && both}<Segmented label="Lens" value={as} onchange={(value) => (as = value)} options={[{ value: "jlens", label: "would say", hint: "How likely the layers would say it" }, { value: "slens", label: "has read", hint: "How strongly the layers have read it" }]} />{/if}
      <label class="field"><Icon name="search" size={16} /><input bind:value={said} oninput={() => (wrong = "")} autocomplete="off" spellcheck="false" enterkeyhint="done" inputmode={kind === "feature" ? "numeric" : undefined}
        aria-label={kind === "word" ? "A word" : kind === "unit" ? "A unit's ID" : "A feature's number"} placeholder={kind === "word" ? "A word" : kind === "unit" ? "L20n512 or L23Q13" : "A feature's number"} /></label>
      <button type="submit" class="dw-quiet" disabled={!said.trim() || busy !== null}>Attach</button>
      {#if kind === "unit"}<button type="button" class="dw-text" onclick={() => goto("units")}>Find one in Units</button>{/if}
    </form>
  {/if}
  {#if wrong}<p class="meta wrong" role="status">{wrong}</p>{/if}
</section>

<style>
  .add { justify-items: start; }
  .fits { display: flex; flex-wrap: wrap; gap: 6px; }
  .fit { height: 32px; padding: 0 12px; border: 0; border-radius: var(--r-pill); background: var(--wash); color: var(--ink); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease), opacity var(--fast) var(--ease); }
  .fit:disabled { cursor: default; color: var(--ink-off); }
  .fit[aria-busy="true"] { opacity: 1; background: var(--wash2); }
  @media (hover: hover) { .fit:not(:disabled):hover { background: var(--wash2); } }
  form { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
  .field { display: inline-flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border-radius: var(--r-pill); background: var(--wash); color: var(--ink3); transition: background-color var(--fast) var(--ease); }
  .field:focus-within { background: var(--wash2); }
  .field input { width: 190px; height: 100%; padding: 0; border: 0; outline: 0; background: transparent; color: var(--ink); font: var(--type-control); }
  .field input::placeholder { color: var(--ink3); }
  .wrong { margin: 0; color: var(--ink2); }
  /* (With the room for it they stand in columns.) */
  @media (min-width: 1200px) { .fits { display: grid; grid-template-columns: repeat(6, minmax(0, 1fr)); justify-self: stretch; } .fit { overflow: hidden; text-align: start; white-space: nowrap; text-overflow: ellipsis; } }
  @media (max-width: 720px), (pointer: coarse) { .fit, .field { height: 44px; } .field input { font-size: 16px; } }
  @media (max-width: 720px) { .add { justify-items: stretch; } .field { flex: 1 1 100%; } .field input { flex: 1; width: auto; } .add > :global(.seg) { display: flex; } .add > :global(.seg button) { flex: 1; padding-inline: 6px; } }
</style>
