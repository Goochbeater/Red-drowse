<script lang="ts">
  // How Daughter came to the character that is chosen, in four paintings (plants.ts).
  import { onMount, untrack } from "svelte";
  import { fade } from "svelte/transition";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { Brush } from "./brush";
  import { chosen } from "./chosen.svelte";
  import { director, still, yields } from "./director.svelte";
  import Strand from "./Strand.svelte";
  import { dyed } from "./kinds";
  import { LETTERS } from "./mind/letters";
  import Flower from "./Flower.svelte";
  import { curled, fitted, gloss, named, neuron, short } from "./neurons";
  import { PLANTS, ROW, headTone, nth, painted, share, type Painting, type Plant } from "./plants";
  import { tongue } from "./tongue.svelte";

  let { onbranch, onflower }: { onbranch: (turn: number, at: number, id: number, from: HTMLElement) => void; onflower: (n: number) => void } = $props();

  const found = $derived(chosen.found), of = $derived(found?.of ?? null), plant = $derived(chosen.plant), light = $derived(theme.mode === "dark" ? "night" as const : "day" as const);
  const entry = $derived(of ? gloss(LETTERS[of.id]) : undefined), lead = $derived(of?.neurons[0]?.n ?? null);
  const tone = $derived(dyed(lead === null ? 5 : neuron(lead)!.kind, light === "night"));

  let room = $state<HTMLElement>(), canvas = $state<HTMLCanvasElement>();
  let size = $state.raw<[number, number]>([0, 0]), painting = $state.raw<Painting>({ strokes: [], notes: [] });
  let brush: Brush | null = null;
  let last: { plant: Plant; light: string; size: unknown; english: boolean } | null = null;
  $effect(() => {
    if (!of || !found || !size[0]) return;
    const { english } = tongue, next = painted(plant, of, found.ids, found.at, size[0], size[1] - (plant === "orchid" ? foot() : 0), light, english), same = last?.plant === plant, now = same && last!.light !== light, fits = same && last!.size !== size;
    last = { plant, light, size, english };
    untrack(() => { painting = next; brush?.paint(next.strokes, now || still(), chosen.swift, fits); });
  });
  /** How much of the painting's foot is taken up by the key to the heads, where that stands on it. */
  function foot() { const key = page!.querySelector<HTMLElement>(".heads"); return key && key.offsetLeft + key.offsetWidth > room!.offsetLeft ? Math.max(0, room!.offsetTop + room!.offsetHeight - key.offsetTop + 6) : 0; }
  onMount(() => {
    try { brush = new Brush(canvas!, still()); } catch { /* the notes stand by themselves */ }
    const fit = () => { const { clientWidth, clientHeight } = room!; if (clientWidth === size[0] && clientHeight === size[1]) return; brush?.resize(clientWidth, clientHeight); size = [clientWidth, clientHeight]; };
    const watch = new ResizeObserver(() => { fit(); see(); });
    watch.observe(room!);
    watch.observe(page!);
    fit();
    return () => { watch.disconnect(); brush?.destroy(); };
  });

  const shown = $derived(of ? of.neurons.slice(0, Math.max(1, Math.floor((size[1] - 4) / ROW))) : []);
  /** Where there is more of it under its foot, it goes into a mist there. */
  let page = $state<HTMLElement>(), goes = $state(false);
  // (Not by how much there is to scroll: what is written on a painting is still on its way to its place when that is asked.)
  const see = () => { goes = page!.lastElementChild!.getBoundingClientRect().bottom > page!.getBoundingClientRect().bottom + 8; };
  $effect(() => { void [painting, shown, plant]; see(); });
  /** A note that isn't in another painting pales where it is. (Not when all of the painting goes: it goes with that.) */
  const leaves = (_: HTMLElement, key: string) => { const own = !painting.notes.some((one) => one.key === key); return { duration: own && !still() ? (chosen.swift ? 90 : 170) : 0, css: own ? (t: number) => `opacity: ${t}` : undefined }; };
  /** How much of its chance a neuron was, by how much of it is gone without. */
  const lost = (without: number) => 1 - without / (of?.p || 1);
</script>

<aside class="reading" class:goes aria-label="How it came to this character" bind:this={page} onscroll={see} out:fade={yields()}>
  {#if of}
    <header>
      <Strand ids={chosen.verse} at={chosen.spot?.at ?? found!.i} {tone} onpick={(at) => { if (chosen.spot) void chosen.read(chosen.spot.turn, at); }} />
      <div class="gist">{#key found}<p class:swift={chosen.swift} out:fade={chosen.swift ? { duration: 0 } : yields()}><span class="roman">{entry ? [entry[0], tongue.english ? "" : entry[1]].filter(Boolean).join(", ") : ""}</span><span class="odds">{share(of.p)} likely, ranked {nth(of.ranks[4])}</span></p>{/key}</div>
      <button type="button" class="close" aria-label="Close" onclick={() => chosen.close()}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.500 6.200C10 10 13.500 13.700 17.600 17.700M17.700 6.300C14 9.800 10 13.900 6.300 17.800" /></svg></button>
    </header>
    <div class="plants" role="tablist" aria-label="Ways to read it">
      {#each PLANTS as { plant: one, letter, name } (one)}<button type="button" role="tab" aria-selected={plant === one} onclick={() => { chosen.plant = one; }}><span class="chop" lang="zh-Hant" aria-hidden="true">{letter}</span>{name}</button>{/each}
    </div>
    <!-- (As high as the longest of the four, so that nothing under it moves from one tab to another.) -->
    <div class="says">{#each PLANTS as { says } (says)}<p class="kept" aria-hidden="true">{says}</p>{/each}{#key plant}<p out:fade={yields()}>{PLANTS.find((one) => one.plant === plant)!.says}</p>{/key}</div>
  {/if}
  <div class="room" role="tabpanel" bind:this={room}>
    <canvas bind:this={canvas} aria-hidden="true"></canvas>
    {#if of}
      {#key plant}
        <div class="notes" class:plum={plant === "plum"} class:low={painting.low} class:swift={chosen.swift} out:fade={yields()}>
          {#if plant === "plum"}
            {#each shown as { n, without }, i (n)}
              {@const one = neuron(n)!}
              <button type="button" class="unit" aria-label="{named(n)}, {short(tongue.label(one.fires))}" style:top="{ROW * i}px" style:--at="{0.35 + i * 0.09}s" onclick={() => onflower(n)} onpointerenter={() => director.raiseUp([n])} onpointerleave={() => director.raiseUp([])}>
                <span class="bloom" style:--much={0.66 + 0.34 * Math.sqrt(lost(without))}><Flower {n} size={78} /></span>
                <span class="fires" {@attach fitted(curled(short(tongue.label(one.fires))))}></span>
                <span class="much">{named(n)}<i></i>{share(without)} if ablated</span>
              </button>
            {/each}
          {:else}
            {#each painting.notes as { key, x, y, size: large, text, word, as, own, tip, id, under, petal, at } (key)}
              {#if as === "end"}<span out:leaves|global={key} class="note end" style:left="{x}px" style:top="{y}px" style:--at="{at}s">{text}{#if under}<small>{under}</small>{/if}</span>
              {:else if plant === "chrysanthemum"}<button out:leaves|global={key} type="button" class="note letter" class:own lang="zh-Hant" disabled={own} style:left="{x}px" style:top="{y}px" style:font-size="{large}px" style:--at="{at}s" data-tip={tip} data-tip-title={gloss(LETTERS[id!])?.[word ? 0 : 1] || undefined} data-petal={petal?.map((one) => one.toFixed(2)).join(" ")} onclick={(event) => onbranch(found!.turn, found!.i, id!, event.currentTarget)}>{#if word}<b lang="en">{word}</b><small>{#if text}<i>{text}</i>{/if}{under}</small>{:else}<span class="own-letter">{text}</span><small>{under}</small>{/if}</button>
              {:else if word}<span out:leaves|global={key} class="note {as} said" class:own class:over={as === "letter"} style:left="{x}px" style:top="{y}px" style:font-size="{large}px" style:--at="{at}s" data-tip={tip} data-tip-title={id === undefined ? undefined : gloss(LETTERS[id])?.[2]}><b>{word}</b>{#if text}<i lang="zh-Hant">{text}</i>{/if}</span>
              {:else}<span out:leaves|global={key} class="note {as}" class:own lang="zh-Hant" style:left="{x}px" style:top="{y}px" style:font-size="{large}px" style:--at="{at}s" data-tip={tip} data-tip-title={id === undefined ? undefined : gloss(LETTERS[id])?.[1]}>{text}</span>{/if}
            {/each}
          {/if}
        </div>
      {/key}
    {/if}
  </div>
  {#if plant === "orchid"}
    <p class="heads" out:fade={yields()}>
      {#each [0, 1] as layer (layer)}<span class="layer">Layer {layer}</span>{#each [0, 1] as head (head)}<span><i style:background={headTone(layer * 2 + head, light)}></i>head {head}</span>{/each}{/each}
      {#if painting.copied}<span class="copied"><i style:background={headTone(4, light)}></i>copy head, {share(painting.copied)}</span>{/if}
    </p>
  {/if}
</aside>

<style>
  .reading { display: grid; grid-template-columns: minmax(0, 1fr); grid-template-rows: auto auto auto minmax(226px, 1fr); height: calc(100% + 8px); min-height: 0; margin: -8px -10px 0; padding: 8px 10px 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; }
  .reading::-webkit-scrollbar { display: none; }
  .reading.goes { mask-image: linear-gradient(#000 calc(100% - 46px), transparent); }
  header { position: relative; }
  .gist { display: grid; }
  header p { grid-area: 1 / 1; animation: soak .35s var(--soak); display: flex; align-items: baseline; justify-content: center; gap: 0 14px; margin: 2px 0 0; }
  .roman { font: italic 400 19px/25px var(--serif); }
  header p.swift { animation: none; }
  .swift .note, .swift .unit { animation-duration: .16s; animation-delay: 0s; }
  .swift .note { transition-duration: .22s; }
  .odds { color: var(--ink3); font: var(--type-meta); }
  .close { position: absolute; right: -6px; top: -8px; display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: none; color: var(--ink3); cursor: pointer; transition: background-color .2s, color .2s, opacity .2s; }
  .plants { display: flex; flex-wrap: wrap; justify-content: center; gap: 2px; margin: 12px 0 0; }
  .plants button { display: flex; align-items: center; gap: 8px; height: 40px; padding: 0 12px 0 10px; border: 0; border-radius: var(--brushed); background: none; color: var(--ink2); font: var(--type-control); white-space: nowrap; cursor: pointer; transition: background-color .3s, color .3s, opacity .2s; }
  .plants [aria-selected="true"] { background: var(--wash2); color: var(--ink); }
  .says { display: grid; margin: 10px 8px 8px; text-align: center; color: var(--ink3); font: var(--type-meta); }
  .says p { grid-area: 1 / 1; margin: 0; text-wrap: balance; animation: soak .4s var(--soak); }
  .says .kept { visibility: hidden; animation: none; }
  .room { grid-area: 4 / 1; position: relative; min-height: 0; }
  .room > canvas { position: absolute; inset: 0; width: 100%; height: 100%; }
  .notes { position: absolute; inset: 0; }
  .note { position: absolute; translate: -50% -50%; display: grid; justify-items: center; color: var(--ink); font-family: var(--chinese); line-height: 1; white-space: nowrap; animation: soak .45s var(--at) var(--soak) both; transition: left .62s cubic-bezier(.45, 0, .2, 1), top .62s cubic-bezier(.45, 0, .2, 1), color .3s, opacity .2s; }
  .note.leaf { color: #fffaf0; }
  .note.faint { color: var(--ink2); }
  .note.letter.own { color: var(--red); }
  .note.end { translate: 0 -50%; justify-items: start; color: var(--ink2); font: var(--type-meta); }
  /* In English the word is what is read, and its character stands small by it, or under it. */
  .note b { font: 400 1em/1.15 var(--serif); }
  .note i { font: 400 .84em/1.15 var(--chinese); }
  .note.said { display: flex; align-items: baseline; gap: .28em; }
  .note.said i { opacity: .92; }
  .note.over { display: grid; gap: 0; }
  .note.over i { font-size: 15px; }
  .note.letter small i { margin-right: 5px; font-size: 14px; line-height: 18px; }
  .note small { color: var(--ink3); font: 400 14px/18px var(--serif); font-variant-numeric: lining-nums tabular-nums; }
  .note.end small { font-family: var(--serif); }
  button.note { padding: 5px 8px 3px; border: 0; border-radius: 14px; background: none; gap: 3px; cursor: pointer; }
  button.note:disabled { cursor: inherit; }
  .low button.note { display: flex; align-items: baseline; gap: 6px; padding: 2px 6px; }
  .low button.note::after { content: ""; position: absolute; inset: -8px 0; }
  .unit { transition: top .3s var(--soak), opacity .2s; position: absolute; left: 0; right: 0; height: 74px; padding: 0; border: 0; background: none; text-align: left; cursor: pointer; display: grid; grid-template-columns: 92px minmax(0, 1fr); grid-template-rows: auto auto; align-content: center; column-gap: 8px; color: var(--ink); border-radius: 16px; animation: soak .5s var(--at) var(--soak) both; }
  .bloom { grid-row: 1 / 3; align-self: center; justify-self: end; margin: -6px 0; scale: var(--much); transition: scale .4s var(--soak), rotate .6s var(--soak); }
  .fires { align-self: end; overflow: hidden; text-wrap: balance; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; font: 400 17px/22px var(--serif); }
  .much i { display: inline-block; width: 12px; }
  .much { white-space: nowrap; color: var(--ink3); font: var(--type-meta); font-variant-numeric: lining-nums tabular-nums; }
  .heads { grid-area: 4 / 1; align-self: end; animation: soak .45s var(--soak); display: grid; grid-template-columns: repeat(4, auto); justify-content: center; gap: 2px 18px; margin: 6px 0 0; color: var(--ink3); font: var(--type-meta); }
  .heads span { display: flex; align-items: center; gap: 7px; white-space: nowrap; }
  .heads .layer { grid-column: 1; }
  .heads .copied { grid-area: 1 / 4 / 3; margin-left: 8px; animation: daughter-soak .5s .9s var(--soak) both; }
  .heads i { width: 17px; height: 6px; border-radius: 80% 20% 70% 30% / 60% 40% 60% 40%; }
  @keyframes soak { from { opacity: 0; filter: blur(5px); } }
  :global(:root[data-theme="dark"]) .note.leaf { color: #17202a; }
  :global(:root[data-theme="dark"]) .note.leaf.own { color: #fffaf0; }
  @media (prefers-color-scheme: dark) { :global(:root:not([data-theme])) .note.leaf { color: #17202a; } :global(:root:not([data-theme])) .note.leaf.own { color: #fffaf0; } }
  @container look (max-width: 505px) {
    .plants { display: grid; grid-template-columns: repeat(4, 1fr); margin: 8px -6px 0; }
    .plants button { display: grid; justify-items: center; gap: 5px; height: 58px; padding: 7px 2px 6px; font: 400 15px/18px var(--serif); }
    .says { margin: 8px 0 6px; }
    /* (Clear of the way out.) */
    .reading :global(.strand) { margin-inline: 32px; }
    .note.end { font: 400 14px/17px var(--serif); }
    .note.end small { line-height: 17px; }
    .heads { gap: 0 14px; font-size: 14px; }
  }
  /* A low window beside the sheets: its ways in one row, and what is painted as low as it can be. */
  @media (min-width: 600px) and (min-height: 521px) and (max-height: 640px) {
    .reading { --strand: 64px; grid-template-rows: auto auto auto minmax(198px, 1fr); }
    .says { margin-block: 5px 4px; }
    .note.end { line-height: 16px; }
    .note.end small { line-height: 16px; }
    .reading:has(.plum) { grid-template-rows: auto auto auto minmax(226px, 1fr); }
    @container look (min-width: 340px) and (max-width: 505px) {
      .plants { display: flex; flex-wrap: nowrap; justify-content: space-between; gap: 0; margin: 8px -8px 0; }
      .plants button { display: flex; align-items: center; gap: 5px; height: 42px; padding: 0 7px 0 6px; }
    }
  }
  @container look (max-width: 330px) { .heads { gap: 0 10px; } .heads .copied { grid-area: auto / 1 / auto / -1; justify-content: center; margin: 0; } }
  /* Lying down, the painting stands beside the rest. */
  @media (min-width: 600px) and (max-height: 520px), (min-width: 540px) and (max-height: 420px) {
    .reading { grid-template: "head room" auto "plants room" auto "says room" minmax(0, 1fr) / minmax(0, 5fr) minmax(0, 6fr); column-gap: 30px; }
    header { grid-area: head; }
    .close { right: calc(-120% - 26px); z-index: 2; }
    .plants { grid-area: plants; display: grid; grid-template-columns: repeat(4, 1fr); margin: 10px 0 0; }
    .plants button { display: grid; justify-items: center; gap: 5px; height: 58px; padding: 7px 2px 6px; font: 400 15px/18px var(--serif); }
    .says { grid-area: says; }
    .note.end { font: 400 14px/17px var(--serif); }
    .room { grid-area: room; }
    /* (Clear of the way out.) */
    .unit { right: 34px; }
    .heads { grid-area: says; align-self: end; justify-content: center; margin-bottom: 6px; }
  }
  @media (hover: hover) {
    .close:hover { background: var(--wash); color: var(--ink); }
    .plants button:hover { color: var(--ink); }
    .plants [aria-selected="false"]:hover { background: var(--wash); }
    button.note:not(:disabled):hover { background: var(--wash); }
    .unit:hover .bloom { rotate: 14deg; }
    .unit:hover .fires { text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--red) 45%, transparent); text-underline-offset: 4px; }
  }
</style>
