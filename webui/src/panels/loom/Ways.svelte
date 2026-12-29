<script lang="ts">
  // What can be written from the passage in hand: how many ways on, how long each of them, from here or from the end of
  // every branch. How much that is stands on the button before anything is asked for; while it is being written, how far
  // it has come, and a way to stop it.
  import { untrack } from "svelte";
  import { IconButton, Segmented, fadeIn, reducedMotion } from "@stdlogits/logprob";
  import { effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { MOST, held, progress, stop, ways, write, type Long } from "../../lib/loom/ways.svelte";

  let { narrow, tight = false, round = false, onall, onfind, onround }: { narrow: boolean; /** One row, and no room in it for everything. */ tight?: boolean; /** The loom is on its ball. */ round?: boolean; /** On a phone what the loom is looked at with stands here too. */ onall?: () => void; onfind?: () => void; onround?: () => void } = $props();
  const HOW: { value: Long; label: string }[] = [{ value: "short", label: "Short" }, { value: "long", label: "Long" }, { value: "whole", label: "Full" }];
  const FULL = 8;
  let shown = $state.raw(progress());
  // (Between one of them and the next nothing is written for a moment.)
  $effect(() => { const now = progress(); if (now) { tell(now); return; } const soon = setTimeout(() => tell(null), 260); return () => clearTimeout(soon); });
  const at = $derived(shown), n = $derived(ways.count), less = $derived(narrow || tight);
  /** (A base model answers nothing: it goes on with what is there.) */
  const base = $derived(effectiveRawMode());
  const here = $derived(held.part ? (n > 1 ? `${n}${less ? "" : " ways"} from here` : "Go on from here") : held.asks && !base ? (n > 1 ? (less ? `${n} answers` : `Answer ${n} ways`) : "Answer it") : held.whole && base ? (n > 1 ? `${n} other ways` : "Another way") : held.whole ? (n > 1 ? (less ? `${n} others` : `${n} other answers`) : "Another answer") : n > 1 ? `Go on ${n} ways` : "Go on");
  const many = $derived(held.ends.length), all = $derived(Math.min(MOST, many * Math.max(1, Math.min(n, Math.floor(MOST / Math.max(1, many))))));
  /** On a phone there is room for one of the two: seen whole it is about all of it, seen near about what is in hand. */
  const both = $derived(many > 1 && !less), whole = $derived(less && held.far && many > 1);

  // (On a phone it is a row less while they are written: what stands over it follows.)
  let own: HTMLElement, high = 0;
  function tell(next: ReturnType<typeof progress>): void { high = own?.offsetHeight ?? 0; shown = next; }
  const writes = $derived(at !== null);
  $effect(() => {
    void writes;
    untrack(() => { const to = own.offsetHeight; if (high && Math.abs(to - high) > 2) own.animate([{ height: `${high}px`, overflow: "clip" }, { height: `${to}px`, overflow: "clip" }], { duration: reducedMotion() ? 1 : 220, easing: "cubic-bezier(.3,0,.1,1)" }); });
  });
</script>

<div bind:this={own} class="ways" class:narrow class:tight>
  {#if at}
    <p class="at" in:fadeIn role="status"><b>Writing {at.at} of {at.of}</b></p>
    <span class="end">
      {#if at.of > at.at}<button type="button" onclick={() => stop()}>Next one</button>{/if}
      <button type="button" class="go" onclick={() => stop(true)}>Stop</button>
    </span>
  {:else}
    <label class="many" data-tip="How many ways to write">
      <span class="dots" aria-hidden="true">{#each { length: FULL } as _, i (i)}<i class:on={i < n}></i>{/each}</span>
      <span class="n">{n} {n === 1 ? "way" : "ways"}</span>
      <input type="range" min="1" max={FULL} step="1" bind:value={ways.count} aria-label="How many ways" aria-valuetext="{n} {n === 1 ? 'way' : 'ways'}" />
    </label>
    {#if narrow}<span class="eye">{#if !round && onfind}<IconButton icon="search" label="Find a passage" onclick={onfind} />{/if}{#if !round}<IconButton icon="focus" label="See all of it" onclick={onall} />{/if}{#if onround}<IconButton icon="globe" label={round ? "Back to the map" : "See it on a globe"} pressed={round} onclick={onround} />{/if}</span>{/if}
    <Segmented label="How long each is" options={HOW} value={ways.long} onchange={(long: Long) => { ways.long = long; }} />
    <span class="end">
      {#if both}<button type="button" disabled={genStatus.active} data-tip="{all} passages, one after another" onclick={() => write(held.ends)}>All {many} branches</button>{/if}
      {#if whole}<button type="button" class="go" disabled={genStatus.active} onclick={() => write(held.ends)}>All {many} branches</button>
      {:else}<button type="button" class="go" disabled={!held.from || genStatus.active} onclick={() => { if (held.from) write([held.from]); }}>{here}</button>{/if}
    </span>
  {/if}
</div>

<style>
  .ways { box-sizing: border-box; display: flex; align-items: center; gap: 6px 14px; padding: 0 0 6px 10px; color: var(--ink2); font: var(--type-control); }
  .at { margin: 0; color: var(--ink); font-variant-numeric: tabular-nums; }
  .many { position: relative; display: flex; align-items: center; gap: 10px; height: 40px; cursor: pointer; }
  .dots { display: flex; }
  .dots i { display: grid; place-items: center; width: 13px; height: 40px; }
  .dots i::before { content: ""; width: 7px; height: 7px; border-radius: 50%; background: var(--way); transition: background-color var(--glide) var(--ease), scale var(--glide) var(--ease); }
  .dots .on::before { background: var(--tint); scale: 1.24; }
  .n { min-width: 48px; color: var(--ink); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .many input { position: absolute; left: 0; top: 0; width: 104px; height: 100%; margin: 0; opacity: 0; cursor: pointer; touch-action: pan-y; }
  .many:has(input:focus-visible) .dots { border-radius: 10px; outline: 2px solid var(--tint); }
  .end { display: flex; gap: 6px; margin-left: auto; }
  .end button { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: var(--wash2); color: var(--ink); font: inherit; font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; transition: background-color var(--glide) var(--ease), color var(--glide) var(--ease), scale var(--fast) var(--ease); }
  .end button:active:not(:disabled) { scale: 0.97; }
  .end .go { background: var(--ink); color: var(--paper); }
  .end button:disabled { background: var(--wash2); color: var(--ink-off); cursor: default; }
  .eye { display: flex; gap: 4px; margin-left: auto; }
  .narrow { flex-wrap: wrap; padding-left: 8px; }
  .narrow :global(.seg) { margin-left: -4px; }
  .narrow:not(:has(.at)) .end { flex: 1; }
  .narrow:not(:has(.at)) .end button { flex: 1; padding: 0 8px; }
  .tight { gap: 6px 8px; }
  .tight .n { display: none; }
  .tight :global(.seg button) { padding: 0 11px; }
  .tight .end button { padding: 0 14px; }
  /* (Wide enough to stand in one row after all.) */
  .narrow.tight { flex-wrap: nowrap; }
  .narrow.tight:not(:has(.at)) .end { flex: none; margin-left: 0; }
  .narrow.tight .eye { margin: 0 auto; }
  @media (max-width: 400px) { .narrow :global(.seg button) { padding-inline: 12px; } }
  @media (max-width: 359px) { .narrow .n { display: none; } }
</style>
