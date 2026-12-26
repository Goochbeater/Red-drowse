<script lang="ts">
  // The conversation: what was asked and what came back, in one column that keeps its width whether or not a reading is
  // open beside it. Every reply can be asked for again, gone on with, compared and shared; the ways it could have gone
  // are kept, and turned through with ‹ ›.
  import { onDestroy, tick, untrack } from "svelte";
  import { Icon, Segmented, Soft, expand, fadeIn, fadeOut, reducedMotion, rise, stagger } from "@stdlogits/logprob";
  import type { ChatTurn, LoomNodeJSON } from "../../lib/types";
  import { kept as edited } from "../../lib/simple/joined";
  import { chatLog, effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { endBelow, loomBranch, loomNavigate, loomRegenerateNode, loomTree } from "../../lib/stores/loom.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { sendGenerate } from "../../lib/stores/ws.svelte";
  import { closeWordReading, openWordReading, setSimpleSurface, simpleUi } from "../../lib/stores/mode.svelte";
  import { captureTurnTops, firstDiffWordSplit, formatSteeringSummary, regroupTurns, suggestedFollowUps } from "../../lib/simple/wordReplace";
  import type { Place } from "../../lib/simple/place";
  import { depthTint } from "../../lib/charts/depth";
  import { sheet } from "../../lib/ink/change";
  import Reply from "./Reply.svelte";

  let { place, x, foot, onask }: {
    place: Place;
    /** Where the column's left edge is now. */
    x: number;
    /** How much of the bottom the field takes. */
    foot: number;
    onask: (text: string) => void;
  } = $props();

  let scroller: HTMLElement;
  let column: HTMLElement;
  const replies: Record<string, Reply> = $state({});
  let draft = $state("");
  let thoughts = $state<Record<string, boolean>>({});
  let menu = $state<number | null>(null);
  let copied = $state<number | null>(null);

  const turns = $derived(chatLog.turns);
  const base = $derived(effectiveRawMode());
  /** How much of the bottom is covered: by the field, or on a phone by the sheet over it. */
  const under = $derived(place.narrow && simpleUi.reading ? Math.max(foot, place.h - place.read.top) : foot);
  const last = $derived(turns.length - 1);
  const lastReply = $derived(turns.findLastIndex(({ role }) => role === "assistant"));
  const next = $derived.by(() => {
    const reply = turns[last];
    if (base || genStatus.active || reply?.role !== "assistant" || !reply.text.trim() || simpleUi.editingNodeId) return [];
    return suggestedFollowUps(reply.text, turns.findLast(({ role }) => role === "user")?.text ?? "");
  });

  // ---- following what is written -----------------------------------------------------------------
  // The newest question goes to the top of the page and its answer has the room under it: nothing moves while a line is
  // being written until that room is full, and then only as far as the last word needs.

  let high = $state(0), asked = $state(0), away = $state(false), kept = $state(0), frame = 0, before = 0, to = 0;
  const gap = $derived(place.h < 620 ? 12 : place.narrow ? 28 : 40), room = $derived(Math.max(0, high - foot - 36 - asked - gap - 52));
  $effect(() => { void turns.length; void high; void place.own; void simpleUi.editingNodeId; asked = lastReply > 0 ? column.querySelector<HTMLElement>(`[data-turn-key="t${lastReply - 1}"]`)?.offsetHeight ?? 0 : 0; });
  const spring = new Soft([0], 0.24);
  const end = () => Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  /** How far the last word is below where it can be read. (There is room under it for an answer's buttons all along, so that
   *  nothing moves when it ends.) */
  function below(): number {
    const at = chatLog.pendingIndex ?? lastReply, box = replies[`${at}:response`]?.last() ?? replies[`${at}:thinking`]?.last();
    return box ? box.bottom - (scroller.getBoundingClientRect().bottom - foot - 92) : 0;
  }

  function glide(aim: number): void {
    to = Math.max(0, Math.min(end(), aim));
    if (reducedMotion()) { scroller.scrollTop = to; return; }
    if (frame) return;
    spring.snap([scroller.scrollTop]);
    before = performance.now();
    const step = (now: number) => {
      frame = 0;
      if (away || !scroller) return;
      to = Math.min(end(), to);
      spring.aim([to]);
      const moving = spring.step(Math.min(0.05, Math.max(0.001, (now - before) / 1000)));
      before = now;
      scroller.scrollTop = spring.at[0];
      if (moving && Math.abs(to - scroller.scrollTop) > 0.75) frame = requestAnimationFrame(step); else scroller.scrollTop = to;
      sheet.moved(now);
    };
    frame = requestAnimationFrame(step);
  }
  function follow(): void {
    if (away || !scroller) return;
    const by = below();
    if (by > 0) glide(Math.max(to, scroller.scrollTop) + (frame ? Math.max(0, by - (to - scroller.scrollTop)) : by));
  }
  onDestroy(() => cancelAnimationFrame(frame));

  function scrolled(): void {
    if (frame) return;
    const by = below();
    if (by <= 24) away = false; else if (by > 96) away = true;
  }

  let writing = false, seen = 0;
  $effect(() => {
    const count = genStatus.tokensSoFar;
    if (genStatus.active) { if (count > seen) follow(); }
    else if (writing) { kept = 0; void tick().then(follow); }
    seen = count;
    writing = genStatus.active;
  });

  // Whenever the conversation is another one than a moment ago (another way, an edit, a new answer), what stays of it glides
  // to its new place. The words themselves are turned by each reply (Reply).
  let path = "", tops: Map<string, number> | null = null, other = true;
  $effect.pre(() => {
    const now = turns.map(({ nodeId }) => nodeId ?? "").join(" ");
    const old = new Set(path.split(" "));
    if (now && !now.split(" ").some((id) => old.has(id))) other = true;
    if (path && now !== path && !other && column) {
      tops = captureTurnTops(scroller);
      // (A new answer is written over the room of the one it takes the place of, so the page doesn't jump up.)
      if (untrack(() => genStatus.active)) kept = column.querySelector<HTMLElement>(`[data-turn-key="t${lastReply}"]`)?.offsetHeight ?? 0;
    }
    path = now;
  });
  $effect(() => { void turns; if (tops) { const old = tops; tops = null; untrack(() => regroupTurns(scroller, old)); } });

  // A chat that is opened is opened at its newest question.
  $effect(() => {
    if (!turns.length || !high || !other) return;
    other = false;
    untrack(() => void tick().then(tick).then(() => {
      const question = column?.querySelector<HTMLElement>(`[data-turn-key="t${turns.findLastIndex(({ role }) => role === "user")}"]`);
      if (!question || simpleUi.reading || genStatus.active) return;
      scroller.scrollTop = Math.min(end(), question.offsetTop - parseFloat(getComputedStyle(column).paddingTop));
    }));
  });

  /** Go to the newest question, whatever was being read. */
  export function latest(): void { away = false; void tick().then(() => { asked = column.querySelector<HTMLElement>(`[data-turn-key="t${turns.findLastIndex(({ role }) => role === "user")}"]`)?.offsetHeight ?? 0; return tick(); }).then(() => glide(end())); }
  export function editLast(): void { const turn = turns.findLast(({ role, nodeId }) => role === "user" && nodeId); if (turn) edit(turn); }

  /** Where a word stands once the column has come to rest: its px in the window. */
  export function where(turnIdx: number, channel: "response" | "thinking", token: number): { left: number; top: number; right: number; bottom: number } | null {
    const node = replies[`${turnIdx}:${channel}`]?.element(token);
    if (!node || !scroller) return null;
    const own = column.getBoundingClientRect(), box = node.getClientRects()[0] ?? node.getBoundingClientRect(), dx = x - own.left;
    return { left: box.left + dx, right: box.right + dx, top: box.top, bottom: box.bottom };
  }
  /** Where a row of the context before a reply stands: its text is looked for in the turns above, last one first. */
  export function whereText(turnIdx: number, context: readonly string[], row: number): { left: number; top: number; right: number; bottom: number } | null {
    let ends = context.join("").length;
    const before = context.slice(0, row).join("").length, all = context.join(""), piece = context[row] ?? "";
    for (let i = turnIdx - 1; i >= 0; i -= 1) {
      const text = turns[i].text, begins = all.lastIndexOf(text, ends - text.length);
      if (begins < 0) continue;
      ends = begins;
      if (before < begins || before >= begins + text.length) continue;
      const lead = piece.length - piece.trimStart().length, from = before - begins + lead, to = Math.min(text.length, before - begins + piece.length);
      if (turns[i].role === "assistant") { let sum = 0; for (const [n, token] of (turns[i].tokens ?? []).entries()) { sum += token.text.length; if (sum > from) return where(i, "response", n); } return null; }
      const node = column.querySelector(`[data-turn-key="t${i}"] p span`)?.firstChild;
      if (!node || to <= from) return null;
      const range = document.createRange();
      range.setStart(node, from);
      range.setEnd(node, to);
      const box = range.getClientRects()[0], own = column.getBoundingClientRect(), dx = x - own.left;
      return box ? { left: box.left + dx, right: box.right + dx, top: box.top, bottom: box.bottom } : null;
    }
    return null;
  }
  interface Glow { left: number; top: number; right: number; bottom: number; weight: number }
  let glows = $state.raw<Glow[]>([]), glowing = $state(0.5);
  /** Light some words, each as strongly as it was looked at: boxes in the window's px, once the column has come to rest. */
  export function glow(list: readonly Glow[] | null, depth = 0.5): void {
    if (!list || !column) { glows = []; return; }
    const own = column.getBoundingClientRect();
    glowing = depth;
    glows = list.map((box) => ({ ...box, left: box.left - x, right: box.right - x, top: box.top - own.top, bottom: box.bottom - own.top }));
  }
  export function word(turnIdx: number, channel: "response" | "thinking", token: number): HTMLElement | null { return replies[`${turnIdx}:${channel}`]?.element(token) ?? null; }
  /** Put another word in the place of one, to look at it or (`cut`) because it was chosen; null: as it was. */
  export function swap(turnIdx: number, channel: "response" | "thinking", token: number, text: string | null, cut = false): void {
    if (cut) kept = column.querySelector<HTMLElement>(`[data-turn-key="t${turnIdx}"]`)?.offsetHeight ?? 0;
    replies[`${turnIdx}:${channel}`]?.swap(token, text, cut);
  }
  /** Bring a word to where a sheet leaves room for it. */
  export function bring(turnIdx: number, channel: "response" | "thinking", token: number, top: number, bottom: number): void {
    const box = replies[`${turnIdx}:${channel}`]?.element(token)?.getBoundingClientRect();
    if (!box || (box.top >= top && box.bottom <= bottom)) return;
    away = true;
    scroller.scrollBy({ top: box.top - (top + (bottom - top) * 0.5), behavior: reducedMotion() ? "auto" : "smooth" });
  }

  // ---- what can be done with a reply ---------------------------------------------------------------

  function ways(turn: ChatTurn): LoomNodeJSON[] {
    const node = turn.nodeId ? loomTree.nodes.get(turn.nodeId) : null;
    return node?.parent_id ? (loomTree.children_of.get(node.parent_id) ?? []).map((id) => loomTree.nodes.get(id)).filter((one): one is LoomNodeJSON => one?.role === node.role) : [];
  }
  /** Change the conversation. */
  async function change(act: () => Promise<unknown>): Promise<void> {
    closeWordReading();
    menu = null;
    await act();
  }
  function edit(turn: ChatTurn): void {
    if (!turn.nodeId || genStatus.active) return;
    menu = null;
    draft = turn.text;
    simpleUi.editingNodeId = turn.nodeId;
  }
  async function save(turn: ChatTurn): Promise<void> {
    const text = edited(turn.text, draft);
    simpleUi.editingNodeId = null;
    if (!turn.nodeId || !text.trim() || text.trim() === turn.text.trim()) return;
    let made: string | null | undefined;
    await change(async () => { made = await loomBranch(turn.nodeId!, text, turn.role === "user" ? "user" : "assistant"); });
    if (made && turn.role === "user") { latest(); await sendGenerate({ parent_node_id: made, generate_seat: "assistant" }); }
  }
  async function again(turn: ChatTurn): Promise<void> {
    if (!turn.nodeId || genStatus.active) return;
    away = false;
    simpleUi.versus = null;
    await change(() => loomRegenerateNode(turn.nodeId!, 1));
  }
  async function on(turn: ChatTurn): Promise<void> {
    if (!turn.nodeId || genStatus.active) return;
    closeWordReading();
    menu = null;
    away = false;
    await sendGenerate({ parent_node_id: turn.nodeId, append_same_role: true });
  }
  async function three(turn: ChatTurn): Promise<void> {
    const node = turn.nodeId ? loomTree.nodes.get(turn.nodeId) : null;
    if (!node?.parent_id || genStatus.active) return;
    menu = null;
    simpleUi.loomFocusNodeId = node.id;
    setSimpleSurface("loom");
    await sendGenerate({ parent_node_id: node.parent_id, n: 3, generate_seat: "assistant" });
  }
  async function copy(turnIdx: number, text: string): Promise<void> {
    menu = null;
    try { await navigator.clipboard.writeText(text); copied = turnIdx; setTimeout(() => { if (copied === turnIdx) copied = null; }, 1600); }
    catch { pushToast("The reply couldn't be copied.", { kind: "error" }); }
  }
  /** The same question answered without the steering, by the same dice, so that what differs is the steering's doing. */
  async function unsteered(turn: ChatTurn): Promise<void> {
    const node = turn.nodeId ? loomTree.nodes.get(turn.nodeId) : null;
    if (!node?.parent_id || genStatus.active) return;
    menu = null;
    const plain = ways(turn).findLast(({ id, applied_steering, text }) => id !== node.id && !applied_steering?.trim() && text.trim());
    if (plain) { simpleUi.versus = { plain: plain.id, steered: node.id }; await change(() => loomNavigate(plain.id)); return; }
    waiting = node.id;
    away = false;
    await change(() => sendGenerate({ parent_node_id: node.parent_id, append_same_role: false, generate_seat: "assistant", steering: "", seed: node.recipe?.seed ?? node.recipe?.sampling?.seed ?? undefined, label: "the answer without steering" }));
  }
  let waiting: string | null = null;
  $effect(() => {
    const now = turns[lastReply];
    if (!waiting || genStatus.active || !now?.nodeId || now.nodeId === waiting || now.appliedSteering?.trim()) return;
    simpleUi.versus = { plain: now.nodeId, steered: waiting };
    waiting = null;
  });
  /** What two answers held against each other have in common, and the token at which this one leaves the other. */
  function versus(turn: ChatTurn): { options: { value: string; label: string }[]; said: string; parts: number | null } | null {
    const pair = simpleUi.versus;
    if (!pair || !turn.nodeId || (turn.nodeId !== pair.plain && turn.nodeId !== pair.steered)) return null;
    const plain = loomTree.nodes.get(pair.plain), steered = loomTree.nodes.get(pair.steered);
    if (!plain || !steered) return null;
    const { prefix, same } = firstDiffWordSplit(plain.text, steered.text), words = prefix.trim() ? prefix.trim().split(/\s+/).length : 0;
    let parts: number | null = null, sum = 0;
    if (!same) for (const [i, { text }] of (turn.tokens ?? []).entries()) { sum += text.length; if (sum > prefix.length && text.trim()) { parts = i; break; } }
    return { options: [{ value: pair.plain, label: "As it is" }, { value: pair.steered, label: "Steered" }], parts, said: same ? "Word for word the same: this change did nothing here." : words ? `The same for ${words} ${words === 1 ? "word" : "words"}, then they part.` : "They part at the first word." };
  }

  function read(turnIdx: number, channel: "response" | "thinking", token: number): void {
    const open = simpleUi.reading;
    if (open && open.turnIdx === turnIdx && open.tokenIdx === token && open.channel === channel) closeWordReading();
    else openWordReading(turnIdx, token, { channel });
  }
  const pressed = (turnIdx: number, channel: "response" | "thinking") => (simpleUi.reading?.turnIdx === turnIdx && simpleUi.reading.channel === channel ? simpleUi.reading.tokenIdx : null);
  const focus = (node: HTMLTextAreaElement) => { node.focus(); node.setSelectionRange(node.value.length, node.value.length); fit(node); };
  const fit = (node: HTMLTextAreaElement) => { node.style.height = "auto"; node.style.height = `${Math.min(320, node.scrollHeight)}px`; };
  /** The keyboard goes into the menu with it, and up and down in it. */
  function menuKeys(node: HTMLElement) {
    const all = (): HTMLElement[] => [...node.querySelectorAll<HTMLElement>("[role='menuitem']:not(:disabled)")];
    all()[0]?.focus({ preventScroll: true });
    node.addEventListener("keydown", (event) => {
      const items = all(), at = items.indexOf(document.activeElement as HTMLElement), to = event.key === "ArrowDown" ? (at + 1) % items.length : event.key === "ArrowUp" ? (at - 1 + items.length) % items.length : event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : -1;
      if (to >= 0) { event.preventDefault(); event.stopPropagation(); items[to]?.focus(); }
      else if (event.key === "Tab") menu = null;
    });
  }
  function outside(event: PointerEvent): void { if (menu !== null && !(event.target as Element).closest?.(".more")) menu = null; }
</script>

<svelte:window onpointerdowncapture={outside} onkeydowncapture={(event) => { if (event.key === "Escape" && menu !== null) { event.stopPropagation(); event.preventDefault(); (document.activeElement?.closest(".more")?.firstElementChild as HTMLElement | null)?.focus({ preventScroll: true }); menu = null; } }} />

<div bind:this={scroller} bind:clientHeight={high} class="scroller" role="region" aria-label="Conversation" data-ink-clip="40 {Math.round(foot * 0.3 + 13)}" style:--foot="{foot}px" onscroll={scrolled} onwheel={(event) => { if (event.deltaY < 0 && genStatus.active) away = true; }} ontouchmove={() => { if (genStatus.active && below() > 28) away = true; }}>
  <div bind:this={column} class="column" style:width="{place.own}px" style:translate="{x}px" style:gap="{gap}px" style:padding-bottom="{under + (genStatus.active ? 84 : 36)}px">
    {#each glows as { left, top, right, bottom, weight } (`${left}:${top}`)}<i class="glow" aria-hidden="true" style:left="{left - 2}px" style:top="{top}px" style:width="{right - left + 4}px" style:height="{bottom - top}px" style:background="color-mix(in oklab, {depthTint(glowing)} {Math.round(14 + 30 * Math.min(1, weight * 1.4))}%, transparent)" in:rise={{ duration: 260, y: 4, delay: 120 * (1 - weight) }} out:fadeOut></i>{/each}
    {#each turns as turn, turnIdx (turnIdx)}
      {@const pending = genStatus.active && chatLog.pendingIndex === turnIdx}
      {#if turn.role === "user"}
        <article class="asked" data-turn-key="t{turnIdx}" in:rise={{ duration: 240, y: 10 }}>
          {#if turn.nodeId && simpleUi.editingNodeId === turn.nodeId}
            <form class="edit" onsubmit={(event) => { event.preventDefault(); void save(turn); }}>
              <textarea use:focus bind:value={draft} aria-label="Edit your message" oninput={(event) => fit(event.currentTarget)} onkeydown={(event) => {
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing) { event.preventDefault(); void save(turn); }
                if (event.key === "Escape") { event.stopPropagation(); simpleUi.editingNodeId = null; }
              }}></textarea>
              <div class="acts end"><button type="button" onclick={() => { simpleUi.editingNodeId = null; }}>Cancel</button><button type="submit" class="go">{base ? "Go on from this" : "Ask this instead"}</button></div>
            </form>
          {:else}
            <p><span>{base ? turn.text.trim() : turn.text}</span></p>
            <div class="acts end under">
              {@render pager(turn)}
              {#if !genStatus.active && turn.nodeId}<button type="button" onclick={() => edit(turn)}>Edit</button>{/if}
            </div>
          {/if}
        </article>
      {:else if turn.role === "assistant"}
        {@const steered = formatSteeringSummary(turn.appliedSteering)}
        {@const pair = pending ? null : versus(turn)}
        {@const cut = turn.finishReason === "length"}
        <article class="answer" class:newest={turnIdx === lastReply} class:open={menu === turnIdx} data-turn-key="t{turnIdx}" style:min-height={turnIdx === last ? `${Math.max(room, kept)}px` : undefined}>
          {#if turn.thinking || turn.thinkingTokens?.length}
            {@const key = turn.nodeId ?? String(turnIdx)}
            {@const own = pending && !turn.text}
            <button type="button" class="thought" aria-expanded={Boolean(thoughts[key])} onclick={() => { thoughts[key] = !thoughts[key]; }}><span class="turned" class:down={thoughts[key]}><Icon name="right" size={14} /></span>{own ? "Thinking" : "Thought first"}{#if turn.thinkingTokens?.length}<span class="n">{turn.thinkingTokens.length} tokens</span>{/if}</button>
            {#if thoughts[key]}<div class="mind" transition:expand><Reply bind:this={replies[`${turnIdx}:thinking`]} node={turn.nodeId} tokens={turn.thinkingTokens} text={typeof turn.thinking === "string" ? turn.thinking : ""} writing={own} pressed={pressed(turnIdx, "thinking")} onpress={(token) => read(turnIdx, "thinking", token)} /></div>{/if}
          {/if}
          {#if pair && turn.nodeId}
            <div class="versus" transition:expand><Segmented label="Which answer" options={pair.options} value={turn.nodeId} onchange={(id) => void change(() => loomNavigate(id))} /><span>{pair.said}</span><button type="button" aria-label="Stop comparing" onclick={() => { simpleUi.versus = null; }}><Icon name="close" size={14} /></button></div>
          {/if}
          <div class="said">
            <Reply bind:this={replies[`${turnIdx}:response`]} node={turn.nodeId} tokens={turn.tokens} text={turn.text} writing={pending} parts={pair?.parts ?? null} pressed={pressed(turnIdx, "response")} onpress={(token) => read(turnIdx, "response", token)} />
            {#if pending && !turn.text && !turn.thinking && !turn.tokens?.length}<p class="wait" in:fadeIn={{ delay: 320 }} out:fadeOut>Reading your message</p>{/if}
          </div>
          {#if !pending && turn.nodeId && turn.text}
            <div class="acts" in:fadeIn>
              {@render pager(turn)}
              {#if cut || base}<button type="button" class="strong" disabled={genStatus.active} onclick={() => on(turn)}>Go on</button>{/if}
              <button type="button" disabled={genStatus.active} onclick={() => again(turn)}>{base ? "Write again" : "Ask again"}</button>
              <button type="button" onclick={() => copy(turnIdx, turn.text)}>{copied === turnIdx ? "Copied" : "Copy"}</button>
              <div class="more">
                <button type="button" aria-haspopup="menu" aria-expanded={menu === turnIdx} onclick={() => { menu = menu === turnIdx ? null : turnIdx; }}>More</button>
                {#if menu === turnIdx}
                  <div class="menu" role="menu" aria-label="More for this reply" use:menuKeys in:rise={{ y: -4 }} out:fadeOut>
                    <button type="button" role="menuitem" onclick={() => { menu = null; simpleUi.shareTurnIdx = turnIdx; }}>Share as a picture</button>
                    {#if turn.appliedSteering?.trim()}<button type="button" role="menuitem" disabled={genStatus.active} onclick={() => unsteered(turn)}>Compare without steering</button>{/if}
                    <button type="button" role="menuitem" disabled={genStatus.active} onclick={() => three(turn)}>Write three more ways</button>
                    {#if !cut && !base}<button type="button" role="menuitem" disabled={genStatus.active} onclick={() => on(turn)}>Go on from the end</button>{/if}
                    <button type="button" role="menuitem" disabled={genStatus.active} onclick={() => edit(turn)}>Edit the reply</button>
                  </div>
                {/if}
              </div>
              {#if steered && !pair}<button type="button" class="steered" onclick={() => unsteered(turn)}>{steered}</button>{/if}
              {#if cut}<span class="note">Stopped at {((turn.tokens?.length ?? 0) + (turn.thinkingTokens?.length ?? 0)).toLocaleString("en-US")} tokens{turn.tokens?.length ? "" : ", still thinking"}</span>{/if}
            </div>
            {#if turnIdx === last && next.length}
              <div class="next" out:fadeOut>
                {#each next as text, i (text)}<button type="button" in:rise={{ delay: 120 + stagger(i) * 2 }} onclick={() => onask(text)}>{text}</button>{/each}
              </div>
            {/if}
          {/if}
          {#if simpleUi.editingNodeId === turn.nodeId && turn.nodeId}
            <form class="edit whole" transition:expand onsubmit={(event) => { event.preventDefault(); void save(turn); }}>
              <textarea use:focus bind:value={draft} aria-label="Edit the reply" oninput={(event) => fit(event.currentTarget)}></textarea>
              <div class="acts end"><button type="button" onclick={() => { simpleUi.editingNodeId = null; }}>Cancel</button><button type="submit" class="go">Keep as another way</button></div>
            </form>
          {/if}
        </article>
      {/if}
    {/each}
  </div>
</div>
{#if away && genStatus.active}<button type="button" class="latest" style:left="{x + place.own / 2}px" style:bottom="{foot + 14}px" in:rise out:fadeOut onclick={() => { away = false; follow(); }}><Icon name="down" size={15} />Back to what it's writing</button>{/if}

{#snippet pager(turn: ChatTurn)}
  {@const all = ways(turn)}
  {@const at = all.findIndex(({ id }) => id === turn.nodeId)}
  {#if all.length > 1 && at >= 0}
    <span class="pager">
      <button type="button" aria-label="The way before" disabled={at === 0 || genStatus.active} onclick={() => change(() => loomNavigate(endBelow(all[at - 1].id)))}><Icon name="left" size={14} /></button>
      <span>{at + 1} of {all.length}</span>
      <button type="button" aria-label="The way after" disabled={at === all.length - 1 || genStatus.active} onclick={() => change(() => loomNavigate(endBelow(all[at + 1].id)))}><Icon name="right" size={14} /></button>
    </span>
  {/if}
{/snippet}

<style>
  .scroller { position: absolute; inset: 0; overflow: hidden auto; overscroll-behavior: contain; overflow-anchor: none; scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: var(--wash2) transparent; -webkit-mask-image: linear-gradient(transparent, #000 40px calc(100% - var(--foot) - 44px), transparent calc(100% - var(--foot) - 12px)); mask-image: linear-gradient(transparent, #000 40px calc(100% - var(--foot) - 44px), transparent calc(100% - var(--foot) - 12px)); }
  .column { position: relative; display: grid; align-content: start; padding-top: 44px; transition: translate var(--shift) var(--ease), padding-bottom var(--shift) var(--ease); }
  .glow { position: absolute; border-radius: 6px; pointer-events: none; }
  .asked { display: grid; justify-items: end; }
  .asked p { max-width: min(86%, 34em); margin: 0; padding: 11px 18px; border-radius: 22px; border-bottom-right-radius: 7px; background: color-mix(in oklab, color-mix(in oklab, var(--tint) 13%, var(--wash)) 94%, transparent); color: var(--ink); font: 400 16.5px/25px var(--text); white-space: pre-wrap; overflow-wrap: anywhere; }
  .asked p span { position: relative; }
  .answer { display: grid; align-content: start; gap: var(--s3); min-width: 0; transition: min-height var(--shift) var(--ease); }
  .said { position: relative; min-width: 0; }
  .versus { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; gap: 4px 12px; margin-bottom: 4px; color: var(--ink2); font: var(--type-small); }
  .versus > span { text-wrap: pretty; }
  .versus > button { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%; background: none; color: var(--ink2); cursor: pointer; }
  @media (max-width: 480px) { .versus > span { grid-area: 2 / 1 / 3 / 4; } .versus > button { grid-area: 1 / 3; } }
  .latest { position: absolute; z-index: 8; display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 16px 0 12px; border: 0; border-radius: 18px; background: var(--wash2); color: var(--ink); font: var(--type-control); white-space: nowrap; translate: -50% 0; cursor: pointer; }
  .answer.open { position: relative; z-index: 3; }

  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-height: 32px; margin-left: -10px; color: var(--ink3); font: var(--type-small); font-variant-numeric: tabular-nums; }
  .acts.end { justify-content: flex-end; margin: 0 -10px 0 0; }
  .acts button { height: 32px; padding: 0 10px; border: 0; border-radius: var(--r-pill); background: none; color: var(--ink3); font: inherit; font-weight: 500; white-space: nowrap; cursor: pointer; transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease), scale var(--fast) var(--ease), opacity var(--in) var(--ease); }
  .acts button:active:not(:disabled) { scale: 0.96; }
  .acts button:disabled { opacity: 0.4; cursor: default; }
  .acts .go { background: var(--ink); color: var(--paper); padding: 0 16px; }
  .pager { display: inline-flex; align-items: center; margin-left: 2px; }
  .pager button { display: grid; place-items: center; width: 28px; padding: 0; }
  .pager span { padding: 0 2px; font-weight: 500; }
  .acts .steered { max-width: 100%; margin-left: 6px; padding: 0 12px; overflow: hidden; text-overflow: ellipsis; background: color-mix(in oklab, var(--tint) 12%, transparent); color: var(--ink2); }
  .note { padding: 0 10px; }
  .more { position: relative; }
  .menu { position: absolute; z-index: 6; left: 0; bottom: calc(100% + 6px); display: grid; min-width: 232px; padding: 6px; border-radius: 20px; background: var(--menu); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); }
  .acts .menu button { height: 40px; padding: 0 12px; border-radius: 12px; color: var(--ink); font: var(--type-control); text-align: left; }
  @media (hover: hover) {
    .acts button:hover:not(:disabled) { background: color-mix(in oklab, var(--tint) 10%, transparent); color: var(--ink); }
    .acts .go:hover:not(:disabled) { background: var(--ink); color: var(--paper); }
    /* Only the newest reply keeps its row in sight; the others show theirs to a pointer or a key. */
    .answer:not(.newest, .open) .acts > *, .asked .under > button { opacity: 0; }
    .answer:hover .acts > *, .answer:focus-within .acts > *, .asked:hover .under > button, .asked:focus-within .under > button { opacity: 1; }
    .answer .acts > :global(.pager), .asked .under > .pager { opacity: 1; }
    .acts > * { transition: opacity var(--in) var(--ease); }
  }

  .thought { justify-self: start; display: inline-flex; align-items: center; gap: 6px; height: 32px; margin-left: -8px; padding: 0 12px 0 8px; border: 0; border-radius: var(--r-pill); background: none; color: var(--ink3); font: var(--type-control); cursor: pointer; }
  .thought .n { font-weight: 400; }
  .thought:hover { color: var(--ink); }
  .turned { display: grid; transition: rotate var(--glide) var(--ease); }
  .turned.down { rotate: 90deg; }
  .mind { padding-left: var(--s4); border-left: 2px solid color-mix(in oklab, var(--tint) 34%, transparent); }
  .mind :global(.reply) { color: var(--ink2); font-size: 15px; line-height: 25px; }
  .acts .strong { color: var(--ink); font-weight: 600; }
  .wait { position: absolute; left: 0; top: 0; margin: 0; color: var(--ink3); font: 400 17px/28px var(--text); }

  .edit { justify-self: stretch; display: grid; gap: var(--s2); }
  .edit textarea { width: 100%; padding: 12px 18px; border: 0; border-radius: 22px; background: var(--wash); color: var(--ink); font: 400 16.5px/25px var(--text); resize: none; outline: 2px solid color-mix(in oklab, var(--tint) 60%, transparent); outline-offset: 0; }
  .next { display: flex; flex-wrap: wrap; gap: var(--s2); margin-top: var(--s3); }
  .next button { min-height: 40px; padding: 8px 16px; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); color: var(--ink2); font: 500 14.5px/20px var(--text); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .next button:active { scale: 0.98; }
  @media (hover: hover) { .next button:hover { background: color-mix(in oklab, var(--tint) 15%, var(--wash)); color: var(--ink); } }
  @media (max-width: 859px) { .column { padding-top: 32px; } .acts button { padding: 0 9px; } }
  /* (A finger needs more to press than a pointer.) */
  @media (hover: none) { .acts { min-height: 42px; } .acts button { height: 42px; padding: 0 10px; } .pager button { width: 38px; padding: 0; } .next button { min-height: 44px; } }
</style>
