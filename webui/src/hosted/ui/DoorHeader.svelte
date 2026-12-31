<script lang="ts">
  // The header of the way in, laid out as the app's own: the mark, the two places there are (chats and models), and at the
  // end the view, the theme and a menu. Going on into the app, nothing in it moves.
  import { APP_NAME, WORDMARK } from "../../lib/appName";
  import { Segmented, ThemeButton } from "@stdlogits/logprob";
  import { theme } from "../../lib/theme";
  import HeaderMenu, { type MenuGroup } from "../../lib/ui/HeaderMenu.svelte";
  import type { HostedShellController } from "../../lib/shell";
  import { homeward } from "./name";
  import SettingsOver from "./SettingsOver.svelte";
  import SkinPicker from "../../lib/ui/SkinPicker.svelte";
  import { APP_MODES, view } from "./door.svelte";
  import { inNativeApp } from "../../lib/nativeApp";

  let { controller = null, current = null, places = true, texts = false, onChats, onModels }: { /** Whose models Settings tells of. */ controller?: HostedShellController | null; current?: "chats" | "models" | "red" | null; /** There are chats and models to go between. */ places?: boolean; /** What is kept are texts, and no chats. */ texts?: boolean; onChats?: () => void; onModels?: () => void } = $props();
  let w = $state(1280), settings = $state(false);
  const phone = $derived(w < 720);
  // (The red-team page with the phone's own engine: in the Android app, and on that page wherever it is open.)
  const red = $derived(current === "red" || inNativeApp());
  // (These pages have no footer: what has to be said on every page of Drowse, whose it is and where its source is, stands here.)
  const source = typeof __DROWSE_SOURCE_URL__ === "string" ? __DROWSE_SOURCE_URL__ : "https://github.com/stdlogits/drowse.ai";
  const groups: MenuGroup[] = [{ items: [{ label: "Settings", run: () => { settings = true; } }] }, { items: [{ label: "About Drowse", run: () => (inNativeApp() ? location.assign("/") : homeward()) }, { label: "Credits", run: () => location.assign("/credits") }, { label: "Contact", run: () => location.assign("/contact") }, { label: "Privacy", run: () => location.assign("/privacy") }, { label: "Source code", run: () => location.assign(source) }] }];
  /** A plain click goes there in the page; any other opens the link as the browser would. */
  function go(event: MouseEvent, run?: () => void): void { if (!run || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return; event.preventDefault(); run(); }
</script>

{#snippet extra()}<span>View</span><Segmented label="View" options={APP_MODES} value={view.mode} onchange={view.set} /><span>Theme</span><ThemeButton {theme} /><span>Colours</span><SkinPicker />{/snippet}

<header bind:clientWidth={w} class="dw-top door-top">
  <!-- (In the Android app the name leads to its own front, the door, and not to the site's.) -->
  <a class="dw-mark" href={inNativeApp() ? "/app" : "/"} aria-label="{APP_NAME} home" translate="no" onclick={inNativeApp() ? undefined : homeward}>{WORDMARK}</a>
  {#if places}
    <nav aria-label="Primary navigation" class:three={red}>
      <a href="/app" aria-current={current === "chats" ? "page" : undefined} onclick={(event) => go(event, onChats)}>{texts ? "Saved" : "Chats"}</a>
      <a href="/app?choose=1" aria-current={current === "models" ? "page" : undefined} onclick={(event) => go(event, onModels)}>Models</a>
      {#if red}<a href="/redteam" aria-current={current === "red" ? "page" : undefined}>Red</a>{/if}
    </nav>
  {:else if red}
    <!-- The phone's own engine needs nothing from the page, so it stays in reach where Drowse's can't start, or hasn't yet. -->
    <nav aria-label="Primary navigation"><a href="/redteam">Phone engine</a></nav>
  {:else}<span></span>{/if}
  <div class="end">
    {#if !phone}<div class="mode"><Segmented label="View" options={APP_MODES} value={view.mode} onchange={view.set} /></div><ThemeButton {theme} />{/if}
    <HeaderMenu {groups} extra={phone ? extra : undefined} lead />
  </div>
</header>
{#if settings}<SettingsOver {controller} onclose={() => { settings = false; }} />{/if}

<style>
  .door-top { position: relative; z-index: 30; display: grid; grid-template-columns: minmax(min-content, 1fr) auto minmax(min-content, 1fr); gap: var(--s5); height: 72px; box-sizing: border-box; }
  .dw-mark { justify-self: start; }
  nav { display: flex; padding: 4px; border-radius: var(--r-pill); background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  nav a { display: grid; place-items: center; height: 32px; padding: 0 20px; border-radius: var(--r-pill); color: var(--ink2); font: var(--type-control); transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease); }
  nav a[aria-current="page"] { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { nav a:not([aria-current]):hover { color: var(--ink); } }
  .end { display: flex; align-items: center; justify-self: end; gap: var(--s2); }
  /* (The app's own, to the px.) */
  .mode :global(.seg) { padding: 3px; background: color-mix(in oklab, var(--wash2) 72%, transparent); }
  .mode :global(.seg button) { height: 28px; padding: 0 var(--s3); font: var(--type-meta); }
  @media (max-width: 720px), (max-height: 520px) { .door-top { height: 64px; padding: 10px max(clamp(12px, 4vw, 20px), var(--shore)); gap: 8px; } }
  @media (pointer: coarse) { nav a { position: relative; height: 38px; } nav a::after { content: ""; position: absolute; inset: -3px 0; } }
  @media (max-width: 360px) { nav a { padding: 0 14px; } }
  @media (max-width: 480px) { nav.three a { padding: 0 10px; } }
</style>
