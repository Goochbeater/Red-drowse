<script lang="ts">
  // Over a page nothing has been written on yet: whose page it is, and what the model is made of for whoever asks.
  import { Icon, expand, fadeIn } from "@stdlogits/logprob";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { openNeuron } from "../../lib/stores/mode.svelte";
  import { unitsAvailable } from "../../lib/stores/units.svelte";
  import { attentionCount, modelName } from "../../lib/simple/modelName";
  import { runtimeClient } from "../../lib/runtime/client";
  import About from "../../lib/ui/About.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";

  const shape = $derived(sessionState.info?.architecture ?? null), attention = $derived(shape ? attentionCount(shape) : 0), able = unitsAvailable();
  const facts = $derived(shape?.neurons_per_layer ? [{ n: shape.layers * shape.neurons_per_layer, what: "neurons" }, ...(attention ? [{ n: attention, what: "attention neurons" }] : []), { n: shape.layers, what: "layers" }] : []);
  let more = $state(false);
</script>

<div class="who">
  <h2>{modelName(sessionState.info?.model_id)}</h2>
  <p>A base model predicts the next words of your text. It isn't trained to chat. Press any word it writes to see the alternatives. <button type="button" class="more" aria-expanded={more} onclick={() => { more = !more; }}>{more ? "Hide details" : "Show details"}<i class:up={more}><Icon name="down" size={15} /></i></button></p>
  {#if more}
    <div class="facts" transition:expand={{ duration: 260 }}>
      {#if facts.length}<dl>{#each facts as { n, what } (what)}<div><dt>{what}</dt><dd>{n.toLocaleString("en-US")}</dd></div>{/each}</dl>{/if}
      <p>{runtimeClient.mode === "http" ? "It runs on your own machine." : "It runs in this browser. What you write stays on this device."}</p>
      <div class="go">{#if able}<button type="button" class="look" data-catch onclick={() => openNeuron(null)}>Look at its neurons</button>{/if}<About topic="language-model" text="How a language model works" /></div>
    </div>
  {/if}
  <div class="coming" in:fadeIn><ReadingData small /></div>
</div>

<style>
  .who { padding-top: var(--name-top); }
  h2 { margin: 0; color: var(--ink); font: 600 var(--name-size)/1.06 var(--display); letter-spacing: -0.02em; text-wrap: balance; }
  p { margin: 14px 0 0; color: var(--ink2); font: 500 17px/26px var(--text); text-wrap: pretty; }
  button { border: 0; font: 500 15px/22px var(--text); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  button:active { scale: 0.98; }
  .more { position: relative; display: inline; margin: -3px -8px -3px -3px; padding: 2px 6px 3px; border-radius: 13px; background: none; color: var(--ink3); white-space: nowrap; }
  .more::after { content: ""; position: absolute; inset: -9px 0; }
  .more i { display: inline-block; height: 15px; margin-left: 4px; vertical-align: -2px; line-height: 0; transition: rotate var(--glide) var(--ease); }
  .more .up { rotate: 180deg; }
  /* (What is over its first line is inside of it, where it opens with it.) */
  .facts { display: flow-root; }
  dl { display: flex; flex-wrap: wrap; gap: 6px 36px; margin: 18px 0 0; }
  dl div { display: flex; flex-direction: column-reverse; }
  dt { color: var(--ink2); font: 500 14px/20px var(--text); }
  dd { margin: 0; color: var(--ink); font: 600 24px/30px var(--display); font-variant-numeric: tabular-nums; }
  .facts p { margin-top: 14px; font-size: 15px; line-height: 22px; }
  .go { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 16px; margin-top: 14px; }
  .go :global(.about) { margin-left: 0; }
  .look { height: 40px; padding: 0 18px; border-radius: 20px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); color: var(--ink); }
  @media (hover: hover) { .more:hover, .look:hover { color: var(--ink); background: var(--wash); } }
  @media (max-width: 559px) { p { font-size: 16px; line-height: 24px; margin-top: 10px; } }
  @media (max-height: 560px) { p { margin-top: 4px; font-size: 15px; line-height: 22px; } dl { margin-top: 8px; } .facts p, .go { margin-top: 8px; } }
  @media (max-height: 380px) { .who > p { display: none; } }
</style>
