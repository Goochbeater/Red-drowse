<script lang="ts" module>
  export interface MenuItem {
    label: string;
    run: () => void;
    disabled?: boolean;
    /** The item for the page you are on (a room, on the phone). */
    current?: boolean;
  }
  export interface MenuGroup {
    label?: string;
    items: MenuItem[];
  }
</script>

<script lang="ts">
  import { tick, type Snippet } from "svelte";
  import { Icon, fadeOut, rise, type IconName } from "@stdlogits/logprob";

  // The header's menu: the conversation's files, settings, help and feedback (and on a phone the
  // rooms), as a wash2 surface under its button. No shadow: the surface's fill sets it apart, as on
  // the phone canvas. Escape, a click outside or picking an item closes it; focus returns to the
  // button.
  let { groups, label = "Menu", icon = "menu", bare = false, extra, lead = false }: { groups: MenuGroup[]; label?: string; icon?: IconName; /** In a row of a list: its button has no ground of its own. */ bare?: boolean; extra?: Snippet; /** What is set in the menu itself comes before what it opens: on a phone, where the end of a long menu is out of sight. */ lead?: boolean } = $props();

  let open = $state(false);
  /** There is no room for it under its button, and there is above. */
  let up = $state(false);
  /** In a row it lies over the whole page, or the list would cut it off at its own edge: where it hangs from then. */
  let hung = $state({ top: 0, right: 0, bottom: 0 });
  let button: HTMLButtonElement | null = $state(null);
  let menu: HTMLElement | null = $state(null);
  const id = $props.id();

  async function toggle(): Promise<void> {
    open = !open;
    if (!open) return;
    up = false;
    await tick();
    if (menu && button) { const { top, right, bottom } = button.getBoundingClientRect(), high = menu.offsetHeight + 16; up = bottom + high > innerHeight && top > high; hung = { top: bottom, right: Math.max(8, document.documentElement.clientWidth - right), bottom: innerHeight - top }; }
    menu?.querySelector<HTMLElement>("[role='menuitem']:not(:disabled)")?.focus({ preventScroll: true });
  }

  /** Focus the menu's button (where a dialog its item opened gives focus back). */
  export function focus(): void {
    button?.focus({ preventScroll: true });
  }

  function close(restore = true): void {
    open = false;
    if (restore) button?.focus({ preventScroll: true });
  }

  /** Whether there is more of it under its lower edge, which then fades instead of cutting. */
  function more(node: HTMLElement): { destroy: () => void } {
    const see = () => node.classList.toggle("more", node.scrollHeight - node.scrollTop - node.clientHeight > 8);
    const size = new ResizeObserver(see);
    size.observe(node);
    node.addEventListener("scroll", see, { passive: true });
    see();
    return { destroy: () => size.disconnect() };
  }

  /** Above everything else on the page, for as long as it is there. The page moving under it closes it. */
  function over(node: HTMLElement): { destroy: () => void } {
    const moved = (event: Event) => { if (!(event.target instanceof Node && menu?.contains(event.target))) close(false); };
    node.showPopover();
    addEventListener("scroll", moved, { capture: true, passive: true });
    addEventListener("resize", moved);
    return { destroy: () => { removeEventListener("scroll", moved, true); removeEventListener("resize", moved); } };
  }

  function pick(item: MenuItem): void {
    close(false);
    item.run();
  }

  function onKey(event: KeyboardEvent): void {
    const items = [...(menu?.querySelectorAll<HTMLElement>("[role='menuitem']:not(:disabled)") ?? [])];
    const at = items.indexOf(document.activeElement as HTMLElement);
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    } else if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      const step = event.key === "ArrowDown" ? 1 : -1;
      items[(at + step + items.length) % items.length]?.focus();
    } else if (event.key === "Home" || event.key === "End") {
      event.preventDefault();
      items[event.key === "Home" ? 0 : items.length - 1]?.focus();
    } else if (event.key === "Tab") {
      close(false);
    }
  }
</script>

{#snippet hanging()}
  <button type="button" class="scrim" tabindex="-1" aria-label="Close the menu" onclick={() => close()}></button>
  <!-- svelte-ignore a11y_interactive_supports_focus -->
  <div bind:this={menu} class="menu" data-catch class:up id={id} role="menu" aria-label={label} tabindex="-1" onkeydown={onKey} use:more style:--hang={bare ? `${up ? hung.bottom : hung.top}px` : undefined} style:--side={bare ? `${hung.right}px` : undefined} in:rise|global out:fadeOut|global>
    {#if extra && lead}<div class="extra">{@render extra()}</div>{/if}
    {#each groups as group, g (g)}
      {#if group.items.length}
        <div class="group" role="group" aria-label={group.label}>
          {#if group.label}<span class="head" aria-hidden="true">{group.label}</span>{/if}
          {#each group.items as item (item.label)}
            <button type="button" role="menuitem" class="item" aria-current={item.current ? "page" : undefined}
              disabled={item.disabled} onclick={() => pick(item)}>
              <span>{item.label}</span>{#if item.current}<Icon name="check" />{/if}
            </button>
          {/each}
        </div>
      {/if}
    {/each}
    {#if extra && !lead}<div class="extra">{@render extra()}</div>{/if}
  </div>
{/snippet}

<div class="menu-host">
  <button bind:this={button} type="button" class="menu-button" data-catch={bare ? undefined : ""} class:bare aria-label={label} data-tip={label}
    aria-haspopup="menu" aria-expanded={open} aria-controls={id} onclick={() => void toggle()}>
    <Icon name={icon} />
  </button>
  {#if open}
    {#if bare}<div class="over" popover="manual" use:over>{@render hanging()}</div>{:else}{@render hanging()}{/if}
  {/if}
</div>

<style>
  .menu-host { position: relative; }
  .menu-button {
    display: grid;
    place-items: center;
    width: 36px;
    height: 36px;
    padding: 0;
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink2);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .bare { background: none; }
  .menu-button:active { scale: 0.94; }
  .menu-button[aria-expanded="true"] { background: var(--wash2); color: var(--ink); }
  @media (hover: hover) { .menu-button:hover { background: var(--wash2); color: var(--ink); } }
  .scrim { position: fixed; inset: 0; z-index: 40; padding: 0; border: 0; background: transparent; cursor: default; }
  .menu {
    position: absolute;
    top: calc(100% + var(--s2));
    right: 0;
    z-index: 41;
    display: grid;
    gap: var(--s2);
    width: max-content;
    min-width: 248px;
    max-width: calc(100vw - var(--s4) * 2);
    max-height: calc(100dvh - 96px);
    overflow-y: auto;
    padding: var(--s1);
    border-radius: 20px;
    background: var(--menu);
    box-shadow: 0 0 0 1px var(--pane-edge), var(--float);
  }
  .up { top: auto; bottom: calc(100% + var(--s2)); }
  .over { position: fixed; inset: 0; width: auto; height: auto; margin: 0; padding: 0; overflow: visible; border: 0; background: none; color: inherit; }
  .over .menu { position: fixed; top: calc(var(--hang) + var(--s2)); right: var(--side); }
  .over .up { top: auto; bottom: calc(var(--hang) + var(--s2)); }
  .menu::after { content: ""; position: sticky; bottom: calc(-1 * var(--s1)); height: 36px; margin: -36px calc(-1 * var(--s1)) calc(-1 * var(--s1)); background: linear-gradient(transparent, var(--menu)); opacity: 0; pointer-events: none; transition: opacity var(--fast) var(--ease); }
  .menu:global(.more)::after { opacity: 1; }
  .menu:focus { outline: none; }
  .group { display: grid; }
  .head { padding: var(--s2) var(--s3) var(--s1); }
  .item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    min-height: 40px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: 16px;
    background: transparent;
    color: var(--ink2);
    font: var(--type-control);
    text-align: left;
    cursor: pointer;
    transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .item[aria-current="page"] { color: var(--ink); }
  .item:active:not(:disabled) { scale: 0.97; }
  .item:disabled { color: var(--ink-off); cursor: default; }
  .item:focus-visible { outline-offset: -2px; }
  @media (hover: hover) { .item:hover:not(:disabled) { color: var(--ink); background: color-mix(in oklab, var(--tint) 9%, transparent); } }
  .extra { display: grid; grid-template-columns: 1fr auto; align-items: center; gap: var(--s1); padding: var(--s1) var(--s1) var(--s1) var(--s3); color: var(--ink2); font: var(--type-control); }
  .extra > :global(:nth-child(even)) { justify-self: end; }
  .extra :global(.seg button) { padding: 0 var(--s3); }
  .extra > :global(.skins) { grid-column: 1 / -1; justify-self: stretch; }
  @media (pointer: coarse) { .menu-button { width: 44px; height: 44px; } .item { min-height: 44px; } }
</style>
