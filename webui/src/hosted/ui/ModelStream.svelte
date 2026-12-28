<script lang="ts">
  // A model, small: the stream it is on its own first page, as long as it has layers and as wide as each of them has
  // neurons. Lit where it is on this device, as far as its files have come while they do, and faint where it isn't. In
  // plain lines it is a bar for every layer.
  import { look } from "../../lib/look.svelte";
  import { MOST, shapeOf } from "./modelShapes";

  let { id, here = false, share = null, going = false }: { id: string; here?: boolean; /** From 0 to 1, while some of it is here. */ share?: number | null; going?: boolean } = $props();
  const HIGH = 48, STEP = 4;
  const own = $props.id();
  const shape = $derived(shapeOf(id)), long = $derived(shape.layers * STEP + 1), tall = $derived(Math.sqrt(shape.each / MOST));

  /** Its lights, in three sizes: most of them along a few strands that cross, as in the large one, the rest about them. */
  const lights = $derived.by(() => {
    let seed = 7; for (const letter of id) seed = (seed * 31 + letter.charCodeAt(0)) >>> 0;
    const any = () => { seed = (seed + 0x6d2b79f5) >>> 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
    const about = () => any() + any() + any() - 1.5, reach = 6 + tall * 13, turn = 6.283 * any(), size = [1.1, 1.8, 3], out: [number, string][] = size.map((width) => [width, ""]);
    for (let layer = 0; layer < shape.layers; layer += 1) for (let n = 0; n < 7 + 9 * tall; n += 1) {
      const strand = n % 3, x = 2 + (layer + any()) * STEP, way = reach * (0.3 * Math.sin(x / 27 + turn) + 0.62 * Math.sin(x / (13 + 4 * strand) + turn + strand * 2.1));
      const loose = any() < 0.3, y = HIGH / 2 + (loose ? about() * reach : way + about() * 1.5), kind = loose ? 0 : any() < 0.05 ? 2 : any() < 0.3 ? 1 : 0;
      out[kind][1] += `M${Math.max(2, Math.min(long - 2, x)).toFixed(1)} ${y.toFixed(1)}h0`;
    }
    return out;
  });
</script>

{#snippet stream()}{#each lights as [width, d] (width)}<path {d} stroke-width={width} />{/each}{/snippet}

<svg class="stream" class:here viewBox="0 0 {long} {HIGH}" width={long} height={HIGH} aria-hidden="true">
  {#if look.plain}
    {@const high = 34 * tall}
    {#each { length: shape.layers } as _, i (i)}<rect class:lit={here || (share !== null && i < Math.floor(share * shape.layers))} class:next={going && i === Math.floor((share ?? 0) * shape.layers)} x={0.5 + i * STEP} y={(HIGH - high) / 2} width="2.6" height={high} rx="1.3" style:--i={i / (shape.layers - 1)} />{/each}
  {:else}
    <defs>
      <linearGradient id="{own}-ramp" gradientUnits="userSpaceOnUse" x2={long}><stop class="deep" /><stop class="half" offset="0.5" /><stop class="late" offset="1" /></linearGradient>
      {#if !here && share !== null}<clipPath id="{own}-come"><rect class="come" y="-6" width={long} height={HIGH + 12} style:scale="{share} 1" /></clipPath>{/if}
    </defs>
    <g stroke="url(#{own}-ramp)" stroke-linecap="round">
      <g class="all">{@render stream()}</g>
      {#if !here && share !== null}<g class="lit" clip-path="url(#{own}-come)">{@render stream()}</g>{/if}
    </g>
  {/if}
</svg>

<style>
  .stream { overflow: visible; }
  .deep { stop-color: var(--deep); }
  .half { stop-color: color-mix(in oklch, var(--deep), var(--late)); }
  .late { stop-color: var(--late); }
  .all { opacity: 0.5; transition: opacity var(--shift) var(--ease); }
  .here .all { opacity: 1; }
  .here .all, g.lit { filter: drop-shadow(0 0 3px color-mix(in oklab, var(--tint) 75%, transparent)); }
  :global(:root[data-theme="light"]) :is(.here .all, g.lit) { filter: none; }
  .come { transition: scale 400ms linear; }
  rect:not(.come) { fill: color-mix(in oklab, var(--ink3) 55%, var(--paper)); transition: fill var(--shift) var(--ease); }
  rect.lit { fill: color-mix(in oklch, var(--deep), var(--late) calc(var(--i) * 100%)); }
  .next { animation: next 1.6s var(--ease) infinite alternate; }
  @keyframes next { to { fill: color-mix(in oklch, var(--deep), var(--late) calc(var(--i) * 100%)); } }
  @media (prefers-reduced-motion: reduce) { .next { animation: none; } }
</style>
