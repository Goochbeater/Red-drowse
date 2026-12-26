<script lang="ts">
  // Attention diagram modeled on already-clean.mp4 and linear-clean.mp4 in Logprob:
  // earlier context tokens sit in a clean row with top attention bars, cubic Bezier sweeps curve
  // down to the active word sized by weight, and gated models show horizontal second-ramp channel
  // lanes with vertical gate capsules.
  import { Icon } from "@stdlogits/logprob";
  import type { AnatomyPattern } from "../../lib/types";
  import { depthTint, depthTint2, layerDepth } from "../../lib/charts/depth";
  import { formatContribution, unitShort } from "../../drawers/token/anatomy";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { setUnitTerm, steerRack } from "../../lib/stores/steering.svelte";

  export interface GatedChannelRow {
    unit: string;
    layer: number;
    index: number;
    contribution: number;
    activation: number | null;
    label?: string | null;
  }

  let {
    patterns,
    context,
    activeWord,
    layerCount,
    gatedChannels = [],
    hasDeltaNet = false,
    loading = false,
    onpickunit,
  }: {
    patterns: readonly AnatomyPattern[] | null;
    context: readonly string[] | null;
    activeWord: string;
    layerCount: number;
    gatedChannels?: readonly GatedChannelRow[];
    hasDeltaNet?: boolean;
    loading?: boolean;
    onpickunit?: (unit: string) => void;
  } = $props();

  let selectedHeadIdx = $state(0);
  let hoveredPos = $state<number | null>(null);

  $effect(() => {
    if (patterns && selectedHeadIdx >= patterns.length) selectedHeadIdx = 0;
  });

  const activePattern = $derived(patterns && patterns.length > 0 ? patterns[selectedHeadIdx] ?? patterns[0] : null);

  interface DisplaySlot {
    pos: number;
    text: string;
    weight: number;
    share: number;
    elided: boolean;
    here: boolean;
  }

  /** Select the most informative context tokens (keeping top attended spans + active end, max 14 slots)
   *  so the sweep diagram stays spacious and legible even in long conversations. */
  const slots = $derived.by((): { items: DisplaySlot[]; sink: number } => {
    if (!activePattern || !context) return { items: [], sink: 0 };
    const weights = activePattern.weights;
    const n = Math.min(weights.length, context.length);
    if (n === 0) return { items: [], sink: 0 };
    const query = n - 1;
    const sink = n > 1 ? weights[0] : 0;
    const first = n > 1 ? 1 : 0;
    let peak = 0;
    for (let j = first; j < n; j += 1) peak = Math.max(peak, weights[j]);

    const keep = new Set<number>([query]);
    if (n - first <= 12) {
      for (let j = first; j < n; j += 1) keep.add(j);
    } else {
      // Keep the 6 strongest non-sink positions plus immediate context around the query.
      if (query - 1 >= first) keep.add(query - 1);
      if (query - 2 >= first) keep.add(query - 2);
      const ranked = Array.from({ length: n - first }, (_, idx) => idx + first)
        .filter((j) => peak > 0 && weights[j] >= 0.08 * peak)
        .sort((a, b) => weights[b] - weights[a])
        .slice(0, 6);
      for (const j of ranked) {
        keep.add(j);
        if (j - 1 >= first && keep.size < 12) keep.add(j - 1);
      }
    }
    const ordered = [...keep].sort((a, b) => a - b);
    const items: DisplaySlot[] = [];
    let prev = first - 1;
    for (const j of ordered) {
      if (j > prev + 1 && prev >= first - 1 && items.length > 0) {
        items.push({ pos: -1 - j, text: "…", weight: 0, share: 0, elided: true, here: false });
      }
      const w = weights[j] ?? 0;
      items.push({
        pos: j,
        text: formatTokenDisplay(context[j] ?? ""),
        weight: w,
        share: peak > 0 ? w / peak : 0,
        elided: false,
        here: j === query,
      });
      prev = j;
    }
    return { items, sink };
  });

  const headTint = $derived(
    activePattern ? (depthTint(layerDepth(activePattern.layer, Math.max(1, layerCount - 1))) ?? "var(--tint)") : "var(--tint)",
  );

  const silenced = $derived.by(() => {
    if (!activePattern) return false;
    const entry = steerRack.entries.get(activePattern.unit);
    return entry?.mode === "unit" && entry.ablate && entry.enabled;
  });

  function toggleSilenceHead(): void {
    if (!activePattern) return;
    if (silenced) setUnitTerm(activePattern.unit, null);
    else setUnitTerm(activePattern.unit, { ablate: true, alpha: 1 });
  }

  // Geometry for SVG cubic Bezier sweeps (normalized 0..360 x 0..108 viewBox).
  const SVG_W = 360;
  const SVG_H = 108;
  const targetX = $derived.by(() => {
    const count = Math.max(1, slots.items.length);
    return ((count - 0.5) / count) * SVG_W;
  });

  function slotX(idx: number, count: number): number {
    return ((idx + 0.5) / Math.max(1, count)) * SVG_W;
  }

  function sweepPath(x1: number, x2: number): string {
    const y1 = 22;
    const y2 = SVG_H - 12;
    const c1y = y1 + (y2 - y1) * 0.58;
    const c2y = y1 + (y2 - y1) * 0.44;
    return `M ${x1.toFixed(1)} ${y1} C ${x1.toFixed(1)} ${c1y.toFixed(1)}, ${x2.toFixed(1)} ${c2y.toFixed(1)}, ${x2.toFixed(1)} ${y2}`;
  }

  const hoveredSlot = $derived(
    hoveredPos === null ? null : slots.items.find((s) => s.pos === hoveredPos) ?? null,
  );

  const gatedPeak = $derived(
    Math.max(1e-6, ...gatedChannels.map((c) => Math.abs(c.contribution))),
  );
</script>

<div class="attn-view" style:--attn-tint={headTint}>
  {#if activePattern && slots.items.length > 0}
    <div class="head-bar">
      <div class="head-pills" role="tablist" aria-label="Attention heads">
        {#each patterns ?? [] as pat, i (pat.unit)}
          {@const pillTint = depthTint(layerDepth(pat.layer, Math.max(1, layerCount - 1))) ?? "var(--tint)"}
          <button
            type="button"
            role="tab"
            class="head-pill"
            aria-selected={i === selectedHeadIdx}
            style:--pill-tint={pillTint}
            onclick={() => { selectedHeadIdx = i; hoveredPos = null; }}
          >
            <i class="dot" aria-hidden="true"></i>
            <span>{unitShort(pat.unit)}</span>
            {#if pat.contribution !== null && Number.isFinite(pat.contribution)}
              <small>{formatContribution(pat.contribution)}</small>
            {/if}
          </button>
        {/each}
      </div>
      <button
        type="button"
        class="silence-btn"
        aria-pressed={silenced}
        onclick={toggleSilenceHead}
      >
        <Icon name="sliders" size={14} />
        <span>{silenced ? "Silenced" : "Silence head"}</span>
      </button>
    </div>

    <div class="diagram" role="group" aria-label="Attention flow from context words" onpointerleave={() => { hoveredPos = null; }}>
      <div class="tok-row" style:grid-template-columns={`repeat(${slots.items.length}, minmax(0, 1fr))`}>
        {#each slots.items as slot (slot.pos)}
          {#if slot.elided}
            <span class="ctx-elide" aria-hidden="true">…</span>
          {:else}
            <button
              type="button"
              class="ctx-tok"
              class:here={slot.here}
              class:hot={slot.share >= 0.35}
              class:hovered={hoveredPos === slot.pos}
              style:--w={slot.share}
              onpointerenter={() => { hoveredPos = slot.pos; }}
              onfocus={() => { hoveredPos = slot.pos; }}
              onblur={() => { if (hoveredPos === slot.pos) hoveredPos = null; }}
              aria-label={`${slot.text}, ${Math.round(slot.weight * 100)}% attention`}
            >
              <span class="top-bar" aria-hidden="true"><i style:width={`${Math.max(slot.weight > 0.01 ? 12 : 0, Math.round(slot.share * 100))}%`}></i></span>
              <span class="tok-txt">{slot.text}</span>
            </button>
          {/if}
        {/each}
      </div>

      <svg class="sweeps" viewBox={`0 0 ${SVG_W} ${SVG_H}`} preserveAspectRatio="none" aria-hidden="true">
        {#each slots.items as slot, idx (slot.pos)}
          {#if !slot.elided && slot.weight > 0.015}
            {@const x1 = slotX(idx, slots.items.length)}
            {@const active = hoveredPos === null || hoveredPos === slot.pos}
            <path
              d={sweepPath(x1, targetX)}
              fill="none"
              stroke="var(--attn-tint)"
              stroke-linecap="round"
              stroke-width={Math.max(1.2, slot.share * 8.5)}
              opacity={active ? Math.max(0.14, slot.share * 0.78) : 0.08}
            />
          {/if}
        {/each}
        <circle cx={targetX} cy={SVG_H - 12} r="4.5" fill="var(--attn-tint)" />
      </svg>

      <div class="target-foot">
        <span class="target-meta">
          {#if hoveredSlot}
            {Math.round(hoveredSlot.weight * 100)}% from "{hoveredSlot.text}"
          {:else if slots.sink >= 0.08}
            {Math.round(slots.sink * 100)}% on start token
          {:else}
            Hover a word to inspect its weight
          {/if}
        </span>
        <span class="target-word">{formatTokenDisplay(activeWord)}</span>
      </div>
    </div>
  {:else if !loading}
    <p class="empty-note">
      {hasDeltaNet
        ? "This layer uses linear attention memory rather than token-to-token attention weights."
        : "Attention patterns are not available for this model."}
    </p>
  {/if}

  {#if gatedChannels.length > 0}
    <div class="gated-section">
      <div class="gated-head">
        <span class="gated-title">Gated attention channels</span>
        <span class="gated-sub">OV output lanes</span>
      </div>
      <div class="lanes">
        {#each gatedChannels.slice(0, 6) as ch (ch.unit)}
          {@const laneTint = depthTint2(layerDepth(ch.layer, Math.max(1, layerCount - 1))) ?? "var(--late2)"}
          {@const mag = Math.min(1, Math.abs(ch.contribution) / gatedPeak)}
          <button
            type="button"
            class="lane"
            style:--lane-tint={laneTint}
            onclick={() => onpickunit?.(ch.unit)}
          >
            <span class="lane-id">{unitShort(ch.unit)}</span>
            <div class="lane-track" aria-hidden="true">
              <span class="lane-fill" style:width={`${Math.max(10, Math.round(mag * 100))}%`}></span>
              <span class="gate-capsule" style:left={`${Math.min(92, Math.max(12, Math.round(mag * 88)))}%`}></span>
            </div>
            <span class="lane-val">{formatContribution(ch.contribution)}</span>
          </button>
        {/each}
      </div>
    </div>
  {/if}

  {#if hasDeltaNet}
    <p class="delta-note">
      DeltaNet layers keep a running state across earlier words rather than softmax attention weights. QK memory slots are read-only here; gated OV channels can be inspected and steered under Neurons.
    </p>
  {/if}
</div>

<style>
  .attn-view {
    display: grid;
    gap: var(--s4);
    min-width: 0;
  }
  .head-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
  }
  .head-pills {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s1);
  }
  .head-pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .head-pill:hover { color: var(--ink); background: var(--wash2); }
  .head-pill[aria-selected="true"] {
    background: color-mix(in oklch, var(--pill-tint, var(--tint)) 18%, var(--wash));
    color: var(--ink);
  }
  .head-pill .dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--pill-tint, var(--tint));
  }
  .head-pill small { color: var(--ink3); font: inherit; }

  .silence-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 30px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-meta);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .silence-btn:hover { background: var(--wash2); color: var(--ink); }
  .silence-btn[aria-pressed="true"] { background: var(--ink); color: var(--paper); }

  .diagram {
    display: grid;
    gap: 2px;
    padding: var(--s3);
    border-radius: var(--r-in);
    background: var(--wash);
  }
  .tok-row {
    display: grid;
    gap: 3px;
    align-items: end;
  }
  .ctx-elide {
    text-align: center;
    color: var(--ink3);
    font: var(--type-meta);
    padding-bottom: 4px;
  }
  .ctx-tok {
    display: grid;
    gap: 4px;
    justify-items: center;
    padding: 4px 2px;
    border: 0;
    border-radius: var(--r-chip);
    background: transparent;
    color: var(--ink2);
    font: var(--type-meta);
    cursor: pointer;
    min-width: 0;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .ctx-tok:hover, .ctx-tok.hovered {
    background: var(--wash2);
    color: var(--ink);
  }
  .ctx-tok.hot { color: var(--ink); }
  .ctx-tok.here { font-weight: 600; color: var(--ink); }
  .top-bar {
    width: 100%;
    height: 4px;
    border-radius: 2px;
    background: color-mix(in oklch, var(--ink) 8%, transparent);
    overflow: hidden;
  }
  .top-bar > i {
    display: block;
    height: 100%;
    border-radius: 2px;
    background: var(--attn-tint);
    transition: width var(--glide) var(--ease);
  }
  .tok-txt {
    display: block;
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .sweeps {
    width: 100%;
    height: 96px;
    display: block;
  }
  .sweeps path {
    transition: opacity var(--fast) var(--ease);
  }
  .target-foot {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s2);
    padding-top: 2px;
  }
  .target-word {
    font: var(--type-control);
    color: var(--ink);
  }
  .target-meta {
    font: var(--type-meta);
    color: var(--ink3);
    font-variant-numeric: tabular-nums;
  }
  .empty-note {
    margin: 0;
    padding: var(--s4);
    border-radius: var(--r-in);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-small);
  }

  .gated-section {
    display: grid;
    gap: var(--s2);
    padding-top: var(--s2);
  }
  .gated-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--s2);
  }
  .gated-title { font: var(--type-control); color: var(--ink); }
  .gated-sub { font: var(--type-meta); color: var(--ink3); }
  .lanes { display: grid; gap: 6px; }
  .lane {
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr) 44px;
    align-items: center;
    gap: var(--s2);
    width: 100%;
    padding: 4px 6px;
    border: 0;
    border-radius: var(--r-col);
    background: transparent;
    text-align: left;
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease);
  }
  .lane:hover { background: var(--wash); }
  .lane-id { color: var(--ink2); overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .lane-track {
    position: relative;
    height: 12px;
    border-radius: var(--r-pill);
    background: var(--wash);
  }
  .lane-fill {
    display: block;
    height: 100%;
    border-radius: var(--r-pill);
    background: color-mix(in oklch, var(--lane-tint, var(--late2)) 34%, transparent);
    transition: width var(--glide) var(--ease);
  }
  .gate-capsule {
    position: absolute;
    top: -2px;
    width: 6px;
    height: 16px;
    translate: -50% 0;
    border-radius: var(--r-pill);
    background: var(--lane-tint, var(--late2));
  }
  .lane-val { text-align: right; color: var(--ink3); }
  .delta-note {
    margin: 2px 0 0;
    color: var(--ink3);
    font: var(--type-meta);
    line-height: 18px;
  }
</style>
