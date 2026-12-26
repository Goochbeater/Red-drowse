<script lang="ts">
  // The recorded reply's lens grid: what every layer would have said (rows, the last on top) in the place of every token
  // (columns), shaded by how likely it held it. The first layers aren't the R lens's to read: what they had taken in, by the
  // S lens, stands there without a shade.
  import { onMount } from "svelte";
  import { tokenParts } from "@stdlogits/logprob";
  import { strengthOf } from "@stdlogits/drowse/webui/lib/lensGrid";
  import { css, ramp } from "@stdlogits/drowse/webui/lib/river/colour";
  import { night, onNight } from "@stdlogits/drowse/webui/lib/night";
  import { depth, first, rungsOf } from "./sea";

  let { upto, at, onpick }: { /** How many of the columns still hold. */ upto: number; at: number; onpick: (at: number) => void } = $props();
  const { tokens } = first;
  let scroller: HTMLElement, dark = $state(night());
  onMount(() => onNight(() => { dark = night(); }));
  const columns = first.tokens.map((_, i) => rungsOf(i)), rows = Array.from({ length: depth }, (_, i) => depth - 1 - i);
  const say = (text: string) => { const { lead, text: own, empty } = tokenParts(text); return empty ? "∅" : `${lead ? "" : ""}${own}`; };
  // (It stops at a column's edge, so no word is cut in two beside the layers.)
  $effect(() => {
    const all = scroller.querySelectorAll<HTMLElement>("thead th"), first = all[1].offsetLeft, wide = all[2].offsetLeft - first, held = Math.floor((scroller.clientWidth - first) / wide);
    scroller.scrollTo({ left: Math.max(0, at - Math.floor(held / 2)) * wide, behavior: "smooth" });
  });
  const blind = columns[0].filter(({ trust }) => trust === 0).length;
</script>

<h3>What each layer would have said<span>R lens; the S lens below layer {blind}</span></h3>
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div bind:this={scroller} class="scroll" role="region" aria-label="What each layer would have said in the place of each token" tabindex="0">
  <table>
    <thead><tr><th scope="col">layer</th>{#each tokens as token, i (i)}<th scope="col" class:at={i === at} class:past={i > upto}><button type="button" onclick={() => onpick(i)} disabled={i > upto}>{say(token.text)}</button></th>{/each}</tr></thead>
    <tbody>
      {#each rows as layer (layer)}
        <tr><th scope="row">{layer}</th>{#each columns as rungs, i (i)}{@const { top, trust, read } = rungs[layer]}{@const best = top[0]}<td class:at={i === at} class:past={i > upto} class:took={trust === 0} class:own={trust > 0 && best?.text === tokens[i].text} style:background={trust > 0 && best ? css(ramp(layer / (depth - 1), dark), strengthOf(best.p, "probability") * (dark ? 0.62 : 0.5)) : undefined}>{trust > 0 ? (best ? say(best.text) : "") : say(read[0]?.text ?? "")}</td>{/each}</tr>
      {/each}
    </tbody>
  </table>
</div>

<style>
  h3 { display: flex; flex-wrap: wrap; align-items: baseline; gap: 2px 14px; margin: 0 0 10px; color: var(--ink); font: var(--type-head); }
  h3 span { color: var(--ink3); font: var(--type-meta); }
  .scroll { overflow-x: auto; scrollbar-width: none; border-radius: var(--r-col); outline-offset: 4px; }
  table { border-spacing: 1px; font: 500 11.5px/18px var(--text); }
  th { color: var(--ink3); font-weight: 500; }
  tbody th, thead th:first-child { position: sticky; left: 0; z-index: 1; min-width: 34px; padding-right: 8px; background: var(--paper); text-align: end; font-variant-numeric: tabular-nums; }
  thead th { padding: 0; }
  thead button { box-sizing: border-box; display: block; width: 74px; height: 28px; padding: 0 5px; overflow: hidden; border: 0; border-radius: 4px; background: none; color: var(--ink); font: 600 12px/28px var(--text); text-align: start; white-space: nowrap; text-overflow: ellipsis; cursor: pointer; }
  thead .at button { background: color-mix(in oklab, var(--tint) 24%, var(--paper)); }
  td { box-sizing: border-box; max-width: 74px; width: 74px; height: 18px; padding: 0 5px; overflow: hidden; border-radius: 3px; color: var(--ink2); white-space: nowrap; text-overflow: ellipsis; }
  .own { color: var(--ink); font-weight: 650; }
  .took { color: var(--ink3); }
  td.at { border-radius: 0; box-shadow: inset 2px 0 var(--tint), inset -2px 0 var(--tint); }
  .past { opacity: 0.25; }
  @media (hover: hover) { thead button:not(:disabled):hover { background: var(--wash); } }
</style>
