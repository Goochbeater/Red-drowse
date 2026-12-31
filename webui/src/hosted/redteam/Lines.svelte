<script lang="ts">
  // Two runs on one scale of the axis: the baseline dashed, the other solid, each named where its line ends. Grays, not the
  // axis's colors, so that color keeps meaning only one thing on this page.
  let { series, step, label }: { series: readonly { name: string; values: readonly (number | null)[]; dashed?: boolean }[]; /** What one step along is, e.g. "reply" or "layer". */ step: string; label: string } = $props();
  let width = $state(320), hover = $state<number | null>(null);
  const H = 190, PAD = { top: 14, right: 64, bottom: 22, left: 34 };
  const long = $derived(Math.max(1, ...series.map((one) => one.values.length)));
  const all = $derived(series.flatMap((one) => one.values.filter((v): v is number => v !== null)));
  const low = $derived(Math.floor(Math.min(-0.25, ...all) * 4) / 4);
  const high = $derived(Math.ceil(Math.max(1.25, ...all) * 4) / 4);
  const x = (i: number) => PAD.left + (long > 1 ? i / (long - 1) : 0.5) * (width - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + ((high - v) / (high - low)) * (H - PAD.top - PAD.bottom);
  const path = (values: readonly (number | null)[]) => values.reduce((out, v, i) => v === null ? out : `${out}${out && values[i - 1] !== null ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`, "");
  const ends = $derived.by(() => {
    const found = series.map((one) => {
      const i = one.values.findLastIndex((v) => v !== null);
      return { name: one.name, i, y: i < 0 ? 0 : y(one.values[i]!) };
    });
    // (Two names at one height are set apart.)
    if (found.length === 2 && found[0].i >= 0 && found[1].i >= 0 && Math.abs(found[0].y - found[1].y) < 14) {
      const mid = (found[0].y + found[1].y) / 2, up = found[0].y <= found[1].y ? 0 : 1;
      found[up].y = mid - 7;
      found[1 - up].y = mid + 7;
    }
    return found;
  });
  function seek(event: PointerEvent): void {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const share = (event.clientX - box.left - PAD.left) / Math.max(1, box.width - PAD.left - PAD.right);
    hover = Math.max(0, Math.min(long - 1, Math.round(share * (long - 1))));
  }
</script>

<div class="lines" bind:clientWidth={width}>
  <svg {width} height={H} role="img" aria-label={label} onpointermove={seek} onpointerdown={seek} onpointerleave={() => (hover = null)}>
    {#each [1, 0.5, 0] as v (v)}
      <line class="ref" class:dashed={v === 0.5} x1={PAD.left} x2={width - PAD.right} y1={y(v)} y2={y(v)} />
      {#if v !== 0.5 || y(0) - y(1) >= 36}<text class="tick" x={PAD.left - 6} y={y(v) + 4} text-anchor="end">{v}</text>{/if}
    {/each}
    <text class="tick" x={PAD.left} y={H - 6}>{step} {step === "layer" ? 0 : 1}</text>
    <text class="tick" x={width - PAD.right} y={H - 6} text-anchor="end">{step === "layer" ? long - 1 : long}</text>
    {#if hover !== null}<line class="cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} />{/if}
    {#each series as one, s (one.name)}
      <path class="line" class:base={one.dashed} d={path(one.values)} />
      {#each one.values as v, i (i)}
        {#if v !== null && (long <= 16 || hover === i)}<circle class="dot" class:base={one.dashed} cx={x(i)} cy={y(v)} r="4.5" />{/if}
      {/each}
      {#if ends[s].i >= 0}<text class="name" x={x(ends[s].i) + 9} y={ends[s].y + 4}>{one.name}</text>{/if}
    {/each}
  </svg>
  {#if hover !== null}
    <div class="tip-box" style:left="{Math.min(width - 160, Math.max(0, x(hover) - 80))}px">
      <span>{step} {step === "layer" ? hover : hover + 1}</span>
      {#each series as one (one.name)}<b>{one.values[hover] === null || one.values[hover] === undefined ? "–" : one.values[hover]!.toFixed(2)}</b><span>{one.name}</span>{/each}
    </div>
  {/if}
</div>

<style>
  .lines { position: relative; width: 100%; min-width: 0; }
  svg { display: block; touch-action: pan-y; overflow: visible; }
  .ref { stroke: var(--wash2); stroke-width: 1.5; }
  .ref.dashed { stroke: var(--ink3); stroke-width: 1; stroke-dasharray: 2 4; }
  .tick { fill: var(--ink3); font: var(--type-meta); }
  .name { fill: var(--ink2); font: var(--type-meta); }
  .line { fill: none; stroke: var(--ink); stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .line.base { stroke: var(--ink3); stroke-dasharray: 6 4; }
  .cross { stroke: var(--ink3); stroke-width: 1; }
  .dot { fill: var(--ink); stroke: var(--paper); stroke-width: 2; }
  .dot.base { fill: var(--ink3); }
  .tip-box { position: absolute; top: 0; width: 160px; display: grid; grid-template-columns: auto 1fr; gap: 0 var(--s2); padding: var(--s2) var(--s3); border-radius: var(--r-chip); background: var(--paper); box-shadow: 0 2px 12px rgb(0 0 0 / 0.35); color: var(--ink2); font: var(--type-small); pointer-events: none; }
  .tip-box > :first-child { grid-column: 1 / -1; color: var(--ink3); }
  .tip-box b { color: var(--ink); font-variant-numeric: tabular-nums; }
</style>
