<script lang="ts">
  // The workbench: three regions on paper, Thread | Page | Inspector, as the ratified canvas draws
  // them (Main, Instruments). Wide (1240 px and up) they sit side by side and each scrolls on its
  // own. Narrower, the thread folds into a row over the page and the Inspector keeps its column
  // beside the page, so a selection always shows. On a phone it is one column (Phone): the thread
  // folds into a row over the conversation, the inspector rises as a sheet between the conversation
  // and the composer, and the composer folds away while the sheet is pulled up. A phone on its side
  // (520 px tall or less) is short of height, not width: the conversation keeps the column under
  // the thread row and the composer, or the inspector, takes a column beside it. The conversation's
  // format sits by the thread's header: under it in the thread column, else in the folded row. The
  // loom has the thread's column too, and the inspector's where the page is not wide, until
  // something is selected; on a phone it has the screen.
  import { untrack } from "svelte";
  import { MediaQuery } from "svelte/reactivity";
  import { Icon } from "@stdlogits/logprob";
  import Chat from "../Chat.svelte";
  import LoomPage from "../loom/LoomPage.svelte";
  import Thread from "./Thread.svelte";
  import ConversationFormat from "./ConversationFormat.svelte";
  import Inspector from "../inspector/Inspector.svelte";
  import { workbenchUi } from "../../lib/stores/workbench.svelte";
  import { clearSelection, selection, selectionIdentity, selectionStep } from "../../lib/stores/selection.svelte";

  let { phone = false, active = true }: { phone?: boolean; active?: boolean } = $props();

  let threadOpen = $state(false);
  /** The three regions side by side, the thread a column of its own. */
  const wideQuery = new MediaQuery("min-width: 1240px");
  const threadColumn = $derived(!phone && wideQuery.current);
  const loomPage = $derived(workbenchUi.page === "loom");
  // The loom page takes the phone's whole column, so the sheet waits until the conversation is back.
  // A steering term opens in place over the composer, not in the sheet.
  const selecting = $derived(selection.current.kind !== "none");
  const sheetShown = $derived(!loomPage && (selecting || workbenchUi.sheet));

  $effect(() => {
    // The loom takes the phone's column: opening it folds the thread (its way in), which would
    // otherwise hold most of the column over the map.
    if (phone && loomPage) untrack(() => (threadOpen = false));
  });

  $effect(() => {
    // A fresh selection on the phone rises at the peek height. Clearing the selection to show the
    // instruments in the sheet (the sampling line, the crumb) keeps the sheet where it was asked.
    if (!selecting && !untrack(() => workbenchUi.sheet)) workbenchUi.sheetOpen = false;
  });

  // A new token or unit opens its view at the top (its header, p and alternatives), not at the
  // scroll the Inspector last had for something else. A step of the token cursor keeps the scroll.
  let inspector: HTMLElement | null = $state(null);
  let sheetBody: HTMLElement | null = $state(null);
  const selectionKey = $derived(selectionIdentity(selection.current));
  $effect(() => {
    if (selectionKey === null) return;
    untrack(() => {
      if (selectionStep.stepped) return;
      if (inspector) inspector.scrollTop = 0;
      if (sheetBody) sheetBody.scrollTop = 0;
    });
  });

  function closeSheet(): void {
    clearSelection();
    workbenchUi.sheet = false;
    workbenchUi.sheetOpen = false;
  }
</script>

<div class="workbench" class:phone class:loom-page={loomPage} class:selecting class:sheet-shown={phone && sheetShown} class:sheet-up={phone && sheetShown && workbenchUi.sheetOpen}>
  <div class="dw-main">
    <div class="thread-fold">
      <button type="button" class="fold" aria-expanded={threadOpen} aria-controls="workbench-thread" onclick={() => (threadOpen = !threadOpen)}>
        <span>Thread</span><span class="chev" class:open={threadOpen}><Icon name="down" /></span>
      </button>
      {#if !threadColumn}<ConversationFormat />{/if}
    </div>
    <aside class="dw-thread" class:folded={!threadOpen} id="workbench-thread" aria-label="Thread">
      <Thread format={threadColumn} />
    </aside>

    <section class="dw-page" aria-label={loomPage ? undefined : "Conversation"}>
      <div class="loom" hidden={!loomPage}>
        <LoomPage {phone} active={active && loomPage} />
      </div>
      <div class="conversation" hidden={loomPage}>
        <Chat {phone} />
      </div>
    </section>

    {#if !phone}
      <aside class="dw-insp dw-more" aria-label="Inspector" bind:this={inspector}>
        <Inspector />
      </aside>
    {:else if sheetShown}
      <section class="sheet" data-catch class:open={workbenchUi.sheetOpen} aria-label="Inspector">
        <button type="button" class="grab" aria-label={workbenchUi.sheetOpen ? "Collapse the inspector" : "Expand the inspector"}
          aria-expanded={workbenchUi.sheetOpen} onclick={() => (workbenchUi.sheetOpen = !workbenchUi.sheetOpen)}><i></i></button>
        <div class="sheet-body dw-more" bind:this={sheetBody}>
          <Inspector sheet onclose={closeSheet} />
        </div>
      </section>
    {/if}
  </div>
</div>

<style>
  /* Positioned, so absolutely placed copies (screen-reader text) inside a scrolling region clip with it. */
  .workbench { position: relative; min-width: 0; }
  .dw-thread, .dw-page, .dw-insp { position: relative; }
  /* What scrolls by goes out at both ends rather than being cut. (Its menus and tips are drawn on top of the page, outside of it.) */
  /* (The loom's dialogs are asked for by keys from the conversation too: only its page is away.) */
  .loom[hidden] { display: contents; }
  .loom[hidden] > :global(.loom-page), .conversation[hidden] { display: none; }
  .dw-page { align-content: start; height: calc(100dvh - var(--top-h, 68px) - var(--s4)); min-height: 420px; }
  .dw-page { display: flex; flex-direction: column; gap: var(--s4); }
  .conversation, .loom { flex: 1 1 0; min-height: 0; display: flex; flex-direction: column; }
  /* The loom is the thread seen whole: it has the thread's column too. */
  .loom-page .thread-fold, .loom-page .dw-thread { display: none; }
  .loom-page .dw-page { max-width: none; }

  /* Wide: the three regions side by side, each scrolling on its own under the header. */
  @media (min-width: 1240px) {
    .workbench:not(.phone) { height: calc(100dvh - var(--top-h, 68px)); overflow: hidden; }
    /* (On a very wide window the reply stands in the middle and the other two at the ends of the header.) */
    .workbench:not(.phone) .dw-main { height: 100%; flex-wrap: nowrap; align-items: stretch; justify-content: space-between; padding-bottom: 0; }
    .workbench:not(.phone) .thread-fold { display: none; }
    .workbench:not(.phone) .dw-thread,
    .workbench:not(.phone) .dw-insp { overflow-y: auto; overscroll-behavior: contain; padding-bottom: var(--s8); align-content: start; scrollbar-width: thin; }
    /* (It is a little wider than its text, for what lights up under a row.) */
    .workbench:not(.phone) .dw-insp { flex-basis: calc(360px + 2 * var(--s3)); margin-inline: calc(-1 * var(--s3)); padding-inline: var(--s3); }
    .workbench:not(.phone) .dw-page { height: auto; padding-bottom: var(--s5); }
  }

  /* Between the phone and wide: Page | Inspector, the thread folded over the page, each column
   * scrolling on its own, so whatever is selected shows beside the conversation. */
  @media (max-width: 1239.98px) {
    .workbench:not(.phone) { height: calc(100dvh - var(--top-h, 68px)); overflow: hidden; }
    .workbench:not(.phone) .dw-main {
      display: grid;
      grid-template-columns: minmax(0, 1fr) clamp(300px, 42%, 400px);
      grid-template-rows: auto auto minmax(0, 1fr);
      align-items: stretch;
      gap: 0 var(--s6);
      height: 100%;
      padding-bottom: 0;
    }
    .workbench:not(.phone) .thread-fold { grid-column: 1; grid-row: 1; }
    .workbench:not(.phone) .dw-thread { grid-column: 1; grid-row: 2; max-height: 40dvh; overflow-y: auto; overscroll-behavior: contain; padding-bottom: var(--s3); }
    .workbench:not(.phone) .dw-thread.folded { display: none; }
    .workbench:not(.phone) .dw-page { grid-column: 1; grid-row: 3; height: auto; min-height: 0; max-width: 720px; padding-bottom: var(--s5); }
    .workbench:not(.phone) .dw-insp { grid-column: 2; grid-row: 1 / -1; max-width: none; min-height: 0; margin-inline: calc(-1 * var(--s3)); overflow-y: auto; overscroll-behavior: contain; padding: 0 var(--s3) var(--s8); scrollbar-width: thin; }
    .workbench.loom-page:not(.phone) .dw-page { max-width: none; }
    .workbench.loom-page:not(.phone, .selecting) .dw-main { grid-template-columns: minmax(0, 1fr); }
    .workbench.loom-page:not(.phone, .selecting) .dw-insp { display: none; }
  }

  /* The phone: one column under the header; the conversation, then the sheet, then the composer. */
  .phone { height: calc(100dvh - var(--top-h, 60px)); overflow: hidden; }
  .phone .dw-main { display: flex; flex-direction: column; flex-wrap: nowrap; align-items: stretch; gap: 0; height: 100%; padding: 0; }
  .phone .thread-fold { flex: none; padding: 0 var(--s4); }
  .phone .dw-thread { flex: none; max-height: 40dvh; overflow-y: auto; padding: 0 var(--s4) var(--s3); }
  .phone .dw-thread.folded { display: none; }
  .phone .dw-page, .phone .conversation:not([hidden]) { display: contents; }
  .phone .loom { flex: 1 1 0; min-height: 0; padding: 0 var(--s4); }
  .phone :global(.chat-panel), .phone :global(.chat) { display: contents; }
  .phone :global(.chat .log), .phone :global(.chat .raw-host) { order: 1; flex: 1 1 0; min-height: 0; }
  .phone .sheet { order: 2; margin-top: var(--s2); }
  /* (Between the conversation and the composer it is a panel, round on all sides; pulled up, it comes from the foot of the window.) */
  .phone .sheet:not(.open) { margin-inline: var(--s2); border-radius: 26px; }
  .phone :global(.chat .dock) { order: 3; }
  .phone.sheet-up :global(.chat .dock) { display: none; }
  /* While the sheet is up, the dock keeps the recipe and the composer and drops the status line. */
  .phone.sheet-shown :global(.chat .dock .status-footer) { display: none; }
  .thread-fold { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: var(--s1) var(--s3); min-width: 0; }
  .fold { display: inline-flex; align-items: center; gap: var(--s2); height: 44px; padding: 0; border: 0; background: transparent; color: var(--ink3); font: var(--type-control); cursor: pointer; transition: color var(--fast) var(--ease); }
  .fold:hover, .fold[aria-expanded="true"] { color: var(--ink); }
  .chev { display: grid; transition: rotate var(--glide) var(--ease); }
  .chev.open { rotate: 180deg; }

  /* A phone on its side: two columns, the conversation (thread row, log) and beside it the composer
   * at the foot of its own column (the Thread row does not push it down), or the inspector, which
   * takes the whole column while it shows. Below 480 px wide
   * the side column would leave the log too narrow to read (a short portrait screen such as 320x480
   * keeps the one column); at 480 the log keeps 172 px of text. */
  @media (max-height: 520px) and (min-width: 480px) {
    .phone:not(.loom-page) .dw-main {
      display: grid;
      grid-template-columns: minmax(0, 1fr) clamp(260px, 40%, 360px);
      grid-template-rows: auto auto minmax(0, 1fr);
      column-gap: var(--s4);
    }
    .phone:not(.loom-page) .thread-fold { grid-column: 1; grid-row: 1; flex-wrap: nowrap; padding-right: 0; gap: var(--s2); }
    .phone:not(.loom-page) .thread-fold :global(.seg > button) { padding-inline: 12px; }
    .phone:not(.loom-page) .dw-thread { grid-column: 1; grid-row: 2; }
    .phone :global(.chat .log) { grid-column: 1; grid-row: 3; }
    .phone :global(.chat .raw-host) { grid-column: 1 / -1; grid-row: 3; }
    .phone.sheet-shown :global(.chat .raw-host) { grid-column: 1; }
    .phone :global(.chat .dock) { grid-column: 2; grid-row: 1 / -1; align-self: end; max-height: 100%; padding-inline: 0 var(--s4); }
    .phone .sheet:not(.open), .phone .sheet.open { grid-column: 2; grid-row: 1 / -1; height: auto; margin: 0 var(--s4) var(--s4) 0; border-radius: var(--r-row); }
    .phone .grab { display: none; }
    .phone .sheet-body { padding-top: 12px; }
    .phone.sheet-shown :global(.chat .dock) { display: none; }
  }

  /* The sheet shrinks rather than overflow when the thread or the dock leave it less room. */
  .sheet {
    position: relative;
    z-index: 2;
    flex: 0 1 auto;
    min-height: 0;
    display: flex;
    flex-direction: column;
    height: min(380px, 50dvh);
    border-radius: var(--r-row) var(--r-row) 0 0;
    background: var(--wash);
    transition: height var(--glide) var(--ease);
  }
  .sheet.open { height: calc(100dvh - var(--top-h, 60px) - var(--s5)); }
  .grab { position: relative; flex: none; align-self: center; display: grid; place-items: center; width: 88px; height: 24px; padding: 0; border: 0; background: transparent; cursor: pointer; transition: scale var(--fast) var(--ease); }
  .grab::before { content: ""; position: absolute; inset: -16px 0 0; }
  .grab:active { scale: 0.97; }
  .grab > i { width: 36px; height: 4px; border-radius: 2px; background: var(--wash2); }
  .sheet-body { flex: 1 1 0; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 var(--s4) var(--s8); }
  /* On the sheet's wash, the pieces that sit on a wash step up to wash2. */
  .sheet-body :global(.dw-quiet), .sheet-body :global(.dw-term), .sheet-body :global(.tok), .sheet-body :global(.icon) { background: var(--wash2); }
  /* A phone that is short as well as narrow (a Duo folded): with a token open the reading takes the composer's place too,
     and what is written waits in it until the reading is closed. */
  @media (max-width: 720px) and (min-height: 521px) and (max-height: 640px) {
    .phone.sheet-shown :global(.chat .dock) { display: none; }
    .sheet { height: min(400px, 64dvh); }
  }
</style>
