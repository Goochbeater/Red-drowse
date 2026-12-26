<script lang="ts">
  // Frosted slide-over list of saved chats for Simple mode: switch chats, create a new chat,
  // rename inline, or delete with a calm two-step confirmation.
  import { onMount } from "svelte";
  import { Icon, IconButton, Pane, ease, fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
  import type { TransitionConfig } from "svelte/transition";
  import type { SavedConversationSummary } from "../../lib/conversationLibrary";
  import { restoreConversationSnapshot } from "../../lib/conversationWorkspace";
  import { containTab, focusOpener, returnFocus, tabStops } from "../../lib/focusTrap";
  import { clearChat, genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import {
    conversationLibrary,
    notifyConversationLibraryChanged,
    savedConversationState,
  } from "../../lib/stores/savedConversations.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { closeWordReading, simpleUi } from "../../lib/stores/mode.svelte";

  let {
    onhome,
    onmodels,
    onclose,
  }: {
    onhome?: () => Promise<void>;
    onmodels?: () => Promise<void>;
    onclose: () => void;
  } = $props();

  let panelEl: HTMLElement | null = $state(null);
  let loading = $state(true);
  let chats = $state.raw<SavedConversationSummary[]>([]);
  let renamingId = $state<string | null>(null);
  let renameDraft = $state("");
  let confirmDeleteId = $state<string | null>(null);
  let openingId = $state<string | null>(null);

  const currentModelId = $derived(sessionState.info?.model_id ?? "");

  async function refresh(): Promise<void> {
    loading = true;
    try {
      const res = await conversationLibrary.listSummaries();
      chats = res.conversations;
    } catch {
      chats = [];
    } finally {
      loading = false;
    }
  }

  onMount(() => {
    const opener = focusOpener();
    void refresh();
    if (panelEl) (tabStops(panelEl)[0] ?? panelEl).focus({ preventScroll: true });
    return () => {
      returnFocus(opener, null, panelEl);
    };
  });

  function startNewChat(): void {
    closeWordReading();
    simpleUi.compareTurnIdx = null;
    simpleUi.editingNodeId = null;
    savedConversationState.activeId = null;
    savedConversationState.activeName = null;
    clearChat();
    onclose();
  }

  async function openChat(chat: SavedConversationSummary): Promise<void> {
    if (genStatus.active || openingId) return;
    if (chat.id === savedConversationState.activeId) {
      onclose();
      return;
    }
    if (chat.modelId !== currentModelId && onhome) {
      onclose();
      await onhome();
      return;
    }
    openingId = chat.id;
    try {
      const record = await conversationLibrary.get(chat.id);
      closeWordReading();
      simpleUi.compareTurnIdx = null;
      simpleUi.editingNodeId = null;
      await restoreConversationSnapshot(record.snapshot);
      savedConversationState.activeId = record.id;
      savedConversationState.activeName = record.name;
      savedConversationState.avatarSeed = record.avatarSeed;
      savedConversationState.accent = record.accent ?? "purple";
      onclose();
    } catch {
      pushToast("That saved chat could not be opened.", { kind: "error" });
    } finally {
      openingId = null;
    }
  }

  function beginRename(chat: SavedConversationSummary): void {
    renamingId = chat.id;
    renameDraft = chat.name;
    confirmDeleteId = null;
  }

  async function commitRename(id: string): Promise<void> {
    const next = renameDraft.trim();
    renamingId = null;
    if (!next) return;
    try {
      const updated = await conversationLibrary.update(id, { name: next });
      if (savedConversationState.activeId === id) {
        savedConversationState.activeName = updated.name;
      }
      await notifyConversationLibraryChanged();
      await refresh();
    } catch {
      pushToast("Could not rename that chat.", { kind: "error" });
    }
  }

  async function deleteChat(id: string): Promise<void> {
    confirmDeleteId = null;
    try {
      await conversationLibrary.delete(id);
      if (savedConversationState.activeId === id) {
        savedConversationState.activeId = null;
        savedConversationState.activeName = null;
      }
      await notifyConversationLibraryChanged();
      await refresh();
    } catch {
      pushToast("Could not delete that chat.", { kind: "error" });
    }
  }

  function focusSelect(node: HTMLInputElement): void {
    node.focus();
    node.select();
  }

  function slideFromLeft(_node: Element, { duration = 240 }: { duration?: number } = {}): TransitionConfig {
    if (reducedMotion()) return { duration: 120, css: (t) => `opacity: ${t}` };
    return {
      duration,
      easing: ease,
      css: (t, u) => `opacity: ${t}; transform: translateX(${-u * 18}px)`,
    };
  }

  function formatDate(ts: number): string {
    const d = new Date(ts);
    const now = new Date();
    if (d.toDateString() === now.toDateString()) {
      return d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    }
    return d.toLocaleDateString([], { month: "short", day: "numeric" });
  }
</script>

<div class="chats-scrim" aria-hidden="true" onclick={onclose} in:fadeIn out:fadeOut></div>
<div
  bind:this={panelEl}
  class="chats-host"
  role="dialog"
  aria-modal="true"
  aria-label="Saved chats"
  tabindex="-1"
  onkeydown={(e) => {
    if (e.key === "Escape") { e.preventDefault(); onclose(); return; }
    if (panelEl) containTab(e, panelEl);
  }}
  in:slideFromLeft={{ duration: 240 }}
  out:slideFromLeft={{ duration: 160 }}
>
  <Pane class="chats-pane">
    <header class="chats-head">
      <h2>Chats</h2>
      <div class="head-end">
        <button type="button" class="new-btn" onclick={startNewChat}>
          <Icon name="plus" size={14} />
          <span>New chat</span>
        </button>
        <IconButton icon="close" label="Close chats" onclick={onclose} />
      </div>
    </header>

    <div class="chats-body">
      {#if loading && chats.length === 0}
        <p class="empty">Loading saved chats…</p>
      {:else if chats.length === 0}
        <p class="empty">Your conversations are saved automatically on this device as you talk.</p>
      {:else}
        <ul class="chat-list">
          {#each chats as chat (chat.id)}
            {@const isCurrent = chat.id === savedConversationState.activeId}
            {@const sameModel = chat.modelId === currentModelId}
            <li class="chat-item" class:current={isCurrent}>
              {#if renamingId === chat.id}
                <form
                  class="rename-form"
                  onsubmit={(e) => { e.preventDefault(); void commitRename(chat.id); }}
                >
                  <input
                    type="text"
                    use:focusSelect
                    bind:value={renameDraft}
                    aria-label="Chat title"
                    maxlength="120"
                  />
                  <button type="submit" class="mini-btn">Save</button>
                  <button type="button" class="mini-quiet" onclick={() => { renamingId = null; }}>Cancel</button>
                </form>
              {:else}
                <button
                  type="button"
                  class="chat-pick"
                  disabled={genStatus.active || openingId !== null}
                  onclick={() => void openChat(chat)}
                >
                  <span class="chat-name">{chat.name}</span>
                  <span class="chat-meta">
                    {chat.modelId.split("/").at(-1)}{sameModel ? "" : " · switch model"} · {chat.messageCount} {chat.messageCount === 1 ? "turn" : "turns"} · {formatDate(chat.updatedAt)}
                  </span>
                </button>
                <div class="row-actions">
                  {#if confirmDeleteId === chat.id}
                    <button type="button" class="mini-danger" onclick={() => void deleteChat(chat.id)}>Delete</button>
                    <button type="button" class="mini-quiet" onclick={() => { confirmDeleteId = null; }}>Keep</button>
                  {:else}
                    <button
                      type="button"
                      class="icon-act"
                      aria-label={`Rename ${chat.name}`}
                      onclick={() => beginRename(chat)}
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                    <button
                      type="button"
                      class="icon-act"
                      aria-label={`Delete ${chat.name}`}
                      onclick={() => { confirmDeleteId = chat.id; }}
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  {/if}
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
    </div>

    {#if onmodels || onhome}
      <footer class="chats-foot">
        {#if onmodels}
          <button type="button" class="foot-link" onclick={() => { onclose(); void onmodels?.(); }}>Models</button>
        {/if}
        {#if onhome}
          <button type="button" class="foot-link" onclick={() => { onclose(); void onhome?.(); }}>All chats and models</button>
        {/if}
      </footer>
    {/if}
  </Pane>
</div>

<style>
  .chats-scrim {
    position: fixed;
    inset: 0;
    z-index: 55;
    background: color-mix(in oklab, var(--wash2) 72%, transparent);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
  }
  .chats-host {
    position: fixed;
    inset: var(--s4) auto var(--s4) var(--s4);
    z-index: 56;
    width: min(380px, calc(100vw - var(--s4) * 2));
  }
  .chats-host:focus { outline: none; }
  .chats-host :global(.chats-pane) {
    display: flex;
    flex-direction: column;
    height: 100%;
    overflow: hidden;
  }
  .chats-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    padding: var(--s3) var(--s3) var(--s2) var(--s4);
  }
  h2 {
    margin: 0;
    color: var(--ink);
    font: var(--type-heading);
    letter-spacing: -0.02em;
  }
  .head-end {
    display: flex;
    align-items: center;
    gap: var(--s2);
  }
  .new-btn {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 34px;
    padding: 0 var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--ink);
    color: var(--paper);
    font: var(--type-control);
    cursor: pointer;
    transition: opacity var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .new-btn:hover { opacity: 0.88; }
  .new-btn:active { scale: 0.97; }

  .chats-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    overscroll-behavior: contain;
    padding: var(--s1) var(--s2) var(--s3);
  }
  .empty {
    margin: var(--s4) var(--s2);
    color: var(--ink3);
    font: var(--type-small);
  }
  .chat-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: grid;
    gap: 2px;
  }
  .chat-item {
    display: flex;
    align-items: center;
    gap: var(--s1);
    padding: 2px;
    border-radius: var(--r-in, var(--r-row));
    transition: background-color var(--fast) var(--ease);
  }
  .chat-item:hover { background: var(--wash); }
  .chat-item.current { background: var(--wash2); }

  .chat-pick {
    flex: 1 1 auto;
    min-width: 0;
    display: grid;
    gap: 2px;
    padding: var(--s2) var(--s3);
    border: 0;
    background: transparent;
    text-align: left;
    cursor: pointer;
  }
  .chat-pick:disabled { opacity: 0.5; cursor: default; }
  .chat-name {
    color: var(--ink);
    font: var(--type-control);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }
  .chat-meta {
    color: var(--ink3);
    font: var(--type-meta);
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
  }

  .row-actions {
    flex: none;
    display: flex;
    align-items: center;
    gap: 2px;
    padding-right: var(--s1);
  }
  .icon-act {
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    padding: 0;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--ink3);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .icon-act:hover {
    background: var(--paper);
    color: var(--ink);
  }

  .rename-form {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    gap: var(--s1);
    padding: var(--s1) var(--s2);
  }
  .rename-form input {
    flex: 1 1 auto;
    min-width: 0;
    height: 34px;
    padding: 0 var(--s2);
    border: 0;
    border-radius: var(--r-box);
    background: var(--paper);
    color: var(--ink);
    font: var(--type-small);
  }
  .mini-btn, .mini-quiet, .mini-danger {
    height: 30px;
    padding: 0 var(--s2);
    border: 0;
    border-radius: var(--r-pill);
    font: var(--type-meta);
    cursor: pointer;
  }
  .mini-btn { background: var(--ink); color: var(--paper); }
  .mini-quiet { background: var(--wash); color: var(--ink2); }
  .mini-danger { background: var(--ink); color: var(--paper); }

  .chats-foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--s2);
    padding: var(--s2) var(--s4) var(--s3);
    border-top: 1px solid var(--pane-edge);
  }
  .foot-link {
    padding: var(--s1) 0;
    border: 0;
    background: transparent;
    color: var(--ink2);
    font: var(--type-small);
    cursor: pointer;
    transition: color var(--fast) var(--ease);
  }
  .foot-link:hover { color: var(--ink); }
  .rename-form input:focus-visible {
    outline: 2px solid var(--tint);
    outline-offset: -1px;
  }
  @media (prefers-reduced-motion: reduce) {
    .new-btn:active { scale: none; }
  }
</style>
