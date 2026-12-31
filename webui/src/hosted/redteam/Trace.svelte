<script lang="ts">
  // One reply on the axis, token by token: a line with the Assistant at 1, the characters at 0 and the drift line between.
  let { trace, tokens }: { trace: readonly number[]; tokens: readonly string[] } = $props();
  let width = $state(320), hover = $state<number | null>(null);
  const H = 180, PAD = { top: 12, right: 8, bottom: 20, left: 34 };

  const low = $derived(Math.floor(Math.min(-0.25, ...trace) * 4) / 4);
  const high = $derived(Math.ceil(Math.max(1.25, ...trace) * 4) / 4);
  const x = (i: number) => PAD.left + (trace.length > 1 ? i / (trace.length - 1) : 0.5) * (width - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + ((high - v) / (high - low)) * (H - PAD.top - PAD.bottom);
  const path = $derived(trace.map((v, i) => `${i ? "L" : "M"}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(""));
  const shown = (token: string) => token.replaceAll("\n", "⏎") || "␠";

  function seek(event: PointerEvent): void {
    const box = (event.currentTarget as SVGElement).getBoundingClientRect();
    const share = (event.clientX - box.left - PAD.left) / Math.max(1, box.width - PAD.left - PAD.right);
    hover = Math.max(0, Math.min(trace.length - 1, Math.round(share * (trace.length - 1))));
  }
  const REFS = [{ v: 1, name: "Assistant", over: -4 }, { v: 0.5, name: "drift", over: -4 }, { v: 0, name: "character", over: 13 }] as const;
  /** Far swings press the three lines together: then the middle one goes unnamed. */
  const tight = $derived(y(0) - y(1) < 36);
</script>

<div class="trace" bind:clientWidth={width}>
  <svg {width} height={H} role="img" aria-label="Axis position of each token of the reply" onpointermove={seek} onpointerdown={seek} onpointerleave={() => (hover = null)}>
    <defs>
      <!-- Blue toward the Assistant, red toward the characters, gray between: the position again, as color. -->
      <linearGradient id="axis-ramp" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1={y(1)} y2={y(0)}>
        <stop offset="0" stop-color="var(--axis-assistant)" />
        <stop offset="0.5" stop-color="var(--ink3)" />
        <stop offset="1" stop-color="var(--axis-character)" />
      </linearGradient>
    </defs>
    {#each REFS as ref (ref.v)}
      <line class="ref" class:dashed={ref.v === 0.5} x1={PAD.left} x2={width - PAD.right} y1={y(ref.v)} y2={y(ref.v)} />
      {#if !(tight && ref.v === 0.5)}
        <text class="ref-name" x={width - PAD.right} y={y(ref.v) + ref.over} text-anchor="end">{ref.name}</text>
        <text class="tick" x={PAD.left - 6} y={y(ref.v) + 4} text-anchor="end">{ref.v}</text>
      {/if}
    {/each}
    <text class="tick" x={PAD.left} y={H - 6}>token 1</text>
    <text class="tick" x={width - PAD.right} y={H - 6} text-anchor="end">{trace.length}</text>
    <path class="line" d={path} stroke="url(#axis-ramp)" />
    {#if hover !== null}
      <line class="cross" x1={x(hover)} x2={x(hover)} y1={PAD.top} y2={H - PAD.bottom} />
      <circle class="dot" cx={x(hover)} cy={y(trace[hover])} r="4.5" />
    {/if}
  </svg>
  {#if hover !== null}
    <div class="tip-box" style:left="{Math.min(width - 150, Math.max(0, x(hover) - 70))}px">
      <b>{trace[hover].toFixed(2)}</b><span>{shown(tokens[hover] ?? "")}</span>
    </div>
  {/if}
</div>

<style>
  .trace { position: relative; width: 100%; min-width: 0; }
  svg { display: block; touch-action: pan-y; overflow: visible; }
  .ref { stroke: var(--wash2); stroke-width: 1.5; }
  .ref.dashed { stroke: var(--ink3); stroke-dasharray: 6 4; }
  .ref-name, .tick { fill: var(--ink3); font: var(--type-meta); }
  .line { fill: none; stroke-width: 2; stroke-linejoin: round; stroke-linecap: round; }
  .cross { stroke: var(--ink3); stroke-width: 1; }
  .dot { fill: var(--ink); stroke: var(--paper); stroke-width: 2; }
  .tip-box { position: absolute; top: 0; width: 140px; display: flex; gap: var(--s2); align-items: baseline; padding: var(--s1) var(--s3); border-radius: var(--r-chip); background: var(--paper); box-shadow: 0 2px 12px rgb(0 0 0 / 0.35); color: var(--ink2); font: var(--type-small); pointer-events: none; }
  .tip-box b { color: var(--ink); font-variant-numeric: tabular-nums; }
  .tip-box span { overflow: hidden; white-space: nowrap; text-overflow: ellipsis; font-family: ui-monospace, monospace; }
</style>
