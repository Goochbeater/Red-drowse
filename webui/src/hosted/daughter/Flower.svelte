<script lang="ts">
  // A neuron by itself: its blossom, as it stands on the tree; or, for one of its attention's, a leaf, which carries things on.
  import { onMount, untrack } from "svelte";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { director, still } from "./director.svelte";
  import { KINDS } from "./kinds";
  import { BLOSSOMS, neuron } from "./neurons";

  let { n, size, open }: { n: number; size: number; /** How far it is open, 0 to 1, where that is for the visitor to say. */ open?: number } = $props();
  const one = $derived(neuron(n)!), pigment = $derived(KINDS[one.kind].pigment), leaf = $derived(n >= BLOSSOMS);
  const uid = $props.id();

  let canvas = $state<HTMLCanvasElement>();
  let shown = $state(1), frame = 0;
  const paint = () => {
    if (!canvas) return;
    if (open !== undefined) { director.paint(canvas, n, shown); return; }
    const from = director.bloom(n), ctx = canvas.getContext("2d")!;
    ctx.clearRect(0, 0, 256, 256);
    if (from) ctx.drawImage(from, 0, 0, 256, 256);
  };
  onMount(() => { shown = open ?? 1; return () => cancelAnimationFrame(frame); });
  $effect(() => { void [n, theme.mode, canvas]; untrack(paint); });
  // It opens and shuts by degrees, however quickly it is told to.
  $effect(() => {
    const to = open;
    if (to === undefined) return;
    cancelAnimationFrame(frame);
    let last = performance.now();
    const step = (now: number) => {
      const away = to - shown, more = still() ? away : away * (1 - Math.exp(-(now - last) / 110));
      last = now;
      shown = Math.abs(away) < 0.004 ? to : shown + more;
      paint();
      if (shown !== to) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  });
</script>

{#if leaf}
  <svg class="flower" width={size} height={size} viewBox="0 0 100 100" aria-hidden="true" style:--furl={0.3 + 0.7 * shown}>
    <defs><linearGradient id="{uid}-wash" x1=".2" y1="1" x2=".7" y2="0"><stop offset="0" stop-color={pigment[0]} /><stop offset=".55" stop-color={pigment[1]} /><stop offset="1" stop-color={pigment[2]} /></linearGradient></defs>
    <g>
      <path d="M50 97 C49 90 49 86 50 80 C24 76 16 47 33 24 C39 16 46 10 53 4 C58 13 69 22 74 36 C81 57 72 76 50 80" fill="url(#{uid}-wash)" />
      <path d="M50 97 C49 70 49 40 53 8 M50 66 C42 62 34 56 29 47 M50 66 C58 63 67 57 72 49 M51 45 C44 41 39 35 36 28 M51 45 C57 42 64 37 68 31" fill="none" stroke={pigment[0]} stroke-width="1.3" stroke-linecap="round" opacity=".5" />
    </g>
    <text x="51" y="62" text-anchor="middle" lang="zh-Hant">{one.token === "\n" ? "⏎" : one.token}</text>
  </svg>
{:else}
  <canvas class="flower" bind:this={canvas} width="256" height="256" style:width="{size}px" style:height="{size}px" aria-hidden="true"></canvas>
{/if}

<style>
  .flower { display: block; flex: none; }
  g { transform-origin: 50px 80px; transform: rotate(-9deg) scaleX(var(--furl)); }
  text { fill: #2b2722; font: 400 34px/1 var(--chinese); paint-order: stroke; stroke: #fffaf0b0; stroke-width: 5px; stroke-linejoin: round; }
</style>
