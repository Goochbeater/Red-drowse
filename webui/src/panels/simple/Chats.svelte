<script lang="ts">
  // The chats kept on this device, newest first: open one, begin another, give one a name, or let one go.
  import { onMount } from "svelte";
  import { Icon, IconButton, ease, fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
  import type { SavedConversationSummary } from "../../lib/conversationLibrary";
  import { containTab, focusOpener, returnFocus, tabStops } from "../../lib/focusTrap";
  import { chatOr, genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { downloadChatBackup } from "../../lib/chatBackup";
  import { conversationLibrary, flushConversationAutosave, notifyConversationLibraryChanged, savedConversationState } from "../../lib/stores/savedConversations.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { closeWordReading, setSimpleSurface, simpleUi } from "../../lib/stores/mode.svelte";
  import { modelName } from "../../lib/simple/modelName";
  import ChatRow from "../../lib/ui/ChatRow.svelte";
  import { chatDays } from "../../lib/ui/chatDays";
  import { openSavedChat, startNewChat } from "../../lib/savedChatOpen";
  import { userFacingError } from "../../lib/runtime/userFacingError";
  import type { Place } from "../../lib/simple/place";

  let { place, onhome, onmodels, onclose }: { place: Place; onhome?: () => Promise<void>; onmodels?: () => Promise<void>; onclose: () => void } = $props();

  let host: HTMLElement;
  let chats = $state.raw<SavedConversationSummary[] | null>(null), query = $state(""), draft = $state<{ id: string; name: string } | null>(null), opening = $state<string | null>(null);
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
    const q = query.trim().toLowerCase();
    return chatDays((chats ?? []).filter((chat) => !q || chat.name.toLowerCase().includes(q)).sort((a, b) => b.updatedAt - a.updatedAt), (chat) => chat.updatedAt);
  });

  function clean(): void { closeWordReading(); simpleUi.versus = null; simpleUi.editingNodeId = null; simpleUi.loomFocusNodeId = null; setSimpleSurface("chat"); }
  async function begin(): Promise<void> {
    if (opening) return;
    opening = "new";
    try { await startNewChat(); clean(); onclose(); }
    catch (error) { pushToast(userFacingError(error, chatOr("A new chat could not be started.", "A new text could not be started.")), { kind: "error" }); }
    finally { opening = null; }
  }
  async function open(chat: SavedConversationSummary): Promise<void> {
    if (genStatus.active || opening) return;
    if (chat.id === savedConversationState.activeId) { onclose(); return; }
    if (chat.modelId !== model && onhome) { onclose(); await onhome(); return; }
    opening = chat.id;
    try {
      await openSavedChat(chat.id);
      clean();
      onclose();
    } catch { pushToast(chatOr("That chat could not be opened.", "That could not be opened."), { kind: "error" }); }
    finally { opening = null; }
  }
  async function change(run: () => Promise<unknown>, failed: string): Promise<void> {
    try { await flushConversationAutosave(); await run(); await notifyConversationLibraryChanged(); await refresh(); }
    catch { pushToast(failed, { kind: "error" }); }
  }
  const rename = (chat: SavedConversationSummary, name: string) => change(async () => {
    const updated = await conversationLibrary.update(chat.id, { name });
    if (savedConversationState.activeId === chat.id) savedConversationState.activeName = updated.name;
  }, chatOr("That chat could not be renamed.", "That could not be renamed."));
  async function remove(id: string): Promise<void> {
    try {
      await conversationLibrary.delete(id);
      if (savedConversationState.activeId === id) { await startNewChat(false); clean(); }
      await notifyConversationLibraryChanged();
      await refresh();
    } catch { pushToast(chatOr("That chat could not be deleted.", "That could not be deleted."), { kind: "error" }); }
  }
  const slide = (_node: Element, { duration = 300 }: { duration?: number } = {}) => (reducedMotion() ? { duration: 120, css: (t: number) => `opacity: ${t}` } : { duration, easing: ease, css: (t: number, u: number) => (place.narrow ? `translate: 0 ${u * 100}%` : `opacity: ${t}; translate: ${-u * 28}px 0`) });
</script>

<div class="behind" aria-hidden="true" onclick={onclose} in:fadeIn out:fadeOut></div>
<div bind:this={host} class="chats" data-catch class:narrow={place.narrow} role="dialog" aria-modal="true" aria-label={chatOr("Chats", "Saved")} tabindex="-1" style:--top="{place.top}px" onkeydown={(event) => containTab(event, host)} in:slide out:slide={{ duration: 220 }}>
  <header><h2>{chatOr("Chats", "Saved")}</h2><IconButton icon="close" label="Close (Esc)" onclick={onclose} /></header>
  <button type="button" class="new" disabled={genStatus.active} onclick={() => void begin()}><Icon name="plus" size={17} />{chatOr("New chat", "New text")}</button>
  {#if (chats?.length ?? 0) > 8}<label class="find" data-catch><Icon name="search" size={15} /><input bind:value={query} aria-label={chatOr("Find a chat", "Find by name")} placeholder={chatOr("Find a chat", "Find by name")} autocomplete="off" /></label>{/if}
  <div class="list">
    {#if chats && !chats.length}<p>{chatOr("What you talk about is kept on this device and nowhere else. Your chats will be here.", "What you write is kept on this device and nowhere else. Your texts will be here.")}</p>
    {:else if chats && !days.length}<p>{chatOr("No chat by that name.", "Nothing by that name.")}</p>{/if}
    {#each days as day (day.name)}
      <h3>{day.name}</h3>
      <ul>
        {#each day.list as chat, i (chat.id)}
          <ChatRow {chat} {i} noun={chatOr("chat", "text") as "chat" | "text"} bind:draft at={chat.updatedAt} now={chat.id === savedConversationState.activeId} busy={opening === chat.id} disabled={genStatus.active || opening !== null}
            about={[modelName(chat.modelId), chat.threadCount > 1 ? `${chat.threadCount} ways` : null].filter(Boolean).join(" · ")}
            more={[{ label: "Make a copy", run: () => void change(async () => { await conversationLibrary.duplicate(chat.id); }, chatOr("That chat could not be copied.", "That could not be copied.")) }, { label: "Download", run: () => void change(() => downloadChatBackup(conversationLibrary, chat.id), chatOr("That chat could not be downloaded.", "That could not be downloaded.")) }]}
            onopen={() => void open(chat)} onname={(name) => void rename(chat, name)} oncolor={(accent) => void change(() => conversationLibrary.update(chat.id, { accent }), "The color could not be kept.")} ondelete={() => void remove(chat.id)} />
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
  .chats { position: fixed; top: calc(var(--top) - 4px); bottom: 16px; left: max(16px, var(--shore)); z-index: 49; display: flex; flex-direction: column; width: 372px; border-radius: 28px; background: color-mix(in oklab, var(--wash) 98%, transparent); box-shadow: 0 0 0 1px var(--pane-edge), 0 30px 90px -30px rgb(0 0 0 / 0.4); -webkit-backdrop-filter: blur(28px); backdrop-filter: blur(28px); outline: 0; }
  .narrow { top: 14%; right: 0; bottom: 0; left: 0; width: auto; max-width: 660px; margin: 0 auto; border-radius: 28px 28px 0 0; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 14px 14px 8px 28px; }
  h2 { margin: 0; color: var(--ink); font: 600 28px/1.2 var(--display); letter-spacing: -0.015em; }
  .new { display: flex; align-items: center; gap: 10px; height: 48px; margin: 6px 14px 8px; padding: 0 18px; border: 0; border-radius: 24px; background: color-mix(in oklab, var(--tint) 22%, transparent); color: var(--ink); font: 600 16px/24px var(--text); cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .new:active { scale: 0.985; }
  @media (hover: hover) { .new:hover { background: color-mix(in oklab, var(--tint) 32%, transparent); } }
  .find { display: flex; align-items: center; gap: 10px; height: 42px; margin: 0 14px 8px; padding: 0 16px; border-radius: 21px; background: color-mix(in oklab, var(--tint) 9%, transparent); color: var(--ink3); }
  .find input { flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); }
  .list { flex: 1; min-height: 0; padding: 0 14px 18px; overflow-y: auto; overscroll-behavior: contain; scrollbar-width: none; -webkit-mask-image: linear-gradient(transparent, #000 10px calc(100% - 22px), transparent); mask-image: linear-gradient(transparent, #000 10px calc(100% - 22px), transparent); }
  h3 { margin: 18px 14px 4px; color: var(--ink3); font: var(--type-control); }
  ul { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
  footer button { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: var(--wash2); color: var(--ink); font: var(--type-control); cursor: pointer; }
  p { margin: 14px; color: var(--ink2); font: var(--type-body); text-wrap: pretty; }
  footer { display: flex; gap: 8px; padding: 10px 14px max(14px, env(safe-area-inset-bottom)); }
</style>
