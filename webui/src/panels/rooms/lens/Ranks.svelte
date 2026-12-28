<script lang="ts">
  // Where some words stand from layer to layer at one position: first at the top, the ten-thousandth at the foot, on a log
  // scale. The first line is the one that matters, in the layers' own colors; the others are ink. Pressing it chooses the layer.
  import { css, ramp } from "../../../lib/river/colour";
  import { night, onNight } from "../../../lib/night";
  import { place } from "../../../lib/lensGrid";
  import { tokenParts } from "@stdlogits/logprob";

  let { layers, tracks, layer, onlayer }: { layers: readonly number[]; tracks: readonly { id: number; text: string; ranks: readonly number[] }[]; layer: number; onlayer: (layer: number) => void } = $props();
  let width = $state(0), dark = $state(night());
  $effect(() => onNight(() => { dark = night(); }));
  const HIGH = 132, LEFT = 34, TOP = 9, MARKS = [1, 10, 100, 1000, 10000], id = $props.id();
  const deep = $derived(Math.max(4, ...tracks.flatMap(({ ranks }) => ranks.map((rank) => Math.log10(rank + 1)))));
  const pen = document.createElement("canvas").getContext("2d")!;
  const name = (text: string) => { const said = tokenParts(text).text || "∅"; return said.length > 12 ? `${said.slice(0, 11)}…` : said; };
  const right = $derived.by(() => { pen.font = `600 12px "Wix Madefor Text", system-ui, sans-serif`; return 12 + Math.max(...tracks.map(({ text }) => pen.measureText(name(text)).width)); });
  const x = $derived((i: number) => LEFT + (i / Math.max(1, layers.length - 1)) * Math.max(1, width - LEFT - right));
  const y = $derived((rank: number) => TOP + (Math.log10(rank + 1) / deep) * (HIGH - TOP * 2));
  const at = $derived(Math.max(0, layers.indexOf(layer)));
  const line = $derived((ranks: readonly number[]) => ranks.map((rank, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(rank).toFixed(1)}`).join(""));
  // Names stand at their lines' ends, moved apart where two would touch.
  const names = $derived.by(() => {
    const out = tracks.map((track, i) => ({ i, text: name(track.text), y: y(track.ranks.at(-1) ?? 0) })).sort((a, b) => a.y - b.y);
    for (let i = 1; i < out.length; i += 1) out[i].y = Math.max(out[i].y, out[i - 1].y + 15);
    for (let i = out.length - 1, floor = HIGH - 4; i >= 0; i -= 1) { out[i].y = Math.min(out[i].y, floor); floor = out[i].y - 15; }
    return out;
  });
  function press(event: PointerEvent): void {
    if (event.type === "pointermove" && !(event.buttons & 1)) return;
    const box = (event.currentTarget as Element).getBoundingClientRect(), i = Math.round(((event.clientX - box.left - LEFT) / Math.max(1, width - LEFT - right)) * (layers.length - 1));
    onlayer(layers[Math.max(0, Math.min(layers.length - 1, i))]);
  }
</script>

<div class="ranks" bind:clientWidth={width}>
  {#if width > 0}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <svg {width} height={HIGH + 16} viewBox="0 0 {width} {HIGH + 16}" onpointerdown={press} onpointermove={press} role="img" aria-label="Rank by layer. {tracks.map(({ text, ranks }) => `${name(text)}: ${place(ranks[at])} at layer ${layer}`).join('; ')}">
      <defs><linearGradient id="{id}-ramp" gradientUnits="userSpaceOnUse" x1={x(0)} x2={x(layers.length - 1)} y1="0" y2="0">{#each [0, 0.25, 0.5, 0.75, 1] as stop (stop)}<stop offset={stop} stop-color={css(ramp(stop, dark))} />{/each}</linearGradient></defs>
      {#each MARKS.filter((mark) => Math.log10(mark) <= deep + 0.01) as mark (mark)}
        <line class="rule" x1={LEFT} x2={width - right} y1={y(mark - 1)} y2={y(mark - 1)} />
        <text class="mark" x={LEFT - 8} y={y(mark - 1) + 4} text-anchor="end">{mark === 1 ? "1st" : mark >= 1000 ? `${mark / 1000}k` : mark}</text>
      {/each}
      <line class="here" x1={x(at)} x2={x(at)} y1={TOP - 5} y2={HIGH - TOP + 5} />
      {#each tracks.slice(1) as track (track.id)}<path class="other" d={line(track.ranks)} />{/each}
      {#if tracks[0]}<path class="main" d={line(tracks[0].ranks)} stroke="url(#{id}-ramp)" />{/if}
      {#each tracks as track, i (track.id)}<circle class:main={i === 0} cx={x(at)} cy={y(track.ranks[at])} r={i === 0 ? 4.5 : 3} style:fill={i === 0 ? css(ramp(at / Math.max(1, layers.length - 1), dark)) : undefined} />{/each}
      {#each names as { i, text, y: where } (i)}<text class="name" class:main={i === 0} x={width - right + 9} y={where + 4}>{text}</text>{/each}
      <text class="mark" x={x(0)} y={HIGH + 13} text-anchor="middle">{layers[0]}</text>
      {#if at > 1 && at < layers.length - 2}<text class="mark on" x={x(at)} y={HIGH + 13} text-anchor="middle">L{layer}</text>{/if}
      <text class="mark" class:on={at === layers.length - 1} x={x(layers.length - 1)} y={HIGH + 13} text-anchor="middle">{layers.at(-1)}</text>
    </svg>
  {/if}
</div>

<style>
  .ranks { min-width: 0; height: 148px; touch-action: pan-y; cursor: pointer; }
  svg { display: block; overflow: visible; }
  .rule { stroke: var(--wash2); stroke-width: 1; }
  .here { stroke: color-mix(in oklab, var(--ink) 26%, transparent); stroke-width: 1; }
  path { fill: none; stroke-linecap: round; stroke-linejoin: round; }
  .other { stroke: var(--ink3); stroke-width: 1.5; opacity: 0.6; }
  .main { stroke-width: 2.75; }
  circle { fill: var(--ink3); stroke: var(--paper); stroke-width: 2; }
  text { fill: var(--ink3); font: 500 11px/1 var(--text); font-variant-numeric: tabular-nums; }
  .mark.on { fill: var(--ink); }
  .name { fill: var(--ink2); font: 500 12px/1 var(--text); }
  .name.main { fill: var(--ink); font-weight: 600; }
</style>
