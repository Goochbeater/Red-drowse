<script lang="ts">
  // The chats kept on this device, newest first: open one, begin another, give one a name, or let one go.
  import { onMount } from "svelte";
  import { Icon, IconButton, ease, expand, fadeIn, fadeOut, reducedMotion, rise, stagger } from "@stdlogits/logprob";
  import type { SavedConversationSummary } from "../../lib/conversationLibrary";
  import { restoreConversationSnapshot } from "../../lib/conversationWorkspace";
  import { containTab, focusOpener, returnFocus, tabStops } from "../../lib/focusTrap";
  import { clearChat, genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { conversationLibrary, notifyConversationLibraryChanged, savedConversationState } from "../../lib/stores/savedConversations.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { closeWordReading, setSimpleSurface, simpleUi } from "../../lib/stores/mode.svelte";
  import { modelName } from "../../lib/simple/modelName";
  import type { Place } from "../../lib/simple/place";

  let { place, onhome, onmodels, onclose }: { place: Place; onhome?: () => Promise<void>; onmodels?: () => Promise<void>; onclose: () => void } = $props();

  let host: HTMLElement;
  let chats = $state.raw<SavedConversationSummary[] | null>(null), query = $state(""), naming = $state<string | null>(null), name = $state(""), leaving = $state<string | null>(null), opening = $state<string | null>(null);
  const model = $derived(sessionState.info?.model_id ?? "");

  async function refresh(): Promise<void> { try { chats = (await conversationLibrary.listSummaries()).conversations; } catch { chats ??= []; } }
  onMount(() => {
    const opener = focusOpener();
    void refresh();
    (tabStops(host)[0] ?? host).focus({ preventScroll: true });
    return () => returnFocus(opener, null, host);
  });

  /** Under the day they were last talked in. */
  const days = $derived.by(() => {
    const today = new Date(); today.setHours(0, 0, 0, 0);
    const q = query.trim().toLowerCase(), out: { name: string; list: SavedConversationSummary[] }[] = [];
    for (const chat of [...(chats ?? [])].sort((a, b) => b.updatedAt - a.updatedAt)) {
      if (q && !chat.name.toLowerCase().includes(q)) continue;
      const ago = Math.ceil((today.getTime() - chat.updatedAt) / 86_400_000), day = ago <= 0 ? "Today" : ago === 1 ? "Yesterday" : ago < 7 ? "This week" : new Date(chat.updatedAt).toLocaleDateString("en-US", { month: "long", ...(new Date(chat.updatedAt).getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
      if (out.at(-1)?.name !== day) out.push({ name: day, list: [] });
      out.at(-1)!.list.push(chat);
    }
    return out;
  });
  const when = (at: number) => { const then = new Date(at); return Date.now() - at < 86_400_000 && then.getDate() === new Date().getDate() ? then.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : then.toLocaleDateString([], { month: "short", day: "numeric" }); };

  function clean(): void { closeWordReading(); simpleUi.versus = null; simpleUi.editingNodeId = null; simpleUi.loomFocusNodeId = null; setSimpleSurface("chat"); }
  function begin(): void {
    clean();
    savedConversationState.activeId = null;
    savedConversationState.activeName = null;
    clearChat();
    onclose();
  }
  async function open(chat: SavedConversationSummary): Promise<void> {
    if (genStatus.active || opening) return;
    if (chat.id === savedConversationState.activeId) { onclose(); return; }
    if (chat.modelId !== model && onhome) { onclose(); await onhome(); return; }
    opening = chat.id;
    try {
      const record = await conversationLibrary.get(chat.id);
      clean();
      await restoreConversationSnapshot(record.snapshot);
      Object.assign(savedConversationState, { activeId: record.id, activeName: record.name, avatarSeed: record.avatarSeed, accent: record.accent ?? "purple" });
      onclose();
    } catch { pushToast("That chat could not be opened.", { kind: "error" }); }
    finally { opening = null; }
  }
  async function rename(id: string): Promise<void> {
    const next = name.trim();
    if (naming !== id) return;
    naming = null;
    if (!next || next === chats?.find((chat) => chat.id === id)?.name) return;
    try {
      const updated = await conversationLibrary.update(id, { name: next });
      if (savedConversationState.activeId === id) savedConversationState.activeName = updated.name;
      await notifyConversationLibraryChanged();
      await refresh();
    } catch { pushToast("That chat could not be renamed.", { kind: "error" }); }
  }
  async function remove(id: string): Promise<void> {
    leaving = null;
    try {
      await conversationLibrary.delete(id);
      if (savedConversationState.activeId === id) { savedConversationState.activeId = null; savedConversationState.activeName = null; }
      await notifyConversationLibraryChanged();
      await refresh();
    } catch { pushToast("That chat could not be deleted.", { kind: "error" }); }
  }
  function held(node: HTMLInputElement): void { node.focus(); node.select(); }
  const slide = (_node: Element, { duration = 300 }: { duration?: number } = {}) => (reducedMotion() ? { duration: 120, css: (t: number) => `opacity: ${t}` } : { duration, easing: ease, css: (t: number, u: number) => (place.narrow ? `translate: 0 ${u * 100}%` : `opacity: ${t}; translate: ${-u * 28}px 0`) });
</script>

<div class="behind" aria-hidden="true" onclick={onclose} in:fadeIn out:fadeOut></div>
<div bind:this={host} class="chats" class:narrow={place.narrow} role="dialog" aria-modal="true" aria-label="Chats" tabindex="-1" style:--top="{place.top}px" onkeydown={(event) => containTab(event, host)} in:slide out:slide={{ duration: 220 }}>
  <header><h2>Chats</h2><IconButton icon="close" label="Close (Esc)" onclick={onclose} /></header>
  <button type="button" class="new" onclick={begin}><Icon name="plus" size={17} />New chat</button>
  {#if (chats?.length ?? 0) > 8}<label class="find"><Icon name="search" size={15} /><input bind:value={query} aria-label="Find a chat" placeholder="Find a chat" autocomplete="off" /></label>{/if}
  <div class="list">
    {#if chats && !chats.length}<p>What you talk about is kept on this device, and nowhere else. Your chats will be here.</p>
    {:else if chats && !days.length}<p>No chat by that name.</p>{/if}
    {#each days as day (day.name)}
      <h3>{day.name}</h3>
      <ul>
        {#each day.list as chat, i (chat.id)}
          <li class:now={chat.id === savedConversationState.activeId} in:rise={{ delay: stagger(i), duration: 220 }} out:expand={{ duration: 180 }}>
            {#if naming === chat.id}
              <form onsubmit={(event) => { event.preventDefault(); void rename(chat.id); }}><input use:held bind:value={name} aria-label="A name for this chat" maxlength="120" onblur={() => void rename(chat.id)} onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); naming = null; } }} /></form>
            {:else if leaving === chat.id}
              <div class="ask" in:fadeIn><span>Delete this chat?</span><button type="button" class="yes" onclick={() => void remove(chat.id)}>Delete</button><button type="button" onclick={() => { leaving = null; }}>Keep</button></div>
            {:else}
              <button type="button" class="open" disabled={genStatus.active || opening !== null} aria-current={chat.id === savedConversationState.activeId ? "true" : undefined} onclick={() => void open(chat)}><i data-accent={chat.accent ?? "purple"} aria-hidden="true"></i><b dir="auto">{chat.name}</b><small>{chat.modelId === model ? "" : `With ${modelName(chat.modelId)}, `}{when(chat.updatedAt)}</small></button>
              <span class="ends"><button type="button" aria-label="Rename “{chat.name}”" onclick={() => { naming = chat.id; name = chat.name; leaving = null; }}><Icon name="pencil" size={15} /></button><button type="button" aria-label="Delete “{chat.name}”" onclick={() => { leaving = chat.id; }}><Icon name="trash" size={15} /></button></span>
            {/if}
          </li>
        {/each}
      </ul>
    {/each}
  </div>
  {#if onhome || onmodels}
    <footer>{#if onhome}<button type="button" onclick={() => { onclose(); void onhome(); }}>Home</button>{/if}{#if onmodels}<button type="button" onclick={() => { onclose(); void onmodels(); }}>Models</button>{/if}</footer>
  {/if}
</div>

<style>
  .behind { position: fixed; inset: 0; z-index: 48; background: color-mix(in oklab, var(--paper) 52%, transparent); }
  .chats { position: fixed; top: calc(var(--top) - 4px); bottom: 16px; left: 16px; z-index: 49; display: flex; flex-direction: column; width: 372px; border-radius: 28px; background: color-mix(in oklab, var(--wash) 88%, transparent); box-shadow: 0 0 0 1px var(--pane-edge), 0 30px 90px -30px rgb(0 0 0 / 0.4); -webkit-backdrop-filter: blur(28px); backdrop-filter: blur(28px); outline: 0; }
  .narrow { top: 14%; right: 0; bottom: 0; left: 0; width: auto; max-width: 660px; margin: 0 auto; border-radius: 28px 28px 0 0; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 16px 14px 6px 22px; }
  h2 { margin: 0; color: var(--ink); font: 600 28px/1.2 var(--display); letter-spacing: -0.015em; }
  .new { display: flex; align-items: center; gap: 10px; height: 48px; margin: 6px 14px 8px; padding: 0 18px; border: 0; border-radius: 24px; background: color-mix(in oklab, var(--tint) 22%, transparent); color: var(--ink); font: 600 16px/24px var(--text); cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .new:active { scale: 0.985; }
  @media (hover: hover) { .new:hover { background: color-mix(in oklab, var(--tint) 32%, transparent); } }
  .find { display: flex; align-items: center; gap: 10px; height: 42px; margin: 0 14px 8px; padding: 0 16px; border-radius: 21px; background: color-mix(in oklab, var(--ink) 6%, transparent); color: var(--ink3); }
  .find input { flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); }
  .list { flex: 1; min-height: 0; padding: 0 14px 18px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; -webkit-mask-image: linear-gradient(transparent, #000 10px calc(100% - 22px), transparent); mask-image: linear-gradient(transparent, #000 10px calc(100% - 22px), transparent); }
  h3 { margin: 18px 10px 4px; color: var(--ink3); font: var(--type-control); }
  ul { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
  li { position: relative; border-radius: 16px; transition: background-color var(--fast) var(--ease); }
  li.now { background: color-mix(in oklab, var(--ink) 8%, transparent); }
  .open { display: grid; grid-template-columns: 9px minmax(0, 1fr); align-items: center; gap: 1px 12px; width: 100%; padding: 10px 14px; border: 0; border-radius: 16px; background: none; color: var(--ink); text-align: left; cursor: pointer; }
  .open i { grid-row: 1 / 3; width: 9px; height: 9px; border-radius: 50%; background: var(--accent); }
  .open small { grid-column: 2; }
  .open:disabled { cursor: default; }
  b { overflow: hidden; font: 500 16px/22px var(--text); white-space: nowrap; text-overflow: ellipsis; }
  small { color: var(--ink3); font: 500 13px/18px var(--text); font-variant-numeric: tabular-nums; }
  .ends { position: absolute; top: 0; right: 8px; bottom: 0; display: flex; align-items: center; gap: 2px; opacity: 0; transition: opacity var(--fast) var(--ease); }
  .ends button { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink2); cursor: pointer; }
  li:focus-within .ends { opacity: 1; }
  li:has(.ends button:focus-visible) .open { padding-right: 92px; }
  @media (hover: hover) { li:hover { background: color-mix(in oklab, var(--ink) 6%, transparent); } li:hover .ends { opacity: 1; } li:hover .open { padding-right: 92px; } .ends button:hover { background: color-mix(in oklab, var(--ink) 9%, transparent); color: var(--ink); } }
  @media (hover: none) { .ends { opacity: 1; } .open { padding-right: 92px; } }
  form, .ask { padding: 9px; }
  form input { width: 100%; height: 40px; padding: 0 12px; border: 0; border-radius: 12px; background: color-mix(in oklab, var(--ink) 8%, transparent); color: var(--ink); font: 500 16px/24px var(--text); }
  .ask { display: flex; align-items: center; gap: 6px; padding-left: 14px; color: var(--ink); font: 500 15px/22px var(--text); }
  .ask span { flex: 1; }
  .ask button, footer button { height: 38px; padding: 0 14px; border: 0; border-radius: 19px; background: color-mix(in oklab, var(--ink) 8%, transparent); color: var(--ink); font: var(--type-control); cursor: pointer; }
  .ask .yes { background: var(--ink); color: var(--paper); }
  p { margin: 14px 10px; color: var(--ink2); font: var(--type-body); text-wrap: pretty; }
  footer { display: flex; gap: 8px; padding: 10px 14px max(14px, env(safe-area-inset-bottom)); }
</style>
