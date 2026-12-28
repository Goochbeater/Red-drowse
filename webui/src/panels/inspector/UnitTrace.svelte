<script lang="ts">
  // A unit's activation on each token of a reply (the Unit canvas's "On this conversation"): one bar
  // per token, up in the unit's depth colour for a firing, down in faint ink below zero. The peak,
  // or the bar under the pointer, is named with its token and value. A firing under a quarter of
  // the pole's typical high firing stays faint. ``sign`` −1 reads a neuron's − pole: its firing
  // (below zero) draws up. Where there are more tokens than there is room for, neighbours share a bar and the largest of
  // them stands for it (pointing at it names that one).
  import { tokenParts } from "@stdlogits/logprob";
  import { FIRES_AT, peakIndex } from "../../lib/units";

  let { values, tokens, label, sign = 1, at = -1, onpick }: { values: readonly (number | null)[]; tokens: readonly string[]; label: string; sign?: 1 | -1; /** The token the cursor is on. */ at?: number; onpick?: (index: number) => void } = $props();

  let hot = $state(-1);
  const peak = $derived(peakIndex(values));
  const top = $derived(Math.max(1e-9, ...values.map(v => (typeof v === "number" && Number.isFinite(v) ? Math.abs(v) : 0))));
  const named = $derived(hot >= 0 ? hot : at >= 0 ? at : peak);
  let width = $state(0);
  const bars = $derived.by(() => {
    const n = values.length, each = width > 0 ? Math.max(1, Math.ceil((n * 3.2) / width)) : 1;
    return Array.from({ length: Math.ceil(n / each) }, (_, b) => {
      let best = b * each;
      for (let i = best + 1; i < Math.min(n, (b + 1) * each); i += 1) if (Math.abs(values[i] ?? 0) > Math.abs(values[best] ?? 0)) best = i;
      return { i: best, from: b * each, to: Math.min(n, (b + 1) * each) };
    });
  });
  const UP = 60;
  const DOWN = 14;

  function text(v: number): string {
    const a = Math.abs(v);
    const t = a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(2);
    return v < 0 ? `−${t}` : t;
  }
</script>

<div class="trace">
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div class="plot" bind:clientWidth={width} class:press={onpick !== undefined} style:--n={bars.length} role="img" aria-label={label} onpointerleave={() => (hot = -1)} onclick={() => { if (hot >= 0) onpick?.(hot); }}>
    {#each bars as { i, from, to } (from)}
      {@const v = values[i]}
      {@const raw = typeof v === "number" && Number.isFinite(v) ? v : 0}
      {@const value = raw * sign}
      {@const share = Math.abs(value) / top}
      <span class="c" class:here={at >= from && at < to} role="presentation" onpointerenter={() => (hot = i)}>
        {#if value >= 0}
          <i class="up" class:lit={value >= FIRES_AT || hot === i} style:height="{Math.max(2, share * UP)}px"></i>
        {:else}
          <i class="down" class:lit={hot === i} style:height="{Math.max(2, share * DOWN)}px"></i>
        {/if}
        {#if named >= from && named < to && tokens[named] !== undefined}
          {@const parts = tokenParts(tokens[named])}
          <span class="lab" class:start={i < values.length * 0.15} class:end={i > values.length * 0.85}
            style:bottom="{20 + (value >= 0 ? Math.max(2, share * UP) : 2) + 4}px">
            {#if parts.lead}<span class="dw-ws">·</span>{/if}{parts.empty ? "∅" : parts.text} <b>{text(values[named] ?? 0)}</b>
          </span>
        {/if}
      </span>
    {/each}
  </div>
  <div class="dw-ends meta"><span>token 1</span><span>token {values.length}</span></div>
</div>

<style>
  .trace { display: grid; gap: var(--s1); min-width: 0; }
  .plot { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); height: 112px; }
  .press { cursor: pointer; }
  .c { position: relative; min-width: 0; }
  .c.here::before { content: ""; position: absolute; left: 50%; top: 0; bottom: 0; width: 1.5px; margin-left: -0.75px; background: var(--ink); opacity: 0.22; }
  .c > i { position: absolute; left: 19%; width: 62%; border-radius: 2px; opacity: 0.4; transition: opacity var(--fast) var(--ease), height var(--glide) var(--ease); }
  .c > i.lit { opacity: 1; }
  .up { bottom: 20px; background: var(--tint); }
  .down { top: 94px; background: var(--ink3); }
  .down.lit { opacity: 0.6; }
  .lab { position: absolute; z-index: 1; left: 50%; translate: -50% 0; padding: 0 5px; border-radius: 6px; background: color-mix(in oklab, var(--ground, var(--paper)) 88%, transparent); color: var(--ink2); font: var(--type-meta); white-space: nowrap; pointer-events: none; animation: rise var(--in) var(--ease) backwards; }
  .lab.start { left: 0; translate: 0 0; }
  .lab.end { left: auto; right: 0; translate: 0 0; }
  .lab b { color: var(--ink); font-weight: 600; }
  .dw-ends { display: flex; justify-content: space-between; }
</style>
