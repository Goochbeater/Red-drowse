<script lang="ts">
  // What a gold neuron is, for whoever wants to know. `some`: beside the model's own attention neurons, which are not gold;
  // `among`: in a list with neurons of its MLPs.
  import { Icon, expand } from "@stdlogits/logprob";
  import { depthTint2 } from "../charts/depth";
  import { topicPage } from "../standardLogits";
  import UnitMark from "./UnitMark.svelte";

  let { some = false, among = false, one = false, features = false, open = $bindable(false) }: { some?: boolean; among?: boolean; /** Only one is spoken of. */ one?: boolean; /** Of a sparse autoencoder's features. */ features?: boolean; open?: boolean } = $props();
</script>

<div class="gold">
  <button type="button" aria-expanded={open} onclick={() => { open = !open; }}><UnitMark kind={features ? "mlp" : "qk"} tint={depthTint2(0.55) ?? ""} fitted size={11} late={1.6} />{one ? "Why it is gold" : some || among ? "Why some are gold" : "Why these are gold"}<i class:open><Icon name="down" size={14} /></i></button>
  {#if open}
    <div class="because" transition:expand>
      {#if features}
      <p>Features are not the model's own. A sparse autoencoder is a second network, trained to rewrite what one layer holds as a few of many learned patterns. Each of them is a feature.</p>
      <a href={topicPage("sparse-autoencoder")} target="_blank" rel="noopener">Standard Logits on sparse autoencoders<Icon name="external" size={14} /></a>
      {:else}
      <p>{some ? "This model's attention has neurons of its own for what it brings back. They have the colors of their layers. For what it looks for it has none." : "This model's attention has no neurons of its own. Each head mixes everything it holds."}</p>
      <p>{one ? "This one is synthetic. It was" : "The gold ones are synthetic. They were"} made by taking apart what every head does on ordinary text. Added back together, {one ? "a head's synthetic neurons" : "they"} give exactly what the head computed.</p>
      <a href={topicPage("privileged-basis")} target="_blank" rel="noopener">Standard Logits shows why<Icon name="external" size={14} /></a>
      {/if}
    </div>
  {/if}
</div>

<style>
  .gold { display: grid; justify-items: start; min-width: 0; }
  button { display: inline-flex; align-items: center; gap: 9px; height: 40px; margin-left: -8px; padding: 0 12px 0 8px; border: 0; border-radius: 20px; background: none; color: var(--ink2); font: var(--type-control); cursor: pointer; }
  @media (hover: hover) { button:hover { background: var(--wash); } }
  i { display: grid; color: var(--ink3); transition: rotate var(--glide) var(--ease); }
  .open { rotate: 180deg; }
  .because { display: grid; justify-items: start; }
  p { max-width: 36em; margin: 4px 0 8px; color: var(--ink2); font: 400 15.5px/25px var(--text); text-wrap: pretty; }
  a { display: inline-flex; align-items: center; gap: 6px; min-height: 40px; color: var(--ink); font: var(--type-control); }
</style>
