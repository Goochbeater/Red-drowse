<script lang="ts">
  // Simple conversation view: calm first screen with Logprob horizon ambient + 4 opening prompts,
  // generous prose column with clickable words for Word Reading, collapsible thinking, inline user
  // edit branching, sibling pager with FLIP regrouping, Compare view highlighting the first
  // differing word, and critically-damped follow-scroll that yields on user scroll.
  import { onDestroy, onMount, tick } from "svelte";
  import { Icon, Soft, expand, fadeIn, fadeOut, paneIn } from "@stdlogits/logprob";
  import type { ChatTurn, LoomNodeJSON } from "../../lib/types";
  import { chatLog, effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import {
    loomBranch,
    loomNavigate,
    loomRegenerateNode,
    loomTree,
  } from "../../lib/stores/loom.svelte";
  import { abState, sendShadowGenerate } from "../../lib/stores/ab.svelte";
  import { safeLocalStorageGet, safeLocalStorageSet } from "../../lib/stores/persistence.svelte";
  import { samplingState } from "../../lib/stores/sampling.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { sendGenerate } from "../../lib/stores/ws.svelte";
  import {
    closeWordReading,
    openWordReading,
    setSimpleSurface,
    simpleUi,
  } from "../../lib/stores/mode.svelte";
  import { reducedMotion } from "../../lib/simple/layout";
  import { createTokenArrival } from "../../lib/tokenArrival";
  import {
    BASE_OPENING_PROMPTS,
    OPENING_PROMPTS,
    captureTurnTops,
    firstDiffWordSplit,
    formatSteeringSummary,
    regroupTurns,
    suggestedFollowUps,
  } from "../../lib/simple/wordReplace";
  import SimpleAmbient from "./SimpleAmbient.svelte";

  let {
    columnWidth = 680,
    columnOffsetX = 0,
    bottomInset = 112,
    onsendprompt,
    onscrollstate,
  }: {
    columnWidth?: number;
    columnOffsetX?: number;
    bottomInset?: number;
    onsendprompt: (text: string) => void;
    onscrollstate?: (scrolled: boolean) => void;
  } = $props();

  let scrollEl: HTMLElement | null = $state(null);
  let editDraft = $state("");
  let expandedThinking = $state<Record<string, boolean>>({});
  let openMoreTurn = $state<number | null>(null);
  let copiedTurn = $state<number | null>(null);
  const WORD_HINT_KEY = "drowse.simple.wordHintDismissed";
  let wordHintDismissed = $state(safeLocalStorageGet(WORD_HINT_KEY) === "1");

  // Critically-damped follow-scroll state (Logprob Soft spring)
  let userAway = false;
  let followRaf: number | null = null;
  let lastFollowTs = 0;
  let wasStreaming = false;
  const followSpring = new Soft([0], 0.24);
  const arrival = createTokenArrival();

  const modelName = $derived((sessionState.info?.model_id ?? "Model").split("/").at(-1) ?? "Model");
  const isBase = $derived(effectiveRawMode());
  const openingPrompts = $derived(isBase ? BASE_OPENING_PROMPTS : OPENING_PROMPTS);
  const turns = $derived(chatLog.turns);
  const isEmpty = $derived(turns.length === 0 && !genStatus.active);

  const followUps = $derived.by((): string[] => {
    if (isBase || genStatus.active || turns.length === 0) return [];
    const last = turns[turns.length - 1];
    if (!last || last.role !== "assistant" || !last.text.trim()) return [];
    const prevUser = [...turns].reverse().find((t) => t.role === "user")?.text ?? "";
    return suggestedFollowUps(last.text, prevUser);
  });

  onMount(() => {
    const el = scrollEl;
    if (!el) return;
    const onWheel = (event: WheelEvent) => {
      if (event.deltaY < 0) userAway = true;
    };
    const onWindowPointerDown = (event: PointerEvent) => {
      if (openMoreTurn === null) return;
      const target = event.target as HTMLElement | null;
      if (!target?.closest(".more-wrap")) openMoreTurn = null;
    };
    const onWindowKeydown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && openMoreTurn !== null) {
        event.preventDefault();
        event.stopPropagation();
        openMoreTurn = null;
      }
    };
    el.addEventListener("wheel", onWheel, { passive: true });
    window.addEventListener("pointerdown", onWindowPointerDown, true);
    window.addEventListener("keydown", onWindowKeydown, true);
    return () => {
      el.removeEventListener("wheel", onWheel);
      window.removeEventListener("pointerdown", onWindowPointerDown, true);
      window.removeEventListener("keydown", onWindowKeydown, true);
    };
  });

  onDestroy(() => {
    if (followRaf !== null) cancelAnimationFrame(followRaf);
  });

  export function scrollToLatest(): void {
    userAway = false;
    scheduleFollow();
  }

  export function beginEditLastUser(): void {
    const lastUser = [...turns].reverse().find((t) => t.role === "user" && t.nodeId);
    if (!lastUser?.nodeId) return;
    startEdit(lastUser);
  }

  function focusTextarea(node: HTMLTextAreaElement): void {
    node.focus();
    node.selectionStart = node.selectionEnd = node.value.length;
  }

  function dismissWordHint(): void {
    if (wordHintDismissed) return;
    wordHintDismissed = true;
    safeLocalStorageSet(WORD_HINT_KEY, "1");
  }

  function scheduleFollow(): void {
    if (userAway || !scrollEl) return;
    const target = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    if (reducedMotion()) {
      scrollEl.scrollTop = target;
      followSpring.snap([target]);
      return;
    }
    followSpring.aim([target]);
    if (followRaf !== null) return;
    followSpring.snap([scrollEl.scrollTop]);
    followSpring.aim([target]);
    lastFollowTs = performance.now();
    const step = (now: number) => {
      followRaf = null;
      if (userAway || !scrollEl) return;
      const liveTarget = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      followSpring.aim([liveTarget]);
      const dt = Math.min(0.05, Math.max(0.001, (now - lastFollowTs) / 1000));
      lastFollowTs = now;
      const moving = followSpring.step(dt);
      scrollEl.scrollTop = followSpring.at[0];
      if (moving && Math.abs(liveTarget - scrollEl.scrollTop) > 0.75) {
        followRaf = requestAnimationFrame(step);
      } else {
        scrollEl.scrollTop = liveTarget;
        followSpring.snap([liveTarget]);
      }
    };
    followRaf = requestAnimationFrame(step);
  }

  function onScroll(): void {
    if (!scrollEl) return;
    const distFromBottom = scrollEl.scrollHeight - scrollEl.clientHeight - scrollEl.scrollTop;
    if (distFromBottom > 68) {
      userAway = true;
    } else if (distFromBottom <= 28) {
      userAway = false;
    }
    onscrollstate?.(scrollEl.scrollTop > 12);
  }

  // Gently follow newly streamed tokens (and reveal turn actions + follow-ups on completion),
  // while feeding the token-arrival helper for silky 120ms streaming fades.
  $effect(() => {
    const count = turns.length;
    const tokCount = genStatus.tokensSoFar;
    const active = genStatus.active;
    const pendingIdx = chatLog.pendingIndex;
    const pendingTurn = pendingIdx !== null ? turns[pendingIdx] : turns[count - 1];
    if (pendingTurn?.tokens) {
      arrival.track(pendingTurn.tokens, active, `resp:${pendingTurn.nodeId ?? pendingIdx ?? count}`);
    }
    if (pendingTurn?.thinkingTokens) {
      arrival.track(pendingTurn.thinkingTokens, active, `think:${pendingTurn.nodeId ?? pendingIdx ?? count}`);
    }
    void tokCount;
    if (active && !userAway) {
      scheduleFollow();
    } else if (wasStreaming && !active && !userAway) {
      void tick().then(() => scheduleFollow());
    }
    wasStreaming = active;
  });

  function onTokenClick(turnIdx: number, tokenIdx: number, channel: "response" | "thinking"): void {
    const sel = typeof window !== "undefined" ? window.getSelection() : null;
    if (sel && !sel.isCollapsed) return;
    dismissWordHint();
    openWordReading(turnIdx, tokenIdx, { channel });
  }

  function onTokenKeydown(
    event: KeyboardEvent,
    turnIdx: number,
    tokenIdx: number,
    total: number,
    channel: "response" | "thinking",
  ): void {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      dismissWordHint();
      openWordReading(turnIdx, tokenIdx, { channel });
      return;
    }
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
      const next = event.key === "ArrowRight" ? tokenIdx + 1 : tokenIdx - 1;
      if (next < 0 || next >= total) return;
      event.preventDefault();
      const target = scrollEl?.querySelector<HTMLElement>(`[data-simple-tok="${turnIdx}:${channel}:${next}"]`);
      target?.focus();
    }
  }

  function siblingsOf(turn: ChatTurn): LoomNodeJSON[] {
    if (!turn.nodeId) return [];
    const node = loomTree.nodes.get(turn.nodeId);
    if (!node?.parent_id) return [];
    const ids = loomTree.children_of.get(node.parent_id) ?? [];
    const list: LoomNodeJSON[] = [];
    for (const id of ids) {
      const sib = loomTree.nodes.get(id);
      if (sib && sib.role === node.role) list.push(sib);
    }
    return list;
  }

  async function switchSibling(targetId: string): Promise<void> {
    const before = captureTurnTops(scrollEl);
    closeWordReading();
    simpleUi.compareTurnIdx = null;
    await loomNavigate(targetId);
    await tick();
    regroupTurns(scrollEl, before);
  }

  function startEdit(turn: ChatTurn): void {
    if (!turn.nodeId || genStatus.active) return;
    simpleUi.editingNodeId = turn.nodeId;
    editDraft = turn.text;
    openMoreTurn = null;
  }

  async function saveEdit(turn: ChatTurn): Promise<void> {
    if (!turn.nodeId) return;
    const nextText = editDraft.trim();
    simpleUi.editingNodeId = null;
    if (!nextText || nextText === turn.text.trim()) return;
    const before = captureTurnTops(scrollEl);
    closeWordReading();
    simpleUi.compareTurnIdx = null;
    const newId = await loomBranch(turn.nodeId, nextText, turn.role === "user" ? "user" : "assistant");
    await tick();
    regroupTurns(scrollEl, before);
    if (newId && turn.role === "user") {
      userAway = false;
      await sendGenerate({ parent_node_id: newId, generate_seat: "assistant" });
    }
  }

  function unsteeredBaselineFor(turn: ChatTurn): { text: string; label: string } | null {
    // Prefer an unsteered sibling under the same parent if this turn was steered.
    const sibs = siblingsOf(turn);
    const curSteered = Boolean(turn.appliedSteering?.trim());
    if (curSteered) {
      const unsteered = sibs.find((s) => s.id !== turn.nodeId && !s.applied_steering?.trim() && s.text.trim().length > 0);
      if (unsteered) return { text: unsteered.text, label: "Without steering" };
    }
    if (turn.abPair && turn.abPair.role !== "system" && turn.abPair.text.trim().length > 0) {
      return { text: turn.abPair.text, label: "Without steering" };
    }
    // Otherwise compare against the previous sibling if one exists.
    const idx = sibs.findIndex((s) => s.id === turn.nodeId);
    const other = idx > 0 ? sibs[idx - 1] : sibs.find((s) => s.id !== turn.nodeId);
    if (other && other.text.trim().length > 0) {
      return {
        text: other.text,
        label: other.applied_steering?.trim() ? `Earlier (${other.applied_steering.trim()})` : "Earlier reply",
      };
    }
    return null;
  }

  async function toggleCompare(turnIdx: number, turn: ChatTurn): Promise<void> {
    if (simpleUi.compareTurnIdx === turnIdx) {
      simpleUi.compareTurnIdx = null;
      return;
    }
    simpleUi.compareTurnIdx = turnIdx;
    openMoreTurn = null;
    const existing = unsteeredBaselineFor(turn);
    if (!existing && turn.generated && !genStatus.active) {
      await sendShadowGenerate(turnIdx, "unsteered");
    }
  }

  async function regenerate(turn: ChatTurn): Promise<void> {
    if (!turn.nodeId || genStatus.active) return;
    const before = captureTurnTops(scrollEl);
    closeWordReading();
    openMoreTurn = null;
    userAway = false;
    await loomRegenerateNode(turn.nodeId, 1);
    await tick();
    regroupTurns(scrollEl, before);
  }

  async function continueReply(turn: ChatTurn): Promise<void> {
    if (!turn.nodeId || genStatus.active) return;
    openMoreTurn = null;
    userAway = false;
    await sendGenerate({ parent_node_id: turn.nodeId, append_same_role: true });
  }

  async function branchThreeWays(turn: ChatTurn): Promise<void> {
    if (!turn.nodeId || genStatus.active) return;
    const node = loomTree.nodes.get(turn.nodeId);
    const parentId = node?.parent_id ?? turn.nodeId;
    openMoreTurn = null;
    simpleUi.loomFocusNodeId = turn.nodeId;
    setSimpleSurface("loom");
    await sendGenerate({ parent_node_id: parentId, n: 3, generate_seat: "assistant" });
  }

  async function copyTurn(turnIdx: number, text: string): Promise<void> {
    openMoreTurn = null;
    try {
      await navigator.clipboard.writeText(text);
      copiedTurn = turnIdx;
      setTimeout(() => { if (copiedTurn === turnIdx) copiedTurn = null; }, 1600);
    } catch {
      pushToast("Could not copy the reply.", { kind: "error" });
    }
  }

  function isTokenSelected(turnIdx: number, tokenIdx: number, channel: "response" | "thinking"): boolean {
    const r = simpleUi.reading;
    return r !== null && r.turnIdx === turnIdx && r.tokenIdx === tokenIdx && r.channel === channel;
  }

  function isThinkingOpen(turn: ChatTurn, turnIdx: number): boolean {
    const key = turn.nodeId ?? String(turnIdx);
    return expandedThinking[key] === true;
  }

  function toggleThinking(turn: ChatTurn, turnIdx: number): void {
    const key = turn.nodeId ?? String(turnIdx);
    expandedThinking = { ...expandedThinking, [key]: !expandedThinking[key] };
  }
</script>

<div
  bind:this={scrollEl}
  class="chat-scroll"
  style:--bottom-inset={`${bottomInset}px`}
  onscroll={onScroll}
>
  <div
    class="track"
    style:width={`${columnWidth}px`}
    style:transform={`translateX(${columnOffsetX}px)`}
  >
    {#if isEmpty}
      <section class="empty-stage" in:fadeIn out:fadeOut>
        <SimpleAmbient />
        <h2 class="empty-title">{modelName}</h2>
        <p class="empty-sub">
          {isBase
            ? "Write a starting line and watch the model continue word by word. Press any word to inspect or steer it."
            : "Press any word in a reply to see why the model chose it, or steer what comes next."}
        </p>
        <div class="prompts">
          {#each openingPrompts as prompt (prompt)}
            <button
              type="button"
              class="prompt-chip"
              onclick={() => {
                userAway = false;
                onsendprompt(prompt);
              }}
            >
              {prompt}
            </button>
          {/each}
        </div>
      </section>
    {:else}
      {@const firstReplyIdx = turns.findIndex((t) => t.role === "assistant" && (t.tokens?.length ?? 0) > 0)}
      <div class="thread" in:fadeIn>
        {#each turns as turn, turnIdx (turn.nodeId ?? `turn-${turnIdx}`)}
          {@const isStreaming = genStatus.active && chatLog.pendingIndex === turnIdx}
          {@const turnKey = `slot-${turnIdx}`}
          {#if turn.role === "user"}
            <article class="turn user-turn" data-turn-key={turnKey}>
              {#if simpleUi.editingNodeId === turn.nodeId}
                <form
                  class="edit-box"
                  onsubmit={(e) => { e.preventDefault(); void saveEdit(turn); }}
                >
                  <textarea
                    use:focusTextarea
                    bind:value={editDraft}
                    rows="3"
                    aria-label="Edit message"
                    onkeydown={(e) => {
                      if (e.key === "Escape") { e.preventDefault(); simpleUi.editingNodeId = null; }
                      if ((e.metaKey || e.ctrlKey) && e.key === "Enter") { e.preventDefault(); void saveEdit(turn); }
                    }}
                  ></textarea>
                  <div class="edit-actions">
                    <button type="button" class="act-quiet" onclick={() => { simpleUi.editingNodeId = null; }}>Cancel</button>
                    <button type="submit" class="act-primary" disabled={!editDraft.trim()}>Save and ask</button>
                  </div>
                </form>
              {:else}
                <div class="user-bubble-wrap">
                  <p class="user-bubble">{turn.text}</p>
                  {#if turn.nodeId && !genStatus.active}
                    <button
                      type="button"
                      class="edit-trigger"
                      aria-label="Edit message"
                      data-tip="Edit and branch"
                      onclick={() => startEdit(turn)}
                    >
                      <Icon name="pencil" size={14} />
                    </button>
                  {/if}
                </div>
              {/if}
            </article>
          {:else if turn.role === "assistant"}
            {@const siblings = siblingsOf(turn)}
            {@const sibIdx = siblings.findIndex((s) => s.id === turn.nodeId)}
            {@const compareOpen = simpleUi.compareTurnIdx === turnIdx}
            {@const baseline = compareOpen ? unsteeredBaselineFor(turn) : null}
            {@const diff = compareOpen && baseline ? firstDiffWordSplit(turn.text, baseline.text) : null}
            <article class="turn model-turn" data-turn-key={turnKey}>
              {#if turn.appliedSteering?.trim()}
                <div class="steer-note">
                  <span>Steered: {formatSteeringSummary(turn.appliedSteering)}</span>
                </div>
              {/if}

              {#if turn.thinkingTokens && turn.thinkingTokens.length > 0}
                {@const open = isThinkingOpen(turn, turnIdx)}
                {@const thinkLen = turn.thinkingTokens.length}
                <div class="thinking-block">
                  <button
                    type="button"
                    class="thinking-toggle"
                    aria-expanded={open}
                    onclick={() => toggleThinking(turn, turnIdx)}
                  >
                    <span class="think-chev" class:open aria-hidden="true"><Icon name="right" size={14} /></span>
                    <span>Thinking ({thinkLen} {thinkLen === 1 ? "word" : "words"})</span>
                  </button>
                  {#if open}
                    <div class="thinking-collapse" transition:expand={{ duration: 220 }}>
                      <p class="thinking-prose">
                        {#each turn.thinkingTokens as tok, ti (ti)}{@const picked = isTokenSelected(turnIdx, ti, "thinking")}<span
                          role="button"
                          tabindex={picked || ti === 0 ? 0 : -1}
                          class="tok"
                          class:picked
                          data-simple-tok={`${turnIdx}:thinking:${ti}`}
                          use:arrival.reveal={tok}
                          onclick={() => onTokenClick(turnIdx, ti, "thinking")}
                          onkeydown={(e) => onTokenKeydown(e, turnIdx, ti, thinkLen, "thinking")}
                        >{tok.text}</span>{/each}
                      </p>
                    </div>
                  {/if}
                </div>
              {/if}

              <div class="prose" class:streaming={isStreaming}>
                {#if turn.tokens && turn.tokens.length > 0}
                  {@const respLen = turn.tokens.length}
                  {#each turn.tokens as tok, ti (ti)}{@const picked = isTokenSelected(turnIdx, ti, "response")}<span
                    role="button"
                    tabindex={picked || ti === 0 ? 0 : -1}
                    class="tok"
                    class:picked
                    data-simple-tok={`${turnIdx}:response:${ti}`}
                    use:arrival.reveal={tok}
                    onclick={() => onTokenClick(turnIdx, ti, "response")}
                    onkeydown={(e) => onTokenKeydown(e, turnIdx, ti, respLen, "response")}
                  >{tok.text}</span>{/each}
                {:else if turn.text}
                  <span>{turn.text}</span>
                {:else if isStreaming}
                  <span class="waiting-dot" aria-label="Generating">…</span>
                {/if}
              </div>

              {#if compareOpen}
                <div class="compare-card" in:paneIn={{ duration: 220 }} out:fadeOut>
                  <div class="compare-head">
                    <span class="compare-title">Compare replies</span>
                    <button
                      type="button"
                      class="act-text"
                      onclick={() => { simpleUi.compareTurnIdx = null; }}
                    >
                      Close
                    </button>
                  </div>
                  {#if abState.processingAb && abState.pendingTurnIdx === turnIdx}
                    <p class="compare-status">Generating unsteered comparison…</p>
                  {:else if diff && baseline}
                    {#if diff.same}
                      <p class="compare-same">
                        Both replies matched word for word.
                        {#if (samplingState.temperature ?? 0) === 0}
                          At temperature 0, raise the steering strength or turn up temperature to see a shift.
                        {:else}
                          Try raising the steering strength in Steer.
                        {/if}
                      </p>
                    {:else}
                      <div class="compare-grid">
                        <div class="compare-col">
                          <span class="col-label">{turn.appliedSteering?.trim() ? "With steering" : "Current reply"}</span>
                          <p class="col-text">
                            <span class="same-prefix">{diff.prefix}</span><mark class="diff-mark">{diff.restA}</mark>
                          </p>
                        </div>
                        <div class="compare-col">
                          <span class="col-label">{baseline.label}</span>
                          <p class="col-text">
                            <span class="same-prefix">{diff.prefix}</span><span class="diff-other">{diff.restB}</span>
                          </p>
                        </div>
                      </div>
                    {/if}
                  {:else}
                    <p class="compare-status">No baseline reply available to compare yet.</p>
                  {/if}
                </div>
              {/if}

              {#if !isStreaming}
                <div class="turn-bar">
                  {#if siblings.length > 1 && sibIdx >= 0}
                    <div class="pager" role="group" aria-label="Reply versions">
                      <button
                        type="button"
                        class="page-btn"
                        aria-label="Previous version"
                        disabled={sibIdx <= 0}
                        onclick={() => void switchSibling(siblings[sibIdx - 1].id)}
                      >
                        <Icon name="left" size={14} />
                      </button>
                      <span class="page-count">{sibIdx + 1} of {siblings.length}</span>
                      <button
                        type="button"
                        class="page-btn"
                        aria-label="Next version"
                        disabled={sibIdx >= siblings.length - 1}
                        onclick={() => void switchSibling(siblings[sibIdx + 1].id)}
                      >
                        <Icon name="right" size={14} />
                      </button>
                    </div>
                  {/if}

                  <button type="button" class="act-text" onclick={() => void regenerate(turn)}>
                    Ask again
                  </button>
                  <button type="button" class="act-text" onclick={() => void continueReply(turn)}>
                    Go on
                  </button>
                  <button
                    type="button"
                    class="act-text"
                    aria-pressed={compareOpen}
                    onclick={() => void toggleCompare(turnIdx, turn)}
                  >
                    Compare
                  </button>
                  <button
                    type="button"
                    class="act-text"
                    onclick={() => { simpleUi.shareTurnIdx = turnIdx; }}
                  >
                    Share
                  </button>

                  <div class="more-wrap">
                    <button
                      type="button"
                      class="act-text"
                      aria-expanded={openMoreTurn === turnIdx}
                      onclick={() => { openMoreTurn = openMoreTurn === turnIdx ? null : turnIdx; }}
                    >
                      More
                    </button>
                    {#if openMoreTurn === turnIdx}
                      <div class="more-menu" in:fadeIn out:fadeOut>
                        <button type="button" class="more-item" onclick={() => void copyTurn(turnIdx, turn.text)}>
                          {copiedTurn === turnIdx ? "Copied" : "Copy text"}
                        </button>
                        <button type="button" class="more-item" onclick={() => void branchThreeWays(turn)}>
                          Branch 3 ways
                        </button>
                        <button
                          type="button"
                          class="more-item"
                          onclick={() => {
                            openMoreTurn = null;
                            simpleUi.loomFocusNodeId = turn.nodeId ?? null;
                            setSimpleSurface("loom");
                          }}
                        >
                          Open in Loom
                        </button>
                        {#if turn.tokens && turn.tokens.length > 0}
                          <button
                            type="button"
                            class="more-item"
                            onclick={() => {
                              openMoreTurn = null;
                              openWordReading(turnIdx, 0, { channel: "response" });
                            }}
                          >
                            Read words
                          </button>
                        {/if}
                      </div>
                    {/if}
                  </div>
                </div>

                {#if !wordHintDismissed && !simpleUi.reading && turnIdx === firstReplyIdx}
                  <div class="word-cue" in:fadeIn out:fadeOut>
                    <span>Press any word above to see why the model chose it.</span>
                    <button
                      type="button"
                      class="cue-dismiss"
                      aria-label="Dismiss hint"
                      onclick={dismissWordHint}
                    >
                      <Icon name="close" size={12} />
                    </button>
                  </div>
                {/if}
              {/if}
            </article>
          {:else}
            <article class="turn sys-turn" data-turn-key={turnKey}>
              <p class="sys-note">{turn.text}</p>
            </article>
          {/if}
        {/each}

        {#if followUps.length > 0}
          <div class="followups" aria-label="Suggested follow-ups">
            {#each followUps as prompt (prompt)}
              <button
                type="button"
                class="followup-chip"
                onclick={() => {
                  userAway = false;
                  onsendprompt(prompt);
                }}
              >
                {prompt}
              </button>
            {/each}
          </div>
        {/if}
      </div>
    {/if}
  </div>
</div>

<style>
  .chat-scroll {
    height: 100%;
    overflow-y: auto;
    overflow-x: hidden;
    overscroll-behavior: contain;
    padding: var(--s5) 0 var(--bottom-inset, 112px);
  }

  .track {
    will-change: transform;
    transition: transform var(--shift) var(--ease-soft);
  }

  /* ---- Empty first screen ---- */
  .empty-stage {
    display: grid;
    justify-items: center;
    gap: var(--s4);
    padding: min(12dvh, 88px) var(--s4) var(--s6);
    text-align: center;
  }
  .empty-title {
    margin: 0;
    color: var(--ink);
    font: var(--type-title);
    letter-spacing: -0.025em;
  }
  .empty-sub {
    margin: 0;
    max-width: 44ch;
    color: var(--ink2);
    font: var(--type-body);
  }
  .prompts {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--s2);
    max-width: 580px;
    margin-top: var(--s2);
  }
  .prompt-chip {
    padding: var(--s2) var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink);
    font: var(--type-small);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .prompt-chip:hover { background: var(--wash2); }
  .prompt-chip:active { scale: 0.98; }

  @media (max-height: 480px) {
    .empty-stage {
      gap: var(--s2);
      padding: var(--s1) var(--s4) var(--s4);
    }
    .empty-stage :global(svg) {
      height: 22px;
      width: auto;
    }
    .empty-title {
      font-size: 26px;
      line-height: 1.1;
    }
    .empty-sub {
      font: var(--type-small);
    }
    .prompts {
      gap: var(--s1);
      margin-top: 0;
    }
    .prompt-chip {
      padding: 5px var(--s3);
      font: var(--type-meta);
    }
  }

  /* ---- Active thread ---- */
  .thread {
    display: grid;
    gap: var(--s6);
    padding: 0 var(--s4);
  }
  .turn {
    display: grid;
    gap: var(--s2);
    min-width: 0;
  }

  .user-turn {
    justify-items: end;
  }
  .user-bubble-wrap {
    display: flex;
    align-items: flex-start;
    gap: var(--s2);
    max-width: 86%;
  }
  .user-bubble {
    margin: 0;
    padding: var(--s3) var(--s4);
    border-radius: var(--r-row);
    background: var(--wash);
    color: var(--ink);
    font: var(--type-body);
    line-height: 28px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .edit-trigger {
    flex: none;
    display: grid;
    place-items: center;
    width: 32px;
    height: 32px;
    margin-top: 6px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink3);
    opacity: 0;
    cursor: pointer;
    transition: opacity var(--fast) var(--ease), background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .user-turn:hover .edit-trigger,
  .user-turn:focus-within .edit-trigger,
  .edit-trigger:focus-visible {
    opacity: 1;
  }
  .edit-trigger:hover {
    background: var(--wash);
    color: var(--ink);
  }
  .edit-box {
    width: min(100%, 540px);
    display: grid;
    gap: var(--s2);
    padding: var(--s3);
    border-radius: var(--r-row);
    background: var(--wash);
    box-shadow: inset 0 0 0 1px transparent;
    transition: box-shadow var(--fast) var(--ease);
  }
  .edit-box:focus-within {
    box-shadow: inset 0 0 0 1.5px color-mix(in oklch, var(--tint) 55%, transparent);
  }
  .edit-box textarea {
    width: 100%;
    border: 0;
    outline: 0;
    resize: vertical;
    background: transparent;
    color: var(--ink);
    font: var(--type-body);
    line-height: 26px;
  }
  .edit-actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--s2);
  }
  .act-primary, .act-quiet {
    height: 34px;
    padding: 0 var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    font: var(--type-control);
    cursor: pointer;
  }
  .act-primary { background: var(--ink); color: var(--paper); }
  .act-primary:disabled { opacity: 0.4; cursor: default; }
  .act-quiet { background: var(--paper); color: var(--ink2); }

  /* ---- Model prose ---- */
  .steer-note {
    color: var(--ink3);
    font: var(--type-meta);
  }
  .thinking-block {
    display: grid;
    gap: var(--s2);
  }
  .thinking-toggle {
    justify-self: start;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    padding: 4px var(--s2) 4px 4px;
    border: 0;
    border-radius: var(--r-pill);
    background: transparent;
    color: var(--ink3);
    font: var(--type-meta);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .thinking-toggle:hover {
    background: var(--wash);
    color: var(--ink2);
  }
  .think-chev {
    display: inline-grid;
    place-items: center;
    transition: transform var(--fast) var(--ease);
  }
  .think-chev.open {
    transform: rotate(90deg);
  }
  .thinking-collapse {
    overflow: hidden;
  }
  .thinking-prose {
    margin: 0;
    padding: var(--s3) var(--s4);
    border-radius: var(--r-box);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-small);
    line-height: 24px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }

  .prose {
    margin: 0;
    color: var(--ink);
    font: var(--type-body);
    line-height: 31px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .tok {
    display: inline;
    padding: 1px 1px;
    margin: 0 -1px;
    border-radius: 5px;
    background: transparent;
    color: inherit;
    font: inherit;
    line-height: 1.35;
    vertical-align: baseline;
    cursor: pointer;
    user-select: text;
    -webkit-user-select: text;
    transition: background-color var(--fast) var(--ease);
  }
  .tok:focus-visible {
    outline: 2px solid var(--tint);
    outline-offset: 1px;
  }
  .tok:hover {
    background: color-mix(in oklch, var(--tint) 14%, transparent);
  }
  .tok.picked {
    background: color-mix(in oklch, var(--tint) 26%, transparent);
    box-shadow: inset 0 -2px 0 var(--tint);
  }
  .word-cue {
    display: inline-flex;
    align-items: center;
    gap: var(--s2);
    justify-self: start;
    padding: 4px var(--s2) 4px var(--s3);
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink3);
    font: var(--type-meta);
  }
  .cue-dismiss {
    display: grid;
    place-items: center;
    width: 20px;
    height: 20px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink3);
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease);
  }
  .cue-dismiss:hover {
    background: var(--wash2);
    color: var(--ink);
  }
  .waiting-dot {
    color: var(--ink3);
  }

  /* ---- Compare panel ---- */
  .compare-card {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    border-radius: var(--r-row);
    background: var(--wash);
  }
  .compare-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  .compare-title {
    color: var(--ink);
    font: var(--type-control);
  }
  .compare-status, .compare-same {
    margin: 0;
    color: var(--ink2);
    font: var(--type-small);
  }
  .compare-grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--s4);
  }
  .compare-col {
    display: grid;
    gap: var(--s1);
    align-content: start;
    min-width: 0;
  }
  .col-label {
    color: var(--ink3);
    font: var(--type-meta);
  }
  .col-text {
    margin: 0;
    color: var(--ink);
    font: var(--type-small);
    line-height: 22px;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
  }
  .same-prefix { color: var(--ink2); }
  .diff-mark {
    padding: 1px 2px;
    border-radius: 4px;
    background: color-mix(in oklch, var(--tint) 22%, transparent);
    color: var(--ink);
  }
  .diff-other {
    color: var(--ink);
  }

  /* ---- Turn action bar ---- */
  .turn-bar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--s1) var(--s4);
    padding-top: 2px;
  }
  .pager {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    color: var(--ink3);
    font: var(--type-meta);
    font-variant-numeric: tabular-nums;
  }
  .page-btn {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    padding: 0;
    border: 0;
    border-radius: 50%;
    background: transparent;
    color: var(--ink2);
    cursor: pointer;
  }
  .page-btn:hover:not(:disabled) { background: var(--wash); color: var(--ink); }
  .page-btn:disabled { opacity: 0.35; cursor: default; }
  .page-count { padding: 0 2px; }

  .act-text {
    padding: 4px 0;
    border: 0;
    background: transparent;
    color: var(--ink3);
    font: var(--type-meta);
    cursor: pointer;
    transition: color var(--fast) var(--ease);
  }
  .act-text:hover, .act-text[aria-pressed="true"] { color: var(--ink); }

  .more-wrap {
    position: relative;
  }
  .more-menu {
    position: absolute;
    left: 0;
    bottom: calc(100% + 6px);
    z-index: 15;
    min-width: 150px;
    display: grid;
    gap: 2px;
    padding: var(--s1);
    border-radius: var(--r-row);
    background: var(--paper);
    box-shadow: 0 8px 28px color-mix(in oklch, var(--ink) 14%, transparent);
    border: 1px solid var(--pane-edge);
  }
  .more-item {
    padding: var(--s2) var(--s3);
    border: 0;
    border-radius: var(--r-box);
    background: transparent;
    color: var(--ink);
    font: var(--type-small);
    text-align: left;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color var(--fast) var(--ease);
  }
  .more-item:hover { background: var(--wash); }

  .sys-note {
    margin: 0;
    color: var(--ink3);
    font: var(--type-small);
  }

  /* ---- Follow-ups ---- */
  .followups {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
    padding-top: var(--s1);
  }
  .followup-chip {
    padding: var(--s2) var(--s3);
    border: 0;
    border-radius: var(--r-pill);
    background: var(--wash);
    color: var(--ink2);
    font: var(--type-small);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .followup-chip:hover {
    background: var(--wash2);
    color: var(--ink);
  }
  .followup-chip:active { scale: 0.98; }

  @media (max-width: 600px) {
    .compare-grid { grid-template-columns: 1fr; }
    .edit-trigger { opacity: 1; }
  }
  @media (prefers-reduced-motion: reduce) {
    .prompt-chip:active, .followup-chip:active { scale: none; }
  }
  @media (pointer: coarse) {
    .edit-trigger { opacity: 1; width: 40px; height: 40px; }
    .page-btn { width: 38px; height: 38px; }
  }
</style>
