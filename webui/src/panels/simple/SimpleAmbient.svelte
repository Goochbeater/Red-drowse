<script lang="ts">
  // Quiet Logprob depth-ramp spectrum horizon for the Simple first screen.
  // Drawn strictly in the depth ramp (--deep to --late), completely still (zero idle pulsing).
  import { depthTint } from "../../lib/charts/depth";

  const BARS = [
    0.16, 0.24, 0.38, 0.31, 0.48, 0.64, 0.52, 0.78, 0.92, 0.68, 0.56, 0.84,
    1.0, 0.74, 0.62, 0.88, 0.71, 0.49, 0.61, 0.42, 0.34, 0.28, 0.21, 0.14,
  ] as const;
</script>

<div class="ambient" aria-hidden="true">
  {#each BARS as h, i (i)}
    {@const depth = BARS.length > 1 ? i / (BARS.length - 1) : 0.5}
    <span
      class="bar"
      style:height={`${Math.round(h * 100)}%`}
      style:--bar-tint={depthTint(depth) ?? "var(--tint)"}
    ></span>
  {/each}
</div>

<style>
  .ambient {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 40px;
    width: min(260px, 72vw);
    margin: 0 auto;
  }
  .bar {
    flex: 1 1 0;
    min-height: 6px;
    border-radius: var(--r-pill);
    background: color-mix(in oklch, var(--bar-tint) 48%, transparent);
  }
  @media (forced-colors: active) {
    .bar {
      background: CanvasText;
      opacity: 0.45;
    }
  }
</style>
