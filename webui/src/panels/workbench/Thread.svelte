<script lang="ts">
  // The thread: the loom as the path you are on. One row per turn on the active path (a pip, the
  // turn's first lines, and which of its siblings it is), then, dimmed, the turns below the chosen
  // one the way you last came down (lib/threadPath.ts), so choosing an earlier turn keeps the rest
  // in reach; the chat's other saved threads under Earlier, and the loom's map and weave one step
  // away in the Page region.
  import { onMount } from "svelte";
  import { loomNavigate, loomTree } from "../../lib/stores/loom.svelte";
  import { loomUiState } from "../../lib/stores/loomUi.svelte";
  import { loomNodeSnippet } from "../../lib/loomSearch";
  import { rememberWay, wayDown } from "../../lib/threadPath";
  import ChatName from "../ChatName.svelte";
  import ConversationFormat from "./ConversationFormat.svelte";
  import { chatOr, genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { conversationLibrary, onConversationLibraryChanged, savedConversationState } from "../../lib/stores/savedConversations.svelte";
  import { openDrawer } from "../../lib/stores/drawers.svelte";
  import { showLoom } from "../../lib/stores/workbench.svelte";
  import { openSavedChat, startNewChat } from "../../lib/savedChatOpen";
  import { userFacingError } from "../../lib/runtime/userFacingError";
  import type { SavedConversationSummary } from "../../lib/conversationLibrary";
  import type { LoomNodeJSON } from "../../lib/types";
  import { ends, upTo } from "../../lib/ends";

  /** Whether the conversation's format sits under the header (the workbench's widest layout; the
   *  others carry it in the row the thread folds into). */
  let { format = false }: { format?: boolean } = $props();

  interface Row {
    node: LoomNodeJSON;
    model: boolean;
    snippet: string;
    meta: string;
    /** Below the chosen turn: kept in reach, dimmed. */
    after: boolean;
  }

  /** Each node's child on the last active path through it: the way back down (not reactive; each
   *  path is remembered as the rows are drawn from it). */
  const way = new Map<string, string>();

  const rows = $derived.by<Row[]>(() => {
    const out: Row[] = [];
    const active = loomTree.activePath.at(-1);
    rememberWay(way, loomTree.activePath);
    const below = active === undefined ? [] : wayDown(active, loomTree.children_of, way);
    for (const id of [...loomTree.activePath, ...below]) {
      const node = loomTree.nodes.get(id);
      if (!node) continue;
      if (node.parent_id === null && node.role === "system" && !node.text) continue;
      const siblings = node.parent_id ? loomTree.children_of.get(node.parent_id) ?? [] : [];
      const parts: string[] = [];
      if (siblings.length > 1) parts.push(`${siblings.indexOf(id) + 1} of ${siblings.length}`);
      if (node.applied_steering) parts.push("steered");
      if (node.role === "system") parts.unshift("system");
      out.push({
        node,
        model: node.role === "assistant",
        snippet: loomNodeSnippet(node, node.id === loomTree.pendingNodeId ? "Writing…" : "Empty"),
        meta: parts.join(" · "),
        after: below.includes(id),
      });
    }
    return out;
  });

  const branches = $derived.by(() => {
    let leaves = 0;
    for (const [id] of loomTree.nodes) {
      if (id !== loomTree.root_id && (loomTree.children_of.get(id)?.length ?? 0) === 0) leaves += 1;
    }
    return leaves;
  });

  let saved = $state<SavedConversationSummary[]>([]);
  const current = $derived(saved.find(row => row.id === savedConversationState.activeId) ?? null);
  const earlier = $derived(saved
    .filter(row => row.id !== savedConversationState.activeId && row.modelId === sessionState.info?.model_id)
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .slice(0, 4));
  const name = $derived.by(() => {
    if (current?.name) return current.name;
    if (loomTree.name) return loomTree.name;
    const first = rows.find(row => row.node.role === "user")?.snippet;
    if (!first) return "New conversation";
    return upTo(first, 40);
  });

  async function refreshSaved(): Promise<void> {
    try { saved = (await conversationLibrary.listSummaries()).conversations; }
    catch { saved = []; }
  }

  onMount(() => {
    void refreshSaved();
    return onConversationLibraryChanged(refreshSaved);
  });
  $effect(() => {
    void savedConversationState.activeId;
    void refreshSaved();
  });

  async function go(row: Row): Promise<void> {
    if (row.node.id === loomTree.active_node_id) return;
    try { await loomNavigate(row.node.id); }
    catch (error) { pushToast(userFacingError(error, "That point in the thread could not be opened."), { kind: "error" }); }
  }

  let opening = $state<string | null>(null);
  async function open(row: SavedConversationSummary): Promise<void> {
    if (genStatus.active || opening) return;
    opening = row.id;
    try {
      const { name: opened } = await openSavedChat(row.id);
      pushToast(`Opened “${opened}”.`, { kind: "info" });
    } catch (error) {
      pushToast(userFacingError(error, "This conversation could not be opened. Your current work was left unchanged."), { kind: "error" });
    } finally { opening = null; }
  }

  async function begin(): Promise<void> {
    try { await startNewChat(); }
    catch (error) { pushToast(userFacingError(error, "A new chat could not be started."), { kind: "error" }); }
  }

  function view(next: "map" | "weave"): void {
    loomUiState.view = next;
    showLoom();
  }
</script>

<div class="dw-sec-head">
  <ChatName {name} lines={2} />
  {#if branches > 1}<span class="meta">{branches} branches</span>{/if}
</div>
{#if format}<ConversationFormat />{/if}

{#if rows.length}
  <div class="dw-nodes" aria-label="The path you are on">
    {#each rows as row (row.node.id)}
      <button type="button" class="dw-nodeRow" class:dw-indent={row.model} class:after={row.after}
        aria-current={row.node.id === loomTree.active_node_id ? "true" : undefined} onclick={() => void go(row)}>
        <span class="dw-pip" class:is-model={row.model}></span>
        <span><span class="dw-snip" use:ends={{ text: row.snippet, quiet: true }}>{row.snippet}</span>{#if row.meta}<span class="meta">{row.meta}</span>{/if}</span>
      </button>
    {/each}
  </div>
{:else}
  <p class="meta empty">Nothing yet</p>
{/if}

<div class="two">
  <button type="button" class="dw-quiet" onclick={() => view("map")}>Map</button>
  <button type="button" class="dw-quiet" onclick={() => view("weave")}>Weave</button>
</div>

<div class="dw-sec">
  {#if earlier.length}
    <span class="head">Earlier</span>
    <div class="dw-nodes">
      {#each earlier as row (row.id)}
        <button type="button" class="dw-nodeRow chat" data-accent={row.accent ?? "purple"} aria-busy={opening === row.id} disabled={genStatus.active} onclick={() => void open(row)}>
          <span class="dw-pip"></span>
          <span><span class="dw-snip" use:ends={row.name}>{row.name}</span>{#if row.threadCount > 1}<span class="meta">{row.threadCount} branches</span>{/if}</span>
        </button>
      {/each}
    </div>
  {/if}
  <div class="two">
    <button type="button" class="dw-quiet" disabled={genStatus.active || loomTree.nodes.size <= 1} onclick={() => void begin()}>{chatOr("New chat", "New text")}</button>
    <button type="button" class="dw-quiet" onclick={() => openDrawer("load_conversation")}>{chatOr("Saved chats", "Saved texts")}</button>
  </div>
</div>

<style>
  .empty { padding: 0 var(--s3); }
  /* (Two and two in columns, the second for the longer name.) */
  .two { display: grid; grid-template-columns: minmax(0, 9fr) minmax(0, 11fr); gap: var(--s2); max-width: 264px; }
  .two .dw-quiet { justify-content: center; padding: 0 var(--s2); white-space: nowrap; }
  .chat .dw-pip { background: var(--accent); }
  .dw-nodeRow:disabled { opacity: var(--dim); cursor: default; }
  /* The turns below the chosen one: the quietest ink, until the pointer is on one. */
  .after { color: var(--ink3); transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .after .meta { color: inherit; }
  .after .dw-pip { background: color-mix(in oklab, var(--ink) 28%, transparent); }
  @media (hover: hover) { .after:hover { color: var(--ink2); } }
</style>
