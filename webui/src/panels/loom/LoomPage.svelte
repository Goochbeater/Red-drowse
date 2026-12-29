<script lang="ts">
  // The loom on the workbench: the conversation as a tree, in five views of the same thing. The map has all of it; the
  // weave has what is read on one side and what could follow on the other; the path and the options are those two by
  // themselves; the starred ones are a list. A search goes through every branch, by text or by a filter of readings.
  import { onMount, tick, untrack } from "svelte";
  import { SvelteSet } from "svelte/reactivity";
  import { Expander, Icon, IconButton, MorphText, Segmented, Tabs, expand } from "@stdlogits/logprob";
  import { loomViewSchema } from "../../lib/interfaceSchemas";
  import { registerInterfaceController } from "../../lib/workspaceController";
  import { ToolError } from "../../lib/webmcp/types";
  import { loomNodeSnippet, loomSearchExcerpt } from "../../lib/loomSearch";
  import { userFacingError } from "../../lib/runtime/userFacingError";
  import type { LoomNodeJSON } from "../../lib/types";
  import type { MenuGroup } from "../../lib/ui/HeaderMenu.svelte";
  import PointMenu, { type MenuAsk } from "../../lib/ui/PointMenu.svelte";
  import { showConversation } from "../../lib/stores/workbench.svelte";
  import { held } from "../../lib/loom/ways.svelte";
  import type { Place } from "../../lib/simple/place";
  import {
    applyTreeFilter, chatLog, chatOr, clearChat, effectiveRawMode, clearNodeSelection, clearTreeFilter, filterState, genStatus, highlightState,
    loomContinueFromCommitted, loomNavigate, loomNodeIntersectsGeneration, loomRegenerateActive, loomStar, loomSwapSeat,
    loomTree, loomUiState, nodeSelection, openDrawer, pinNodeForComparison, pinnedComparison, pushToast, refreshLoomTree,
    sendFork, sessionState, toggleNodeSelection,
  } from "../../lib/stores.svelte";
  import { tokenSentences } from "./loomSentences";
  import Loom, { type Bench } from "./Loom.svelte";
  import LoomDialog from "./LoomDialog.svelte";
  import LoomWeave from "./LoomWeave.svelte";
  import Ways from "./Ways.svelte";

  let { active = true, phone = false }: { active?: boolean; /** A token is read in the conversation, over which its sheet comes up. */ phone?: boolean } = $props();

  let host: HTMLElement | null = $state(null), dialog: LoomDialog | null = $state(null), map: Loom | null = $state(null);
  type View = typeof loomUiState.view;
  const view = $derived(loomUiState.view);
  function show(next: View): void { loomUiState.view = next; }

  // ---- the tree, in the order it is asked for in ---------------------------------------------------------------

  /** What follows something: as it was written, or the least or the most expected first. */
  function kidsOf(id: string): string[] {
    const kids = loomTree.children_of.get(id) ?? [], sort = loomUiState.siblingSort;
    if (sort === "default" || kids.length < 2) return kids;
    const sign = sort === "surprise" ? 1 : -1, p = (kid: string) => loomTree.nodes.get(kid)?.mean_logprob ?? null;
    // (Those without a number come last, in the order they were written in.)
    return kids.map((kid, i) => ({ kid, i, p: p(kid) })).sort((a, b) => (a.p === null || b.p === null ? Number(a.p === null) - Number(b.p === null) : sign * (a.p - b.p)) || a.i - b.i).map(({ kid }) => kid);
  }
  const listed = (node: LoomNodeJSON): boolean => !(node.parent_id === null && node.role === "system" && !node.text);
  /** Everything that was said, each thing before what follows it. */
  const all = $derived.by<LoomNodeJSON[]>(() => {
    const out: LoomNodeJSON[] = [], stack = loomTree.root_id ? [loomTree.root_id] : [];
    while (stack.length) {
      const id = stack.pop()!, node = loomTree.nodes.get(id);
      if (!node) continue;
      if (listed(node)) out.push(node);
      stack.push(...kidsOf(id).toReversed());
    }
    return out;
  });
  const current = $derived(loomTree.active_node_id ? loomTree.nodes.get(loomTree.active_node_id) ?? null : null);
  /** The other answers to the same thing. */
  function beside(node: LoomNodeJSON | null): LoomNodeJSON[] {
    const up = !node ? null : node.recipe !== null ? node.parent_id : node.role !== "system" ? node.id : null;
    return up ? (loomTree.children_of.get(up) ?? []).flatMap((id) => { const own = loomTree.nodes.get(id); return own?.recipe ? [own] : []; }) : [];
  }
  const comparable = $derived(beside(current));
  function compare(node: LoomNodeJSON | null): void {
    const some = beside(node), up = some[0]?.parent_id;
    if (some.length > 1 && up) openDrawer("node_compare", { node_ids: some.map(({ id }) => id), parent_id: up });
  }
  const textOf = (node: LoomNodeJSON): string => loomNodeSnippet(node);
  const roleOf = (node: LoomNodeJSON): string => node.role_label?.trim() || chatOr(node.role, node.role === "user" ? "Your text" : "Continuation");
  const canCut = $derived(Boolean(loomTree.active_node_id) && loomTree.active_node_id !== loomTree.root_id && !loomNodeIntersectsGeneration(loomTree.active_node_id!));

  // ---- looking for something -----------------------------------------------------------------------------------

  let searching = $state(false), field: HTMLInputElement | null = $state(null), foundId = $state<string | null>(null), searchedRoot = loomTree.root_id;
  const results = $derived(filterState.matchingIds === null ? [] : all.filter((node) => filterState.matchingIds!.has(node.id) && (view !== "saved" || node.starred)));
  const at = $derived(results.findIndex(({ id }) => id === foundId));
  const result = $derived(results[Math.max(0, at)] ?? null);
  const excerpt = $derived(result ? loomSearchExcerpt(result.text ?? "", filterState.mode === "text" ? filterState.expr : "") : null);
  const sought = $derived(searching || filterState.expr !== "");

  $effect(() => { void filterState.expr; void filterState.mode; foundId = null; });
  $effect(() => {
    const root = loomTree.root_id;
    void loomTree.rev;
    untrack(() => {
      if (root !== searchedRoot) { searchedRoot = root; clearTreeFilter(); } else if (filterState.expr.trim()) void applyTreeFilter(filterState.expr);
    });
  });
  function look(value: string): void { clearTreeFilter(); filterState.expr = value; if (filterState.mode === "text") void applyTreeFilter(value); }
  function lookBy(mode: string): void { const { expr } = filterState; clearTreeFilter(); filterState.mode = mode === "advanced" ? "advanced" : "text"; look(expr); }
  function stopLooking(): void { clearTreeFilter(); searching = false; loomUiState.filterHelpOpen = false; bared.clear(); }
  async function search(): Promise<void> { searching = true; if (view !== "map" && view !== "saved") show("map"); await tick(); field?.focus(); }
  /** Go to what was found: this one, the next or the one before. */
  async function goFound(by = 0): Promise<void> {
    if (!results.length) return;
    const i = at < 0 ? (by < 0 ? results.length - 1 : 0) : (at + by + results.length) % results.length, { id } = results[i];
    foundId = id;
    // (It may be in a part that is folded away. One that was opened for an earlier match is folded again.)
    const over = new Set<string>();
    for (let up = loomTree.nodes.get(id)?.parent_id; up; up = loomTree.nodes.get(up)?.parent_id) over.add(up);
    for (const one of bared) if (!over.has(one)) { bared.delete(one); folded.add(one); }
    for (const one of over) if (folded.delete(one)) bared.add(one);
    show("map");
    await tick();
    map?.go(id, filterState.mode === "text" ? filterState.expr : "");
  }
  function searchKey(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter") {
      event.preventDefault();
      event.stopPropagation();
      if (filterState.mode === "advanced" && filterState.matchingIds === null) void applyTreeFilter(filterState.expr); else void goFound(event.shiftKey ? -1 : 1);
    } else if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); stopLooking(); }
  }

  // ---- the map ---------------------------------------------------------------------------------------------------

  const folded = new SvelteSet<string>();
  /** What the search has unfolded. */
  const bared = new Set<string>();
  let w = $state(0), h = $state(0), foot = $state(0);
  const narrow = $derived(w < 620);
  const place = $derived<Place>({ narrow, w, h, top: 0, shore: 0, own: w, alone: 0, beside: 0, read: { left: w, top: 0, right: w, bottom: h } });
  const bench: Bench = {
    kids: kidsOf,
    folded,
    get found() { return filterState.matchingIds; },
    get words() { return filterState.matchingIds && filterState.mode === "text" ? filterState.expr.trim().toLowerCase() : ""; },
    get picked() { return new Set([...nodeSelection.ids, ...(pinnedComparison.nodeId ? [pinnedComparison.nodeId] : [])]); },
    reading: (node) => { const name = highlightState.target, value = name ? node.aggregate_readings?.[name] : undefined; return typeof value === "number" ? `${name!.split("/").at(-1)} ${value.toFixed(2)}` : null; },
    look: (id, raw, thought) => void openToken(id, raw, thought),
    menu: (id, spot) => { ask = asked(id, spot); },
    pick: toggleNodeSelection,
    find: () => void search(),
    open: showConversation,
  };
  /** A token's own page, where it is read. */
  async function openToken(id: string, raw: number, thought: boolean): Promise<void> {
    const node = loomTree.nodes.get(id), rows = thought ? node?.thinking_tokens : node?.tokens, tokenIdx = rows?.findIndex((row, i) => (row.raw_index ?? i) === raw) ?? -1;
    if (tokenIdx >= 0) await inspect(id, tokenIdx, thought);
  }
  async function inspect(id: string, tokenIdx: number, thought = false): Promise<void> {
    if (loomTree.active_node_id !== id && !loomTree.activePath.includes(id)) await loomNavigate(id);
    await tick();
    const turnIdx = chatLog.turns.findIndex((turn) => turn.nodeId === id);
    if (turnIdx < 0) { pushToast("That branch could not be opened.", { kind: "error" }); return; }
    if (phone) showConversation();
    openDrawer("token_drilldown", { turnIdx, tokenIdx, isThinking: thought, initialTab: "logits" });
  }

  // ---- what can be done with a turn ----------------------------------------------------------------------------

  let ask = $state.raw<MenuAsk | null>(null), made = $state<string | null>(null);
  const openFrom = (event: MouseEvent, groups: (at: MenuAsk["at"]) => MenuAsk): void => { const box = (event.currentTarget as HTMLElement).getBoundingClientRect(); ask = groups({ x: box.right, y: box.bottom + 6, end: true }); };
  const form = (kind: Parameters<LoomDialog["open"]>[0], id: string | null, text = "", trigger: HTMLElement | null = null): void => { void dialog?.open(kind, id, text, 1, trigger); };

  function asked(id: string, spot: MenuAsk["at"]): MenuAsk {
    const node = loomTree.nodes.get(id), generated = node?.recipe !== null, kids = loomTree.children_of.get(id)?.length ?? 0;
    const groups: MenuGroup[] = !node ? [] : [
      { items: [
        { label: "Use this path", run: () => void loomNavigate(id) },
        { label: "Generate another reply…", run: async () => { if (loomTree.active_node_id !== id) await loomNavigate(id); form("regenerate", id); } },
        { label: "Generate several replies…", run: () => form("regen_mode", id) },
        { label: "Create guided variations…", run: () => form("fanout", generated && node.parent_id ? node.parent_id : id, "0.0, 0.3, 0.6") },
      ] },
      { items: [
        { label: "Edit this turn…", run: () => form("edit", id, node.text) },
        { label: "Write an alternative…", run: () => form("branch", id, node.text) },
        ...(sessionState.info?.scene_mode && node.role !== "system" ? [{ label: "Swap speaker on a new branch", run: async () => { const other = await loomSwapSeat(id); if (other) await loomNavigate(other); } }] : []),
        { label: node.starred ? "Take the star off" : "Star it", run: () => void loomStar(id, !node.starred) },
        { label: "Write a note…", run: () => form("note", id, node.notes ?? "") },
        ...(kids ? [{ label: folded.has(id) ? "Unfold what follows" : "Fold what follows", run: () => { if (!folded.delete(id)) folded.add(id); } }] : []),
      ] },
      { items: [
        { label: "Compare the replies…", run: () => compare(node), disabled: beside(node).length < 2 },
        ...(generated ? [
          { label: nodeSelection.ids.includes(id) ? "Leave out of the comparison" : "Add to a comparison", run: () => toggleNodeSelection(id) },
          { label: pinnedComparison.nodeId === id ? "Take the pin off" : "Pin to compare with", run: () => pinNodeForComparison(id) },
        ] : []),
      ] },
      { items: [{ label: "Cut this branch…", run: () => form("delete", id), disabled: loomNodeIntersectsGeneration(id) }] },
    ];
    return { groups, label: "Turn actions", about: node ? textOf(node) : undefined, at: spot };
  }
  const page = (spot: MenuAsk["at"]): MenuAsk => ({ label: "Loom actions", at: spot, groups: [
    { items: [{ label: "Save the loom…", run: () => openDrawer("save_conversation") }, { label: "Open a loom…", run: () => openDrawer("load_conversation") }] },
    { items: [{ label: "New path from the start", run: () => void clearChat() }, { label: "Load it again", run: () => void refreshLoomTree() }] },
    { items: [{ label: "Cut this branch…", run: () => form("delete", loomTree.active_node_id), disabled: !canCut }, { label: "Clear the loom…", run: () => form("clear", loomTree.root_id), disabled: genStatus.active || !loomTree.loaded || loomTree.nodes.size <= 1 }] },
  ] });

  async function use(node: LoomNodeJSON): Promise<void> { if (loomTree.active_node_id !== node.id) await loomNavigate(node.id); }
  async function grow(node: LoomNodeJSON): Promise<void> {
    if (node.recipe === null) { await loomContinueFromCommitted(node.id, { n: 1 }); return; }
    await use(node);
    await loomRegenerateActive(1);
  }
  /** Keep an answer up to a token, that one too, and write on from there. */
  async function branchAfter(node: LoomNodeJSON, i: number): Promise<void> {
    const token = node.tokens?.[i];
    if (genStatus.active) { pushToast("Finish or stop the current reply before starting another branch."); return; }
    if (token?.raw_index == null || token.token_id == null) { pushToast("This saved reply does not contain an exact token boundary.", { kind: "error" }); return; }
    try { await sendFork(node.id, token.raw_index, token.token_id, true); } catch (error) { pushToast(userFacingError(error, "A new continuation could not be started from that word."), { kind: "error" }); }
  }

  // ---- the path and the options ----------------------------------------------------------------------------------

  const path = $derived(loomTree.activePath.flatMap((id) => { const node = loomTree.nodes.get(id); return node && listed(node) ? [node] : []; }));
  const options = $derived.by(() => { const up = !current ? null : current.recipe !== null && current.parent_id ? current.parent_id : current.id; return up ? kidsOf(up).flatMap((id) => loomTree.nodes.get(id) ?? []) : []; });
  const starred = $derived(all.filter((node) => node.starred && (filterState.matchingIds === null || filterState.matchingIds.has(node.id))));

  /** Ctrl+R, E, B, N and D ask for a dialog from anywhere on the workbench. */
  let answered = 0;
  $effect(() => { const { seq, kind, nodeId, text, n } = loomUiState.modalRequest; if (seq !== answered && kind) { answered = seq; void dialog?.open(kind, nodeId, text, n); } });

  onMount(() => registerInterfaceController("loom", {
    schema: loomViewSchema,
    read: () => { const { zoom, x, y } = map?.looking() ?? { zoom: 1, x: 0, y: 0 }; return { values: { zoom, camera: { x, y }, collapsed_ids: [...folded] }, search: { count: results.length, index: at, node_id: foundId }, visible: active }; },
    update: async (change) => {
      const ids = change.collapsed_ids as string[] | undefined;
      if (ids?.some((id) => !loomTree.nodes.has(id))) throw new ToolError("NOT_FOUND", "A collapsed node is no longer in this tree.");
      if ((change.zoom !== undefined || change.camera || change.search_match) && (!active || !map)) throw new ToolError("NOT_READY", "Open the visible Loom map before adjusting its camera.");
      if (change.search_match && !results.length) throw new ToolError("NOT_FOUND", "This search has no matching nodes.");
      if (ids) { folded.clear(); for (const id of ids) folded.add(id); }
      if (change.zoom !== undefined) map?.zoomTo(change.zoom as number);
      if (change.camera === "fit") map?.all();
      if (change.camera === "current") map?.here();
      if (change.search_match) { if (change.search_match === "first") foundId = null; await goFound(change.search_match === "previous" ? -1 : change.search_match === "next" ? 1 : 0); }
    },
  }));
</script>

<section class="loom-page" aria-label="Loom" bind:this={host}>
  <header>
    <IconButton icon="left" label="Back to the conversation" onclick={showConversation} />
    <div class="views"><Tabs label="Loom views" scroll value={view} onchange={(next) => show(next)} options={[
      { value: "map", label: "Map" }, { value: "weave", label: "Weave" }, { value: "path", label: "Path" },
      { value: "options", label: "Options", count: String(options.length) }, { value: "saved", label: "Starred", count: String(starred.length) },
    ]} /></div>
    <span class="end">
      {#if comparable.length > 1}<button type="button" class="dw-quiet compare" onclick={() => compare(current)}>Compare {comparable.length}</button>{/if}
      <IconButton icon="search" label="Search every branch (/)" pressed={sought} onclick={() => (sought ? stopLooking() : void search())} />
      <IconButton icon="menu" label="Loom actions" onclick={(event: MouseEvent) => openFrom(event, page)} />
    </span>
  </header>

  {#if sought}
    <div class="search" transition:expand>
      <div class="row">
        <label><span class="sr-only">{filterState.mode === "text" ? "Search messages" : "Advanced filters"}</span>
          <input type="search" bind:this={field} value={filterState.expr} oninput={(event) => look(event.currentTarget.value)} onkeydown={searchKey} placeholder={filterState.mode === "text" ? "Search every branch" : "starred, text:fox"} aria-invalid={filterState.error ? true : undefined} aria-describedby="loom-search-status" />
        </label>
        <Segmented label="Search mode" value={filterState.mode} onchange={lookBy} options={[{ value: "text", label: "Text" }, { value: "advanced", label: "Filter" }]} />
        {#if filterState.mode === "advanced"}
          <button type="button" class="dw-quiet" onclick={() => void applyTreeFilter(filterState.expr)}>Apply</button>
          <button type="button" class="dw-text" aria-expanded={loomUiState.filterHelpOpen} onclick={() => (loomUiState.filterHelpOpen = !loomUiState.filterHelpOpen)} aria-label="How advanced filters work">How</button>
        {/if}
      </div>
      {#if filterState.expr}
        <div class="found">
          <p id="loom-search-status" role="status"><MorphText text={filterState.loading ? "Searching…" : filterState.error ?? (filterState.matchingIds === null ? "" : results.length ? `${Math.max(0, at) + 1} of ${results.length}` : "No messages match")} /></p>
          {#if result && excerpt}
            <button type="button" class="excerpt" aria-label="Show the match on the map" onclick={() => void goFound()}><span dir="auto">{excerpt.before}<mark>{excerpt.match}</mark>{excerpt.after}</span></button>
            <IconButton icon="up" label="Previous match" onclick={() => void goFound(-1)} /><IconButton icon="down" label="Next match" onclick={() => void goFound(1)} />
          {/if}
        </div>
      {/if}
      {#if filterState.mode === "advanced" && loomUiState.filterHelpOpen}
        <div class="help" data-catch role="region" aria-label="Filter grammar help" transition:expand>
          <p>Commas join filters. A message has to match every one.</p>
          <dl>
            <dt><code>text:fox</code></dt><dd>has these words in it</dd>
            <dt><code>starred</code></dt><dd>has a star</dd>
            <dt><code>agg:angry.calm &gt; 0.4</code></dt><dd>its reading over the whole reply; <code>any:</code> at any token, <code>last:</code> at its last</dd>
            <dt><code>sort:surprise</code></dt><dd>the least expected replies first; <code>sort:confidence</code> the most expected</dd>
          </dl>
        </div>
      {/if}
    </div>
  {/if}

  {#if nodeSelection.ids.length || loomUiState.siblingSort !== "default" || made}
    <div class="status" transition:expand>
      {#if loomUiState.siblingSort !== "default"}<span>{loomUiState.siblingSort === "surprise" ? "Least expected first" : "Most expected first"}</span>{/if}
      {#if made && made === loomTree.active_node_id}<span role="status">Branch created</span>{/if}
      {#if nodeSelection.ids.length}
        <span>{nodeSelection.ids.length} to compare</span>
        <button type="button" class="dw-text" disabled={nodeSelection.ids.length < 2} onclick={() => openDrawer("node_compare", { node_ids: [...nodeSelection.ids] })}>Compare them</button>
        <button type="button" class="dw-text" onclick={clearNodeSelection}>Clear</button>
      {/if}
    </div>
  {/if}

  {#if loomTree.error}
    <div class="empty" role="alert"><p>The loom could not load.</p><button type="button" class="dw-quiet" onclick={() => void refreshLoomTree()}>Try again</button></div>
  {:else if view === "map"}
    <div class="map" bind:clientWidth={w} bind:clientHeight={h}>
      {#if active && w && h}
        <Loom bind:this={map} {place} foot={foot + 12} {bench} />
        {#if held.from || held.ends.length || genStatus.active}<div class="ways" data-catch bind:clientHeight={foot}><Ways narrow={narrow && h > w} tight={w < 760 && !(narrow && h > w)} onall={() => map?.all()} /></div>{/if}
      {/if}
    </div>
  {:else if view === "weave"}
    <div class="weave">{#key loomTree.root_id}<LoomWeave {active} oninspect={(node, i) => void inspect(node.id, i)} onwrite={(node, trigger) => form("branch", node.id, node.text, trigger)} />{/key}</div>
  {:else if view === "path"}
    <div class="scroll" role="list" aria-label={chatOr("Current conversation path", "Current path")}>
      {#each path as node (node.id)}
        <article role="listitem" class="piece" class:asked={node.role === "user" && !effectiveRawMode()}>
          <p class="who">{roleOf(node)}<IconButton icon="menu" label="Actions for {roleOf(node)}" onclick={(event: MouseEvent) => openFrom(event, (spot) => asked(node.id, spot))} /></p>
          {#if node.thinking_tokens?.length}
            <Expander label="Thinking, {node.thinking_tokens.length} tokens"><p class="text thought">{#each node.thinking_tokens as token, i}{@render bit(node.id, i, i ? token.text : token.text.trimStart(), true)}{/each}</p></Expander>
          {/if}
          {#if node.tokens?.length}
            <p class="text">{#each tokenSentences(node.tokens) as { start, end } (start)}{@const last = node.tokens[end]}{@const after = last.text.slice(last.text.trimEnd().length)}<span class="sentence">{#each node.tokens.slice(start, end + 1) as { text }, i (start + i)}{@render bit(node.id, start + i, (start + i ? text : text.trimStart()).slice(0, start + i === end && after ? -after.length : undefined), false)}{/each}<button type="button" class="on" aria-label="Branch after this sentence" data-tip="Branch after this" disabled={genStatus.active || last.raw_index == null || last.token_id == null} onclick={() => void branchAfter(node, end)}><Icon name="branch" size={15} /></button>{after}</span>{/each}</p>
          {:else}
            <p class="text">{node.text || textOf(node)}</p>
          {/if}
        </article>
      {:else}<p class="none">{chatOr("Nothing has been said yet.", "Nothing has been written yet.")}</p>{/each}
    </div>
  {:else if view === "options"}
    <div class="scroll">
      {#if current}
        <div class="after"><p dir="auto">{textOf(current.recipe !== null && current.parent_id ? loomTree.nodes.get(current.parent_id) ?? current : current)}</p>
          <button type="button" class="dw-button" disabled={genStatus.active} onclick={() => void grow(current)}>{genStatus.active ? "Generating…" : "Generate another"}</button>
          {#if current.parent_id}<button type="button" class="dw-quiet" onclick={(event) => form("branch", current.id, current.text, event.currentTarget)}>Write one</button>{/if}
        </div>
      {/if}
      <div class="cards" role="list" aria-label="Alternative paths">
        {#each options as node, i (node.id)}
          <article role="listitem" class="card" data-catch class:chosen={loomTree.activePath.includes(node.id)}>
            <p class="who">{i + 1} · {roleOf(node)}{#if node.starred}<Icon name="star" size={13} />{/if}<span class="acts">{#if loomTree.activePath.includes(node.id)}<span>Current path</span>{:else}<button type="button" class="dw-quiet" onclick={() => void use(node)}>Use this path</button>{/if}<IconButton icon="menu" label="Actions for option {i + 1}" onclick={(event: MouseEvent) => openFrom(event, (spot) => asked(node.id, spot))} /></span></p>
            <p class="text" dir="auto">{node.text.trimStart() || textOf(node)}</p>
          </article>
        {:else}<p class="none">No alternatives here yet.</p>{/each}
      </div>
    </div>
  {:else}
    <div class="scroll">
      <div class="cards" role="list" aria-label="Starred conversation points">
        {#each starred as node (node.id)}
          <article role="listitem" class="card" data-catch class:chosen={loomTree.activePath.includes(node.id)}>
            <p class="who">{roleOf(node)}<span class="acts"><button type="button" class="dw-quiet" onclick={() => { show("map"); void tick().then(() => map?.go(node.id)); void use(node); }}>Show on the map</button><IconButton icon="star" label="Take the star off" pressed onclick={() => void loomStar(node.id, false)} /><IconButton icon="menu" label="Actions for {roleOf(node)}" onclick={(event: MouseEvent) => openFrom(event, (spot) => asked(node.id, spot))} /></span></p>
            {#if node.notes}<p class="note">{node.notes}</p>{/if}
            <p class="text" dir="auto">{node.text || textOf(node)}</p>
          </article>
        {:else}<p class="none">{filterState.matchingIds !== null ? "No starred messages match." : "Nothing is starred yet. A star keeps a place in the loom within reach."}</p>{/each}
      </div>
    </div>
  {/if}
</section>

{#snippet bit(id: string, i: number, text: string, thought: boolean)}<span class="token" role="button" tabindex="0" aria-label="Open token {i + 1}: {text.trim() || 'whitespace'}" onclick={() => void inspect(id, i, thought)} onkeydown={(event) => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); void inspect(id, i, thought); } }}>{text}</span>{/snippet}

{#if ask}<PointMenu {ask} onclose={() => { ask = null; }} />{/if}

<LoomDialog bind:this={dialog} onsearchmatch={async () => { show("map"); await tick(); await goFound(); }} onbranchcreated={(id) => { made = id; }} onclosed={(trigger) => { if (trigger?.isConnected) trigger.focus({ preventScroll: true }); else host?.querySelector<HTMLElement>(".loom")?.focus({ preventScroll: true }); }} />

<style>
  .loom-page { position: relative; container: loom-page / inline-size; display: flex; flex-direction: column; gap: var(--s3); height: 100%; min-width: 0; min-height: 0; color: var(--ink2); font: var(--type-small); }
  header { display: flex; flex: none; align-items: center; gap: var(--s3); min-width: 0; }
  .views { flex: 1; min-width: 0; }
  .views :global(.tabs) { flex-wrap: nowrap; overflow-x: auto; scrollbar-width: none; }
  .end { display: flex; align-items: center; gap: var(--s2); }
  .search { display: grid; flex: none; gap: var(--s2); }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .row label { flex: 1 1 190px; }
  .row input { width: 100%; height: 40px; padding: 0 var(--s4); border: 0; border-radius: var(--r-pill); background: var(--wash); color: var(--ink); font: 500 15px/20px var(--text); }
  .found { display: flex; align-items: center; gap: var(--s2); min-height: 36px; }
  .found p { flex: none; margin: 0 var(--s2) 0 var(--s4); color: var(--ink2); font: var(--type-small); font-variant-numeric: tabular-nums; }
  .excerpt { flex: 1; min-width: 0; padding: 8px 14px; border: 0; border-radius: var(--r-box); background: var(--wash); color: var(--ink2); font: var(--type-small); text-align: start; cursor: pointer; }
  .excerpt span { overflow-wrap: anywhere; }
  .excerpt:hover { background: var(--wash2); }
  mark { background: none; color: var(--tint); font-weight: 600; }
  .help { padding: var(--s3) var(--s4); border-radius: var(--r-box); background: var(--wash); }
  .help p { margin: 0 0 var(--s2); }
  .help dl { display: grid; grid-template-columns: auto minmax(0, 1fr); gap: 4px var(--s4); margin: 0; }
  .help dd { margin: 0; }
  .help code { color: var(--ink); font-weight: 500; }
  .status { display: flex; flex: none; flex-wrap: wrap; align-items: center; gap: var(--s1) var(--s4); }

  /* The map has all there is, and what can be written from it stands at its foot. */
  .map { position: relative; flex: 1; min-height: 0; margin: 0 calc(-1 * var(--s3)); overflow: clip; border-radius: var(--r-row); }
  .ways { position: absolute; left: 50%; bottom: 12px; z-index: 22; box-sizing: border-box; width: max-content; max-width: calc(100% - 24px); padding: 6px 6px 0; translate: -50% 0; border-radius: 28px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px); }
  .weave { display: flex; flex: 1; min-width: 0; min-height: 0; container: loom / inline-size; }

  .scroll { display: grid; flex: 1; align-content: start; gap: var(--s4); min-height: 0; margin: 0 -4px; padding: 4px 4px var(--s7); overflow-y: auto; overscroll-behavior: contain; scrollbar-width: thin; }
  .who { display: flex; align-items: center; gap: var(--s2); min-height: 36px; margin: 0; color: var(--ink3); font: 500 13px/18px var(--text); }
  .who > :global(:last-child:not(svg)) { margin-left: auto; }
  .text { margin: 0; color: var(--ink); font: 400 15px/24px var(--text); white-space: pre-wrap; overflow-wrap: anywhere; }
  .piece { display: grid; justify-items: start; gap: var(--s1); width: 100%; max-width: 680px; margin: 0 auto; }
  .piece .who { width: 100%; }
  .piece .text { position: relative; box-sizing: border-box; max-width: 100%; font: 400 16px/27px var(--text); }
  .thought { color: var(--ink2); }
  .asked .text { padding: 9px 16px; border-radius: 20px; background: color-mix(in oklab, var(--tint) 10%, var(--wash)); }
  .token { border-radius: 4px; cursor: pointer; }
  .token:hover { background: color-mix(in oklab, var(--tint) 16%, transparent); box-shadow: 0 0 0 1px color-mix(in oklab, var(--tint) 16%, transparent); }
  /* The way to go on from the end of a sentence: in the line where a finger has to find it, and over the end of the
     sentence the pointer is on where there is one. */
  .on { display: inline-grid; place-items: center; width: 26px; height: 24px; margin: 0 1px; padding: 0; border: 0; border-radius: 12px; background: none; color: var(--tint); vertical-align: -6px; cursor: pointer; }
  .on:disabled { color: var(--ink-off); cursor: default; }
  @media (hover: hover) {
    .on { position: absolute; z-index: 2; width: 34px; height: 28px; margin: -27px 0 0 -20px; border-radius: 14px; background: var(--ink); color: var(--paper); opacity: 0; transition: opacity var(--fast) var(--ease); }
    .sentence:hover .on:not(:disabled), .on:focus-visible { opacity: 1; }
    .token { transition: color var(--fast) var(--ease); }
    .piece:has(.sentence:hover) .sentence:not(:hover) .token { color: var(--ink3); }
  }
  .after { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2) var(--s3); }
  .after p { flex: 1 1 260px; margin: 0; color: var(--ink); font: 500 16px/24px var(--text); overflow-wrap: anywhere; }
  .cards { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 320px), 1fr)); align-items: start; gap: var(--s3); }
  .card { display: grid; gap: var(--s2); min-width: 0; padding: var(--s3) var(--s3) var(--s4) var(--s4); border-radius: var(--r-row); background: var(--wash); transition: background-color var(--glide) var(--ease); }
  .card.chosen { background: color-mix(in oklab, var(--tint) 12%, var(--wash)); }
  .card .text { padding-right: var(--s2); }
  .card .dw-quiet { background: var(--paper); }
  .note { margin: 0; color: var(--ink2); }
  .acts { display: flex; align-items: center; gap: var(--s2); color: var(--ink2); font: var(--type-control); }
  .none { margin: 0; color: var(--ink2); font: var(--type-body); }
  .empty { display: grid; gap: var(--s3); justify-items: start; color: var(--ink2); }
  @container loom-page (max-width: 620px) { .compare { display: none; } }
  @media (max-height: 520px) { .loom-page { padding-top: var(--s2); } }
  @media (max-width: 720px), (max-height: 520px) {
    header { gap: var(--s2); }
    .row input { font-size: 16px; }
    .map { margin: 0 calc(-1 * var(--s4)); border-radius: 0; }
  }
</style>
