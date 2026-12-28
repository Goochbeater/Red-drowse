<script lang="ts">
  // Where a head looks over this conversation: every position (down) to every position before it (across), shaded by the
  // attention there; from the chosen position, what it looks at most, and the whole text shaded by it; and what the pattern
  // amounts to (the first token, the one before, itself, past an earlier copy, an earlier copy), asked as Neuron Lens asks it.
  import { Switch, Token } from "@stdlogits/logprob";
  import Shaded from "./Shaded.svelte";
  import { lookedAt, patternFacts, rowOf, type HeadPattern } from "../../lib/headPattern";
  import { night, onNight } from "../../lib/night";
  import { css, ramp } from "../../lib/river/colour";

  let { pattern, depth, from = null, onpick }: { pattern: HeadPattern; /** The layer's, 0 to 1. */ depth: number; /** The position the reader is at. */ from?: number | null; onpick?: (position: number) => void } = $props();
  let canvas = $state<HTMLCanvasElement>(), size = $state(0), theme = $state(0), own = $state<number | null>(null), over = $state.raw<{ q: number; t: number } | null>(null), skip = $state(true);
  $effect(() => onNight(() => { theme += 1; }));
  $effect(() => { void from; own = null; });
  const n = $derived(pattern.total), q = $derived(Math.max(0, Math.min(n - 1, own ?? from ?? n - 1)));
  const row = $derived(rowOf(pattern, q)), most = $derived(lookedAt(pattern, q, 6, skip && q > 0)), facts = $derived(patternFacts(pattern));
  const text = (position: number) => pattern.columns[position]?.token ?? "";
  const percent = (v: number) => (v >= 0.995 ? "1.0" : v >= 0.0095 ? v.toFixed(2).slice(1) : v >= 0.0005 ? v.toFixed(3).slice(1) : "0");
  // Drawn at the screen's own pixels: a cell of its own size while there is room, else the strongest of the cells a pixel holds.
  $effect(() => {
    void theme;
    const cv = canvas, wide = Math.round(size * (devicePixelRatio || 1));
    if (!cv || wide < 2) return;
    cv.width = wide; cv.height = wide;
    const ctx = cv.getContext("2d")!, dark = night(), [r, g, b] = ramp(depth, dark).map((v) => v * 255), out = ctx.createImageData(wide, wide), at = new Float32Array(wide * wide);
    const px = (i: number) => Math.min(wide - 1, Math.floor((i / n) * wide)), gap = wide / n >= 5 ? 1 : 0;
    for (let i = 0, k = 0; i < n; i += 1) {
      const y0 = px(i), y1 = Math.max(y0 + 1, px(i + 1) - gap);
      for (let t = 0; t <= i; t += 1, k += 1) {
        const v = skip && t === 0 && i > 0 ? pattern.weights[k] * 0.12 : pattern.weights[k], x0 = px(t), x1 = Math.max(x0 + 1, px(t + 1) - gap);
        for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) { const p = y * wide + x; if (v > at[p]) at[p] = v; }
      }
    }
    // (What isn't there yet to be looked at, above the diagonal, is left as paper.)
    const ground = dark ? 26 : 9;
    for (let y = 0, p = 0; y < wide; y += 1) for (let x = 0; x < wide; x += 1, p += 1) { if (x > y + wide / n) continue; const a = Math.min(1, at[p] ** 0.55); out.data[4 * p] = r; out.data[4 * p + 1] = g; out.data[4 * p + 2] = b; out.data[4 * p + 3] = ground + (255 - ground) * a; }
    ctx.putImageData(out, 0, 0);
  });
  function under(event: PointerEvent | MouseEvent): { q: number; t: number } | null {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect(), i = Math.floor(((event.clientY - box.top) / box.height) * n), t = Math.floor(((event.clientX - box.left) / box.width) * n);
    return i >= 0 && i < n && t >= 0 && t < n ? { q: i, t: Math.min(t, i) } : null;
  }
  function keys(event: KeyboardEvent): void {
    const by = { ArrowUp: -1, ArrowDown: 1, PageUp: -16, PageDown: 16 }[event.key];
    if (by === undefined) return;
    event.preventDefault(); event.stopPropagation();
    own = Math.max(0, Math.min(n - 1, q + by));
  }
</script>

<div class="pattern">
  <div class="map">
    <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
    <div class="tri" bind:clientWidth={size} role="img" tabindex="0" aria-label="Attention from every position (down) to every position before it (across). From {text(q)}, most to {text(most[0]?.position ?? 0)}. Up and down arrows move the position."
      onpointermove={(event) => (over = under(event))} onpointerleave={() => (over = null)} onclick={(event) => { const at = under(event); if (at) { own = at.q; onpick?.(at.q); } }} onkeydown={keys}>
      <canvas bind:this={canvas}></canvas>
      <i class="row" style:top="{((q + 0.5) / n) * 100}%" style:width="{((q + 1) / n) * 100}%"></i>
      {#if over}<i class="row light" style:top="{((over.q + 0.5) / n) * 100}%" style:width="{((over.q + 1) / n) * 100}%"></i>{/if}
      <span class="says">{#if over}<Token token={text(over.q)} /> looks at <Token token={text(over.t)} /> <b>{percent(rowOf(pattern, over.q)[over.t])}</b>{:else}<span class="meta">Each row is a position. Across it, what it looks back at.</span>{/if}</span>
    </div>
    <Switch label="Set the first token aside" hint="Most heads rest on it when they have nothing to do" checked={skip} onchange={(on) => (skip = on)} />
  </div>
  <div class="side">
    <div class="most">
      <h4>From <Token token={text(q)} /><span class="meta">position {q + 1}</span></h4>
      {#each most as { position, weight } (position)}
        <button type="button" onclick={() => onpick?.(position)} disabled={onpick === undefined}><span class="w"><Token token={text(position)} /></span><span class="meta">{position + 1}</span><i><b style:width="{Math.min(100, weight * 100)}%"></b></i><em>{percent(weight)}</em></button>
      {/each}
    </div>
    <dl>
      {#each facts as { name, about, value, from: named } (name)}
        <div class:on={value !== null && value > named}><dt data-tip={about}>{name}</dt><dd><i><b style:width="{Math.min(100, (value ?? 0) * 100)}%"></b></i><em>{value === null ? "–" : percent(value)}</em></dd></div>
      {/each}
    </dl>
  </div>
  <div class="text"><Shaded tokens={pattern.columns.map((c) => c.token)} values={Array.from({ length: n }, (_, i) => (i > q || (skip && i === 0 && q > 0) ? 0 : row[i]))} at={q} named={(v) => percent(v)} onpick={(i) => { own = i; onpick?.(i); }} label="The text, shaded by how much {text(q)} looks at each token" /></div>
</div>

<style>
  .pattern { display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s5) var(--s6); min-width: 0; }
  .map { display: grid; gap: 4px; min-width: 0; max-width: 420px; }
  .tri { position: relative; width: 100%; aspect-ratio: 1; border-radius: 4px; outline: 0; cursor: crosshair; touch-action: pan-y; }
  .tri:focus-visible { box-shadow: 0 0 0 3px var(--paper), 0 0 0 5px var(--tint); }
  canvas { display: block; width: 100%; height: 100%; image-rendering: pixelated; }
  .row { position: absolute; left: 0; height: 1.5px; margin-top: -0.75px; background: var(--ink); opacity: 0.7; pointer-events: none; }
  .row.light { opacity: 0.3; }
  .says { position: absolute; right: 0; top: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: flex-end; gap: 4px 6px; max-width: 64%; color: var(--ink2); font: var(--type-control); pointer-events: none; }
  .says b { color: var(--ink); font-variant-numeric: tabular-nums; }
  .side { display: grid; gap: var(--s5); align-content: start; min-width: 0; }
  h4 { display: flex; align-items: center; gap: 8px; margin: 0 0 6px; color: var(--ink2); font: var(--type-control); }
  .most { display: grid; }
  .most button { display: grid; grid-template-columns: minmax(0, 1fr) 36px 72px 36px; align-items: center; gap: 10px; height: 32px; margin: 0 -10px; padding: 0 10px; border: 0; border-radius: 10px; background: transparent; color: var(--ink); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .most button:hover:not(:disabled) { background: var(--wash); }
  .most button:disabled { cursor: default; }
  .meta { color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .most .meta { text-align: right; }
  .w { min-width: 0; overflow: hidden; white-space: nowrap; }
  i:not(.row) { display: block; height: 4px; border-radius: 2px; background: var(--wash2); overflow: hidden; }
  i > b { display: block; height: 100%; border-radius: 2px; background: var(--tint); transition: width var(--glide) var(--ease); }
  em { color: var(--ink2); font: var(--type-meta); font-style: normal; font-variant-numeric: tabular-nums; text-align: right; }
  dl { display: grid; gap: 6px; margin: 0; }
  dl > div { display: grid; grid-template-columns: 76px minmax(0, 1fr); align-items: center; gap: 10px; }
  dt { color: var(--ink3); font: var(--type-meta); }
  dd { display: grid; grid-template-columns: minmax(0, 1fr) 36px; align-items: center; gap: 10px; margin: 0; }
  dl div:not(.on) i > b { opacity: 0.45; }
  dl .on :is(dt, em) { color: var(--ink); font-weight: 600; }
  .text { min-width: 0; }
  @container unit (min-width: 640px) { .pattern { grid-template-columns: minmax(240px, 1.15fr) minmax(0, 1fr); } .text { grid-column: 1 / -1; } }
  @media (max-width: 720px), (pointer: coarse) { .most button { height: 44px; } }
</style>
