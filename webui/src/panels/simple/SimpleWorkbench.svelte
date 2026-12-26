<script lang="ts">
  // Simple workbench shell: hosts SimpleChat with zero-reflow side-by-side WordReading (or frosted
  // bottom sheet on upright phones), floating SimpleComposer + anchored SimpleSteer, ShareDialog,
  // SimpleChatsPopover, and seamlessly switches to TidyLoom and ImmersiveGlobe on the exact same
  // conversation, steering recipe, and selection state.
  import { onMount, tick } from "svelte";
  import { fadeIn, fadeOut } from "@stdlogits/logprob";
  import { chatLog, effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { loomRegenerateNode, loomTree } from "../../lib/stores/loom.svelte";
  import { sendStop, sendSubmit } from "../../lib/stores/ws.svelte";
  import { sendShadowGenerate } from "../../lib/stores/ab.svelte";
  import { refreshManifoldList, steerRack } from "../../lib/stores/steering.svelte";
  import {
    closeWordReading,
    setSimpleSurface,
    simpleUi,
    viewMode,
  } from "../../lib/stores/mode.svelte";
  import { isUpright, pairLayout } from "../../lib/simple/layout";
  import { BASE_OPENING_PROMPTS, OPENING_PROMPTS } from "../../lib/simple/wordReplace";
  import WordReading from "../reading/WordReading.svelte";
  import TidyLoom from "../loom/TidyLoom.svelte";
  import ImmersiveGlobe from "../loom/ImmersiveGlobe.svelte";
  import SimpleChat from "./SimpleChat.svelte";
  import SimpleComposer from "./SimpleComposer.svelte";
  import SimpleSteer from "./SimpleSteer.svelte";
  import ShareDialog from "./ShareDialog.svelte";
  import SimpleChatsPopover from "./SimpleChatsPopover.svelte";

  let {
    onhome,
    onmodels,
    onscrollstate,
  }: {
    onhome?: () => Promise<void>;
    onmodels?: () => Promise<void>;
    onscrollstate?: (scrolled: boolean) => void;
  } = $props();

  let hostEl: HTMLElement | null = $state(null);
  let chatRef: SimpleChat | null = $state(null);
  let composerRef: SimpleComposer | null = $state(null);
  let draft = $state("");

  let hostW = $state(1200);
  let hostH = $state(760);
  let upright = $state(false);
  let pendingTryCompare = $state(false);
  let tryPrevNodeId: string | null = null;
  let trySawActive = false;

  function measure(): void {
    if (!hostEl) return;
    const rect = hostEl.getBoundingClientRect();
    hostW = Math.max(300, rect.width);
    hostH = Math.max(260, rect.height);
    upright = isUpright(hostW, hostH);
  }

  onMount(() => {
    measure();
    if (steerRack.catalog.length === 0 && !steerRack.loading) {
      void refreshManifoldList();
    }
    const ro = new ResizeObserver(measure);
    if (hostEl) ro.observe(hostEl);
    window.addEventListener("resize", measure);
    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  });

  const readingTurn = $derived(
    simpleUi.reading !== null ? (chatLog.turns[simpleUi.reading.turnIdx] ?? null) : null,
  );
  const readingOpen = $derived(
    viewMode.surface === "chat" && simpleUi.reading !== null && readingTurn !== null,
  );

  // Zero-reflow side-by-side layout on wide/landscape screens; single column + sheet on upright.
  const layoutGeom = $derived.by(() => {
    const sidePad = hostW < 640 ? 12 : 28;
    const canPair = !upright && hostW >= 780;
    if (!canPair) {
      const own = Math.max(280, Math.min(680, hostW - sidePad * 2));
      const offsetX = Math.max(0, Math.round((hostW - own) / 2));
      return {
        canPair: false,
        columnWidth: own,
        columnOffsetX: offsetX,
        readingWidth: hostW,
        readingLeft: 0,
      };
    }
    const pair = pairLayout(hostW, sidePad);
    const centeredX = Math.round((hostW - pair.own) / 2);
    const shiftedX = Math.max(sidePad, centeredX - pair.over);
    const readingLeft = shiftedX + pair.own + pair.apart;
    return {
      canPair: true,
      columnWidth: pair.own,
      columnOffsetX: readingOpen ? shiftedX : centeredX,
      readingWidth: pair.other,
      readingLeft,
    };
  });

  const shareTurn = $derived(
    simpleUi.shareTurnIdx !== null ? (chatLog.turns[simpleUi.shareTurnIdx] ?? null) : null,
  );
  const sharePrompt = $derived.by(() => {
    const idx = simpleUi.shareTurnIdx;
    if (idx === null) return "";
    for (let i = idx - 1; i >= 0; i -= 1) {
      if (chatLog.turns[i]?.role === "user") return chatLog.turns[i].text;
    }
    return "";
  });

  const hasAssistantReplies = $derived(
    chatLog.turns.some((t) => t.role === "assistant" && t.text.trim().length > 0),
  );
  const overlayModalOpen = $derived(
    simpleUi.chatsOpen || simpleUi.shareTurnIdx !== null || (readingOpen && !layoutGeom.canPair),
  );
  const readingShiftX = $derived(
    layoutGeom.canPair ? Math.round((hostW - layoutGeom.columnWidth) / 2) - layoutGeom.columnOffsetX : 0,
  );

  // In Loom surface, show which node the floating composer is replying from.
  const loomComposerContext = $derived.by((): string | null => {
    if (viewMode.surface !== "loom") return null;
    const id = simpleUi.loomFocusNodeId ?? loomTree.active_node_id;
    const node = id ? loomTree.nodes.get(id) : null;
    if (!node || (node.parent_id === null && node.role === "system")) return null;
    const snippet = node.text.replace(/\s+/g, " ").trim().slice(0, 52);
    return `Replying from ${node.role === "user" ? "your message" : "reply"}: "${snippet}${node.text.length > 52 ? "…" : ""}"`;
  });

  async function handleSend(text: string): Promise<void> {
    const raw = effectiveRawMode();
    pendingTryCompare = false;
    tryPrevNodeId = null;
    trySawActive = false;
    closeWordReading();
    simpleUi.steerOpen = false;
    simpleUi.compareTurnIdx = null;
    if (viewMode.surface === "loom") {
      const targetId = simpleUi.loomFocusNodeId ?? loomTree.active_node_id;
      await sendSubmit(text, "user", "assistant", {
        raw,
        parent_node_id: targetId ?? undefined,
      });
      return;
    }
    await sendSubmit(text, "user", "assistant", { raw });
    chatRef?.scrollToLatest();
  }

  function settleTryCompare(): void {
    const prevId = tryPrevNodeId;
    pendingTryCompare = false;
    tryPrevNodeId = null;
    trySawActive = false;
    const nextIdx = chatLog.turns.findLastIndex((t) => t.role === "assistant" && t.nodeId);
    if (nextIdx < 0) return;
    const nextTurn = chatLog.turns[nextIdx];
    if (!nextTurn?.nodeId || nextTurn.nodeId === prevId || !nextTurn.text.trim()) return;
    simpleUi.compareTurnIdx = nextIdx;
    const node = loomTree.nodes.get(nextTurn.nodeId);
    const siblings = node?.parent_id ? (loomTree.children_of.get(node.parent_id) ?? []) : [];
    const hasUnsteered = siblings.some((id) => {
      const s = loomTree.nodes.get(id);
      return s && s.id !== nextTurn.nodeId && !s.applied_steering?.trim() && s.text.trim().length > 0;
    });
    if (!hasUnsteered && !genStatus.active && nextTurn.generated) {
      void sendShadowGenerate(nextIdx, "unsteered");
    }
    chatRef?.scrollToLatest();
  }

  $effect(() => {
    if (!pendingTryCompare) return;
    if (genStatus.active) {
      trySawActive = true;
      return;
    }
    const lastTurn = chatLog.turns.findLast((t) => t.role === "assistant" && t.nodeId);
    const arrivedNew = Boolean(lastTurn?.nodeId && lastTurn.nodeId !== tryPrevNodeId && lastTurn.text.trim());
    if (trySawActive || arrivedNew) {
      settleTryCompare();
    }
  });

  async function handleTrySteering(): Promise<void> {
    if (genStatus.active) return;
    simpleUi.steerOpen = false;
    if (viewMode.surface !== "chat") setSimpleSurface("chat");
    const lastIdx = chatLog.turns.findLastIndex((t) => t.role === "assistant" && t.nodeId);
    if (lastIdx < 0) {
      const sample = effectiveRawMode() ? BASE_OPENING_PROMPTS[0] : OPENING_PROMPTS[0];
      await handleSend(sample);
      return;
    }
    const target = chatLog.turns[lastIdx];
    if (!target?.nodeId) return;
    closeWordReading();
    simpleUi.compareTurnIdx = null;
    tryPrevNodeId = target.nodeId;
    trySawActive = false;
    pendingTryCompare = true;
    await loomRegenerateNode(target.nodeId, 1);
    await tick();
    chatRef?.scrollToLatest();
    if (!genStatus.active && pendingTryCompare) {
      const latest = chatLog.turns.findLast((t) => t.role === "assistant" && t.nodeId);
      if (latest?.nodeId && latest.nodeId !== tryPrevNodeId && latest.text.trim()) {
        settleTryCompare();
      }
    }
  }

  function onBeforeFork(): void {
    simpleUi.compareTurnIdx = null;
    closeWordReading();
  }

  function onKeydown(e: KeyboardEvent): void {
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (simpleUi.shareTurnIdx !== null) {
      simpleUi.shareTurnIdx = null;
      e.preventDefault();
    } else if (simpleUi.chatsOpen) {
      simpleUi.chatsOpen = false;
      e.preventDefault();
    } else if (simpleUi.steerOpen) {
      simpleUi.steerOpen = false;
      e.preventDefault();
    } else if (simpleUi.reading !== null) {
      closeWordReading();
      e.preventDefault();
    }
  }
</script>

<svelte:window onkeydown={onKeydown} />

<div bind:this={hostEl} class="simple-shell" class:upright>
  {#if viewMode.surface === "chat"}
    <div class="chat-layer" inert={overlayModalOpen}>
      <SimpleChat
        bind:this={chatRef}
        columnWidth={layoutGeom.columnWidth}
        columnOffsetX={layoutGeom.columnOffsetX}
        bottomInset={simpleUi.steerOpen ? 300 : 136}
        onsendprompt={(p) => void handleSend(p)}
        {onscrollstate}
      />
    </div>
  {:else if viewMode.surface === "loom"}
    <div class="surface-layer" inert={overlayModalOpen} in:fadeIn out:fadeOut>
      <TidyLoom
        onopenchat={() => setSimpleSurface("chat")}
        onopenglob={() => setSimpleSurface("immersive")}
      />
    </div>
  {:else}
    <div class="surface-layer" inert={overlayModalOpen} in:fadeIn out:fadeOut>
      <ImmersiveGlobe
        onopenchat={() => setSimpleSurface("chat")}
        onopenloom={() => setSimpleSurface("loom")}
      />
    </div>
  {/if}

  <!-- Word Reading panel: zero-reflow side pane on desktop/landscape, frosted sheet on upright phones -->
  {#if readingOpen && simpleUi.reading && readingTurn && layoutGeom.canPair}
    <div
      class="reading-dock"
      inert={simpleUi.chatsOpen || simpleUi.shareTurnIdx !== null}
      style:left={`${layoutGeom.readingLeft}px`}
      style:width={`${layoutGeom.readingWidth}px`}
    >
      <WordReading
        turn={readingTurn}
        turnIdx={simpleUi.reading.turnIdx}
        tokenIdx={simpleUi.reading.tokenIdx}
        channel={simpleUi.reading.channel}
        sheet={false}
        shiftXOnClose={readingShiftX}
        onbeforefork={onBeforeFork}
      />
    </div>
  {:else if readingOpen && simpleUi.reading && readingTurn}
    <div class="sheet-scrim" aria-hidden="true" onclick={closeWordReading} in:fadeIn out:fadeOut></div>
    <div class="reading-sheet" inert={simpleUi.chatsOpen || simpleUi.shareTurnIdx !== null}>
      <WordReading
        turn={readingTurn}
        turnIdx={simpleUi.reading.turnIdx}
        tokenIdx={simpleUi.reading.tokenIdx}
        channel={simpleUi.reading.channel}
        sheet={true}
        shiftXOnClose={0}
        onbeforefork={onBeforeFork}
      />
    </div>
  {/if}

  <!-- Floating composer + anchored Steer panel (shown in Chat and Loom, hidden in Immersive Globe) -->
  {#if viewMode.surface !== "immersive"}
    <div
      class="composer-dock"
      class:centered={viewMode.surface === "loom"}
      inert={overlayModalOpen}
      style:width={`${Math.min(layoutGeom.columnWidth, hostW - 24)}px`}
      style:transform={viewMode.surface === "chat"
        ? `translateX(${layoutGeom.columnOffsetX}px)`
        : `translateX(${Math.max(12, Math.round((hostW - Math.min(layoutGeom.columnWidth, hostW - 24)) / 2))}px)`}
    >
      {#if simpleUi.steerOpen}
        <SimpleSteer
          hasReplies={hasAssistantReplies}
          ontry={() => void handleTrySteering()}
        />
      {/if}
      <SimpleComposer
        bind:this={composerRef}
        bind:value={draft}
        contextLabel={loomComposerContext}
        onclearcontext={() => { simpleUi.loomFocusNodeId = null; }}
        onsend={(text) => void handleSend(text)}
        onstop={sendStop}
        oneditlast={() => chatRef?.beginEditLastUser()}
      />
    </div>
  {/if}

  <!-- Share card dialog -->
  {#if shareTurn !== null}
    <ShareDialog
      promptText={sharePrompt}
      turn={shareTurn}
      onclose={() => { simpleUi.shareTurnIdx = null; }}
    />
  {/if}

  <!-- Saved chats slide-over -->
  {#if simpleUi.chatsOpen}
    <SimpleChatsPopover
      {onhome}
      {onmodels}
      onclose={() => { simpleUi.chatsOpen = false; }}
    />
  {/if}
</div>

<style>
  .simple-shell {
    position: relative;
    height: calc(100dvh - var(--top-h, 64px));
    min-height: 200px;
    overflow: hidden;
    background: var(--paper);
  }
  .chat-layer, .surface-layer {
    position: absolute;
    inset: 0;
  }

  /* ---- Side-by-side Word Reading ---- */
  .reading-dock {
    position: absolute;
    top: var(--s3);
    bottom: var(--s4);
    z-index: 26;
    display: flex;
    flex-direction: column;
    justify-content: flex-start;
    pointer-events: none;
  }
  .reading-dock > :global(*) {
    pointer-events: auto;
    max-height: 100%;
    height: auto;
  }

  /* ---- Upright phone & short-screen bottom sheet ---- */
  .sheet-scrim {
    position: fixed;
    inset: 0;
    z-index: 44;
    background: color-mix(in oklab, var(--paper) 72%, transparent);
    -webkit-backdrop-filter: blur(6px);
    backdrop-filter: blur(6px);
  }
  .reading-sheet {
    position: fixed;
    left: var(--s2);
    right: var(--s2);
    bottom: var(--s2);
    z-index: 45;
    height: min(64dvh, 520px);
    max-height: calc(100dvh - 56px);
    display: flex;
    flex-direction: column;
  }
  @media (max-height: 460px) {
    .reading-sheet {
      height: min(82dvh, 300px);
      max-height: calc(100dvh - 20px);
    }
  }

  /* ---- Floating composer & steer dock ---- */
  .composer-dock {
    position: absolute;
    left: 0;
    bottom: max(var(--s4), env(safe-area-inset-bottom));
    z-index: 24;
    display: grid;
    gap: var(--s2);
    will-change: transform;
    transition: transform var(--shift) var(--ease-soft);
    pointer-events: none;
  }
  .composer-dock > :global(*) {
    pointer-events: auto;
  }

  @media (max-width: 720px) {
    .composer-dock {
      bottom: max(var(--s3), env(safe-area-inset-bottom));
    }
  }
</style>
