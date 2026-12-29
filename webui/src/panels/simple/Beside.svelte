<script lang="ts">
  // What stands beside the chat: a word's reading, or the steering. On a wide window it lies on the page itself, with no
  // card around it. On a narrow one it comes up as a sheet, which can be pulled down again by its head.
  import { onMount, type Snippet } from "svelte";
  import { ease, fadeOut, reducedMotion, sheetIn } from "@stdlogits/logprob";
  import { containTab, focusOpener, returnFocus } from "../../lib/focusTrap";
  import type { Place } from "../../lib/simple/place";

  let { place, label, foot = 0, onclose, head, picture }: {
    place: Place;
    label: string;
    /** What stands at its foot takes this much. */
    foot?: number;
    onclose: () => void;
    head: Snippet;
    /** What is under its head, told how much room there is. */
    picture: Snippet<[w: number, h: number]>;
  } = $props();

  let host: HTMLElement, high = $state(118), pull = $state(0), pulling = $state(false);
  const side = $derived(place.narrow ? 20 : 0);
  const wide = $derived(place.read.right - place.read.left), tall = $derived(place.read.bottom - place.read.top);
  const top = $derived(high + (place.narrow ? 12 : 24)), bottom = $derived((place.narrow ? 16 : 8) + foot);

  onMount(() => {
    if (!place.narrow) return;
    const opener = focusOpener();
    host.focus({ preventScroll: true });
    return () => returnFocus(opener, null, host);
  });
  const slide = (_node: Element): { duration: number; css: (t: number, u: number) => string; easing?: (t: number) => number } => (reducedMotion() ? { duration: 120, css: (t) => `opacity: ${t}` } : place.narrow ? { duration: 360, easing: ease, css: (_t, u) => `translate: 0 calc(${u * 100}% + ${(1 - u) * pull}px)` } : { duration: 280, easing: ease, css: (t, u) => `opacity: ${t}; translate: ${u * 18}px 0` });

  /** One gives way to the other: it is gone before the next is read, where both stand in the same place. The page too has moved over by then. */
  const enter = (node: Element) => ({ ...slide(node), delay: place.narrow ? 0 : document.querySelectorAll(".beside").length > 1 ? 90 : reducedMotion() ? 0 : 130 });
  const leave = (node: Element) => (place.narrow ? slide(node) : fadeOut(node));

  let from: { y: number; at: number; id: number } | null = null;
  function down(event: PointerEvent): void { if (place.narrow && event.pointerType !== "mouse" && !(event.target as Element).closest("button, input, a")) from = { y: event.clientY, at: event.timeStamp, id: event.pointerId }; }
  function drag(event: PointerEvent): void {
    if (!from || event.pointerId !== from.id) return;
    const by = event.clientY - from.y;
    if (!pulling && by > 6) { pulling = true; (event.currentTarget as Element).setPointerCapture(event.pointerId); }
    if (pulling) pull = Math.max(0, by);
  }
  function up(event: PointerEvent): void {
    if (from && pulling && (pull > tall * 0.28 || pull / Math.max(1, event.timeStamp - from.at) > 0.6)) onclose(); else pull = 0;
    from = null;
    pulling = false;
  }

  /** Where the last press began. */
  let pressed = { x: 0, y: 0 };
  /** Over the chat a press on nothing puts it away; a word, the header and whatever else can be pressed still answer.
   *  (An iPhone sends no click for a press on nothing.) */
  function away(event: PointerEvent): void {
    const on = event.target as Element;
    if (!place.narrow || !host || host.contains(on) || Math.hypot(event.clientX - pressed.x, event.clientY - pressed.y) > 8) return;
    if (!on.closest?.("button, a, input, textarea, select, [data-w], [role='dialog'], [role='menu'], [role='status'], [role='alert']")) onclose();
  }
</script>

<svelte:window onpointerdown={(event) => { pressed = { x: event.clientX, y: event.clientY }; }} onpointerup={away} />

<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<section bind:this={host} class="beside" data-catch={place.narrow ? "" : undefined} class:over={place.narrow} class:pulling role={place.narrow ? "dialog" : "region"} aria-label={label} tabindex="-1"
  style:left="{place.read.left}px" style:top="{place.read.top}px" style:width="{wide}px" style:height="{tall}px" style:--past="{place.narrow ? place.read.left : 0}px" style:translate={pull ? `0 ${pull}px` : undefined}
  onkeydown={(event) => { if (place.narrow && host) containTab(event, host); }} in:enter out:leave>
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <header bind:clientHeight={high} onpointerdown={down} onpointermove={drag} onpointerup={up} onpointercancel={up}>{#if place.narrow}<i class="grab" aria-hidden="true"></i>{/if}{@render head()}</header>
  <div class="picture" style:left="{side}px" style:right="{side}px" style:top="{top}px" style:bottom="{bottom}px">{@render picture(wide - 2 * side, Math.max(80, tall - top - bottom))}</div>
</section>

<style>
  .beside { --under: var(--paper); position: fixed; z-index: 26; outline: 0; }
  /* (Its own color, though what is under it draws the same: an iPhone takes the strip behind its address bar from here.) */
  /* (Its corner, 38, lies about the round button in it, 18, with 20 between them above and beside.) */
  .over { --under: var(--sheet, var(--wash)); --ground: var(--wash2); z-index: 47; border-radius: 38px 38px 0 0; background-color: var(--under); transition: translate var(--glide) var(--ease); }
  /* (It is as wide as the window, on a tablet too, where what is on it keeps to its column. And it goes on below, for when it is pulled up.) */
  .over::before { content: ""; position: absolute; z-index: -1; inset: 0 calc(-1 * var(--past, 0px)) -40vh; border-radius: 38px 38px 0 0; background: var(--under); }
  .pulling { transition: none; }
  .grab { position: absolute; left: 50%; top: 8px; width: 36px; height: 4px; margin-left: -18px; border-radius: 2px; background: color-mix(in oklab, var(--ink3) 45%, transparent); }
  header { position: relative; z-index: 1; display: grid; gap: 6px; }
  .over header { --wash: var(--wash2); padding: 20px 20px 0; touch-action: none; }
  .picture { position: absolute; }
  header :global(.top) { display: flex; align-items: center; justify-content: space-between; gap: 12px; }
  header :global(h2) { min-width: 0; margin: 0; overflow: hidden; color: var(--ink); font: 600 clamp(28px, 3.1vw, 46px)/1.15 var(--display); letter-spacing: -0.015em; white-space: nowrap; text-overflow: ellipsis; padding-bottom: 0.06em; }
  .over header :global(h2) { font-size: 27px; }
  header :global(.ends) { flex: none; display: flex; gap: 6px; }
  header :global(p) { margin: 0; color: var(--ink2); font: 500 16px/24px var(--text); font-variant-numeric: tabular-nums; text-wrap: pretty; }
  .over header :global(p) { font-size: 14.5px; line-height: 21px; }
</style>
