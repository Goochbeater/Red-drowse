<script lang="ts">
  // Steering. The tree is a wishing tree: a neuron is taken in hand here and a red ribbon tied to it, to hold it open or shut while
  // Daughter writes.
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { director, yields } from "./director.svelte";
  import Flower from "./Flower.svelte";
  import { dyed } from "./kinds";
  import { BLOSSOMS, curled, named, neuron, pageOf, short, word } from "./neurons";
  import { talk } from "./talk.svelte";
  import { tongue } from "./tongue.svelte";
  import { FIRST, seek, wish } from "./wish.svelte";

  let { onagain }: { onagain: () => void } = $props();

  let query = $state("");
  const one = $derived(wish.n === null ? null : neuron(wish.n)!), want = $derived(wish.want);
  const tied = $derived(talk.tied), found = $derived(query.trim() ? seek(query) : FIRST.filter((n) => !tied.some((of) => of.n === n)));
  /** The verse that could be written again: the last, if it wasn't written under just these ribbons. */
  const last = $derived(talk.turns.at(-1)), same = $derived(JSON.stringify(last?.its.at(-1)?.tied ?? []) === JSON.stringify(tied));

  const said = (want: number) => (want > 0 ? `Raised, ${Math.round(want * 100)}%` : want < -0.98 ? "Ablated" : want < 0 ? `Lowered, ${Math.round(-want * 100)}%` : "As it is");
  const tells = (want: number, bare: boolean) =>
    want > 0 ? `Its activation is raised at every character.${bare ? "" : " The page also favors characters that activate it, and keeps the best of up to 48 drafts."}`
    : want < 0 ? `Its activation is ${want < -0.98 ? "ablated" : "lowered"} at every character.${bare ? "" : " The page also avoids characters that activate it, and keeps the best of up to 48 drafts."}`
    : "Pull the ribbon toward either end to raise or lower its activation in the next verse.";
  function pull(event: Event) {
    let to = Number((event.target as HTMLInputElement).value);
    // (The middle is where it is let go, and is easily found.)
    if (Math.abs(to) < 0.09) to = 0;
    talk.tie(wish.n!, to);
  }
  $effect(() => { const { n } = wish; untrack(() => director.raiseUp(n === null ? [] : [n])); return () => director.raiseUp([]); });
</script>

{#snippet row(n: number, want: number)}
  {@const of = neuron(n)!}
  <button type="button" class="unit" onclick={() => { wish.n = n; }} onpointerenter={() => director.raiseUp([n])} onpointerleave={() => director.raiseUp([])}>
    <Flower {n} size={70} />
    <span class="fires">{curled(short(tongue.label(of.fires)))}</span>
    <span class="meta">{#if want}<i class="bow" aria-hidden="true"></i>{said(want)}{:else}{named(n)}, {n < BLOSSOMS ? "an MLP neuron" : "an attention neuron"}{/if}</span>
  </button>
{/snippet}

<aside class="ribbons" aria-label="Steering" out:fade={yields()}>
  <header>
    {#if one}<button type="button" class="back" onclick={() => { if (wish.back) wish.close(); else wish.n = null; }}><span aria-hidden="true">‹</span> {wish.back ? "Back" : "All neurons"}</button>{:else}<h2>Steering</h2>{/if}
    <button type="button" class="close" aria-label="Close" onclick={() => wish.close()}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.500 6.200C10 10 13.500 13.700 17.600 17.700M17.700 6.300C14 9.800 10 13.900 6.300 17.800" /></svg></button>
  </header>
  {#if one}
    {#key wish.n}
      <div class="hand" style:--own={dyed(one.kind, theme.mode === "dark")} out:fade={yields()}>
        <Flower n={wish.n!} size={148} open={0.5 + want / 2} />
        <div class="about">
          <p class="fires">{curled(short(tongue.label(one.fires)))}</p>
          {#if one.leans}<p class="leans">Its activation makes these likelier: {#if tongue.english}<b>{[...new Set([...one.leans].map(word))].join(", ")}</b>{:else}<span lang="zh-Hant">{one.leans}</span>{/if}</p>{/if}
          <p class="meta">{wish.n! < BLOSSOMS ? "An MLP neuron" : "An attention neuron"}, <a href={pageOf(wish.n!)} target="_blank" rel="noopener">{named(wish.n!)} on Neuron Lens</a></p>
        </div>
        <div class="pull" style:--own={dyed(one.kind, theme.mode === "dark")}>
          <input type="range" min="-1" max="1" step="0.02" value={want} aria-label="Its activation" aria-valuetext={said(want)} oninput={pull} style:--at={(want + 1) / 2} />
          <p class="ends" aria-hidden="true"><span>Ablated</span><span class="now">{want > -0.98 ? said(want) : ""}</span><span>Raised</span></p>
        </div>
        <!-- (As high as its longest words, so that nothing under it moves as they change.) -->
        <div class="says"><p class="kept" aria-hidden="true">{tells(-0.5, false)}</p>{#key tells(want, talk.bare)}<p out:fade={yields()}>{tells(want, talk.bare)}</p>{/key}</div>
        <label class="bare" class:off={!want}><input type="checkbox" checked={talk.bare} onchange={(event) => talk.set({ bare: event.currentTarget.checked })} />Only change the activation</label>
        <div class="then">
          {#if last?.its.length && (want || !same)}<button type="button" class="seal-button" disabled={same} onclick={onagain} out:fade={yields()}>Ask again</button>{/if}
          {#if want}<button type="button" class="plain" onclick={() => talk.tie(wish.n!, 0)} out:fade={yields()}>Untie it</button>{/if}
        </div>
      </div>
    {/key}
  {:else}
    <div class="all" out:fade={yields()}>
      <p class="says">Tie a ribbon to a neuron to raise or lower its activation while Daughter writes. Choose one here, or press a flower on the tree.</p>
      <input class="seek" type="search" bind:value={query} placeholder="Moon, home, snow" aria-label="Find a neuron" autocomplete="off" spellcheck="false" enterkeyhint="search" />
      <div class="list">
        {#if !query.trim()}{#each tied as { n, want } (n)}{@render row(n, want)}{/each}{/if}
        {#each found as n (n)}{@render row(n, query.trim() ? tied.find((of) => of.n === n)?.want ?? 0 : 0)}{:else}{#if query.trim()}<p class="none">No neuron matches that.</p>{/if}{/each}
      </div>
    </div>
  {/if}
</aside>

<style>
  .ribbons { display: grid; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
  .all { display: grid; grid-template-rows: auto auto minmax(0, 1fr); min-height: 0; margin: 0 -10px; padding: 0 10px; }
  header { display: flex; align-items: center; justify-content: space-between; min-height: 48px; }
  h2 { margin: 0; font: var(--type-title); letter-spacing: -.01em; }
  .back { display: inline-flex; align-items: baseline; gap: 8px; height: 40px; margin-left: -12px; padding: 0 14px 0 12px; border: 0; border-radius: var(--brushed); background: none; color: var(--ink2); font: var(--type-control); line-height: 40px; cursor: pointer; transition: background-color .2s, color .2s, opacity .2s; }
  .back span { font-size: 22px; line-height: 1; }
  .close { display: grid; place-items: center; width: 40px; height: 44px; padding: 0; border: 0; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: none; color: var(--ink3); cursor: pointer; transition: background-color .2s, color .2s, opacity .2s; }
  .says { margin: 4px 0 14px; color: var(--ink3); font: var(--type-meta); text-wrap: pretty; }
  .seek { width: 100%; height: 48px; padding: 0 18px; border: 0; border-radius: var(--brushed); outline: none; background: color-mix(in srgb, var(--card) 84%, transparent); box-shadow: inset 0 0 0 1px var(--line); color: var(--ink); font: 400 18px/28px var(--serif); caret-color: var(--red); -webkit-appearance: none; appearance: none; transition: box-shadow .25s; }
  .seek:focus-visible { outline: none; }
  /* (Over a keyboard there is only room for what is found.) */
  :global(.daughter.keyed) .all .says { display: none; }
  .seek:focus { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--red) 55%, var(--line)); }
  .seek::placeholder { color: var(--ink3); opacity: 1; }
  .seek::-webkit-search-cancel-button { display: none; }
  .list { overflow: hidden auto; margin: 2px -10px 0; padding: 8px 0 18px; overscroll-behavior: contain; scrollbar-width: none; mask-image: linear-gradient(transparent, #000 12px, #000 calc(100% - 34px), transparent); }
  .list::-webkit-scrollbar { display: none; }
  .unit { display: grid; grid-template-columns: 74px minmax(0, 1fr); grid-template-rows: auto auto; align-content: center; column-gap: 12px; width: 100%; min-height: 78px; padding: 2px 12px 2px 4px; border: 0; border-radius: 20px 24px 19px 25px / 24px 20px 25px 19px; background: none; color: var(--ink); text-align: left; cursor: pointer; transition: background-color .2s, opacity .2s; animation: soak .5s var(--soak) backwards; }
  .unit > :global(.flower) { grid-row: 1 / 3; align-self: center; justify-self: center; transition: rotate .6s var(--soak); }
  .unit .fires { align-self: end; font: 400 17px/22px var(--serif); text-wrap: pretty; }
  .meta { display: flex; align-items: center; gap: 7px; margin: 0; color: var(--ink3); font: var(--type-meta); }
  .bow { width: 9px; height: 13px; background: var(--stamp); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% 72%, 0 100%); }
  .none { margin: 14px 12px; color: var(--ink2); font: italic 400 17px/26px var(--serif); }

  /* (Where there is little height it all goes by together.) */
  @media (max-height: 760px) {
    .all { display: block; overflow: hidden auto; padding-top: 4px; overscroll-behavior: contain; scrollbar-width: none; mask-image: linear-gradient(transparent, #000 10px, #000 calc(100% - 34px), transparent); }
    .all::-webkit-scrollbar { display: none; }
    .list { overflow: visible; mask-image: none; }
  }

  .hand { display: grid; grid-template-columns: 148px minmax(0, 1fr); grid-auto-rows: max-content; align-content: start; gap: 4px 20px; overflow: hidden auto; margin: 0 -10px; padding: 0 10px 12px; scrollbar-width: none; }
  .hand > :global(.flower) { margin-left: -8px; animation: soak .5s var(--soak); }
  .about { align-self: center; display: grid; gap: 7px; }
  .about p { margin: 0; }
  .about .meta { display: block; }
  .about .fires { font: 400 20px/27px var(--serif); text-wrap: pretty; }
  .leans { color: var(--ink2); font: var(--type-meta); }
  .leans b { color: var(--ink); font: 400 17px/23px var(--serif); }
  .bare { grid-column: 1 / -1; display: flex; align-items: center; gap: 12px; min-height: 40px; color: var(--ink2); font: var(--type-meta); cursor: pointer; }
  .bare input { flex: none; width: 18px; height: 18px; margin: 0; border: 1.4px solid var(--ink3); border-radius: 4px 5px 4px 5px / 5px 4px 5px 4px; background: transparent; appearance: none; cursor: pointer; transition: background-color .35s, border-color .35s, box-shadow .35s; }
  .bare input:checked { border-color: var(--red); background: var(--red); box-shadow: inset 0 0 0 2.5px var(--paper); }
  .leans span { color: var(--ink); font: 400 18px/24px var(--chinese); letter-spacing: .12em; white-space: nowrap; }
  .meta a { color: var(--red); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--red) 35%, transparent); text-underline-offset: 4px; }
  .pull, .hand .says, .then { grid-column: 1 / -1; }
  .hand .says { display: grid; margin: 6px 0 0; }
  .hand .says p { grid-area: 1 / 1; margin: 0; }
  .hand .says .kept { visibility: hidden; }

  .ends { display: grid; grid-template-columns: 1fr auto 1fr; margin: 3px 0 0; color: var(--ink3); font: var(--type-meta); }
  .ends span:last-child { text-align: right; }
  .ends .now { color: var(--ink); }
  .then { display: flex; align-items: center; gap: 8px; min-height: 50px; margin-top: 4px; }
  .seal-button, .plain { height: 44px; padding: 0 20px; border: 0; font: var(--type-control); cursor: pointer; transition: background-color .2s, color .2s, opacity .35s; }
  :is(.all, .hand) { grid-area: 2 / 1; }
  .back, h2, .all, .about, .pull, .hand .says p, .then button { animation: soak .4s var(--soak); }
  .bare { transition: opacity .4s var(--soak), filter .4s var(--soak); }
  .bare.off { opacity: 0; filter: blur(5px); visibility: hidden; transition: opacity .17s, filter 0s .17s, visibility 0s .17s; }
  .seal-button { border-radius: 7px 5px 8px 5px; background: var(--stamp); color: #fff9f0; box-shadow: inset 0 0 0 2px var(--stamp), inset 0 0 0 3px #fbebd5b0; }
  .seal-button:disabled { opacity: .4; cursor: default; }
  .plain { border-radius: var(--brushed); background: none; color: var(--ink2); }
  .plain:first-child { margin-left: -20px; }
  @keyframes soak { from { opacity: 0; filter: blur(5px); } }
  @container look (max-width: 430px) {
    .hand { grid-template-columns: 112px minmax(0, 1fr); gap: 2px 12px; }
    .hand > :global(.flower) { width: 118px !important; height: 118px !important; }
    .about .fires { font: 400 18px/24px var(--serif); }
    header { min-height: 44px; }
    h2 { font: 400 25px/32px var(--serif); }
  }
  @media (hover: hover) {
    .close:hover, .back:hover, .plain:hover { background: var(--wash); color: var(--ink); }
    .unit:hover { background: var(--wash); }
    .unit:hover > :global(.flower) { rotate: 12deg; }
    .seal-button:enabled:hover { background: color-mix(in srgb, var(--stamp) 88%, #000); }
  }
</style>
