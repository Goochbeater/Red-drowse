<script lang="ts">
  // The model as it lies when nothing is asked of it: a light for every neuron, its first layer at the left and its last at
  // the right. The page ends on it, and the app begins with it.
  import River from "@stdlogits/drowse/webui/lib/river/River.svelte";
  import { clamp } from "@stdlogits/drowse/webui/lib/river/courses";
  import { look } from "@stdlogits/drowse/webui/lib/look.svelte";
  import { pictures, type Scene } from "@stdlogits/drowse/webui/lib/river/stage.svelte";
  import { bed } from "@stdlogits/drowse/webui/lib/simple/explore";
  import { shapeOf, type ModelShape } from "../ui/modelShapes";

  let { shape = shapeOf("gemma3-1b") }: { shape?: ModelShape } = $props();
  let w = $state(0), h = $state(0), scene = $state<Scene | null>(null);
  // (In light it runs out of the page at both sides. In plain lines every layer stands on it.)
  const out = $derived(look.plain ? 0 : 70);
  $effect(() => { pictures.take({ layers: shape.layers, units: [shape.each, 0, 0] }); });
  $effect(() => { if (scene && h > 30) scene.lay([{ key: "river", units: true, lights: 0, sway: clamp(h * 0.02, 2, 9), gather: 1, come: 1, at: bed({ left: -out, right: w + out, top: h * 0.16, bottom: h * 0.84 }, clamp(h * 0.14, 11, 70)) }]); });
</script>

<div class="rest" bind:clientWidth={w} bind:clientHeight={h} aria-hidden="true"><River bind:scene edge={{ left: 0, top: 110, right: 0, bottom: 24 }} /></div>

<style>.rest { position: absolute; inset: 0; }</style>
