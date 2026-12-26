<script lang="ts">
  import { Segmented, ThemeButton } from "@stdlogits/logprob";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { LOOKS, look } from "@stdlogits/drowse/webui/lib/look.svelte";
  import HeaderMenu, { type MenuGroup } from "@stdlogits/drowse/webui/lib/ui/HeaderMenu.svelte";
  import { knock } from "./passage";

  // The public pages' header, laid out as the app's is: the name set in type is the mark, then the pages as quiet links
  // (on a phone, in the menu), then the one way in, and a menu with the theme and the graphics.
  type Current = "home" | "models" | "credits" | "contact" | "learn" | "privacy" | "about" | "contribute";

  let { current, siteNavigation = true }: { current?: Current; siteNavigation?: boolean } = $props();

  let w = $state(1280);
  const phone = $derived(w <= 720), go = (href: string) => () => location.assign(href);
  const PAGES: { label: string; href: string; at: Current }[] = [{ label: "Learn", href: "/learn", at: "learn" }, { label: "Models", href: "/app?choose=1", at: "models" }, { label: "Credits", href: "/credits", at: "credits" }, { label: "Contribute", href: "/contribute", at: "contribute" }];
  const groups = $derived<MenuGroup[]>(siteNavigation && phone ? [{ items: PAGES.map(({ label, href, at }) => ({ label, disabled: current === at, run: go(href) })) }] : []);
</script>

{#snippet extra()}<span>Theme</span><ThemeButton {theme} /><span>Graphics</span><Segmented label="Graphics" options={LOOKS} value={look.now} onchange={(next) => look.set(next)} />{/snippet}

<header bind:clientWidth={w} class="page-header">
  <div class="page-leading">
    <a class="page-brand" href="/" aria-label="Drowse home" aria-current={current === "home" ? "page" : undefined} translate="no" onclick={current === "home" ? knock : undefined} onpointerup={current === "home" ? knock : undefined}>drowse</a>
  </div>
  {#if siteNavigation}
    <nav aria-label="Primary navigation">
      {#each PAGES as { label, href, at } (at)}<a {href} aria-current={current === at ? "page" : undefined}>{label}</a>{/each}
    </nav>
  {/if}
  <div class="header-end">
    {#if siteNavigation}<a class="open-action" href="/app">Open Drowse</a>{/if}
    <HeaderMenu {groups} {extra} />
  </div>
</header>

<style>
  .page-header {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    grid-template-areas: "leading nav end";
    align-items: center;
    gap: var(--s2) var(--s6);
    width: 100%;
    max-width: var(--page);
    margin: 0 auto;
    padding: var(--s4) var(--gutter);
  }
  .page-leading { grid-area: leading; display: flex; align-items: center; gap: var(--s2); min-width: 0; }
  .page-brand { color: var(--ink); font: var(--type-mark); letter-spacing: -0.02em; white-space: nowrap; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; touch-action: manipulation; view-transition-name: drowse-mark; }
  nav { grid-area: nav; display: flex; align-items: center; gap: var(--s5); min-width: 0; overflow-x: auto; scrollbar-width: none; }
  nav::-webkit-scrollbar { display: none; }
  nav a { flex: none; color: var(--ink3); font: var(--type-small); white-space: nowrap; transition: color var(--fast) var(--ease); }
  nav a[aria-current="page"] { color: var(--ink); }
  .header-end { grid-area: end; display: flex; align-items: center; gap: var(--s2); }
  .open-action { display: inline-flex; align-items: center; height: 36px; padding: 0 var(--s4); border-radius: var(--r-pill); background: var(--ink); color: var(--paper); font: var(--type-control); white-space: nowrap; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  /* (A finger needs more room than their letters take.) */
  @media (pointer: coarse) { .page-brand, nav a { padding-block: 12px; } }
  .open-action:active { scale: 0.97; }
  @media (hover: hover) {
    nav a:hover { color: var(--ink); }
    .open-action:hover { background: color-mix(in oklab, var(--ink) 86%, var(--paper)); }
  }
  /* A phone: the mark, the way in, and the pages in the menu. (They are at the foot of every page too.) */
  @media (max-width: 720px) {
    .page-header { grid-template-columns: minmax(0, 1fr) auto; grid-template-areas: "leading end"; gap: var(--s4); min-height: 64px; padding: 10px var(--gutter); box-sizing: border-box; }
    nav { display: none; }
    .open-action { height: 44px; padding: 0 20px; }
  }
  @media (forced-colors: active) { .open-action { border: 1px solid ButtonText; } }
</style>
