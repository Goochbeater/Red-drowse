<script lang="ts">
  // Direct steering panel anchored above the Simple composer.
  // Exposes fitted concepts on safe ranges, unified word and neuron search (MLP, OV, heads),
  // active recipe pills, and a "Try it" button that tests the active recipe on the conversation.
  import { onDestroy, onMount } from "svelte";
  import { Icon, IconButton, Pane, ease, expand, paneIn, reducedMotion } from "@stdlogits/logprob";
  import type { TransitionConfig } from "svelte/transition";
  import type { ManifoldInfo, UnitReadJSON, UnitTopHitJSON, Variant } from "../../lib/types";
  import { depthTint, depthTint2, layerDepth } from "../../lib/charts/depth";
  import { fitGeometry } from "../../lib/manifolds/fitKind";
  import { manifoldSelectorOptions, selectedManifoldOption } from "../../lib/manifolds/selectors";
  import { apiInstruments } from "../../lib/runtime/services";
  import { runtimeClient } from "../../lib/runtime/client";
  import { unitReadsAvailable } from "../../lib/runtime/contracts";
  import { canPush, UNIT_PUSH_MAX } from "../../lib/unitTerms";
  import { labelText, parseQuery, parseUnit, readLabel, unitTitle } from "../../lib/units";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import {
    addManifoldToRack,
    addSubspaceToRack,
    applyRecipe,
    patchSteerEntry,
    refreshManifoldList,
    removeSteerEntry,
    setSteerLabel,
    setSubspaceAlong,
    setUnitTerm,
    steerRack,
  } from "../../lib/stores/steering.svelte";
  import { simpleUi } from "../../lib/stores/mode.svelte";

  let {
    hasReplies = false,
    ontry,
  }: {
    hasReplies?: boolean;
    ontry: () => void;
  } = $props();

  const layerCount = $derived(sessionState.info?.architecture?.layers ?? 24);
  const supportsUnits = $derived(unitReadsAvailable(runtimeClient));
  const modelLooksGated = $derived(/qwen3[._-]?5/i.test(sessionState.info?.model_id ?? ""));
  const searchPlaceholder = $derived(
    modelLooksGated
      ? "Search a word or neuron (e.g. ocean, L14 mlp392, L3 ov165)"
      : "Search a word or neuron (e.g. ocean, L14 mlp392)",
  );

  function paneOut(_node: Element): TransitionConfig {
    if (reducedMotion()) return { duration: 0 };
    return {
      duration: 160,
      easing: ease,
      css: (t, u) => `opacity: ${t}; transform: translateY(${u * 6}px) scale(${0.98 + 0.02 * t})`,
    };
  }

  let queryText = $state("");
  let searching = $state(false);
  let searchError = $state<string | null>(null);
  let wordHits = $state.raw<UnitTopHitJSON[]>([]);
  let directUnit = $state.raw<{
    id: string;
    kind: "mlp" | "ov" | "qk" | "head" | "expert";
    layer: number;
    label: string | null;
    read: UnitReadJSON | null;
  } | null>(null);

  let searchTimer: ReturnType<typeof setTimeout> | null = null;
  let searchSerial = 0;

  onMount(() => {
    if (steerRack.catalog.length === 0 && !steerRack.loading) {
      void refreshManifoldList();
    }
  });

  onDestroy(() => {
    if (searchTimer !== null) clearTimeout(searchTimer);
  });

  const modelId = $derived(sessionState.info?.model_id ?? null);

  interface FittedConcept {
    manifold: ManifoldInfo;
    key: string;
    curved: boolean;
    variant: Variant;
  }

  const fittedConcepts = $derived.by((): FittedConcept[] => {
    const out: FittedConcept[] = [];
    for (const m of steerRack.catalog) {
      if (!m.fitted_for_session) continue;
      const choice = selectedManifoldOption(manifoldSelectorOptions(m, modelId), undefined);
      if (!choice?.available) continue;
      if (!m.node_labels || m.node_labels.length === 0) continue;
      out.push({
        manifold: m,
        key: `${m.namespace}/${m.name}`,
        curved: fitGeometry(m) === "curved",
        variant: choice.variant,
      });
    }
    return out;
  });

  interface ActiveChip {
    key: string;
    label: string;
    detail: string;
    tint: string;
  }

  const activeChips = $derived.by((): ActiveChip[] => {
    const out: ActiveChip[] = [];
    for (const [key, entry] of steerRack.entries) {
      if (!entry.enabled) continue;
      if (entry.mode === "subspace") {
        const bare = key.includes("/") ? key.slice(key.indexOf("/") + 1) : key;
        const pole = entry.label ?? bare;
        const mag = steerRack.subspaceAlong;
        out.push({
          key,
          label: pole,
          detail: entry.ablate ? "silenced" : `${mag >= 0 ? "+" : "−"}${Math.abs(mag).toFixed(2)}`,
          tint: "var(--tint)",
        });
      } else if (entry.mode === "manifold") {
        const bare = key.includes("/") ? key.slice(key.indexOf("/") + 1) : key;
        const pole = entry.label ?? bare;
        out.push({
          key,
          label: pole,
          detail: `${entry.blend.toFixed(2)}`,
          tint: "var(--tint)",
        });
      } else if (entry.mode === "unit") {
        const parsed = parseUnit(key);
        const depth = parsed ? layerDepth(parsed.layer, layerCount) : 0.5;
        const tint = parsed?.kind === "ov" || parsed?.kind === "head"
          ? (depthTint2(depth) ?? "var(--tint2)")
          : (depthTint(depth) ?? "var(--tint)");
        out.push({
          key,
          label: unitTitle(key),
          detail: entry.ablate ? "silenced" : `${entry.alpha >= 0 ? "+" : "−"}${Math.abs(entry.alpha).toFixed(1)}`,
          tint,
        });
      } else {
        out.push({
          key,
          label: key,
          detail: "alpha" in entry ? `${entry.alpha >= 0 ? "+" : "−"}${Math.abs(entry.alpha).toFixed(2)}` : "",
          tint: "var(--tint)",
        });
      }
    }
    return out;
  });

  const visibleConcepts = $derived.by((): FittedConcept[] => {
    const q = queryText.trim().toLowerCase();
    if (!q) return fittedConcepts;
    if (parseQuery(queryText).mode === "id") return [];
    return fittedConcepts.filter(
      (item) =>
        item.manifold.name.toLowerCase().includes(q) ||
        (item.manifold.description ?? "").toLowerCase().includes(q) ||
        item.manifold.node_labels.some((lbl) => lbl.toLowerCase().includes(q)),
    );
  });

  const hasActiveSteering = $derived(activeChips.length > 0 || steerRack.readOnlyRecipe !== null);

  function pickConceptPole(item: FittedConcept, label: string | null): void {
    const { key, curved, variant } = item;
    if (label === null) {
      removeSteerEntry(key);
      return;
    }
    if (curved) {
      if (!steerRack.entries.has(key)) addManifoldToRack(key, variant);
      setSteerLabel(key, label);
    } else {
      if (!steerRack.entries.has(key)) addSubspaceToRack(key, variant);
      setSteerLabel(key, label);
      if (steerRack.subspaceAlong <= 0.05) setSubspaceAlong(0.5);
    }
  }

  function conceptStrength(item: FittedConcept): number {
    const entry = steerRack.entries.get(item.key);
    if (!entry) return 0;
    if (entry.mode === "manifold") return entry.blend;
    if (entry.mode === "subspace") return Math.abs(steerRack.subspaceAlong);
    return 0;
  }

  function setConceptStrength(item: FittedConcept, value: number, commit = false): void {
    const { key, curved, variant } = item;
    const clamped = Math.max(0, Math.min(1.5, value));
    if (commit && clamped < 0.02) {
      removeSteerEntry(key);
      return;
    }
    if (curved) {
      if (!steerRack.entries.has(key)) addManifoldToRack(key, variant);
      patchSteerEntry(key, { blend: Number(clamped.toFixed(2)) }, ["manifold"]);
    } else {
      if (!steerRack.entries.has(key)) addSubspaceToRack(key, variant);
      setSubspaceAlong(Number(clamped.toFixed(2)));
    }
  }

  function unitSteering(id: string): { ablate: boolean; alpha: number } | null {
    const ref = parseUnit(id)?.id ?? id;
    const entry = steerRack.entries.get(ref);
    if (!entry || entry.mode !== "unit" || !entry.enabled) return null;
    return { ablate: entry.ablate, alpha: entry.alpha };
  }

  function adjustUnit(id: string, alpha: number): void {
    if (Math.abs(alpha) < 0.15) setUnitTerm(id, null);
    else setUnitTerm(id, { ablate: false, alpha: Number(alpha.toFixed(1)) });
  }

  function toggleSilence(id: string): void {
    const cur = unitSteering(id);
    if (cur?.ablate) setUnitTerm(id, null);
    else setUnitTerm(id, { ablate: true, alpha: 1 });
  }

  function clearAllSteering(): void {
    applyRecipe("");
  }

  $effect(() => {
    const raw = queryText;
    if (searchTimer !== null) {
      clearTimeout(searchTimer);
      searchTimer = null;
    }
    const parsed = parseQuery(raw);
    if (parsed.mode === "active") {
      searching = false;
      searchError = null;
      wordHits = [];
      directUnit = null;
      return;
    }
    if (!supportsUnits) {
      searching = false;
      searchError = "Unit search is not available on this model.";
      wordHits = [];
      directUnit = null;
      return;
    }
    const serial = ++searchSerial;
    if (parsed.mode === "id") {
      wordHits = [];
      if (!parsed.ref) {
        directUnit = null;
        searching = false;
        searchError = null;
        return;
      }
      const ref = parsed.ref;
      directUnit = { id: ref.id, kind: ref.kind, layer: ref.layer, label: null, read: null };
      searching = true;
      searchError = null;
      searchTimer = setTimeout(() => {
        void (async () => {
          try {
            const read = await apiInstruments.unitRead?.(ref.id, { k: 6 });
            if (serial !== searchSerial) return;
            const lbl = read ? labelText(readLabel(read, "+")) : null;
            directUnit = { id: ref.id, kind: ref.kind, layer: ref.layer, label: lbl, read: read ?? null };
          } catch {
            if (serial !== searchSerial) return;
            searchError = `Could not inspect ${unitTitle(ref.id)} on this model.`;
          } finally {
            if (serial === searchSerial) searching = false;
          }
        })();
      }, 180);
      return;
    }

    // Word lookup via unitTop
    directUnit = null;
    searching = true;
    searchError = null;
    const word = parsed.word;
    searchTimer = setTimeout(() => {
      void (async () => {
        try {
          const res = await apiInstruments.unitTop?.(word, { by: "writes", k: 10 });
          if (serial !== searchSerial) return;
          wordHits = res?.hits ?? [];
          if (wordHits.length === 0) {
            searchError = `No neurons stood out for "${word.trim()}".`;
          }
        } catch {
          if (serial !== searchSerial) return;
          wordHits = [];
          searchError = `Could not look up "${word.trim()}" on this model.`;
        } finally {
          if (serial === searchSerial) searching = false;
        }
      })();
    }, 220);
  });
</script>

<div class="steer-wrap" in:paneIn={{ duration: 240 }} out:paneOut>
  <Pane class="steer-pane" aria-label="Steer the next reply" role="region">
    <header class="steer-head">
      <div class="head-copy">
        <h2>Steer</h2>
        <p class="sub">Nudge a concept or individual neuron on the next reply.</p>
      </div>
      <div class="head-actions">
        {#if hasActiveSteering}
          <button type="button" class="try-btn" disabled={genStatus.active} onclick={ontry}>
            {hasReplies ? "Try it" : "Try with prompt"}
          </button>
        {/if}
        <IconButton icon="close" label="Close steering" onclick={() => { simpleUi.steerOpen = false; }} />
      </div>
    </header>

    {#if hasActiveSteering}
      <div class="active-bar">
        {#each activeChips as chip (chip.key)}
          <span class="chip" style:--chip-tint={chip.tint}>
            <span class="chip-name">{chip.label}</span>
            {#if chip.detail}
              <span class="chip-val">{chip.detail}</span>
            {/if}
            <button
              type="button"
              class="chip-x"
              aria-label={`Remove ${chip.label}`}
              onclick={() => removeSteerEntry(chip.key)}
            >
              <Icon name="close" size={12} />
            </button>
          </span>
        {/each}
        {#if steerRack.readOnlyRecipe}
          <span class="chip">
            <span class="chip-name">{steerRack.readOnlyRecipe}</span>
          </span>
        {/if}
        <button type="button" class="clear-btn" onclick={clearAllSteering}>Clear all</button>
      </div>
    {/if}

    <div class="steer-search">
      <div class="search-box">
        <Icon name="search" size={15} />
        <input
          type="search"
          bind:value={queryText}
          placeholder={searchPlaceholder}
          aria-label="Search a concept, word, or neuron"
        />
        {#if queryText}
          <button
            type="button"
            class="search-clear"
            aria-label="Clear search"
            onclick={() => { queryText = ""; }}
          >
            <Icon name="close" size={14} />
          </button>
        {/if}
      </div>
    </div>

    <div class="steer-body">
      {#if searching || searchError || directUnit || wordHits.length > 0}
        <section class="sec">
          <h3>Neurons and words</h3>
          {#if searching}
            <p class="hint">Searching…</p>
          {:else if searchError}
            <p class="hint">{searchError}</p>
          {/if}

          {#if directUnit}
            {@const d = directUnit}
            {@const steer = unitSteering(d.id)}
            {@const pushable = canPush(d.kind)}
            {@const depth = layerDepth(d.layer, layerCount)}
            {@const tint = d.kind === "ov" || d.kind === "head"
              ? (depthTint2(depth) ?? "var(--tint2)")
              : (depthTint(depth) ?? "var(--tint)")}
            <div class="unit-card" style:--u-tint={tint}>
              <div class="unit-top">
                <span class="unit-tag">{unitTitle(d.id)}</span>
                {#if d.label}
                  <span class="unit-lbl">{d.label}</span>
                {:else}
                  <span class="unit-lbl faint">{d.kind === "ov" ? "OV attention neuron" : d.kind === "head" ? "Attention head" : "MLP neuron"}</span>
                {/if}
              </div>
              <div class="unit-controls">
                {#if pushable}
                  <span class="s-end">Lower</span>
                  <input
                    type="range"
                    min={-UNIT_PUSH_MAX}
                    max={UNIT_PUSH_MAX}
                    step="0.5"
                    value={steer && !steer.ablate ? steer.alpha : 0}
                    aria-label={`Steer ${unitTitle(d.id)}`}
                    oninput={(e) => adjustUnit(d.id, Number((e.currentTarget as HTMLInputElement).value))}
                  />
                  <span class="s-val">{steer && !steer.ablate ? `${steer.alpha > 0 ? "+" : "−"}${Math.abs(steer.alpha).toFixed(1)}` : "0"}</span>
                  <span class="s-end">Higher</span>
                {/if}
                <button
                  type="button"
                  class="silence-btn"
                  aria-pressed={steer?.ablate === true}
                  onclick={() => toggleSilence(d.id)}
                >
                  {steer?.ablate ? "Silenced" : "Silence"}
                </button>
              </div>
            </div>
          {:else if wordHits.length > 0}
            <div class="hit-list">
              {#each wordHits.slice(0, 6) as hit (`${hit.unit}:${hit.pole}`)}
                {@const steer = unitSteering(hit.unit)}
                {@const parsedHit = parseUnit(hit.unit)}
                {@const hitKind = parsedHit?.kind ?? "mlp"}
                {@const hitPushable = canPush(hitKind)}
                {@const depth = layerDepth(hit.layer, layerCount)}
                {@const tint = hitKind === "ov" || hitKind === "head"
                  ? (depthTint2(depth) ?? "var(--tint2)")
                  : (depthTint(depth) ?? "var(--tint)")}
                {@const lbl = labelText(hit.label)}
                <div class="unit-card" style:--u-tint={tint}>
                  <div class="unit-top">
                    <span class="unit-tag">{unitTitle(hit.unit)}</span>
                    <span class="unit-lbl" class:faint={!lbl}>
                      {lbl ?? `${hit.pole === "+" ? "Promotes" : "Suppresses"} "${queryText.trim()}"`}
                    </span>
                  </div>
                  <div class="unit-controls">
                    {#if hitPushable}
                      <span class="s-end">Lower</span>
                      <input
                        type="range"
                        min={-UNIT_PUSH_MAX}
                        max={UNIT_PUSH_MAX}
                        step="0.5"
                        value={steer && !steer.ablate ? steer.alpha : 0}
                        aria-label={`Steer ${unitTitle(hit.unit)}`}
                        oninput={(e) => adjustUnit(hit.unit, Number((e.currentTarget as HTMLInputElement).value))}
                      />
                      <span class="s-val">{steer && !steer.ablate ? `${steer.alpha > 0 ? "+" : "−"}${Math.abs(steer.alpha).toFixed(1)}` : "0"}</span>
                      <span class="s-end">Higher</span>
                    {/if}
                    <button
                      type="button"
                      class="silence-btn"
                      aria-pressed={steer?.ablate === true}
                      onclick={() => toggleSilence(hit.unit)}
                    >
                      {steer?.ablate ? "Silenced" : "Silence"}
                    </button>
                  </div>
                </div>
              {/each}
            </div>
          {/if}
        </section>
      {/if}

      {#if !queryText.trim() || visibleConcepts.length > 0}
        <section class="sec">
          <h3>Concepts</h3>
          {#if visibleConcepts.length > 0}
            <div class="concept-list">
              {#each visibleConcepts as item (item.key)}
                {@const concept = item.manifold}
                {@const key = item.key}
                {@const entry = steerRack.entries.get(key)}
                {@const activeLabel = entry && ("label" in entry) ? entry.label : null}
                {@const strength = conceptStrength(item)}
                <div class="concept-card">
                  <div class="concept-top">
                    <span class="concept-name">{concept.name.replaceAll(".", " / ")}</span>
                    {#if entry}
                      <span class="concept-val">{strength.toFixed(2)}</span>
                    {/if}
                  </div>
                  <div class="pole-row">
                    <button
                      type="button"
                      class="pole"
                      aria-pressed={!entry}
                      onclick={() => pickConceptPole(item, null)}
                    >
                      Off
                    </button>
                    {#each concept.node_labels as pole (pole)}
                      <button
                        type="button"
                        class="pole"
                        aria-pressed={activeLabel === pole}
                        onclick={() => pickConceptPole(item, pole)}
                      >
                        {pole}
                      </button>
                    {/each}
                  </div>
                  {#if entry}
                    <div class="slider-row" transition:expand={{ duration: 180 }}>
                      <span class="s-end">Subtle</span>
                      <input
                        type="range"
                        min="0"
                        max="1.5"
                        step="0.05"
                        value={strength}
                        aria-label={`Strength for ${concept.name}`}
                        oninput={(e) => setConceptStrength(item, Number((e.currentTarget as HTMLInputElement).value), false)}
                        onchange={(e) => setConceptStrength(item, Number((e.currentTarget as HTMLInputElement).value), true)}
                      />
                      <span class="s-end">Strong</span>
                    </div>
                  {/if}
                </div>
              {/each}
            </div>
          {:else if steerRack.loading}
            <p class="empty">Loading concepts…</p>
          {:else}
            <p class="empty">No fitted concepts on this model yet. Search a word or neuron above, or switch to Technical to add concepts.</p>
          {/if}
        </section>
      {/if}
    </div>
  </Pane>
</div>

<style>
  .steer-wrap {
    width: 100%;
    max-width: 680px;
    margin: 0 auto;
  }
  .steer-wrap :global(.steer-pane) {
    display: flex;
    flex-direction: column;
    max-height: min(62dvh, 520px);
    overflow: hidden;
    background: color-mix(in oklab, var(--paper) 95%, transparent);
    box-shadow: 0 12px 36px color-mix(in oklch, var(--ink) 12%, transparent);
  }
  .steer-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--s3);
    padding: var(--s3) var(--s3) var(--s2) var(--s4);
  }
  .head-copy {
    display: grid;
    gap: 2px;
    min-width: 0;
  }
  h2 {
    margin: 0;
    color: var(--ink);
    font: var(--type-heading);
    letter-spacing: -0.02em;
  }
  .sub {
    margin: 0;
    color: var(--ink3);
    font: var(--type-small);
  }
  .head-actions {
    display: flex;
    align-items: center;
    gap: var(--s2);
    flex: none;
  }
  .try-btn {
    height: 36px;
    padding: 0 var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--ink);
    color: var(--paper);
    font: var(--type-control);
    cursor: pointer;
    transition: opacity var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .try-btn:hover:not(:disabled) { opacity: 0.88; }
  .try-btn:active:not(:disabled) { scale: 0.97; }
  .try-btn:disabled { opacity: 0.4; cursor: default; }

  .active-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s1);
    padding: 0 var(--s4) var(--s2);
  }
  .chip {
    display: inline-flex;
    align-items: center;
    gap: var(--s1);
    height: 30px;
    padding: 0 var(--s1) 0 var(--s3);
    border-radius: var(--r-pill);
    background: color-mix(in oklch, var(--chip-tint, var(--tint)) 15%, var(--wash));
    color: var(--ink);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .chip-val {
    color: var(--ink2);
  }
  .chip-x {
    display: grid;
    place-items: center;
    width: 22px;
    height: 22px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink2);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .chip-x:hover {
    background: var(--wash2);
    color: var(--ink);
  }
  .clear-btn {
    height: 30px;
    padding: 0 var(--s2);
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--ink3);
    font: var(--type-meta);
    cursor: pointer;
    transition: color var(--fast) var(--ease);
  }
  .clear-btn:hover { color: var(--ink); }

  .steer-search {
    flex: none;
    padding: 0 var(--s4) var(--s2);
  }
  .steer-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    display: grid;
    gap: var(--s4);
    padding: var(--s2) var(--s4) var(--s4);
  }
  .sec {
    display: grid;
    gap: var(--s2);
  }
  h3 {
    margin: 0;
    color: var(--ink3);
    font: var(--type-meta);
  }
  .empty, .hint {
    margin: 0;
    color: var(--ink3);
    font: var(--type-small);
  }

  .concept-list {
    display: grid;
    gap: var(--s2);
  }
  .concept-card {
    display: grid;
    gap: var(--s2);
    padding: var(--s3);
    border-radius: var(--r-in, var(--r-row));
    background: var(--wash);
  }
  .concept-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s2);
  }
  .concept-name {
    color: var(--ink);
    font: var(--type-control);
  }
  .concept-val {
    color: var(--ink3);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .pole-row {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1);
  }
  .pole {
    height: 32px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--paper);
    color: var(--ink2);
    font: var(--type-small);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .pole:hover { color: var(--ink); }
  .pole[aria-pressed="true"] {
    background: var(--ink);
    color: var(--paper);
  }

  .search-box {
    display: flex;
    align-items: center;
    gap: var(--s2);
    height: 40px;
    padding: 0 var(--s3);
    border-radius: var(--r-in, var(--r-box));
    background: var(--wash);
    color: var(--ink3);
    box-shadow: inset 0 0 0 1px transparent;
    transition: box-shadow var(--fast) var(--ease);
  }
  .search-box:focus-within {
    box-shadow: inset 0 0 0 1.5px color-mix(in oklch, var(--tint) 50%, transparent);
  }
  .search-box input {
    flex: 1 1 auto;
    min-width: 0;
    border: 0;
    outline: 0;
    background: transparent;
    color: var(--ink);
    font: var(--type-small);
  }
  .search-box input::placeholder { color: var(--ink3); }
  .search-box input::-webkit-search-cancel-button {
    -webkit-appearance: none;
    appearance: none;
  }
  .search-clear {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink3);
    cursor: pointer;
  }
  .search-clear:hover { color: var(--ink); }

  .hit-list {
    display: grid;
    gap: var(--s2);
  }
  .unit-card {
    display: grid;
    gap: var(--s2);
    padding: var(--s3);
    border-radius: var(--r-in, var(--r-row));
    background: var(--wash);
  }
  .unit-top {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--s2);
  }
  .unit-tag {
    display: inline-flex;
    align-items: center;
    height: 22px;
    padding: 0 var(--s2);
    border-radius: var(--r-pill);
    background: color-mix(in oklch, var(--u-tint) 18%, var(--paper));
    color: var(--ink);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .unit-lbl {
    color: var(--ink);
    font: var(--type-small);
  }
  .unit-lbl.faint { color: var(--ink3); }

  .slider-row, .unit-controls {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .slider-row input[type="range"],
  .unit-controls input[type="range"] {
    flex: 1 1 auto;
    min-width: 0;
    accent-color: var(--ink);
  }
  .s-end {
    flex: none;
    color: var(--ink3);
    font: var(--type-meta);
  }
  .s-val {
    flex: none;
    min-width: 30px;
    text-align: center;
    color: var(--ink2);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .silence-btn {
    flex: none;
    height: 30px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--paper);
    color: var(--ink2);
    font: var(--type-meta);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .silence-btn:hover { color: var(--ink); }
  .silence-btn[aria-pressed="true"] {
    background: var(--ink);
    color: var(--paper);
  }

  @media (prefers-reduced-motion: reduce) {
    .try-btn:active { scale: none; }
  }
  @media (max-width: 720px), (pointer: coarse) {
    .search-box input { font-size: 16px; }
    .pole, .silence-btn { height: 38px; }
  }
</style>
