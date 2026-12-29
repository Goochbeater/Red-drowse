<script lang="ts">
  // What led to the chosen box, drawn over the lens grid (lib/lensTraces.ts): the units where they fired, what each gave on
  // its way up, and what attention brought across. A line has its layers' colors, and gold where a synthetic neuron stands.
  import { fadeIn, fadeOut } from "@stdlogits/logprob";
  import type { Circuit } from "../../../lib/circuit";
  import { css, ramp } from "../../../lib/river/colour";
  import { traceOver, type End, type Frame } from "../../../lib/lensTraces";
  import UnitMark from "../../../lib/ui/UnitMark.svelte";
  import { formatContribution, unitShort } from "../../../drawers/token/anatomy";

  let { trace, frame, lines, left, top, dark, over, onover, onpick }: {
    trace: Circuit; frame: Frame;
    /** The grid's rows. */
    lines: number;
    left: number; top: number; dark: boolean;
    /** The unit that is pointed at. */
    over: string | null; onover: (key: string | null) => void; onpick: (key: string) => void;
  } = $props();
  const id = $props.id(), { col, row, mark } = $derived(frame), high = $derived(lines * row + 8), drawn = $derived(traceOver(trace, frame, { also: over }));
  const color = ({ layer, gold }: End): string => css(ramp(layer / Math.max(1, trace.layers - 1), dark, gold));
  // (Only as wide as what is on it: a conversation can be thousands of columns long.)
  const from = $derived(Math.min(trace.box.position * col, ...drawn.strands.map(({ from: { x } }) => x)) - 12), to = $derived(Math.max((trace.box.position + 1) * col, ...drawn.stands.map(({ x }) => x)) + 12);
</script>

<div class="traces" role="row" aria-label="Neurons that led to the chosen word" style:left="{left}px" style:top="{top}px" in:fadeIn={{ duration: 240 }} out:fadeOut={{ duration: 120 }}>
  <svg style:left="{from}px" width={to - from} height={high} viewBox="{from} 0 {to - from} {high}" aria-hidden="true">
    <defs>
      {#each drawn.strands as { key, from: a, to: b, against }, i (key)}{#if !against}
        <linearGradient id="{id}-{i}" gradientUnits="userSpaceOnUse" x1={a.x} y1={a.y} x2={b.x === a.x ? a.x + 0.01 : b.x} y2={b.y}><stop offset={a.gold ? 0.3 : 0} stop-color={color(a)} /><stop offset={b.gold ? 0.7 : 1} stop-color={color(b)} /></linearGradient>
      {/if}{/each}
    </defs>
    {#each drawn.strands as { key, of, path, wide, against }, i (key)}
      <path d={path} class:against class:mute={over !== null && !of.includes(over)} stroke={against ? undefined : `url(#${id}-${i})`} stroke-width={wide} />
    {/each}
  </svg>
  {#each drawn.stands as { key, node, x, y, against } (key)}
    <button type="button" role="gridcell" tabindex="-1" class="stand" class:against class:on={over === key} class:mute={over !== null && over !== key} style:left="{x}px" style:top="{y}px" aria-label="{unitShort(node.unit)}{node.pole ?? ''}: {formatContribution(node.flow)}" data-tip="{unitShort(node.unit)}{node.pole === '-' ? ' −' : node.pole ? ' +' : ''}   {formatContribution(node.flow)}"
      onpointerenter={(event) => { event.stopPropagation(); if (event.pointerType !== "touch") onover(key); }} onpointerleave={() => onover(null)} onpointermove={(event) => event.stopPropagation()} onclick={(event) => { event.stopPropagation(); onpick(key); }}>
      <UnitMark kind={node.kind} tint={css(ramp(node.layer / Math.max(1, trace.layers - 1), dark, node.fitted))} fitted={node.fitted} unit={node.unit} size={mark} />
    </button>
  {/each}
</div>

<style>
  .traces { position: absolute; z-index: 2; width: 0; height: 0; pointer-events: none; }
  svg { position: absolute; top: 0; overflow: visible; }
  path { fill: none; opacity: 0.92; transition: opacity var(--fast) var(--ease); }
  path.against { stroke: var(--ink3); stroke-dasharray: 2.5 2.5; opacity: 0.8; }
  path.mute { opacity: 0.14; }
  /* (Each has a rim of the page, so that it stands clear of the words under it.) */
  .stand { position: absolute; display: grid; place-items: center; width: 18px; height: 18px; margin: -9px 0 0 -9px; padding: 0; border: 0; background: radial-gradient(circle, var(--paper) 52%, transparent 66%); cursor: pointer; pointer-events: auto; transition: opacity var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .stand.against { filter: saturate(0.25); }
  .stand.on { scale: 1.3; z-index: 1; }
  .stand.mute { opacity: var(--dim); }
</style>
