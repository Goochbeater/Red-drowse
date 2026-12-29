<script lang="ts">
  // The model at rest under a page nothing has been written on yet: a light for every neuron it has. Held anywhere, it
  // opens under the finger and says which neuron is there; let go of, or only pressed, that neuron is opened.
  import { onDestroy } from "svelte";
  import { fadeIn, fadeOut } from "@stdlogits/logprob";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { openNeuron } from "../../lib/stores/mode.svelte";
  import { unitsAvailable } from "../../lib/stores/units.svelte";
  import { look } from "../../lib/look.svelte";
  import { unlit } from "../../lib/river/panes";
  import River from "../../lib/river/River.svelte";
  import { clamp } from "../../lib/river/courses";
  import type { Scene } from "../../lib/river/stage.svelte";
  import { bed } from "../../lib/simple/explore";
  import { Holding } from "../../lib/simple/holding.svelte";
  import Held from "../simple/Held.svelte";

  let { top, bottom, foot, beside = 0 }: { /** Between which lines of the page it lies. */ top: number; bottom: number; /** What the bar takes of the bottom. */ foot: number; /** How much of the right side something else has. */ beside?: number } = $props();
  /** Beside a panel its light goes out over this many px. */
  const OUT = 180;
  const shape = $derived(sessionState.info?.architecture ?? null), layers = $derived(shape?.layers ?? 24), each = $derived(shape?.neurons_per_layer ?? 4096);
  let host: HTMLElement | null = $state(null), w = $state(0), scene = $state<Scene | null>(null);
  const high = $derived(Math.max(0, bottom - top));
  // (In light it runs out of the page at both sides, and beside a panel on past where its light has gone out. In plain lines every layer stands on it.)
  const out = $derived(look.plain ? 0 : 70), at = $derived(bed({ left: -out, right: w + out + (beside && out ? OUT : 0), top: top + high * 0.12, bottom: top + high * 0.86 + foot * 0.3 }, clamp(high * 0.13, 11, 62)));
  $effect(() => { if (scene && high > 30) { scene.ceiling = top - 10; scene.lay([{ key: "river", units: true, lights: 0, sway: clamp(high * 0.02, 2, 9), gather: 1, come: 1, at }]); } });
  const hold = new Holding(unitsAvailable()), r = $derived(clamp(high * 0.27, 44, 98));
  $effect(() => { hold.lies(at, layers, each, r); });
  $effect(() => { scene?.glass(hold.glass); });
  $effect(() => { scene?.mark(hold.marks); });
  onDestroy(() => hold.stop());
  const event = (one: PointerEvent) => { const box = host!.getBoundingClientRect(); return { x: one.clientX - box.left, y: one.clientY - box.top }; };
</script>

<!-- (Whoever can't hold it finds the same neurons under "Show details" and in the page's head.) -->
<!-- svelte-ignore a11y_no_static_element_interactions -->
<div bind:this={host} bind:clientWidth={w} class="rest" style:right={beside ? `${beside + OUT}px` : undefined} aria-hidden="true" onoutrostart={unlit} in:fadeIn={{ duration: 420 }} out:fadeOut={{ duration: 260 }}>
  <River bind:scene edge={{ left: 0, top: 0, right: beside ? OUT : 0, bottom: 0 }} />
  <div class="room" class:able={hold.able} style:top="{top}px" style:height="{high}px"
    onpointerdown={(one) => { const { x, y } = event(one); hold.down(x, y, one.pointerType !== "mouse", one.pointerId); if (hold.near) (one.currentTarget as Element).setPointerCapture(one.pointerId); }}
    onpointermove={(one) => { const { x, y } = event(one); hold.move(x, y, one.pointerId); }}
    onpointerup={(one) => { const found = hold.up(one.pointerId); if (found) openNeuron(found.unit, found.pole); }}
    onpointercancel={() => hold.cancel()} onpointerleave={() => hold.left()} oncontextmenu={(one) => { if (hold.on) one.preventDefault(); }}></div>
  <Held {hold} {w} {top} {bottom} />
</div>

<style>
  .rest { position: absolute; inset: 0; }
  .room { position: absolute; left: 0; right: 0; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .able { touch-action: none; cursor: zoom-in; }
</style>
