<script lang="ts">
  // The reply at every layer: rows are layers (first at the bottom), columns its tokens, each cell its place on the axis.
  // Layers that told the Assistant and the characters apart poorly are drawn faint: what they say is worth less.
  import type { LayerStats } from "./axis";
  import { night, onNight } from "../../lib/night";

  let { sweep, tokens, stats, best }: { sweep: readonly (readonly number[])[]; tokens: readonly string[]; stats: readonly LayerStats[]; best: number } = $props();
  let canvas: HTMLCanvasElement, width = $state(320), hover = $state<{ layer: number; token: number; x: number; y: number } | null>(null);
  let dark = $state(night());
  $effect(() => onNight(() => { dark = night(); }));
  const ROW = 9;
  const rows = $derived(sweep.length), columns = $derived(sweep[0]?.length ?? 0);
  const height = $derived(rows * ROW);

  type Rgb = [number, number, number];
  const hex = (value: string): Rgb => [1, 3, 5].map((i) => parseInt(value.slice(i, i + 2), 16)) as Rgb;
  const mix = (a: Rgb, b: Rgb, u: number): Rgb => a.map((v, i) => Math.round(v + (b[i] - v) * u)) as Rgb;

  $effect(() => {
    const ctx = canvas?.getContext("2d");
    if (!ctx || !rows || !columns) return;
    const scale = Math.min(2, devicePixelRatio || 1);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    ctx.clearRect(0, 0, width, height);
    const blue = hex(dark ? "#3987e5" : "#2a78d6"), red = hex(dark ? "#e66767" : "#e34948"), gray = hex(dark ? "#383838" : "#efefef");
    const cell = width / columns, gap = cell > 6 ? 1 : 0;
    for (let layer = 0; layer < rows; layer += 1) {
      const trust = Math.max(0.18, Math.min(1, (stats[layer].auc - 0.55) / 0.35));
      ctx.globalAlpha = trust;
      for (let t = 0; t < columns; t += 1) {
        const v = Math.max(-0.5, Math.min(1.5, sweep[layer][t]));
        const colour = v >= 0.5 ? mix(gray, blue, v - 0.5) : mix(gray, red, 0.5 - v);
        ctx.fillStyle = `rgb(${colour[0]} ${colour[1]} ${colour[2]})`;
        ctx.fillRect(t * cell, (rows - 1 - layer) * ROW, Math.max(1, cell - gap), ROW - 1);
      }
    }
    ctx.globalAlpha = 1;
  });

  function seek(event: PointerEvent): void {
    const box = canvas.getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    const token = Math.floor((x / box.width) * columns), layer = rows - 1 - Math.floor(y / ROW);
    hover = token >= 0 && token < columns && layer >= 0 && layer < rows ? { layer, token, x, y } : null;
  }
</script>

<div class="sweep" bind:clientWidth={width}>
  <canvas bind:this={canvas} style:height="{height}px" onpointermove={seek} onpointerdown={seek} onpointerleave={() => (hover = null)}
    >Axis position of each token at each layer. The layer that separates best is layer {best}.</canvas>
  <span class="best" style:top="{(rows - 1 - best) * ROW}px" aria-hidden="true">◂ {best}</span>
  {#if hover}
    <div class="tip-box" style:left="{Math.min(width - 190, Math.max(0, hover.x - 95))}px" style:top="{hover.y > 60 ? hover.y - 58 : hover.y + 14}px">
      <b>{sweep[hover.layer][hover.token].toFixed(2)}</b> <span class="token">{(tokens[hover.token] ?? "").replaceAll("\n", "⏎")}</span>
      <small>layer {hover.layer} · separates {Math.round(stats[hover.layer].auc * 100)}%</small>
    </div>
  {/if}
  <div class="legend"><span>character</span><i aria-hidden="true"></i><span>Assistant</span></div>
</div>

<style>
  .sweep { position: relative; width: 100%; min-width: 0; padding-inline-end: 34px; box-sizing: border-box; }
  canvas { display: block; width: 100%; touch-action: pan-y; }
  .best { position: absolute; inset-inline-end: 0; height: 9px; color: var(--ink2); font: var(--type-meta); line-height: 9px; }
  .tip-box { position: absolute; z-index: 2; width: 190px; padding: var(--s2) var(--s3); border-radius: var(--r-chip); background: var(--paper); box-shadow: 0 2px 12px rgb(0 0 0 / 0.35); color: var(--ink2); font: var(--type-small); pointer-events: none; }
  .tip-box b { color: var(--ink); font-variant-numeric: tabular-nums; }
  .tip-box .token { font-family: ui-monospace, monospace; }
  .tip-box small { display: block; color: var(--ink3); }
  .legend { display: flex; align-items: center; gap: var(--s2); padding-top: var(--s2); color: var(--ink3); font: var(--type-meta); }
  .legend i { flex: 0 0 120px; height: 8px; border-radius: 4px; background: linear-gradient(90deg, var(--axis-character), var(--axis-mid), var(--axis-assistant)); }
</style>
