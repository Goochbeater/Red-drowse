<script lang="ts">
  // Which of its drafts are shown, how Daughter samples, when the tree's flowers open, who puts it into English, and what goes on a picture.
  import { fade } from "svelte/transition";
  import { album } from "./album.svelte";
  import { bloom } from "./bloom.svelte";
  import { careful } from "./careful.svelte";
  import { director, yields } from "./director.svelte";
  import { SAMPLER } from "./neurons";
  import { talk } from "./talk.svelte";
  import { tongue } from "./tongue.svelte";
  import { view } from "./view.svelte";

  /** As OpenAI's page has them, but for how many are written at a time. */
  const FIRST = { wind: 0.85, longest: 80, seed: null, ways: 6 };
  const same = $derived(talk.wind === FIRST.wind && talk.longest === FIRST.longest && talk.seed === null && talk.ways === FIRST.ways);
  function blow(to: number) { const more = to > talk.wind; talk.set({ wind: to }); if (more) director.gust(); }
  let typed = $state(talk.seed === null ? "" : String(talk.seed));
  function seeds() { const digits = typed.replace(/\D/g, "").slice(0, 10); typed = digits; talk.set({ seed: digits ? Math.min(4294967295, Number(digits)) : null }); }

  /** The newest verse, if nothing was steering it: then its seed is all there is to it. */
  const drawn = $derived.by(() => { const one = talk.turns.at(-1)?.its[0]; return one?.seed !== undefined && one.wind && !one.tied?.length ? one : null; });

  careful.look();
  const mb = (bytes: number) => Math.round(bytes / 1e6).toLocaleString("en"), part = $derived(careful.all ? careful.got / careful.all : 0);
  const WHY = {
    room: "This browser doesn’t have enough room for it. It needs 1.1 GB.",
    network: "The connection dropped. You can resume where it stopped.",
    broken: "The file arrived damaged and has been deleted. Try again.",
    graphics: "This computer’s graphics card couldn’t run it.",
    elsewhere: "It is being downloaded in another tab.",
    taken: "Another Drowse tab is using the graphics card.",
  };
</script>

{#snippet slide(name: string, says: string, value: number, [least, most, step]: readonly [number, number, number], set: (to: number) => void)}
  <label class="row pull twig"><span>{name}</span><output>{says}</output><input type="range" min={least} max={most} {step} {value} aria-valuetext={says} oninput={(event) => set(Number(event.currentTarget.value))} style:--at={(value - least) / (most - least)} /></label>
{/snippet}

<aside class="settings" aria-label="Settings" out:fade={yields()}>
  <header>
    <h2>Settings</h2>
    <button type="button" class="close" aria-label="Close" onclick={() => { view.more = null; }}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" aria-hidden="true"><path d="M6.500 6.200C10 10 13.500 13.700 17.600 17.700M17.700 6.300C14 9.800 10 13.900 6.300 17.800" /></svg></button>
  </header>
  <div class="text">
    <section>
      <h3>Answers</h3>
      <div class="choices" role="radiogroup" aria-label="Which draft is shown">
        <label><input type="radio" name="answers" checked={talk.heeds} onchange={() => talk.set({ heeds: true })} /><b>Choose from many drafts</b><span>Daughter drafts verses for about a third of a second, and the page shows the ones that fit your line best.</span></label>
        <label><input type="radio" name="answers" checked={!talk.heeds} onchange={() => talk.set({ heeds: false })} /><b>Show the first drafts</b><span>These often have little to do with your line.</span></label>
      </div>
    </section>

    <section>
      <h3>Sampling</h3>
      {@render slide("Temperature", talk.wind.toFixed(2), talk.wind, [0.1, 1.6, 0.05], blow)}
      {@render slide("Longest verse", `${talk.longest} characters`, talk.longest, [8, 160, 8], (longest) => talk.set({ longest }))}
      {@render slide("Verses at a time", String(talk.ways), Math.min(12, talk.ways), [1, 12, 1], (ways) => talk.set({ ways }))}
      <label class="row seed"><span>First seed</span><input type="text" inputmode="numeric" name="search-seed" bind:value={typed} oninput={seeds} placeholder="Random" autocomplete="off" spellcheck="false" /></label>
      <p>{#if drawn}The newest verse used seed <button type="button" class="link" aria-label={`Use seed ${drawn.seed}`} onclick={() => { typed = String(drawn.seed); seeds(); }}>{drawn.seed}</button> at temperature {drawn.wind!.toFixed(2)}.{" "}{/if}With a seed set, the page shows that seed’s verse. The same text, seed and temperature give the same verse on <a href={SAMPLER} target="_blank" rel="noopener">OpenAI’s own page</a>.{#if !same}{" "}<button type="button" class="link" onclick={() => { talk.set(FIRST); typed = ""; }}>Reset</button>{/if}</p>
    </section>

    <section>
      <h3>Flowers</h3>
      <div class="two" role="radiogroup" aria-label="When the flowers open wide">
        <label><input type="radio" name="flowers" checked={!bloom.all} onchange={() => bloom.keep(false)} /><b>When they fire</b></label>
        <label><input type="radio" name="flowers" checked={bloom.all} onchange={() => bloom.keep(true)} /><b>Always</b></label>
      </div>
      <p>Each flower on the tree is one of Daughter’s 256 MLP neurons, with layer 0 on the lower branch and layer 1 on the upper. It opens wide when its neuron reaches 30% of its highest activation in the verse. {matchMedia("(hover: hover)").matches ? "Point at" : "Press"} a word to see which fired for it, or press a flower to steer with it.</p>
    </section>

    {#if tongue.english}
      <section>
        <h3>English</h3>
        {#if careful.able}
          <div class="choices" role="radiogroup" aria-label="Translator">
            <label><input type="radio" name="tongue" checked={!careful.wanted} onchange={() => careful.choose(false)} /><b>Small translator</b><span>Mozilla’s, trained further on Daughter’s own verses. Runs in any browser.</span></label>
            <label><input type="radio" name="tongue" checked={careful.wanted} onchange={() => careful.choose(true)} /><b>Large translator</b><span>Hy-MT2, a 1.8-billion-parameter language model that Tencent trained only to translate. It reads the whole verse first.</span></label>
          </div>
          <div class="under">
            {#if careful.state === "fetching" || careful.state === "opening" && careful.wanted}
              <div class="thread" role="progressbar" aria-label={careful.state === "fetching" ? "Downloading" : "Getting ready"} aria-valuemin="0" aria-valuemax="100" aria-valuenow={Math.round(part * 100)}><i style:width={`${part * 100}%`}></i></div>
              <p class="count">{#if careful.state === "fetching"}{mb(careful.got)} of {mb(careful.all)} MB <button type="button" onclick={() => careful.stop()}>Stop</button>{:else}Getting ready{/if}</p>
            {:else if careful.wanted && (careful.state === "none" || careful.state === "part")}
              <button type="button" class="get" onclick={() => careful.fetch()}>{careful.state === "part" ? `Resume, ${mb(careful.all - careful.got)} MB left` : "Download it, 1.1 GB"}</button>
              {#if careful.state === "part"}<button type="button" onclick={() => careful.forget()}>Delete the part that arrived</button>{:else}<p class="count">It stays in this browser until you remove it.</p>{/if}
            {:else if careful.state === "ready" || careful.state === "here"}
              <button type="button" onclick={() => careful.forget()}>Remove it from this browser</button>
            {/if}
            {#if careful.why}<p class="why" role="status">{WHY[careful.why]}</p>{/if}
          </div>
        {/if}
        <p>The translator is a separate model. Many of Daughter’s lines can be read two ways, and the translator picks one. What you write in English is translated into the 382 characters Daughter knows. When they can’t say it exactly, the page shows what Daughter read.</p>
      </section>
    {/if}

    <section>
      <h3>Shared pictures</h3>
      <div class="two">
        <label><input type="checkbox" checked={album.english ?? tongue.english} onchange={(event) => album.set({ english: event.currentTarget.checked })} /><b>English</b></label>
        <label><input type="checkbox" checked={album.address} onchange={(event) => album.set({ address: event.currentTarget.checked })} /><b>Address</b></label>
      </div>
    </section>
  </div>
</aside>

<style>
  .settings { display: grid; grid-template-rows: auto minmax(0, 1fr); height: 100%; min-height: 0; }
  header { display: flex; align-items: center; justify-content: space-between; min-height: 48px; }
  h2 { margin: 0; font: var(--type-title); letter-spacing: -.01em; }
  h3 { margin: 0 0 6px; color: var(--ink); font: var(--type-head); }
  .close { display: grid; place-items: center; width: 40px; height: 44px; padding: 0; border: 0; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: none; color: var(--ink3); cursor: pointer; transition: background-color .2s, color .2s, opacity .2s; }
  .text { overflow: hidden auto; margin: 0 -12px; padding: 10px 12px 26px; overscroll-behavior: contain; scrollbar-width: none; mask-image: linear-gradient(transparent, #000 14px, #000 calc(100% - 30px), transparent); }
  .text::-webkit-scrollbar { display: none; }
  section + section { margin-top: 22px; }
  p { margin: 8px 0 0; max-width: 60ch; color: var(--ink2); font: 400 16px/24px var(--serif); text-wrap: pretty; }
  .row { display: grid; grid-template-columns: 136px minmax(0, 1fr) 112px; align-items: center; gap: 0 14px; min-height: 44px; margin: 0; color: var(--ink); font: 400 17px/24px var(--serif); }
  .row output { grid-column: 3; grid-row: 1; min-width: 44px; color: var(--ink2); text-align: right; white-space: nowrap; font-variant-numeric: lining-nums tabular-nums; }
  .row input[type="range"] { grid-column: 2; grid-row: 1; }
  .seed input { grid-column: 2 / 4; justify-self: end; width: 9.5em; height: 40px; padding: 0 14px; border: 0; border-radius: var(--brushed); outline: none; background: color-mix(in srgb, var(--card) 84%, transparent); box-shadow: inset 0 0 0 1px var(--line); color: var(--ink); font: 400 17px/24px var(--serif); font-variant-numeric: lining-nums tabular-nums; text-align: right; caret-color: var(--red); transition: box-shadow .25s; }
  .seed input:focus-visible { outline: none; }
  .seed input:focus { box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--red) 55%, var(--line)); }
  .seed input::placeholder { color: var(--ink3); opacity: 1; }
  .two { display: flex; flex-wrap: wrap; gap: 0 30px; }
  .two label { display: flex; align-items: center; gap: 12px; min-height: 44px; cursor: pointer; }
  .choices { display: grid; gap: 10px; }
  .choices label { display: grid; grid-template-columns: 22px minmax(0, 1fr); column-gap: 12px; max-width: 60ch; cursor: pointer; }
  b { color: var(--ink); font: 400 17px/26px var(--serif); }
  .choices span { grid-column: 2; color: var(--ink2); font: 400 16px/24px var(--serif); text-wrap: pretty; }
  /* The mark by each is a seal: an outline until it is the one. */
  input:is([type="radio"], [type="checkbox"]) { flex: none; width: 18px; height: 18px; margin: 4px 0 0; border: 1.4px solid var(--ink3); border-radius: 4px 5px 4px 5px / 5px 4px 5px 4px; background: transparent; appearance: none; cursor: pointer; transition: background-color .35s, border-color .35s, box-shadow .35s; }
  .two input { margin: 0 !important; }
  input:is([type="radio"], [type="checkbox"]):checked { border-color: var(--red); background: var(--red); box-shadow: inset 0 0 0 2.5px var(--paper); }
  .under { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 16px; margin-left: 34px; }
  .under p { margin: 0; }
  .count { display: flex; align-items: center; gap: 14px; color: var(--ink3); font-variant-numeric: tabular-nums; }
  .why { flex-basis: 100%; color: var(--red); }
  .thread { position: relative; flex-basis: 100%; max-width: 420px; height: 9px; margin: 12px 0 0; }
  .thread::before { content: ""; position: absolute; inset: 4px 0 auto; height: 1px; background: var(--line); }
  .thread i { position: absolute; left: 0; top: 3.500px; height: 2px; border-radius: 2px; background: var(--red); transition: width .25s linear; }
  .thread i::after { content: ""; position: absolute; right: -4px; top: -3.500px; width: 9px; height: 9px; border-radius: 9px 2px 9px 2px; background: var(--red); rotate: 45deg; }
  .under button { min-height: 44px; margin: 0 -10px; padding: 0 10px; border: 0; border-radius: var(--brushed); background: none; color: var(--red); font: 400 17px/26px var(--serif); cursor: pointer; transition: background-color .2s, opacity .2s; }
  .under .get { margin: 8px 0 0; padding: 0 18px; border: 1px solid color-mix(in srgb, var(--red) 40%, transparent); }
  a, .link { color: var(--red); text-decoration: underline; text-decoration-color: color-mix(in srgb, var(--red) 35%, transparent); text-underline-offset: 4px; }
  .link { padding: 0; border: 0; background: none; font: inherit; cursor: pointer; }
  @container look (max-width: 430px) {
    .row { grid-template-columns: minmax(0, 1fr) auto; min-height: 40px; }
    .row output { grid-column: 2; }
    .row input[type="range"] { grid-column: 1 / -1; grid-row: 2; }
    .seed input { grid-column: 2; }
    h2 { font: 400 25px/32px var(--serif); }
    header { min-height: 44px; }
  }
  @media (max-height: 520px) { h2 { font: 400 25px/32px var(--serif); } header { min-height: 44px; } }
  @media (hover: hover) { .close:hover { background: var(--wash); color: var(--ink); } .under button:hover { background: var(--wash); } :is(a, .link):hover { text-decoration-color: var(--red); } }
</style>
