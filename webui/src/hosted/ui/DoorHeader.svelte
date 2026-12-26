<script lang="ts">
  // The header of the way in, laid out as the app's own: the mark, the two places there are (chats and models), and at the
  // end how the app is to look. Going on into the app, nothing in it moves.
  import { Segmented, ThemeButton } from "@stdlogits/logprob";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { LOOKS, look } from "@stdlogits/drowse/webui/lib/look.svelte";
  import HeaderMenu, { type MenuGroup } from "@stdlogits/drowse/webui/lib/ui/HeaderMenu.svelte";
  import { APP_MODES, view } from "./door.svelte";

  let { current = null, places = true, onChats, onModels }: { current?: "chats" | "models" | null; /** There are chats and models to go between. */ places?: boolean; onChats?: () => void; onModels?: () => void } = $props();
  let w = $state(1280);
  const phone = $derived(w < 720);
  // (These pages have no footer: what has to be said on every page of Drowse, whose it is and where its source is, stands here.)
  const source = typeof __DROWSE_SOURCE_URL__ === "string" ? __DROWSE_SOURCE_URL__ : "https://github.com/stdlogits/drowse.ai";
  const groups: MenuGroup[] = [{ items: [{ label: "About Drowse", run: () => location.assign("/") }, { label: "Learn", run: () => location.assign("/learn") }, { label: "Credits", run: () => location.assign("/credits") }, { label: "Contact", run: () => location.assign("/contact") }] }, { items: [{ label: "Privacy", run: () => location.assign("/privacy") }, { label: "Source code", run: () => location.assign(source) }] }];
  /** A plain click goes there in the page; any other opens the link as the browser would. */
  function go(event: MouseEvent, run?: () => void): void { if (!run || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); run(); }
</script>

{#snippet extra()}
  {#if phone}<span>View</span><Segmented label="View" options={APP_MODES} value={view.mode} onchange={view.set} />{/if}
  <span>Theme</span><ThemeButton {theme} />
  <span>Graphics</span><Segmented label="Graphics" options={LOOKS} value={look.now} onchange={(next) => look.set(next)} />
{/snippet}

<header bind:clientWidth={w} class="dw-top door-top">
  <a class="dw-mark" href="/" aria-label="Drowse home" translate="no">drowse</a>
  {#if places}
    <nav aria-label="Primary navigation">
      <a href="/app" aria-current={current === "chats" ? "page" : undefined} onclick={(event) => go(event, onChats)}>Chats</a>
      <a href="/app?choose=1" aria-current={current === "models" ? "page" : undefined} onclick={(event) => go(event, onModels)}>Models</a>
    </nav>
  {:else}<span></span>{/if}
  <div class="end">
    {#if !phone}<div class="mode"><Segmented label="View" options={APP_MODES} value={view.mode} onchange={view.set} /></div>{/if}
    <HeaderMenu {groups} {extra} />
  </div>
</header>

<style>
  .door-top { position: relative; z-index: 30; display: grid; grid-template-columns: minmax(0, 1fr) auto minmax(0, 1fr); gap: var(--s4); height: 72px; box-sizing: border-box; }
  .dw-mark { justify-self: start; }
  nav { display: flex; padding: 4px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  nav a { display: grid; place-items: center; height: 32px; padding: 0 20px; border-radius: var(--r-pill); color: var(--ink2); font: var(--type-control); transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease); }
  nav a[aria-current="page"] { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { nav a:not([aria-current]):hover { color: var(--ink); } }
  .end { display: flex; align-items: center; justify-self: end; gap: var(--s2); }
  .mode :global(.seg) { background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  @media (max-width: 720px), (max-height: 520px) { .door-top { height: 64px; padding: 10px clamp(12px, 4vw, 20px); gap: 8px; } }
  @media (pointer: coarse) { nav a { height: 38px; } }
  @media (max-width: 360px) { nav a { padding: 0 14px; } }
</style>
