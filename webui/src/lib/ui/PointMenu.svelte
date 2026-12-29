<script lang="ts" module>
  import type { MenuGroup } from "./HeaderMenu.svelte";
  /** What a menu is asked with: what is in it, and where it comes up. */
  export interface MenuAsk { groups: MenuGroup[]; label: string; /** What it is about, in its own words. */ about?: string; at: { x: number; y: number; /** It ends there and doesn't begin there. */ end?: boolean } }
</script>

<script lang="ts">
  // A menu that comes up where something was pressed, for whatever has no button of its own to hang it from. It stays
  // inside the window; Escape, a press outside of it or picking something closes it, and the keyboard goes back to where
  // it was.
  import { onMount } from "svelte";
  import { fadeOut, rise } from "@stdlogits/logprob";
  import { upTo } from "../ends";

  let { ask, onclose }: { ask: MenuAsk; onclose: () => void } = $props();
  let whole: HTMLElement, menu: HTMLElement, w = $state(0), h = $state(0), W = $state(globalThis.innerWidth ?? 1280), H = $state(globalThis.innerHeight ?? 800);
  const left = $derived(Math.max(12, ask.at.end || ask.at.x + w > W - 12 ? ask.at.x - w : ask.at.x)), top = $derived(Math.max(12, Math.min(ask.at.y, H - h - 12)));
  /** (One that is asked for again while it still fades is the same menu: where the focus was is asked each time.) */
  let before: HTMLElement | null = null;
  $effect.pre(() => { void ask; before = document.activeElement as HTMLElement | null; });

  const all = (): HTMLElement[] => [...menu.querySelectorAll<HTMLElement>("[role='menuitem']:not(:disabled)")];
  function close(): void { onclose(); before?.focus?.({ preventScroll: true }); }
  function keys(event: KeyboardEvent): void {
    const items = all(), at = items.indexOf(document.activeElement as HTMLElement), to = event.key === "ArrowDown" ? (at + 1) % items.length : event.key === "ArrowUp" ? (at - 1 + items.length) % items.length : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
    if (event.key === "Escape" || event.key === "Tab") { event.preventDefault(); event.stopPropagation(); close(); }
    else if (to >= 0) { event.preventDefault(); event.stopPropagation(); items[to]?.focus(); }
  }
  // It belongs to the page, not to the pane it was asked from, which may cut off what goes past its edge.
  onMount(() => { document.body.append(whole); return () => whole.remove(); });
  $effect(() => { void ask; all()[0]?.focus({ preventScroll: true }); });
</script>

<svelte:window bind:innerWidth={W} bind:innerHeight={H} />

<div class="ask" bind:this={whole}>
  <button type="button" class="scrim" tabindex="-1" aria-label="Close the menu" onclick={close} oncontextmenu={(event) => { event.preventDefault(); close(); }}></button>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div bind:this={menu} class="menu" data-catch role="menu" aria-label={ask.label} tabindex="-1" bind:offsetWidth={w} bind:offsetHeight={h} style:left="{left}px" style:top="{top}px" onkeydown={keys} in:rise out:fadeOut>
    {#if ask.about}<p>{upTo(ask.about.trim(), 140)}</p>{/if}
    {#each ask.groups as group, g (g)}
      {#if group.items.length}
        <div class="group" role="group" aria-label={group.label}>
          {#each group.items as item (item.label)}
            <button type="button" role="menuitem" class="item" disabled={item.disabled} onclick={() => { close(); item.run(); }}>{item.label}</button>
          {/each}
        </div>
      {/if}
    {/each}
  </div>
</div>

<style>
  .scrim { position: fixed; inset: 0; z-index: 98; padding: 0; border: 0; background: transparent; cursor: default; }
  .menu { position: fixed; z-index: 99; display: grid; gap: var(--s2); width: min(264px, calc(100vw - 24px)); max-height: calc(100dvh - 24px); overflow-y: auto; overscroll-behavior: contain; padding: var(--s1); border-radius: 20px; background: var(--menu); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); }
  .menu:focus { outline: none; }
  p { margin: 0; padding: var(--s2) var(--s3) 0; color: var(--ink); font: 500 14px/20px var(--text); overflow-wrap: anywhere; }
  .group { display: grid; }
  .item { display: flex; align-items: center; min-height: 36px; padding: 0 var(--s3); border: 0; border-radius: 16px; background: transparent; color: var(--ink2); font: var(--type-control); text-align: start; cursor: pointer; transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .item:active:not(:disabled) { scale: 0.97; }
  .item:disabled { color: var(--ink-off); cursor: default; }
  .item:focus-visible { outline-offset: -2px; }
  @media (hover: hover) { .item:hover:not(:disabled) { background: color-mix(in oklab, var(--tint) 9%, transparent); color: var(--ink); } }
  @media (pointer: coarse) { .item { min-height: 44px; } }
</style>
