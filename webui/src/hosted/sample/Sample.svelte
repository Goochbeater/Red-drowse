<script lang="ts">
  // A recorded reply that can be read and turned the way the app does it: what there is to try before a model is on the
  // device. Every number and every other way it goes is recorded (sea.ts); nothing runs. It is drawn as it was chosen to be
  // (Simple or Technical, light or lines), so it is also the example of what that choice changes.
  import { onMount } from "svelte";
  import { IconButton, Segmented, fadeIn, rise } from "@stdlogits/logprob";
  import Reply from "@stdlogits/drowse/webui/panels/simple/Reply.svelte";
  import Instead from "@stdlogits/drowse/webui/panels/reading/Instead.svelte";
  import Layers from "@stdlogits/drowse/webui/panels/reading/Layers.svelte";
  import River from "@stdlogits/drowse/webui/lib/river/River.svelte";
  import { sheet } from "@stdlogits/drowse/webui/lib/ink/change";
  import { pictures, type Scene } from "@stdlogits/drowse/webui/lib/river/stage.svelte";
  import { options, stretches, type Option } from "@stdlogits/drowse/webui/lib/simple/word";
  import { formatTokenDisplay } from "@stdlogits/drowse/webui/lib/simple/wordReplace";
  import { asked, first, model, pushesOf, rungsOf, shape, wayOf, type Way } from "./sea";
  import Grid from "./Grid.svelte";
  import Odds from "./Odds.svelte";
  import Pushed from "./Pushed.svelte";

  let { technical = false, onseen }: { technical?: boolean; /** Whether it is being looked at. */ onseen?: (seen: boolean) => void } = $props();

  type Tab = "instead" | "layers" | "neurons";
  const TABS: { value: Tab; label: string }[] = [{ value: "instead", label: "Instead" }, { value: "layers", label: "Layers" }, { value: "neurons", label: "Neurons" }];
  let host: HTMLElement, w = $state(0), stage: HTMLElement | null = $state(null), pw = $state(0), ph = $state(0);
  let way = $state.raw<Way>(first), at = $state(10), tab = $state<Tab>("instead"), scene = $state<Scene | null>(null), guess = $state<string | null>(null), seen = $state(false), reply: Reply | null = $state(null);
  const narrow = $derived(w < 820);

  // The one river on a page stands where one is looking: here only while most of this is in view.
  onMount(() => { const watch = new IntersectionObserver(([one]) => { seen = one.isIntersecting; onseen?.(seen); }, { threshold: 0.3 }); watch.observe(host); return () => watch.disconnect(); });

  $effect(() => { if (seen) pictures.take(shape); });

  const token = $derived(way.tokens[Math.min(at, way.tokens.length - 1)]), word = $derived(formatTokenDisplay(token.text));
  /** Words after the one that was changed were written, but not looked into. */
  const after = $derived(way !== first && at > way.from), own = $derived(way === first);
  const odds = $derived.by(() => {
    const { list, rest, whole } = options(token, null, 8), kept = list.filter((option) => option.chosen || after || (option.p >= 0.03 && (wayOf(at, option) || first.tokens[at]?.tokenId === option.id)));
    return { list: kept, whole, rest: rest + list.reduce((sum, option) => sum + (kept.includes(option) ? 0 : option.p), 0) };
  });
  const shown = $derived<Tab>(after || (tab === "neurons" && !own && at === way.from) ? "instead" : tab);
  const rungs = $derived(shown === "layers" || technical ? rungsOf(at) : []);
  const settled = $derived(rungs.length ? stretches(rungs, token.text).settled : null);
  const before = $derived(way.tokens.slice(Math.max(0, at - 24), at).map(({ text }) => text).join(""));
  const words = $derived(way.tokens.flatMap(({ text }, i) => (text.trim() ? [i] : [])));

  function pick(option: Option): void { const next = first.tokens[at]?.tokenId === option.id ? first : wayOf(at, option); if (next) way = next; }
  function look(option: Option | null): void { if (!technical) reply?.swap(at, option?.text ?? null); }
  function step(by: number): void { const to = words[words.indexOf(at) + by]; if (to !== undefined) at = to; }
  function keys(event: KeyboardEvent): void { if (event.key === "ArrowLeft" || event.key === "ArrowRight") { event.preventDefault(); step(event.key === "ArrowRight" ? 1 : -1); } }
  const said = $derived(after ? "What else could have stood here." : shown === "layers" ? (settled !== null ? `It settled on this at layer ${settled}.` : "Undecided up to the last layer.") : shown === "neurons" ? "What pushed for it, and against it." : "Press another word to go that way.");
</script>

<div bind:this={host} bind:clientWidth={w} class="sample" class:narrow class:technical>
  <div class="talk">
    <p class="asked"><span>{asked}</span></p>
    <Reply bind:this={reply} tokens={way.tokens} node={way.id} pressed={at} parts={own ? null : way.from} onpress={(i) => { at = i; }} />
    <div class="under">
      <span>{model}, recorded in Drowse</span>
      {#if !own}<button type="button" class="dw-quiet" in:rise onclick={() => { at = way.from; way = first; }}>Back to its first reply</button>{/if}
    </div>
  </div>
  {#if technical}
    <div class="odds" in:fadeIn><Odds {token} at={at} total={way.tokens.length} {settled} still={after} can={(id, text) => !after && Boolean(first.tokens[at]?.tokenId === id || wayOf(at, { id, text, p: 0, chosen: false }))} onpick={(id, text) => pick({ id, text, p: 0, chosen: false })} /></div>
    <div class="grid" in:fadeIn><Grid upto={own ? first.tokens.length : way.from} {at} onpick={(i) => { at = i; }} /></div>
  {:else}
    <!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
    <section class="read" aria-label="Reading of “{word.trim()}”" onkeydown={keys} in:fadeIn>
      <header>
        <div class="top">
          <h3 aria-live="polite" aria-label={word.trim()}><span use:sheet.says={(guess !== null ? formatTokenDisplay(guess).trim() : word.trim()) || word}></span></h3>
          <div class="ends"><IconButton icon="left" label="The word before" disabled={at <= words[0]} onclick={() => step(-1)} /><IconButton icon="right" label="The word after" disabled={at >= words.at(-1)!} onclick={() => step(1)} /></div>
        </div>
        <p>{said}</p>
        <div class="tabs" class:off={after}><Segmented label="Ways to read this word" options={TABS} value={shown} onchange={(value) => { tab = value; }} /></div>
      </header>
      <div bind:this={stage} bind:clientWidth={pw} bind:clientHeight={ph} class="picture">
        {#if pw}
          {#if seen}<River bind:scene edge={narrow ? { left: 24, top: 12, right: 24, bottom: 12 } : { left: 30, top: 24, right: 26, bottom: 20 }} />{/if}
          {#if shown === "instead"}<div class="view" in:fadeIn={{ duration: 160 }}><Instead w={pw} h={ph + 62} {narrow} {scene} {before} list={odds.list} rest={odds.rest} whole={odds.whole} still={after} written={false} onpick={pick} onwrite={() => {}} onover={look} /></div>
          {:else if shown === "layers"}<div class="view" in:fadeIn={{ duration: 160 }}><Layers w={pw} h={ph} {narrow} {scene} {rungs} word={token.text} {settled} waiting={false} onlayer={(text) => { guess = text; }} /></div>
          {:else}<div class="view" in:fadeIn={{ duration: 160 }}><Pushed w={pw} h={ph} {narrow} {scene} list={pushesOf(at)} /></div>{/if}
        {/if}
      </div>
    </section>
  {/if}
</div>

<style>
  .sample { display: grid; grid-template-columns: minmax(0, 0.86fr) minmax(0, 1fr); gap: 0 clamp(32px, 6vw, 88px); align-items: start; }
  .talk { display: grid; gap: 22px; }
  .asked { display: flex; justify-content: flex-end; margin: 0; }
  .asked span { max-width: 88%; padding: 11px 18px; border-radius: 22px; border-bottom-right-radius: 7px; background: color-mix(in oklab, var(--tint) 13%, var(--wash)); color: var(--ink); font: 400 16.5px/25px var(--text); }
  .talk :global(.reply) { font-size: 19px; line-height: 32px; }
  .under { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; min-height: 44px; color: var(--ink3); font: var(--type-small); }
  .read { display: grid; min-width: 0; }
  header { position: relative; z-index: 1; display: grid; gap: 4px; }
  .top { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  h3 { min-width: 0; margin: 0; overflow: hidden; color: var(--ink); font: 600 clamp(28px, 3.1vw, 44px)/1.15 var(--display); letter-spacing: -0.015em; white-space: nowrap; text-overflow: ellipsis; padding-bottom: 0.06em; }
  .ends { flex: none; display: flex; gap: 6px; }
  header p { margin: 0; color: var(--ink2); font: 500 16px/24px var(--text); }
  .tabs { margin-top: 10px; transition: opacity var(--glide) var(--ease), visibility var(--glide) var(--ease); }
  .off { visibility: hidden; opacity: 0; }
  .picture { position: relative; height: 372px; margin-top: 22px; }
  .view { position: absolute; inset: 0; }
  .grid { grid-column: 1 / -1; min-width: 0; margin-top: 28px; }
  .narrow { grid-template-columns: minmax(0, 1fr); gap: 24px 0; }
  .narrow .talk { gap: 16px; }
  .narrow .talk :global(.reply) { font-size: 17px; line-height: 28px; }
  .narrow .picture { height: 340px; margin-top: 14px; }
  .narrow .tabs :global(.seg) { display: flex; }
  .narrow .tabs :global(.seg button) { flex: 1; }
  .narrow .grid { margin-top: 0; }
</style>
