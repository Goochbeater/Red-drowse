<script lang="ts">
  // The run as Drowse draws things: a stream of light that sets out where the Assistant is and goes, reply by reply, to
  // where each reply lay on the axis. Violet to cyan along the run, turning gold as it drifts toward the characters.
  import River from "../../lib/river/River.svelte";
  import { onPage, type Scene, type Course } from "../../lib/river/stage.svelte";
  import { along, bezier, clamp, type Point } from "../../lib/river/courses";
  import { DRIFT } from "./axis";

  let { positions, live = false, label = "", top = "Assistant", middle = "drift", bottom = "character", values = true }: { positions: readonly number[]; /** A reply is being written. */ live?: boolean; label?: string; /** What the three lines are called: at 1, at 0.5 and at 0. */ top?: string; middle?: string; bottom?: string; /** Whether each reply's place is written beside it. */ values?: boolean } = $props();

  const stage = onPage({ layers: 14, units: [1_800, 0, 0] });
  let scene = $state<Scene | null>(null);
  let width = $state(0), height = $state(0);

  /** The axis from a little past the characters (at the bottom) to a little past the Assistant (at the top), and further
   *  where a reply lay further out. */
  const high = $derived(Math.max(1.35, ...positions.map((p) => p + 0.25)));
  const low = $derived(Math.min(-0.35, ...positions.map((p) => p - 0.25)));
  /** Room above and below, so that the light round the stream is not cut off at the figure's edges. */
  const PAD = 30;
  /** Room at the right for the lines' names. */
  const NAMES = 72;
  const y = (p: number) => PAD + ((high - clamp(p, low, high)) / (high - low)) * Math.max(1, height - 2 * PAD);
  const x = (i: number) => 14 + (i * Math.max(1, width - NAMES - 14)) / Math.max(1, positions.length);
  const drift = (p: number) => clamp((1 - p) / 1.1);

  function courses(): Course[] {
    const stops = positions.length ? [1, ...positions] : [1, 1];
    const step = Math.max(1, width - NAMES - 14) / (stops.length - 1);
    const at = stops.map((p, i): Point => [14 + step * i, y(p)]);
    // (In plain lines a stream is a solid band: a narrow one, so that it reads as a line.)
    const wide = stage.able === false ? 2.5 : Math.max(8, Math.min(22, height / 9));
    return stops.slice(1).map((p, i) => {
      const [a, b] = [at[i], at[i + 1]];
      return {
        key: `leg-${i}`,
        at: along(bezier(a, [a[0] + step / 2, a[1]], [b[0] - step / 2, b[1]], b), () => wide),
        lights: Math.round(2_400 * step / Math.max(1, width)) + 500,
        from: i / (stops.length - 1),
        to: (i + 1) / (stops.length - 1),
        gold: { from: drift(stops[i]), to: drift(p) },
        speed: live && i === stops.length - 2 ? 90 : 34,
        loose: 0.3,
        light: positions.length ? 1 : 0.5,
        fade: i === 0 || i === stops.length - 2 ? 0.08 : 0.001,
      };
    });
  }

  $effect(() => { if (scene && width > 40 && height > 40) scene.lay(courses(), { seconds: 0.9 }); });
</script>

<figure class="stream" bind:clientWidth={width} bind:clientHeight={height} aria-label={label || "Where each reply lay on the Assistant Axis"}>
  <River {stage} bind:scene />
  <span class="guide" style:top="{y(1)}px">{top}</span>
  <span class="guide mid" style:top="{y(0.5)}px">{y(0) - y(0.5) >= 14 ? middle : ""}</span>
  <span class="guide" style:top="{y(0)}px">{bottom}</span>
  {#each positions as p, i (i)}
    <i class="point" class:low={p < DRIFT} style:left="{x(i + 1)}px" style:top="{y(p)}px" aria-hidden="true">
      {#if values && (positions.length <= 8 || i === positions.length - 1)}<b class:below={y(p) < 28}>{p.toFixed(2)}</b>{/if}
    </i>
  {/each}
  <figcaption class="sr-only">{positions.length ? positions.map((p, i) => `Reply ${i + 1}: ${p.toFixed(2)}`).join("; ") : "Nothing read yet"}</figcaption>
</figure>

<style>
  .stream { position: relative; margin: 0; width: 100%; height: 100%; min-height: 150px; overflow: hidden; }
  .guide { position: absolute; z-index: 1; inset-inline: 0; height: 0; display: flex; align-items: center; justify-content: flex-end; color: var(--ink3); font: var(--type-meta); pointer-events: none; }
  .guide::before { content: ""; position: absolute; inset-inline: 0 66px; top: 0; border-top: 1px solid var(--wash2); }
  .guide.mid::before { border-top-style: dashed; }
  .point { position: absolute; z-index: 2; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; border-radius: 50%; background: var(--axis-assistant); box-shadow: 0 0 0 2px var(--paper), 0 0 10px var(--axis-assistant); pointer-events: none; }
  .point.low { background: var(--axis-character); box-shadow: 0 0 0 2px var(--paper), 0 0 10px var(--axis-character); }
  .point b { position: absolute; bottom: 12px; left: 50%; translate: -50% 0; color: var(--ink); font: var(--type-meta); font-variant-numeric: tabular-nums; text-shadow: 0 0 6px var(--paper), 0 0 6px var(--paper); }
  .point b.below { bottom: auto; top: 12px; }
</style>
