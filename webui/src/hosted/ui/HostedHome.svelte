<script lang="ts">
  // The chats on this device. One field to begin something new, with whichever model; under it what was talked about, by
  // day. A chat is opened by pressing it, named by pressing its name in its menu, and let go of with ten seconds to think
  // again. Where its model isn't here any more, pressing it fetches the model first, and the chat opens after.
  import { onDestroy, onMount, tick } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { Icon, Pane, expand, fadeIn, fadeOut, rise, stagger, tips } from "@stdlogits/logprob";
  import Select from "../../lib/Select.svelte";
  import { takes } from "../../lib/ui/takes";
  import HeaderMenu, { type MenuGroup } from "../../lib/ui/HeaderMenu.svelte";
  import { registerHomeController } from "../../lib/homeController";
  import { CONVERSATION_ACCENTS, ConversationLibraryError, displayModelName, summarizeConversation, type ConversationAccent, type SavedConversationIssue, type SavedConversationRecord, type SavedConversationSummary } from "../../lib/conversationLibrary";
  import { conversationLibrary, flushConversationAutosave, onConversationLibraryChanged, requestPersistentConversationStorage } from "../../lib/stores/savedConversations.svelte";
  import { downloadAllChatBackups, downloadChatBackup, findImportedChat, readChatBackupFiles, saveChatImport } from "../../lib/chatBackup";
  import { userFacingError } from "../../lib/runtime/userFacingError";
  import { clearConversationOpen, queueConversationOpen } from "../../lib/conversationOpen";
  import type { HostedModelOption, HostedShellController, HostedShellSnapshot } from "../../lib/shell";
  import { reloadInstructions, appRefreshSafetyMessage } from "../runtime/chunkRecovery";
  import { formatBytes } from "../../lib/format/bytes";
  import DoorHeader from "./DoorHeader.svelte";
  import { keepMessage } from "./door.svelte";
  import OnItsWay from "./OnItsWay.svelte";
  import { readEntryMemory } from "./entryMemory";
  import { NO_LEGACY_CHATS, deleteLegacyChats, dismissLegacyChats, downloadLegacyChats, findLegacyChats, legacyChatsTitle, legacyNoticeShown, readDismissedLegacyChats, type LegacyChats } from "./legacyChats";

  let { controller, snapshot, onChooseModels, onChats, workbenchError = null, workbenchNeedsReload = false, workbenchReloading = false, onRetryWorkbench }: {
    controller: HostedShellController;
    snapshot: HostedShellSnapshot;
    onChooseModels: (modelVariantId?: string, conversation?: SavedConversationSummary) => void;
    /** Runs when the current "Chats" link is selected; keeps it from reloading the page. */
    onChats?: () => void;
    workbenchError?: string | null;
    workbenchNeedsReload?: boolean;
    workbenchReloading?: boolean;
    onRetryWorkbench?: () => void;
  } = $props();

  let chats = $state.raw<SavedConversationSummary[]>([]), issues = $state.raw<SavedConversationIssue[]>([]), loaded = $state(false);
  let error = $state<string | null>(null), notice = $state("");
  let opening = $state<string | null>(null), changing = $state<string | null>(null), naming = $state<string | null>(null), name = $state(""), coloring = $state<string | null>(null), asked = $state<string | null>(null);
  let destroyed = false;
  const memory = readEntryMemory();

  // ---- the models ---------------------------------------------------------------------------------------------

  const checking = $derived(snapshot.phase === "idle" || snapshot.phase === "checking");
  const here = $derived(snapshot.models.filter((model) => model.setupComplete && model.fit !== "blocked" && snapshot.runtime.available));
  /** One that is here and can't be opened now. */
  const resting = $derived(here.length ? null : snapshot.models.find((one) => one.setupComplete && one.fit === "blocked") ?? null);
  let picked = $state<string | null>(null);
  const model = $derived(here.find(({ id }) => id === picked) ?? here.find(({ id }) => id === memory?.lastModelVariantId) ?? here.find(({ id }) => id === snapshot.selectedModelVariantId) ?? here[0] ?? null);
  const modelOf = (chat: SavedConversationSummary): HostedModelOption | null => snapshot.models.find(({ id, modelId }) => id === chat.modelId || modelId === chat.modelId) ?? null;
  const nameOf = (chat: SavedConversationSummary): string => modelOf(chat)?.name ?? displayModelName(chat.modelId);
  const fetching = $derived(["requesting_persistence", "downloading", "cancelling"].includes(snapshot.download.phase));

  // ---- something new ------------------------------------------------------------------------------------------

  let text = $state(""), field: HTMLTextAreaElement | null = $state(null);
  function fit(): void { if (!field) return; field.style.height = "auto"; field.style.height = `${Math.min(176, field.scrollHeight)}px`; }
  $effect(() => { void text; void field; void tick().then(fit); });
  async function begin(event?: Event): Promise<void> {
    event?.preventDefault();
    if (!model || opening) return;
    const said = text.trim();
    opening = "new"; error = null;
    clearConversationOpen();
    keepMessage(said || null);
    try { await controller.open(model.id, { resetSession: true }); }
    catch (cause) { keepMessage(null); error = userFacingError(cause, `${model.name} could not be opened. Try again.`); opening = null; }
  }
  const key = (event: KeyboardEvent) => { if (event.key === "Enter" && !event.shiftKey && !event.isComposing) void begin(event); };

  // ---- the chats ----------------------------------------------------------------------------------------------

  const SORT = "drowse.chat-sort.v1", BACKED_UP = "drowse.last-backup.v1", UNDO_MS = 10_000;
  type Sort = "recent" | "name" | "created";
  const kept = (what: string): string | null => { try { return localStorage.getItem(what); } catch { return null; } };
  const keep = (what: string, value: string): void => { try { localStorage.setItem(what, value); } catch { /* (It is only forgotten.) */ } };
  let query = $state(""), sort = $state<Sort>((["name", "created"] as const).find((own) => own === kept(SORT)) ?? "recent"), only = $state("all"), now = $state(Date.now()), backedUp = $state(Number(kept(BACKED_UP)) || null);
  const leaving = new SvelteSet<string>();
  const shown = $derived(chats.filter(({ id }) => !leaving.has(id)));
  const models = $derived([...new Map(shown.map((chat) => [chat.modelId, nameOf(chat)]))].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label)));
  /** A handful is found by looking: a search and an order come with the sixth (or stay while either is in use). */
  const many = $derived(shown.length > 5 || query !== "" || only !== "all" || sort !== "recent");
  const found = $derived.by(() => {
    const q = query.trim().normalize("NFC").toLocaleLowerCase(), rows = shown.filter((chat) => (only === "all" || chat.modelId === only) && (!q || chat.name.normalize("NFC").toLocaleLowerCase().includes(q)));
    if (sort === "name") return rows.toSorted((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base", numeric: true }));
    return sort === "created" ? rows.toSorted((a, b) => b.createdAt - a.createdAt || a.id.localeCompare(b.id)) : rows.toSorted((a, b) => b.updatedAt - a.updatedAt);
  });
  /** Under the day they were last talked in, or begun; by name they are one list. */
  const days = $derived.by(() => {
    if (sort === "name") return found.length ? [{ name: "", list: found }] : [];
    const today = new Date(now); today.setHours(0, 0, 0, 0);
    const out: { name: string; list: SavedConversationSummary[] }[] = [];
    for (const chat of found) {
      const at = sort === "created" ? chat.createdAt : chat.updatedAt, ago = Math.ceil((today.getTime() - at) / 86_400_000), date = new Date(at);
      const day = ago <= 0 ? "Today" : ago === 1 ? "Yesterday" : ago < 7 ? "This week" : date.toLocaleDateString("en-US", { month: "long", ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
      if (out.at(-1)?.name !== day) out.push({ name: day, list: [] });
      out.at(-1)!.list.push(chat);
    }
    return out;
  });
  const when = (at: number) => { const then = new Date(at), today = new Date(now); return then.toDateString() === today.toDateString() ? then.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : then.toLocaleDateString([], { month: "short", day: "numeric" }); };
  const ways = (chat: SavedConversationSummary) => (chat.threadCount > 1 ? `${chat.threadCount} ways it went` : null);

  async function refresh(): Promise<void> {
    try { const all = await conversationLibrary.listSummaries(); chats = all.conversations; issues = all.issues; void refreshOld(); }
    catch (cause) { error = userFacingError(cause, "Your chats could not be read. Nothing was changed."); }
    finally { loaded = true; }
  }
  /** A model that is being fetched meanwhile. */
  const way = $derived.by(() => {
    const { phase, modelVariantId, progress } = snapshot.download;
    if (!modelVariantId || !["requesting_persistence", "downloading"].includes(phase)) return null;
    const own = snapshot.models.find(({ id }) => id === modelVariantId);
    return own ? { id: own.id, name: own.name, share: progress && progress.bytesTotal > 0 ? progress.bytesReceived / progress.bytesTotal : 0 } : null;
  });
  onMount(() => { void refresh(); return onConversationLibraryChanged(refresh); });
  onMount(() => { const timer = setInterval(() => { if (!document.hidden) now = Date.now(); }, 30_000); return () => clearInterval(timer); });
  $effect(() => { document.title = opening !== null && !workbenchError ? "Opening · Drowse" : "Chats · Drowse"; });

  async function open(chat: SavedConversationSummary): Promise<void> {
    if (checking || opening) return;
    const own = modelOf(chat);
    if (!queueConversationOpen(chat.id, chat.modelId)) { error = "This browser could not get the chat ready. The chat was not changed. Load the page again."; return; }
    if (!own?.setupComplete || own.fit === "blocked" || !snapshot.runtime.available) { onChooseModels(own?.id, chat); return; }
    opening = chat.id; error = null;
    try { await controller.open(own.id); }
    catch (cause) { clearConversationOpen(); error = userFacingError(cause, `“${chat.name}” could not be opened. It was not changed.`); opening = null; }
  }
  async function change(id: string, run: () => Promise<void>, failed: string): Promise<void> {
    if (changing) return;
    changing = id; error = null; notice = "";
    try { await run(); } catch (cause) { error = userFacingError(cause, failed); } finally { changing = null; }
  }
  const swap = (updated: SavedConversationRecord) => { chats = chats.map((chat) => (chat.id === updated.id ? summarizeConversation(updated) : chat)); };
  function rename(chat: SavedConversationSummary): Promise<void> {
    const next = name.trim();
    if (naming !== chat.id) return Promise.resolve();
    naming = null;
    return !next || next === chat.name ? Promise.resolve() : change(chat.id, async () => swap(await conversationLibrary.update(chat.id, { name: next })), "The chat could not be renamed.");
  }
  const color = (chat: SavedConversationSummary, accent: ConversationAccent) => { coloring = null; return change(chat.id, async () => swap(await conversationLibrary.update(chat.id, { accent })), "The color could not be kept."); };
  const copy = (chat: SavedConversationSummary) => change(chat.id, async () => { await flushConversationAutosave(); const made = await conversationLibrary.duplicate(chat.id); chats = [summarizeConversation(made), ...chats]; notice = `“${made.name}” is a copy. The first one is as it was.`; }, "The chat could not be copied. It was not changed.");
  const download = (chat: SavedConversationSummary) => change(chat.id, async () => { await flushConversationAutosave(); await downloadChatBackup(conversationLibrary, chat.id); marked(); }, "The chat could not be downloaded. It was not changed.");
  function marked(): void { backedUp = Date.now(); keep(BACKED_UP, String(backedUp)); }
  const backUp = () => change("all", async () => { await flushConversationAutosave(); const n = await downloadAllChatBackups(conversationLibrary, shown.map(({ id }) => id)); marked(); notice = `${n === 1 ? "One chat is" : `${n} chats are`} in the file that was downloaded. Import it to have them back.`; }, "Your chats could not be backed up. They were not changed.");

  // ---- letting go, with a moment to think again ---------------------------------------------------------------

  interface Undo { id: string; name: string; timer: number }
  let undos = $state.raw<Undo[]>([]);
  function remove(chat: SavedConversationSummary): void {
    asked = null; error = null;
    leaving.add(chat.id);
    undos = [...undos, { id: chat.id, name: chat.name, timer: window.setTimeout(() => void gone(chat.id), UNDO_MS) }];
    document.getElementById("home-title")?.focus({ preventScroll: true });
  }
  async function gone(id: string): Promise<void> {
    if (!undos.some((one) => one.id === id)) return;
    undos = undos.filter((one) => { if (one.id === id) clearTimeout(one.timer); return one.id !== id; });
    try { if (!(await conversationLibrary.delete(id))) throw new ConversationLibraryError("NOT_FOUND", "This chat is no longer there"); chats = chats.filter((chat) => chat.id !== id); }
    catch (cause) { if (!destroyed) error = userFacingError(cause, "The chat could not be deleted."); }
    finally { leaving.delete(id); }
  }
  function back(id: string): void { undos = undos.filter((one) => { if (one.id === id) clearTimeout(one.timer); return one.id !== id; }); leaving.delete(id); }
  const flush = () => { for (const { id } of undos) void gone(id); };
  onMount(() => { addEventListener("pagehide", flush); return () => removeEventListener("pagehide", flush); });
  onDestroy(() => { destroyed = true; flush(); });
  const drop = (id: string) => change(id, async () => { await conversationLibrary.delete(id); issues = issues.filter((issue) => issue.id !== id); asked = null; }, "The stored data could not be deleted.");

  // ---- files, and chats from before Drowse 6.0 ----------------------------------------------------------------

  interface Twice { name: string; existing: SavedConversationSummary }
  let file: HTMLInputElement, twice = $state.raw<Twice[]>([]), importing = $state(false);
  async function bring(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement, files = [...(input.files ?? [])];
    input.value = "";
    if (!files.length || importing) return;
    importing = true; error = null; notice = ""; twice = [];
    const got: SavedConversationRecord[] = [], again: Twice[] = [], failed: string[] = [], known = [...chats];
    try {
      for (const one of files) {
        let entries: Awaited<ReturnType<typeof readChatBackupFiles>>;
        try { entries = await readChatBackupFiles(one); } catch (cause) { failed.push(`${one.name}: ${userFacingError(cause, "This file could not be read.")}`); continue; }
        for (const failure of entries.failures) failed.push(`${failure.label}: ${userFacingError(failure.error, "This chat could not be read.")}`);
        for (const { label, candidate } of entries.candidates) {
          try {
            const existing = await findImportedChat(candidate, conversationLibrary, known);
            if (existing) { again.push({ name: candidate.name, existing }); continue; }
            const record = await saveChatImport(candidate, conversationLibrary);
            got.push(record); known.push(summarizeConversation(record));
          } catch (cause) { failed.push(`${label}: ${userFacingError(cause, "This chat could not be imported.")}`); }
        }
      }
      if (got.length) { await refresh(); void requestPersistentConversationStorage(); }
      twice = again;
      notice = got.length === 1 ? `“${got[0].name}” is here.` : got.length ? `${got.length} chats are here.` : "";
      if (failed.length) error = `${failed.length === 1 ? "One could" : `${failed.length} could`} not be imported. ${failed.join(" ")}`;
    } finally { importing = false; }
  }
  const second = (one: Twice) => change("import", async () => { const made = await conversationLibrary.duplicate(one.existing.id); twice = twice.filter((other) => other !== one); await refresh(); notice = `“${made.name}” is a copy.`; }, "The copy could not be made.");

  const all = () => change("import", async () => { const n = twice.length; for (const { existing } of twice) await conversationLibrary.duplicate(existing.id); twice = []; await refresh(); notice = `${n} copies were made.`; }, "Not every copy could be made.");

  let old = $state.raw<LegacyChats>(NO_LEGACY_CHATS), dismissed = $state.raw(readDismissedLegacyChats());
  async function refreshOld(): Promise<void> { try { old = await findLegacyChats(); } catch { old = NO_LEGACY_CHATS; } }
  const older = $derived(legacyNoticeShown(old, dismissed)), unreadable = $derived(issues.filter(({ id }) => !old.conversationIds.includes(id)));
  const downloadOld = () => change("old", async () => { const got = await downloadLegacyChats(); notice = got ? `They are in ${got.filename}.` : "There are none left."; }, "The old chats could not be downloaded. They are still here.");
  const deleteOld = () => change("old", async () => { await deleteLegacyChats(old, (id) => conversationLibrary.delete(id)); asked = null; await refresh(); }, "The old chats could not be deleted.");

  let refused = $state(false);
  const loose = $derived(snapshot.storage !== undefined && snapshot.storage.persisted !== true), asks = typeof navigator.storage?.persist === "function";
  const protect = () => change("storage", async () => { refused = !(await controller.retryPersistence()); }, "The browser did not answer. Try again.");
  const ago = $derived(backedUp ? new Date(backedUp).toLocaleDateString("en-US", { month: "long", day: "numeric" }) : null);

  onMount(() => registerHomeController({
    metadataDraft: () => (naming ? { id: naming, name, dirty: name !== chats.find(({ id }) => id === naming)?.name } : null),
    metadataState: () => chats.map(({ id, metadataVersion }) => [id, metadataVersion]),
    busy: () => opening !== null || changing !== null || importing || fetching,
    open: async (id) => {
      if (opening !== null || changing !== null || importing || fetching) throw new Error("Finish the current chat or model operation before opening another chat.");
      if (checking) throw new Error("Drowse is still checking this device. Try again in a moment.");
      const chat = summarizeConversation(await conversationLibrary.get(id)), own = modelOf(chat);
      const ready = own?.setupComplete && own.fit !== "blocked" && snapshot.runtime.available;
      await open(chat);
      if (ready && error) throw new Error(error);
      return { state: ready ? "opening" : "model_required", chat_id: id, model_id: chat.modelId, model_variant_id: own?.id ?? null };
    },
  }));

  const pageGroups = $derived<MenuGroup[]>([{ items: [
    { label: "Back up all chats", disabled: !shown.length || changing !== null, run: () => void backUp() },
    { label: "Import chats", disabled: importing || changing !== null, run: () => file.click() },
    ...(loose && asks && !refused ? [{ label: "Protect storage", disabled: changing !== null, run: () => void protect() }] : []),
  ] }]);
  const chatGroups = (chat: SavedConversationSummary): MenuGroup[] => [{ items: [
    { label: "Rename", run: () => { naming = chat.id; name = chat.name; } }, { label: "Color", run: () => { coloring = chat.id; } },
    { label: "Make a copy", run: () => void copy(chat) }, { label: "Download", run: () => void download(chat) }, { label: "Delete", run: () => { asked = chat.id; } },
  ] }];
  function held(node: HTMLInputElement): void { node.focus(); void tick().then(() => node.select()); }
</script>

{#snippet line(role: "status" | "alert", say: string, more?: string)}<div class="say" {role} transition:expand><span>{say}{#if more}<small>{more}</small>{/if}</span></div>{/snippet}

<a class="skip-link" href="#saved-chats">Skip to your chats</a>
<div class="home-shell" use:tips>
  <DoorHeader {controller} current="chats" onChats={onChats ?? (() => document.getElementById("home-title")?.focus())} onModels={() => onChooseModels()} />
  <main>
    <div class="top">
      <h1 id="home-title" tabindex="-1">{opening !== null && !workbenchError ? `Opening ${opening === "new" ? model?.name ?? "it" : "your chat"}` : "Chats"}</h1>
      {#if shown.length || unreadable.length}<HeaderMenu groups={pageGroups} label="More for all chats" icon="more" />{/if}
    </div>

    {#if workbenchError}
      <div class="say" role="alert" in:fadeIn><span>{workbenchError}{#if workbenchNeedsReload}<small>{appRefreshSafetyMessage} {reloadInstructions()}</small>{/if}</span><button type="button" class="dw-button" disabled={workbenchReloading} onclick={onRetryWorkbench}>{workbenchReloading ? "Loading again" : workbenchNeedsReload ? "Load the page again" : "Try again"}</button></div>
    {/if}
    {#if snapshot.phase === "unsupported" || snapshot.phase === "failed"}
      <div class="say" role="alert" in:fadeIn><span>This browser can't run a model.<small>{snapshot.detail} Your chats are here all the same.</small></span><button type="button" class="dw-quiet" onclick={() => void controller.check()}>Check again</button></div>
    {:else if model || checking}
      <Pane as="form" field radius="28px" pad="8px" class="new-chat" onsubmit={begin}>
        <textarea bind:this={field} bind:value={text} rows="1" placeholder={model ? model.modelType === "base" ? "Write the beginning of something" : "Ask something new" : "Checking this device"} aria-label="The first message of a new chat" disabled={!model || opening !== null} onkeydown={key}></textarea>
        <div class="row">
          <div class="with">{#if here.length > 1}<Select value={model!.id} ariaLabel="Model" options={here.map(({ id: value, name: label }) => ({ value, label }))} onchange={(id: string) => { picked = id; }} />{:else if model}<span>{model.name}</span>{/if}</div>
          {#if text.trim()}<button type="submit" class="send" disabled={!model || opening !== null} aria-label="Send" in:fadeIn><Icon name="arrowUp" size={18} /></button>
          {:else}<button type="submit" class="dw-quiet" disabled={!model || opening !== null}>New chat</button>{/if}
        </div>
      </Pane>
    {:else if way}
      <div class="say" in:fadeIn><span>{way.name} is downloading.<small>Ask it something now and it answers as soon as it's here.</small></span><button type="button" class="dw-button" onclick={() => onChooseModels(way.id)}>Ask now</button></div>
    {:else if resting}
      <div class="say" in:fadeIn><span>{resting.name} can't be opened right now.<small>{resting.reason}</small></span><button type="button" class="dw-button" onclick={() => onChooseModels(resting.id)}>See models</button></div>
    {:else}
      <div class="say" in:fadeIn><span>There is no model on this device.<small>A chat needs one to answer. Your chats are kept either way.</small></span><button type="button" class="dw-button" onclick={() => onChooseModels()}>Choose a model</button></div>
    {/if}

    {#if error}{@render line("alert", error)}{/if}
    {#if notice}{@render line("status", notice)}{/if}
    {#if twice.length > 2}
      <div class="say" role="status" transition:expand><span>{twice.length} of them are here already.</span><button type="button" class="dw-quiet" onclick={() => { twice = []; }}>Leave them</button><button type="button" class="dw-quiet" disabled={changing !== null} onclick={() => void all()}>Make copies</button></div>
    {:else}{#each twice as one (one)}
      <div class="say" role="status" transition:expand><span>“{one.name}” is here already.</span><button type="button" class="dw-quiet" onclick={() => { twice = twice.filter((other) => other !== one); void open(one.existing); }}>Open it</button><button type="button" class="dw-quiet" onclick={() => void second(one)}>Make a copy</button></div>
    {/each}{/if}
    {#if older}
      <div class="say" transition:expand>
        {#if asked === "old"}<span>Delete them from this browser?<small>This can't be taken back. Download them first to keep them.</small></span><button type="button" class="dw-button" disabled={changing !== null} onclick={() => void deleteOld()}>Delete</button><button type="button" class="dw-quiet" onclick={() => { asked = null; }}>Keep them</button>
        {:else}<span>{legacyChatsTitle(old.keys.length)}<small>This version can't open them. Download them as one file to keep them.</small></span><button type="button" class="dw-button" disabled={changing !== null} onclick={() => void downloadOld()}>Download</button><button type="button" class="dw-quiet" onclick={() => { asked = "old"; }}>Delete</button><button type="button" class="dw-quiet" onclick={() => { dismissed = dismissLegacyChats(old); }}>Not now</button>{/if}
      </div>
    {/if}

    <section id="saved-chats" aria-label="Your chats">
      {#if many}
        <div class="find" class:two={models.length > 1} transition:expand>
          <label><Icon name="search" size={16} /><input type="search" bind:value={query} placeholder="Find a chat" aria-label="Find a chat by its name" autocomplete="off" spellcheck="false" />{#if query}<button type="button" class="clear" aria-label="Clear the search" onclick={(event) => { const field = event.currentTarget.parentElement?.querySelector("input"); query = ""; field?.focus(); }}><Icon name="close" size={16} /></button>{/if}</label>
          <Select value={sort} ariaLabel="Order" options={[{ value: "recent", label: "Latest" }, { value: "name", label: "By name" }, { value: "created", label: "Newest" }]} onchange={(next: Sort) => { sort = next; keep(SORT, next); }} />
          {#if models.length > 1}<Select bind:value={only} ariaLabel="Which model's chats" options={[{ value: "all", label: "Every model" }, ...models]} />{/if}
        </div>
      {/if}
      <input bind:this={file} type="file" multiple accept=".drowsechat,.json,.zip,application/json,application/zip" hidden aria-label="Chat files to import" onchange={bring} />

      {#if loaded && !shown.length && !unreadable.length}
        <div class="none"><p>What you talk about is kept on this device and nowhere else. It will be here.</p><button type="button" class="dw-quiet" disabled={importing} onclick={() => file.click()}>Import chats</button></div>
      {:else if loaded && !found.length && shown.length}
        <div class="none" role="status"><p>No chat by that name.</p><button type="button" class="dw-quiet" onclick={() => { query = ""; only = "all"; }}>Show all</button></div>
      {/if}
      {#each days as day (day.name)}
        {#if day.name}<h2>{day.name}</h2>{/if}
        <ul>
          {#each day.list as chat, i (chat.id)}
            {@const own = modelOf(chat)}{@const missing = !checking && !own?.setupComplete}
            <li data-saved-conversation={chat.id} data-accent={chat.accent ?? "purple"} class:busy={opening === chat.id} in:fadeIn={{ delay: Math.min(stagger(i), 160), duration: 220 }} out:expand={{ duration: 200 }}>
              {#if naming === chat.id}
                <form use:takes class="name" onsubmit={(event) => { event.preventDefault(); void rename(chat); }}><input use:held bind:value={name} maxlength="120" aria-label="A name for this chat" onblur={() => void rename(chat)} onkeydown={(event) => { if (event.key === "Escape") { event.preventDefault(); naming = null; } }} /></form>
              {:else if asked === chat.id}
                <div use:takes class="ask" in:fadeIn><span>Delete “{chat.name}”?</span><button type="button" class="dw-button" onclick={() => remove(chat)}>Delete</button><button type="button" data-safe class="dw-quiet" onclick={() => { asked = null; }}>Keep it</button></div>
              {:else if coloring === chat.id}
                <div use:takes class="ask colors" role="group" aria-label="A color for this chat" in:fadeIn>{#each CONVERSATION_ACCENTS as accent (accent)}<button type="button" data-accent={accent} aria-label={accent} aria-pressed={(chat.accent ?? "purple") === accent} onclick={() => void color(chat, accent)}><i></i></button>{/each}<button type="button" data-safe class="dw-quiet" onclick={() => { coloring = null; }}>Done</button></div>
              {:else}
                <button type="button" class="open" disabled={checking || opening !== null} onclick={() => void open(chat)}><i aria-hidden="true"></i><b dir="auto">{chat.name}</b><small>{[nameOf(chat), ways(chat), missing ? way?.id === chat.modelId ? "downloading" : own && own.fit !== "blocked" ? `needs ${formatBytes(own.remainingDownloadBytes)}` : "its model can't run here" : null].filter(Boolean).join(" · ")}</small><time datetime={new Date(chat.updatedAt).toISOString()}>{when(sort === "created" ? chat.createdAt : chat.updatedAt)}</time></button>
                <span class="ends"><HeaderMenu groups={chatGroups(chat)} label="More for “{chat.name}”" icon="more" bare /></span>
              {/if}
            </li>
          {/each}
        </ul>
      {/each}
      {#if unreadable.length}
        <h2>Can't be read</h2>
        <ul>{#each unreadable as issue (issue.id)}<li><div class="ask"><span>{issue.name || "A chat"}<small>{asked === issue.id ? "Delete what is stored of it?" : "What is stored of it was left as it is."}</small></span>{#if asked === issue.id}<button type="button" class="dw-button" onclick={() => void drop(issue.id)}>Delete</button><button type="button" class="dw-quiet" onclick={() => { asked = null; }}>Keep it</button>{:else}<button type="button" class="dw-quiet" onclick={() => { asked = issue.id; }}>Delete</button>{/if}</div></li>{/each}</ul>
      {/if}
      {#if shown.length && loose}
        <p class="safe">Your chats are only in this browser. It may clear them when it runs low on room{refused ? " and said no to protecting them for now" : ""}. {ago ? `You last backed them up on ${ago}.` : "You haven't backed them up yet."} <button type="button" class="dw-text" disabled={changing !== null} onclick={() => void backUp()}>Back up now</button></p>
      {/if}
    </section>
  </main>
</div>

<div class="undos" role="status" aria-live="polite">
  {#each undos as one (one.id)}<div in:rise={{ y: 12 }} out:fadeOut><Pane radius="26px" pad="0"><span class="undo"><span>Deleted “{one.name}”</span><button type="button" class="dw-text" onclick={() => back(one.id)}>Undo</button></span></Pane></div>{/each}
</div>

{#if way}
  <OnItsWay what="Downloading {way.name}" much="{Math.floor(way.share * 100)}%" share={way.share} onpress={() => onChooseModels(way.id)} />
{/if}

<style>
  .skip-link { position: fixed; left: 16px; top: 12px; z-index: 60; padding: 10px 18px; border-radius: 20px; background: var(--ink); color: var(--paper); font: var(--type-control); translate: 0 -80px; }
  .skip-link:focus { translate: 0; }
  .home-shell { min-height: 100dvh; }
  main { box-sizing: border-box; width: min(100%, calc(880px + 2 * var(--gutter))); margin: 0 auto; padding: clamp(20px, 6vh, 60px) var(--gutter) 112px; }
  .top { display: flex; align-items: center; gap: 16px; margin: 0 0 24px; }
  h1 { flex: 1; min-width: 0; margin: 0; color: var(--ink); font: 600 clamp(32px, 3.6vw, 46px)/1.12 var(--display); letter-spacing: -0.018em; outline: 0; }
  main :global(form.new-chat) { display: grid; padding: 8px; }
  main :global(form.new-chat.pane-field::before) { background: var(--pane-bg); }
  main :global(form.new-chat .dw-quiet) { background: var(--wash2); }
  main :global(form.new-chat .dw-quiet:hover) { background: color-mix(in oklab, var(--tint) 14%, var(--wash2)); }
  textarea { display: block; width: 100%; max-height: 176px; padding: 9px 12px 5px 14px; border: 0; outline: 0; background: none; color: var(--ink); font: 400 17px/1.5 var(--text); resize: none; scrollbar-width: none; }
  textarea::placeholder { color: var(--ink3); opacity: 1; }
  .row { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 40px; }
  .with { min-width: 0; color: var(--ink2); font: var(--type-control); }
  .with > span { padding-left: 14px; }
  .send { display: grid; place-items: center; width: 40px; height: 40px; padding: 0; border: 0; border-radius: 50%; background: var(--ink); color: var(--paper); cursor: pointer; }
  .say { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 10px; margin-top: 14px; padding: 14px 16px 14px 20px; border-radius: 22px; background: var(--wash); color: var(--ink); font: 500 15.5px/23px var(--text); --ground: var(--wash2); }
  .say > span { flex: 1 1 300px; }
  .say .dw-quiet { background: var(--wash2); }
  small { display: block; color: var(--ink2); font: 500 14px/20px var(--text); }
  .find { display: flex; align-items: center; gap: 8px; margin: 34px 0 0; }
  .find label { display: flex; flex: 1; align-items: center; gap: 10px; min-width: 0; height: 40px; padding: 0 16px; border-radius: 20px; background: var(--wash); color: var(--ink3); }
  .find input { flex: 1; min-width: 0; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); -webkit-appearance: none; appearance: none; }
  .find label:focus-within { background: var(--wash2); }
  .find input::-webkit-search-cancel-button { display: none; }
  .clear { display: grid; place-items: center; flex: none; width: 32px; height: 32px; margin-right: -10px; padding: 0; border: 0; border-radius: 16px; background: none; color: var(--ink2); cursor: pointer; }
  /* (A picker is as wide as what it says, and as round as what stands beside it.) */
  .find :global(.sk-select), .with :global(.sk-select) { flex: none; width: auto; }
  .find :global(.sk-select-label), .with :global(.sk-select-label) { flex: 1 1 auto; }
  .find :global(.sk-select-trigger), .with :global(.sk-select-trigger) { min-height: 40px; padding: 0 12px 0 16px; border-radius: 20px; }
  .find :global(.sk-select-trigger) { background: var(--wash); }
  .with :global(.sk-select-trigger) { background: none; color: var(--ink2); }
  .with :global(.sk-select-trigger:hover), .find :global(.sk-select-trigger:hover) { background: var(--wash2); color: var(--ink); }
  h2 { margin: 30px 0 6px; color: var(--ink3); font: var(--type-control); }
  ul { display: grid; gap: 2px; margin: 0 -14px; padding: 0; list-style: none; }
  li { position: relative; min-height: 60px; border-radius: 18px; transition: background-color var(--fast) var(--ease); }
  .open { display: grid; grid-template-columns: 10px minmax(0, 1fr) auto; column-gap: 14px; align-items: center; width: 100%; min-height: 60px; padding: 8px 60px 8px 14px; border: 0; border-radius: 18px; background: none; color: var(--ink); text-align: start; cursor: pointer; }
  .open:disabled { cursor: default; }
  .open i { grid-row: 1 / 3; width: 10px; height: 10px; border-radius: 50%; background: var(--accent); }
  b { overflow: hidden; font: 600 16.5px/23px var(--text); white-space: nowrap; text-overflow: ellipsis; }
  .open small { grid-column: 2; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  time { grid-column: 3; grid-row: 1 / 3; color: var(--ink3); font: 500 14px/20px var(--text); font-variant-numeric: tabular-nums; }
  .busy { background: color-mix(in oklab, var(--tint) 12%, var(--paper)); }
  .ends { position: absolute; top: 0; right: 10px; display: flex; align-items: center; height: 60px; }
  .name, .ask { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-height: 60px; padding: 8px 14px; box-sizing: border-box; }
  .name input { width: 100%; height: 44px; padding: 0 14px; border: 0; border-radius: 14px; outline: 0; background: var(--wash2); color: var(--ink); font: 500 16.5px/24px var(--text); }
  .ask > span { flex: 1; min-width: 200px; color: var(--ink); font: 500 15.5px/22px var(--text); }
  .colors { gap: 4px; }
  .colors button:not(.dw-quiet) { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 50%; background: none; cursor: pointer; }
  .colors i { width: 22px; height: 22px; border-radius: 50%; background: var(--accent); }
  .colors [aria-pressed="true"] { background: var(--wash2); }
  .colors .dw-quiet { margin-left: auto; }
  .none { display: grid; justify-items: start; gap: 14px; margin-top: 40px; }
  .none p, .safe { max-width: 36em; margin: 0; color: var(--ink2); font: 500 16px/25px var(--text); text-wrap: pretty; }
  .safe { margin-top: 36px; color: var(--ink3); font-size: 14.5px; line-height: 22px; }
  .safe button { color: var(--ink); }
  .undos { position: fixed; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom)); z-index: 45; display: grid; gap: 8px; justify-items: center; width: max-content; max-width: calc(100vw - 32px); translate: -50% 0; }
  .undo { display: flex; align-items: center; gap: 16px; height: 52px; padding: 0 10px 0 22px; color: var(--ink); font: 500 15px/22px var(--text); }
  .undo > span { max-width: 52vw; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .undo button { height: 40px; padding: 0 14px; font-weight: 600; color: var(--ink); }
  @media (hover: hover) { li:hover { background: var(--wash); } .send:hover { opacity: 0.88; } }
  @media (max-width: 345px) { .find :global(.sk-select-trigger) { gap: 4px; padding: 0 8px 0 12px; font-size: 14px; } }
  @media (max-width: 560px) {
    .find.two { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
    .find.two label { grid-column: 1 / 3; }
    .find label { height: 44px; border-radius: 22px; }
    .find :global(.sk-select-trigger) { min-height: 44px; border-radius: 22px; }
    .open { column-gap: 12px; }
    .ask > span { flex-basis: 100%; }
  }
</style>
