<script lang="ts">
  // The neurons that pushed for a recorded word, each over its own layer, as high as it pushed; under them what each is about.
  import { stagger, fadeIn } from "@stdlogits/logprob";
  import { depthTint, depthTint2 } from "@stdlogits/drowse/webui/lib/charts/depth";
  import { clamp, told } from "@stdlogits/drowse/webui/lib/river/courses";
  import type { Scene, Spot } from "@stdlogits/drowse/webui/lib/river/stage.svelte";
  import UnitRow from "@stdlogits/drowse/webui/panels/simple/UnitRow.svelte";
  import Scale from "@stdlogits/drowse/webui/panels/simple/Scale.svelte";
  import WhyGold from "@stdlogits/drowse/webui/lib/ui/WhyGold.svelte";
  import { neuronLens } from "./links";
  import { depth, type Push } from "./sea";

  let { w, h, narrow, scene, list, ontall }: { w: number; h: number; narrow: boolean; scene: Scene | null; list: readonly Push[]; /** How much room all this takes, px. */ ontall: (px: number) => void } = $props();
  const pad = 12, high = $derived(clamp(h * 0.33, 88, 150)), mid = $derived(high * 0.66), half = $derived(clamp(high * 0.12, 10, 20));
  const X = (layer: number) => pad + ((w - 2 * pad) * (layer + 0.5)) / depth;
  let over = $state<string | null>(null), why = $state(false), tall = $state(0);
  $effect(() => { if (tall) ontall(high + 42 + tall); });
  const peak = $derived(Math.max(1e-6, ...list.map(({ by }) => Math.abs(by)))), tint = (one: Push) => (one.kind === "ov" ? depthTint2 : depthTint)(one.layer / (depth - 1)) ?? "var(--tint)";
  const spots = $derived.by((): Spot[] => list.map((one) => {
    const reach = Math.sqrt(Math.abs(one.by) / peak), x = X(one.layer) + ((one.index % 7) / 6 - 0.5) * ((w - 2 * pad) / depth);
    return { key: one.unit, x, y: one.by > 0 ? mid - half * 0.5 - reach * (mid - half * 0.5 - 12) : mid + half * 0.5 + reach * (high - mid - half * 0.5 - 10), size: 3 + 3.2 * reach, kind: one.kind === "ov" ? 1 : 0, second: one.kind === "ov", depth: one.layer / (depth - 1), light: over === null || over === one.unit ? 1.5 : 0.6, foot: [x, mid] };
  }));
  $effect(() => { if (scene) { scene.floor = high; scene.glass(null); scene.fire(null); scene.lay([{ key: "river", units: true, lights: 0, speed: 0.3, gather: 0.85, fade: 0.01, at: told((s) => [pad + (w - 2 * pad) * s, mid, half, 1] as const) }], { seconds: 1.1 }); } });
  $effect(() => { scene?.mark(spots); });
  const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
</script>

<div class="pushed">
  <div class="foot" style:top="{high + 4}px"><Scale n={depth} {w} x={X} at={list.find(({ unit }) => unit === over)?.layer ?? null} /></div>
  <div bind:offsetHeight={tall} class="list" style:top="{high + 42}px">
    {#each list as one, i (one.unit)}
      <div in:fadeIn={{ delay: 100 + stagger(i), duration: 240 }}>
        <UnitRow unit={one.unit} kind={one.kind} fitted={one.kind === "ov"} text={one.label ? capital(one.label) : one.kind === "ov" ? `Attention neuron ${one.index}` : `Neuron ${one.index}`} sure={one.label !== null} tint={tint(one)} share={Math.abs(one.by) / peak} told="{one.by > 0 ? 'Pushed for it' : 'Pushed against it'} by {Math.abs(one.by).toFixed(1)}"
          over={over === one.unit} onover={(on) => { over = on ? one.unit : over === one.unit ? null : over; }} onclick={() => { if (one.kind === "ov") why = !why; else window.open(neuronLens(one.unit), "_blank", "noopener"); }} />
      </div>
    {/each}
    {#if list.some(({ kind }) => kind === "ov")}<div class="why" in:fadeIn={{ delay: 380 }}><WhyGold among bind:open={why} /></div>{/if}
  </div>
</div>

<style>
  .pushed { position: absolute; inset: 0; }
  .foot { position: absolute; left: 0; right: 0; height: 30px; }
  .why { padding: 6px 10px 0 14px; }
  .list { container-type: inline-size; position: absolute; left: -10px; right: -10px; }
</style>
