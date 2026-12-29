<script lang="ts">
  // A chat, small: a strand in its own color with a light for everything that was said, the answers larger, and the other
  // ways it went where they part from it. Where chats are listed it stands before the name. In plain lines it is a dot.
  import { look } from "../look.svelte";

  let { said, ways }: { /** How many messages it has, in all of its ways. */ said: number; ways: number } = $props();
  const HIGH = 28, WIDE = 44, STEP = 9, MID = HIGH / 2;
  const own = $props.id();

  const drawn = $derived.by(() => {
    const more = Math.min(3, Math.max(0, ways - 1)), n = Math.max(1, Math.min(5, Math.round(said / (1 + more * 0.5)))), at = (i: number) => ({ x: 4 + i * STEP, y: MID + 2.8 * Math.sin(i * 1.25) });
    const lights = Array.from({ length: n }, (_, i) => ({ ...at(i), r: i % 2 ? 3.2 : 1.9 }));
    const line = lights.map(({ x, y }, i) => { const before = lights[i - 1]; return i ? `C${before.x + STEP / 2} ${before.y} ${x - STEP / 2} ${y} ${x} ${y}` : `M${x} ${y}`; }).join("");
    const others = Array.from({ length: more }, (_, k) => {
      const from = lights[Math.max(0, n - 2 - k)], x = Math.min(WIDE - 4, from.x + (k > 1 ? 2.3 : 1.6) * STEP), y = MID + [-9.5, 9.5, -5][k];
      return { d: `M${from.x} ${from.y}C${from.x + STEP} ${from.y} ${x - STEP} ${y} ${x} ${y}`, x, y };
    });
    return { lights, line, others };
  });
</script>

{#if look.plain}<i class="dot" aria-hidden="true"></i>
{:else}
  <svg class="strand" viewBox="0 0 {WIDE} {HIGH}" width={WIDE} height={HIGH} aria-hidden="true">
    <defs><radialGradient id="{own}-glow"><stop /><stop offset="1" stop-opacity="0" /></radialGradient></defs>
    {#each drawn.others as { d, x, y } (d)}<path class="other" {d} /><circle class="other" cx={x} cy={y} r="1.9" />{/each}
    <path d={drawn.line} />
    {#each drawn.lights as { x, y, r } (x)}{#if r > 2}<circle class="glow" cx={x} cy={y} r="7.5" fill="url(#{own}-glow)" />{/if}<circle cx={x} cy={y} {r} />{/each}
  </svg>
{/if}

<style>
  .dot { display: block; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
  .strand { display: block; overflow: visible; }
  path { fill: none; stroke: var(--accent); stroke-width: 1.6; stroke-linecap: round; opacity: 0.55; }
  path.other { opacity: 0.32; }
  circle:not(.glow) { fill: var(--accent); }
  circle.other { opacity: 0.6; }
  stop { stop-color: var(--accent); stop-opacity: 0.42; }
  stop:last-child { stop-opacity: 0; }
</style>
