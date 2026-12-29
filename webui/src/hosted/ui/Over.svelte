<script lang="ts">
  // Something to look at for a moment, over the page it was asked for on: a pane on a wide window, a sheet on a phone. The
  // page under it stays as it was.
  import { onMount, type Snippet } from "svelte";
  import { IconButton, ease, fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
  import { containTab, focusOpener, returnFocus } from "../../lib/focusTrap";

  let { title, lead = "", narrow = false, onclose, children }: { title: string; lead?: string; /** A list rather than a picture. */ narrow?: boolean; onclose: () => void; children: Snippet } = $props();
  let host: HTMLElement;
  const id = $props.id();
  onMount(() => {
    const opener = focusOpener(), root = document.documentElement, was = root.style.overflow;
    root.style.overflow = "hidden";
    host.focus({ preventScroll: true });
    return () => { root.style.overflow = was; returnFocus(opener, null, host); };
  });
  const up = (_node: Element) => (reducedMotion() ? { duration: 120, css: (t: number) => `opacity: ${t}` } : { duration: 300, easing: ease, css: (t: number, u: number) => `opacity: ${Math.min(1, t * 1.6)}; transform: translateY(${u * 28}px)` });
</script>

<svelte:window onkeydown={(event) => { if (event.key === "Escape" && !event.defaultPrevented) { event.preventDefault(); onclose(); } }} />

<div class="behind" aria-hidden="true" onclick={onclose} in:fadeIn out:fadeOut></div>
<!-- svelte-ignore a11y_no_noninteractive_tabindex -->
<div bind:this={host} class="over" class:narrow role="dialog" aria-modal="true" aria-labelledby={id} tabindex="-1" onkeydown={(event) => containTab(event, host)} in:up out:fadeOut>
  <header><div><h2 {id}>{title}</h2>{#if lead}<p>{lead}</p>{/if}</div><IconButton icon="close" label="Close (Esc)" onclick={onclose} /></header>
  <div class="body">{@render children()}</div>
</div>

<style>
  .behind { position: fixed; inset: 0; z-index: 60; background: color-mix(in oklab, var(--paper) 78%, transparent); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
  .over { --side: max(clamp(20px, 3.4vw, 48px), var(--shore)); position: fixed; inset: 0; z-index: 61; display: flex; flex-direction: column; width: min(1120px, 100vw - 48px); height: fit-content; max-height: min(880px, 100dvh - 48px); margin: auto; border-radius: var(--r-pane); background: var(--paper); box-shadow: 0 0 0 1px var(--pane-edge), 0 40px 120px -40px rgb(0 0 0 / 0.5); outline: 0; }
  header { flex: none; display: flex; align-items: flex-start; justify-content: space-between; gap: 20px; padding: 28px var(--side) 0; }
  h2 { margin: 0; color: var(--ink); font: 600 28px/36px var(--display); letter-spacing: -0.012em; }
  p { max-width: 38em; margin: 8px 0 0; color: var(--ink2); font: 400 17px/28px var(--text); text-wrap: pretty; }
  .body { min-height: 0; padding: 32px var(--side) 40px; overflow: hidden auto; overscroll-behavior: contain; }
  /* (A list stands where every dialog does, by its top.) */
  .narrow { --side: 32px; inset: max(24px, 7dvh) 0 auto; width: min(560px, 100vw - 48px); max-height: calc(100dvh - max(24px, 7dvh) - 24px); margin: 0 auto; }
  .narrow .body { padding-top: 20px; }
  @media (max-width: 720px), (max-height: 520px) {
    .narrow { --side: max(20px, var(--shore)); }
    .over { width: 100%; height: auto; max-height: none; inset: max(12px, env(safe-area-inset-top)) 0 0; margin: 0; border-radius: var(--r-pane) var(--r-pane) 0 0; }
    /* (A list is as tall as it is long.) */
    .narrow { inset: auto 0 0; width: 100%; max-height: calc(100dvh - max(12px, env(safe-area-inset-top))); }
    header { padding-top: 22px; }
    h2 { font-size: 24px; line-height: 32px; }
    p { font-size: 16px; line-height: 26px; }
    .body { padding: 24px var(--side) calc(32px + env(safe-area-inset-bottom)); }
  }
</style>
