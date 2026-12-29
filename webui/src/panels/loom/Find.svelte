<script lang="ts">
  // Finding a passage: by what it says, or by the mark or the note that was put on it. What is found stays lit in the loom
  // and the rest goes dim, so where it lies is seen before anything is pressed.
  import { onMount, tick } from "svelte";
  import { Icon, IconButton, fadeOut, rise } from "@stdlogits/logprob";
  import type { Place } from "../../lib/simple/place";
  import type { Passage } from "../../lib/loom/delta";

  let { place, right, foot, passages, onfound, ongo, onsee, onclose }: {
    place: Place;
    /** Where the loom's room ends. */
    right: number;
    /** How much of the bottom the field takes. */
    foot: number;
    passages: readonly Passage[];
    /** What was found, and the words it was found by. */
    onfound: (keys: ReadonlySet<string> | null, words: string) => void;
    /** Read on from it. (`at`: where in its text the words are, if they are there.) */
    ongo: (one: Passage, at: number) => void;
    /** Only look at it: the arrow keys go through what was found. */
    onsee: (one: Passage, at: number) => void;
    onclose: () => void;
  } = $props();

  let field: HTMLInputElement, list = $state<HTMLElement | null>(null), text = $state(""), at = $state(0);
  const MOST = 40;
  const want = $derived(text.trim().toLowerCase());
  const marked = $derived(passages.filter(({ starred, note }) => starred || note));
  const found = $derived(want ? passages.filter((one) => one.text.toLowerCase().includes(want) || one.note.toLowerCase().includes(want) || (one.steered ?? "").toLowerCase().includes(want)) : marked);
  $effect(() => { onfound(want || marked.length ? new Set(found.map(({ key }) => key)) : null, want); at = 0; });
  const within = (one: Passage) => (want ? one.text.toLowerCase().indexOf(want) : -1);

  /** The piece of a passage around what was looked for. */
  function piece(one: Passage): [string, string, string] {
    const flat = one.text.replace(/\s+/g, " "), i = want ? flat.toLowerCase().indexOf(want) : -1;
    if (i < 0) return [one.note || flat.slice(0, 90), "", ""];
    const from = Math.max(0, i - 28);
    return [`${from ? "…" : ""}${flat.slice(from, i)}`, flat.slice(i, i + want.length), flat.slice(i + want.length, i + want.length + 60)];
  }
  function key(event: KeyboardEvent): void {
    if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); onclose(); return; }
    const by = event.key === "ArrowDown" ? 1 : event.key === "ArrowUp" ? -1 : 0;
    if (by && found.length) { event.preventDefault(); at = (at + by + Math.min(MOST, found.length)) % Math.min(MOST, found.length); onsee(found[at], within(found[at])); void tick().then(() => list?.querySelector(".at")?.scrollIntoView({ block: "nearest" })); }
    if (event.key === "Enter" && found[at]) { event.preventDefault(); ongo(found[at], within(found[at])); }
  }
  onMount(() => field.focus({ preventScroll: true }));
</script>

<div data-catch class="find keep" class:whole={place.narrow} style:right="{place.w - right + (place.narrow ? 12 : 24)}px" style:top="{place.top + 6}px" style:--most="{Math.max(80, place.h - place.top - foot - 82)}px" in:rise={{ y: -6 }} out:fadeOut role="search">
  <div class="field"><Icon name="search" size={16} /><input bind:this={field} bind:value={text} onkeydown={key} placeholder="Find a passage" aria-label="Find a passage" autocomplete="off" spellcheck="false" /><IconButton icon="close" label="Close (Esc)" onclick={onclose} /></div>
  {#if found.length}
    {#if !want}<p>Marked</p>{/if}
    <ul bind:this={list}>
      {#each found.slice(0, MOST) as one, i (one.key)}
        {@const [a, b, c] = piece(one)}
        <li><button type="button" class:at={i === at && want !== ""} onclick={() => { at = i; ongo(one, within(one)); }}>{#if one.starred}<Icon name="star" size={13} />{/if}<span>{a}{#if b}<mark>{b}</mark>{/if}{c}</span></button></li>
      {/each}
    </ul>
    {#if found.length > MOST}<p>and {found.length - MOST} more</p>{/if}
  {:else}<p>{want ? "Nothing says that." : "Marks and notes are listed here once there are some."}</p>{/if}
</div>

<style>
  .find { position: absolute; z-index: 24; display: grid; width: 340px; padding: 6px; border-radius: 26px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(var(--pane-blur)) saturate(var(--pane-sat)); backdrop-filter: blur(var(--pane-blur)) saturate(var(--pane-sat)); cursor: default; }
  .whole { left: 12px; width: auto; }
  .field { display: flex; align-items: center; gap: 10px; padding-left: 14px; color: var(--ink3); }
  input { flex: 1; min-width: 0; height: 40px; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); }
  input::placeholder { color: var(--ink3); opacity: 1; }
  ul { display: grid; max-height: min(46vh, 380px, var(--most)); margin: 2px 0 -6px; padding: 0 0 6px; overflow-y: auto; overscroll-behavior: contain; list-style: none; scrollbar-width: thin; border-radius: 0 0 20px 20px; -webkit-mask-image: linear-gradient(#000 calc(100% - 26px), transparent); mask-image: linear-gradient(#000 calc(100% - 26px), transparent); }
  li:last-child { padding-bottom: 14px; }
  li button { display: flex; gap: 8px; width: 100%; padding: 9px 14px; border: 0; border-radius: 16px; background: none; color: var(--ink2); font: 400 14.5px/21px var(--text); text-align: left; cursor: pointer; }
  li button :global(svg) { flex: none; margin-top: 4px; color: var(--tint); }
  li span { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow: hidden; overflow-wrap: anywhere; }
  .at { background: color-mix(in oklab, var(--tint) 11%, transparent); color: var(--ink); }
  @media (hover: hover) { li button:hover { background: color-mix(in oklab, var(--tint) 7%, transparent); color: var(--ink); } }
  mark { background: none; color: color-mix(in oklab, var(--tint) 80%, var(--ink)); font-weight: 600; }
  p { margin: 0; padding: 6px 14px 8px; color: var(--ink3); font: var(--type-small); }
</style>
