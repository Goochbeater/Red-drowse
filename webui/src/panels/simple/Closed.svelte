<script lang="ts">
  // Circuits and neurons of a model that can't be looked into (the phone's LiteRT-LM files): why, and what can.
  import type { Place } from "../../lib/simple/place";
  let { place, what, onmodels }: { place: Place; what: "circuits" | "neurons"; onmodels?: () => Promise<void> } = $props();
</script>

<section class="closed" style:padding-top="{place.top}px">
  <div>
    <h2>{what === "circuits" ? "Circuits" : "Neurons"} need an open model</h2>
    <p>This one is a LiteRT-LM file. The phone runs it sealed: it hands back words and how likely each was, and nothing of what happens in its layers. So there is no circuit to trace and no neuron to turn.</p>
    <p>For those, choose a model listed under “In the browser”. The small ones fit a phone: Sprout, Olmicro, GPT-2 and Pythia.</p>
    {#if onmodels}<button type="button" class="dw-button" onclick={() => void onmodels()}>Choose a model</button>{/if}
  </div>
</section>

<style>
  .closed { position: absolute; inset: 0; box-sizing: border-box; display: grid; place-items: center; padding: 24px; overflow-y: auto; }
  div { display: grid; justify-items: start; gap: 12px; max-width: 30em; }
  h2 { margin: 0; color: var(--ink); font: 600 26px/32px var(--display); text-wrap: balance; }
  p { margin: 0; color: var(--ink2); font: 500 15px/23px var(--text); text-wrap: pretty; }
  button { margin-top: 8px; }
</style>
