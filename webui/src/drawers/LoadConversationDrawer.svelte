<script lang="ts">
  import { openSavedChat, startNewChat } from "../lib/savedChatOpen";
  import { onConversationLibraryChanged } from "../lib/stores/savedConversations.svelte";
  import { modelName } from "../lib/simple/modelName";
  import ChatRow from "../lib/ui/ChatRow.svelte";
  import { chatDays } from "../lib/ui/chatDays";
  import BaseModelTag from "../lib/ui/BaseModelTag.svelte";
  import { flushConversationAutosave } from "../lib/stores/savedConversations.svelte";
  import { onMount } from "svelte";
  import { downloadChatBackup, importChatBackup } from "../lib/chatBackup";

  import { Icon, IconButton } from "@stdlogits/logprob";
  import {
    chatOr,
    conversationLibrary,
    closeDrawer,
    genStatus,
    openDrawer,
    requestPersistentConversationStorage,
    savedConversationState,
    sessionState,
  } from "../lib/stores.svelte";
  import {
    displayModelName,
    randomAvatarSeed,
    summarizeConversation,
    type SavedConversationIssue,
    type ConversationAccent,
    type SavedConversationSummary,
  } from "../lib/conversationLibrary";
  import { userFacingError } from "../lib/runtime/userFacingError";
  import { pushToast } from "../lib/stores/toasts.svelte";

  let fileInput: HTMLInputElement | null = $state(null);
  let conversations: SavedConversationSummary[] = $state([]);
  let issues: SavedConversationIssue[] = $state([]);
  let query = $state("");
  let loading = $state(true);
  let error = $state<string | null>(null);
  let openingId = $state<string | null>(null);
  let changing = $state(false);
  let confirmDeleteId = $state<string | null>(null);
  let draft = $state<{ id: string; name: string } | null>(null);
  let importing = $state(false);
  let persistenceState: "checking" | "protected" | "unprotected" | "unavailable" = $state("checking");
  let persistenceRequesting = $state(false);
  let persistenceAttempted = $state(false);

  const currentModelId = $derived(sessionState.info?.model_id ?? null);
  const filtered = $derived.by(() => {
    const needle = query.trim().toLocaleLowerCase();
    if (!needle) return conversations;
    return conversations.filter((record) =>
      record.name.toLocaleLowerCase().includes(needle) ||
      displayModelName(record.modelId).toLocaleLowerCase().includes(needle)
    );
  });

  const days = $derived(chatDays([...filtered].sort((a, b) => b.updatedAt - a.updatedAt), (chat) => chat.updatedAt));

  onMount(() => {
    void refresh();
    void refreshPersistenceState();
  });

  async function refreshPersistenceState(): Promise<void> {
    if (!navigator.storage?.persisted) {
      persistenceState = "unavailable";
      return;
    }
    try {
      persistenceState = await navigator.storage.persisted()
        ? "protected"
        : "unprotected";
    } catch {
      persistenceState = "unavailable";
    }
  }

  async function protectStorage(): Promise<void> {
    persistenceRequesting = true;
    try {
      const protectedStorage = await requestPersistentConversationStorage();
      persistenceState = protectedStorage === true
        ? "protected"
        : protectedStorage === false
          ? "unprotected"
          : "unavailable";
      persistenceAttempted = protectedStorage !== true;
      if (protectedStorage) pushToast("Saved chats are protected from automatic browser cleanup.", { kind: "info" });
    } finally {
      persistenceRequesting = false;
    }
  }

  onMount(() => onConversationLibraryChanged(refresh));

  async function refresh(): Promise<void> {
    loading = true;
    error = null;
    try {
      const result = await conversationLibrary.listSummaries();
      conversations = result.conversations;
      issues = result.issues;
    } catch (cause) {
      error = userFacingError(cause, "Saved conversations could not be opened.");
    } finally {
      loading = false;
    }
  }

  async function openConversation(record: SavedConversationSummary): Promise<void> {
    if (record.modelId !== currentModelId || genStatus.active) return;
    openingId = record.id;
    error = null;
    try {
      await openSavedChat(record.id);
      pushToast(`Opened “${record.name}”.`, { kind: "info" });
      closeDrawer();
    } catch (cause) {
      error = userFacingError(
        cause,
        "This conversation could not be opened. Your current work was left unchanged.",
      );
    } finally {
      openingId = null;
    }
  }

  async function change(record: SavedConversationSummary, what: { name?: string; accent?: ConversationAccent }, failed: string): Promise<void> {
    error = null;
    try {
      const updated = await conversationLibrary.update(record.id, what);
      conversations = conversations.map((one) => (one.id === updated.id ? summarizeConversation(updated) : one));
      if (what.name && savedConversationState.activeId === record.id) savedConversationState.activeName = updated.name;
    } catch (cause) { error = userFacingError(cause, failed); }
  }

  async function deleteConversation(id: string): Promise<void> {
    changing = true;
    error = null;
    try {
      await conversationLibrary.delete(id);
      // (Left open it would be saved again with the next word.)
      if (savedConversationState.activeId === id) await startNewChat(false);
      conversations = conversations.filter((record) => record.id !== id);
      issues = issues.filter((issue) => issue.id !== id);
      confirmDeleteId = null;
      pushToast("Saved conversation deleted.", { kind: "info" });
    } catch (cause) {
      error = userFacingError(cause, "The saved conversation could not be deleted.");
    } finally {
      changing = false;
    }
  }

  async function download(summary: SavedConversationSummary): Promise<void> {
    changing = true;
    error = null;
    try {
      await flushConversationAutosave();
      await downloadChatBackup(conversationLibrary, summary.id);
    } catch (cause) {
      error = userFacingError(cause, "This conversation could not be exported. Your saved chat was not changed.");
    } finally {
      changing = false;
    }
  }

  async function importFile(event: Event): Promise<void> {
    const target = event.currentTarget as HTMLInputElement;
    const file = target.files?.[0] ?? null;
    target.value = "";
    if (!file || importing) return;
    importing = true;
    error = null;
    try {
      const record = await importChatBackup(file, conversationLibrary);
      conversations = [summarizeConversation(record), ...conversations];
      pushToast(`Imported “${record.name}” as a separate chat.`, { kind: "info" });
      void requestPersistentConversationStorage();
    } catch (cause) {
      error = userFacingError(cause, "This conversation file could not be imported.");
    } finally { importing = false; }
  }

  async function duplicateConversation(record: SavedConversationSummary): Promise<void> {
    if (changing || importing || openingId !== null) return;
    changing = true;
    error = null;
    try {
      await flushConversationAutosave();
      const copy = await conversationLibrary.duplicate(record.id);
      conversations = [summarizeConversation(copy), ...conversations];
      pushToast(`Created “${copy.name}”. The original chat is unchanged.`, { kind: "info" });
    } catch (cause) {
      error = userFacingError(cause, "The chat could not be duplicated. The original chat was not changed.");
    } finally {
      changing = false;
    }
  }
</script>

<section class="drawer-shell" aria-label="Saved conversations drawer">
  <header class="header">
    <h2 class="dw-title">{chatOr("Saved chats", "Saved texts")}</h2>
    <IconButton icon="close" label="Close" onclick={closeDrawer} />
  </header>

  <div class="toolbar">
    <label class="search-field">
      <Icon name="search" size={16} />
      <input aria-label={chatOr("Search saved chats", "Search saved texts")} bind:value={query} type="search" placeholder={chatOr("Find a chat", "Find a text")} />
    </label>
    <input
      bind:this={fileInput}
      class="file-input"
      type="file"
      accept=".drowsechat,.polytheticchat,.saklaschat,.json,application/json"
      aria-label="Import Drowse conversation file"
      onchange={importFile}
      tabindex="-1"
    />
    <div class="dw-row">
      <button type="button" class="dw-button" disabled={genStatus.active} onclick={() => openDrawer("save_conversation")}>{chatOr("Save current chat", "Save current text")}</button>
      <button type="button" class="dw-quiet" disabled={importing} aria-busy={importing} onclick={() => fileInput?.click()}>{importing ? "Importing…" : "Import file"}</button>
    </div>
  </div>

  {#if !loading && conversations.length > 0 && persistenceState === "unprotected"}
    <div class="storage-protection" data-catch role="status">
      <div>
        <strong>{chatOr("Protect saved chats", "Protect saved texts")}</strong>
        {#if persistenceAttempted}<p class="meta">{chatOr("The browser declined; your chats are still saved here.", "The browser declined; your texts are still saved here.")}</p>{/if}
      </div>
      <button
        type="button"
        class="dw-quiet"
        disabled={persistenceRequesting}
        onclick={() => void protectStorage()}
      >{persistenceRequesting ? "Checking…" : persistenceAttempted ? "Try again" : "Protect"}</button>
    </div>
  {/if}

  <div class="body">
    {#if error}<p class="error" role="alert">{error}</p>{/if}
    {#if genStatus.active}<p class="tells">{chatOr("Opening another chat waits for the reply to finish.", "Another text can be opened once the model has written.")}</p>{/if}

    {#if loading}
      <p class="meta">Loading…</p>
    {:else if filtered.length === 0 && issues.length === 0}
      <p class="meta">{query.trim() ? "No matches" : chatOr("No saved chats yet", "No saved texts yet")}</p>
    {:else}
      <div class="conversations">
        {#each days as day (day.name)}
          <h3>{day.name}</h3>
          <ul aria-label="Saved conversations, {day.name}">
            {#each day.list as record, i (record.id)}
              {@const matchesModel = record.modelId === currentModelId}
              <ChatRow chat={record} {i} noun={chatOr("chat", "text") as "chat" | "text"} bind:draft at={record.updatedAt} now={savedConversationState.activeId === record.id} busy={openingId === record.id}
                disabled={!matchesModel || genStatus.active || openingId !== null}
                about={[modelName(record.modelId), savedConversationState.activeId === record.id ? "open now" : matchesModel ? record.threadCount > 1 ? `${record.threadCount} ways` : null : "another model"].filter(Boolean).join(" · ")}
                more={[{ label: "Make a copy", disabled: changing || importing, run: () => void duplicateConversation(record) }, { label: "Download", disabled: changing, run: () => void download(record) }]}
                onopen={() => void openConversation(record)} onname={(name) => void change(record, { name }, "The conversation could not be renamed.")} oncolor={(accent) => void change(record, { accent }, "The color could not be kept.")} ondelete={() => void deleteConversation(record.id)}>
                {#snippet tag()}{#if record.modelType === "base" || (matchesModel && sessionState.info?.is_base_model)}<BaseModelTag />{/if}{/snippet}
              </ChatRow>
            {/each}
          </ul>
        {/each}

        {#if issues.length}
          <h3>Can't be read</h3>
          <ul>
            {#each issues as issue (issue.id)}
              <li class="issue" {...{ "aria-description": userFacingError(issue.reason, "This saved chat could not be read. The data is still in storage.") }}>
                <span><strong>{issue.name || "Unavailable saved chat"}</strong><small>{confirmDeleteId === issue.id ? "Delete what is stored of it?" : "What is stored of it was left as it is."}</small></span>
                {#if confirmDeleteId === issue.id}<button type="button" class="dw-button" onclick={() => void deleteConversation(issue.id)}>Delete</button><button type="button" class="dw-quiet" onclick={() => (confirmDeleteId = null)}>Keep it</button>
                {:else}<button type="button" class="dw-quiet" onclick={() => (confirmDeleteId = issue.id)}>Delete</button>{/if}
              </li>
            {/each}
          </ul>
        {/if}
      </div>
    {/if}
  </div>
</section>

<style>
  /* Saved chats: a search, then the chats by day, as on every list of them. */
  .drawer-shell { display: flex; flex-direction: column; gap: var(--s4); height: 100%; min-height: 0; padding: var(--dlg-top) var(--dlg) 0; color: var(--ink2); }
  .header { display: flex; align-items: center; justify-content: space-between; gap: var(--s4); }
  .toolbar { display: grid; gap: var(--s3); }
  .search-field { display: flex; align-items: center; gap: 10px; height: 44px; padding: 0 16px; border-radius: 22px; background: color-mix(in oklab, var(--tint) 9%, transparent); color: var(--ink3); }
  .search-field input { flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); -webkit-appearance: none; appearance: none; }
  .search-field input::-webkit-search-cancel-button { display: none; }
  .file-input { display: none; }
  .storage-protection { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s2) var(--s4); padding: var(--s3) var(--s3) var(--s3) var(--s4); border-radius: 22px; background: var(--wash); }
  .storage-protection strong { color: var(--ink); font: var(--type-control); }
  .storage-protection .dw-quiet { background: var(--wash2); }
  .body { flex: 1 1 auto; min-height: 0; overflow-y: auto; overscroll-behavior: contain; margin: 0 -14px; padding: 0 0 var(--s5); }
  .body > p { margin: 0 14px var(--s3); }
  .tells, .error { color: var(--ink); font: var(--type-small); }
  h3 { margin: 18px 14px 4px; color: var(--ink3); font: var(--type-control); }
  .conversations > h3:first-child { margin-top: 4px; }
  ul { display: grid; gap: 2px; margin: 0; padding: 0; list-style: none; }
  .issue { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 60px; padding: 8px 14px; }
  .issue span { flex: 1; min-width: 200px; }
  .issue strong { display: block; color: var(--ink); font: 600 16.5px/23px var(--text); }
  .issue small { display: block; color: var(--ink2); font: 500 14px/20px var(--text); }
</style>
