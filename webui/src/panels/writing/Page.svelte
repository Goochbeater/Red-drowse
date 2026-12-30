<script module lang="ts">
  /** How far down which text was, when it was last on screen: Back finds it there again. */
  let lately = { root: "", top: 0 };
</script>

<script lang="ts">
  // The page of a model that goes on with a text. The text is all there is on it: it is written where it stands, and the
  // model goes on right where the writing stops. What can be done with what it wrote last stands under its end. Before
  // anything has been written the model's name is over it, and the model itself lies under it at rest.
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { Icon, fadeIn, fadeOut, reducedMotion, rise } from "@stdlogits/logprob";
  import { chatLog, genStatus } from "../../lib/stores/chat.svelte";
  import { loomTree } from "../../lib/stores/loom.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { closeWordReading, openCircuit, openWordReading, simpleUi } from "../../lib/stores/mode.svelte";
  import { runtimeClient } from "../../lib/runtime/client";
  import { replayCapabilities } from "../../lib/runtime/contracts";
  import { inMenu } from "../../lib/simple/menu";
  import { unmoved } from "../../lib/simple/pages";
  import type { Place } from "../../lib/simple/place";
  import { heldAgainst } from "../../lib/simple/versus";
  import { formatSteeringSummary } from "../../lib/simple/wordReplace";
  import { sheet } from "../../lib/ink/change";
  import { stir } from "../../lib/river/panes";
  import { Follow } from "../../lib/writing/follow";
  import { viewHistory } from "../../lib/stores/viewHistory.svelte";
  import { page, stillThere } from "../../lib/writing/page.svelte";
  import { after, type Stand } from "../../lib/writing/crossing";
  import { textOf } from "../../lib/writing/spans";
  import type { Glow } from "../simple/Glows.svelte";
  import Head from "./Head.svelte";
  import Others from "./Others.svelte";
  import Rest from "./Rest.svelte";
  import Text, { type Word } from "./Text.svelte";

  let { place, x, foot, beside }: {
    place: Place;
    /** Where the column's left edge is now. */
    x: number;
    /** How much of the bottom the bar takes, and what is under it. */
    foot: number;
    /** Something stands beside it. */
    beside: boolean;
  } = $props();

  let host: HTMLElement, scroller: HTMLElement, column: HTMLElement, text: Text;
  let down = $state(false), high = $state(0), headHigh = $state(0), away = $state(false), menu = $state(false), copied = $state(false);
  const spans = $derived(page.spans), wrote = $derived(page.busy ? null : page.wrote), traces = $derived(replayCapabilities(runtimeClient.instruments).circuit);
  const pair = $derived(wrote ? heldAgainst(wrote, simpleUi.versus, loomTree.nodes) : null), steered = $derived(formatSteeringSummary(wrote?.appliedSteering));

  /** A finger, or a pointer: whichever it was last. */
  let touch = $state(typeof matchMedia === "function" && matchMedia("(pointer: coarse)").matches);
  const by = (event: PointerEvent) => { const now = event.pointerType !== "mouse"; if (now !== touch && !text.holds()) touch = now; };

  let had: string | null | undefined;
  $effect.pre(() => { const root = loomTree.root_id; untrack(() => { if (had !== undefined && root !== had) page.forget(); if (root && root !== had) page.returns(); had = root; }); });
  $effect(() => { void chatLog.turns; void page.end?.text; void genStatus.active; untrack(() => page.arrived()); });
  $effect(() => { void spans; if (!genStatus.active) untrack(stillThere); });
  onDestroy(() => { void page.settle(); page.caret = null; });

  // ---- its first page ------------------------------------------------------------------------------------------------

  /** A phone has no room for everything in one row. */
  const close = $derived(place.own < 480);
  const fresh = $derived(page.fresh), gap = $derived(place.h < 620 ? 14 : place.narrow ? 24 : 36), over = $derived(place.narrow ? 32 : 44), size = $derived(place.narrow ? { font: 18, line: 30 } : { font: 20, line: 34 });
  /** Where the text begins, and where the model lies under it. */
  const top = $derived(fresh ? headHigh + gap : over), bed = $derived(headHigh + gap + size.line * (high < 560 ? 1.6 : 3));
  let long = $state(0);
  /** (It gives way to a text that has come down to it.) */
  let covered = $state(false);
  $effect(() => { const end = headHigh + gap + long; if (end > bed + 6) covered = true; else if (end <= bed + 6 - size.line) covered = false; });
  const rests = $derived(fresh && !covered && headHigh > 0 && high - foot - bed > 60);

  // Once it is written on, the name goes and the text comes up to the top of its page.
  let stood = 0, first = true;
  $effect.pre(() => { const empties = fresh; if (text) untrack(() => { stood = text.box().top; if (empties && !page.text) clears(); }); });
  /** Another text is begun: the one that stood here goes from where it stood, and then the first page comes. */
  function clears(): void {
    if (first || reducedMotion() || !scroller.querySelector("[data-w], [data-t]")) return;
    const old = scroller.cloneNode(true) as HTMLElement, at = scroller.scrollTop, mask = getComputedStyle(scroller).maskImage;
    for (const field of old.querySelectorAll("textarea")) field.remove();
    for (const name of ["role", "aria-label", "data-ink-clip"]) old.removeAttribute(name);
    old.inert = true;
    old.ariaHidden = "true";
    Object.assign(old.style, { maskImage: mask, webkitMaskImage: mask, pointerEvents: "none" });
    host.append(old);
    old.scrollTop = at;
    void old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, easing: "ease-out", fill: "forwards" }).finished.finally(() => old.remove());
    column.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, delay: 170, easing: "ease-out", fill: "backwards" });
  }
  $effect(() => {
    void fresh;
    if (first) { first = false; return; }
    if (fresh && !untrack(() => page.text)) return;
    const by = stood - text.box().top, el = sheetOf();
    if ( Math.abs(by) > 2 && Math.abs(by) < high) el.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: reducedMotion() ? 1 : 460, easing: "cubic-bezier(.3,0,.1,1)" });
  });

  // ---- following what is written ----------------------------------------------------------------------------------------

  /** Under the last word there is room for what can be done with it all along, so that nothing moves when it ends. */
  const LAST = 78;
  const ends = () => (scroller && text ? text.end().bottom - (host.getBoundingClientRect().bottom - under - LAST) : 0);
  const follow = new Follow(() => scroller, ends, (now) => { away = now; });
  onDestroy(() => follow.stop());
  /** How much of the bottom is covered: by the bar, or on a phone by the sheet over it. */
  const under = $derived(place.narrow && simpleUi.reading ? Math.max(foot, place.h - place.read.top) : foot);
  /** (Room that is made there is made at once, for the page may have to go on into it now, as over a phone's keyboard. It closes slowly.) */
  let grows = $state(false), reached = 0;
  $effect.pre(() => { const now = under; untrack(() => { grows = now > reached; reached = now; }); });
  /** (Another way is written over the room of the one it takes the place of, so the page doesn't jump up.) */
  let kept = $state(0), seen = 0, writing = false;
  const sheetOf = () => column.querySelector<HTMLElement>(".page")!;
  $effect.pre(() => { const now = page.text.length; untrack(() => { if (genStatus.active && now < seen && column) kept = Math.max(kept, sheetOf().offsetHeight); seen = now; }); });
  $effect(() => {
    void genStatus.tokensSoFar; void page.end?.tokens?.length;
    if (genStatus.active && page.fan === null) follow.on();
    else if (writing) { kept = 0; if (page.fan === null) void tick().then(() => follow.on()); }
    writing = genStatus.active;
  });
  // What stands under the end goes along with it, where another way is shorter or longer.
  let row: HTMLElement | undefined = $state(), stands: number | null = null;
  $effect.pre(() => { void spans; const at = untrack(() => row); stands = at?.isConnected ? at.offsetTop : null; });
  $effect(() => {
    void spans;
    const at = untrack(() => row), by = at && stands !== null ? stands - at.offsetTop : 0;
    if (at && Math.abs(by) > 2 && Math.abs(by) < high) at.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: reducedMotion() ? 1 : 320, easing: "cubic-bezier(.3,0,.1,1)" });
  });

  // The ways to choose from come into sight as they are written, and what stands under them.
  const lists = (node: HTMLElement) => {
    const watch = new ResizeObserver(() => { const by = node.getBoundingClientRect().bottom - (host.getBoundingClientRect().bottom - under - 42); if (by > 2 && !away) follow.glide(scroller.scrollTop + by); });
    watch.observe(node);
    return { destroy: () => watch.disconnect() };
  };
  /** They go where they stand, while the text already goes on with the one that was chosen. Where the text had been scrolled away over them, its end is there again at once and comes in through them. */
  let listed = 0;
  $effect.pre(() => { void page.fan; void page.spans; const list = column?.querySelector<HTMLElement>(".listed"); if (list) listed = list.offsetTop; });
  function leaves(node: HTMLElement): ReturnType<typeof fadeOut> {
    Object.assign(node.style, { position: "absolute", inset: `${listed}px 0 auto`, margin: "0", pointerEvents: "none" });
    void tick().then(() => {
      if (!node.isConnected) return;
      follow.stop();
      const was = scroller.scrollTop;
      node.style.display = "none";
      const by = was - scroller.scrollTop;
      node.style.display = "";
      if (by < 2) return;
      node.style.top = `${listed - by}px`;
      text.fades();
    });
    return fadeOut(node, { duration: 160 });
  }

  // A text that is opened is opened at its end, and stays there until somebody does something: its lines may still find their width.
  let opened: string | null = null, still = false, set = false;
  $effect(() => { void long; void under; void high; if (still && !simpleUi.reading && !genStatus.active) untrack(() => { const by = ends(); if (by > 0) scroller.scrollTop += by; }); });
  onMount(() => { const moves = () => { still = false; }; for (const what of ["pointerdown", "wheel", "keydown", "touchstart"]) addEventListener(what, moves, { capture: true, passive: true }); return () => { for (const what of ["pointerdown", "wheel", "keydown", "touchstart"]) removeEventListener(what, moves, { capture: true }); }; });
  $effect(() => {
    const root = loomTree.root_id;
    if (!high || !root || root === opened) return;
    opened = root;
    const { top: far } = lately, again = untrack(() => viewHistory.returning) && lately.root === root;
    still = !again;
    untrack(() => void tick().then(tick).then(() => {
      const { opens } = page;
      set = true;
      page.opens = null;
      if (again && !genStatus.active) { scroller.scrollTop = far; return; }
      if (simpleUi.reading || genStatus.active || !text) return;
      const by = ends();
      if (by > 0) scroller.scrollTop += by;
      // (From the loom it is opened where one was looking.)
      const box = opens === null || by <= 0 ? null : text.letters(Math.max(0, after(page.text, opens) - 1), after(page.text, opens)), low = box ? host.getBoundingClientRect().top + (high - under) * 0.62 - box.bottom : 0;
      if (low > 0) { still = false; scroller.scrollTop -= low; }
    }));
  });

  /** The line the caret is on stays in sight, above the bar and, on a phone, above the keyboard. */
  function sight(): void {
    const at = page.caret;
    if (!at || !text.holds() || genStatus.active) return;
    const line = text.line(at.to), own = host.getBoundingClientRect();
    if (!line) return;
    const low = line.bottom - (own.bottom - under - 38), up = Math.max(own.top, visualViewport?.offsetTop ?? 0) + 34 - line.top;
    if (low > 0) scroller.scrollTop += low; else if (up > 0) scroller.scrollTop -= up;
  }
  $effect(() => { void page.caret; void page.text; void under; void tick().then(sight); });

  // ---- writing ---------------------------------------------------------------------------------------------------------

  let click: ReturnType<typeof setTimeout> | undefined;
  onDestroy(() => clearTimeout(click));
  function read({ turn, token }: Word, twice: boolean): void {
    clearTimeout(click);
    if (twice || page.busy) return;
    const open = simpleUi.reading, act = () => { if (open && open.turnIdx === turn && open.tokenIdx === token) closeWordReading(); else openWordReading(turn, token, { channel: "response" }); };
    // (Where the page moves over for it, a second press might still come, which selects the word.)
    if (beside || touch || place.narrow) act(); else click = setTimeout(() => { if (!text.selects()) act(); }, 200);
  }
  function type(now: string, typed: string): void {
    clearTimeout(click);
    // (While it writes, the first letter stops it.)
    if (page.busy) { if (typed) page.over(typed); return; }
    page.type(now);
    void tick().then(() => { const at = page.caret, line = at && text.letters(Math.max(0, at.to - 1), at.to); if (line) stir(scroller.closest(".simple")?.querySelector<HTMLElement>(".dock form"), line.right, line.bottom, 0.4); });
  }
  function key(event: KeyboardEvent): void {
    const command = event.metaKey || event.ctrlKey;
    if (command && event.key === "Enter") { event.preventDefault(); if (!page.busy) void go(event.shiftKey ? page.here ?? undefined : undefined); }
    else if (command && event.key.toLowerCase() === "z" && !page.typed && page.last === "model") { const act = event.shiftKey ? page.gone : page.wrote; if (act) { event.preventDefault(); void (event.shiftKey ? page.forth() : page.back()); } }
    else if (event.altKey && event.key === "Enter") { const at = text.at(page.caret?.to ?? 0); if (at) { event.preventDefault(); read(at, false); } }
  }
  /** A letter that is typed with nothing else to go to goes into the text. */
  function begun(event: KeyboardEvent): void {
    if (event.key.length !== 1 || event.key === " " || event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented || document.activeElement !== document.body || document.querySelector("dialog[open], [aria-modal='true']")) return;
    text.write();
  }
  function escape(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    if (menu) { event.stopPropagation(); event.preventDefault(); menu = false; column.querySelector<HTMLElement>(".more > button")?.focus({ preventScroll: true }); }
    else if (page.busy) { event.stopPropagation(); event.preventDefault(); page.stop(); }
    else if (page.fan && !simpleUi.reading && !simpleUi.steerOpen) { event.stopPropagation(); event.preventDefault(); void page.leave(); }
  }
  /** Have it go on. (On a phone the keyboard goes down, so that the text has the page.) */
  export async function go(at?: number): Promise<void> {
    if (place.narrow) simpleUi.steerOpen = false;
    closeWordReading();
    if (touch) text.leave();
    follow.away = away = false;
    await page.go(at);
  }
  export function focus(): void { text?.write(); }
  /** (Pressed by a key, a button that goes hands the keys on to the text. There every one of these has a key of its own.) */
  const act = (what: () => Promise<unknown>, event?: MouseEvent) => {
    const keyed = event?.detail === 0;
    menu = false; closeWordReading(); follow.away = away = false;
    void what();
    if (keyed) void tick().then(() => text?.write());
  };
  const turn = async (by: number, event: MouseEvent) => {
    const button = event.currentTarget as HTMLButtonElement, all = page.beside, at = all.findIndex(({ id }) => id === wrote?.nodeId);
    closeWordReading();
    await page.turn(all[at + by]);
    if (event.detail !== 0) return;
    await tick();
    (button.disabled ? button.parentElement!.querySelector<HTMLElement>("button:not(.of, :disabled)") : button)?.focus({ preventScroll: true });
  };
  /** Some ways on, to choose from. (Asked for by a key, the first of them has the keys once they stand there.) */
  export async function ways(event: MouseEvent): Promise<void> {
    if (event.detail === 0) text.write();
    if (!(await page.several(3)) || event.detail !== 0 || !text.holds()) return;
    column.querySelector<HTMLElement>(".way")?.focus({ preventScroll: true });
  }
  async function copy(): Promise<void> {
    menu = false;
    try { await navigator.clipboard.writeText(page.text); copied = true; setTimeout(() => { copied = false; }, 1600); }
    catch { pushToast("The text couldn't be copied.", { kind: "error" }); }
  }
  /** The same without the steering, by the same dice, so that what differs is the steering's doing. */
  let waits: string | null = null;
  async function unsteered(): Promise<void> {
    const node = loomTree.nodes.get(wrote?.nodeId ?? "");
    if (!node?.parent_id) return;
    const plain = page.beside.findLast(({ id, applied_steering, text }) => id !== node.id && !applied_steering?.trim() && text.trim());
    if (plain) { simpleUi.versus = { plain: plain.id, steered: node.id }; await page.turn(plain, true); return; }
    waits = node.id;
    await page.steered("", node);
  }
  $effect(() => {
    const now = wrote;
    if (!waits || !now?.nodeId || now.nodeId === waits || now.appliedSteering?.trim()) return;
    simpleUi.versus = { plain: now.nodeId, steered: waits };
    waits = null;
  });
  const keys = (node: HTMLElement) => inMenu(node, { column, top: place.top, bottom: place.h - foot - 40, under: true, close: () => { menu = false; } });
  onMount(() => { const hides = () => { if (document.hidden) void page.settle(); }; const goes = () => page.hides(); document.addEventListener("visibilitychange", hides); addEventListener("pagehide", goes); return () => { document.removeEventListener("visibilitychange", hides); removeEventListener("pagehide", goes); }; });

  // ---- for what stands beside it -------------------------------------------------------------------------------------------

  type Box = { left: number; top: number; right: number; bottom: number };
  /** (Once the column has come to rest.) */
  const rested = (box: DOMRect | null | undefined): Box | null => { if (!box) return null; const dx = x - column.getBoundingClientRect().left; return { left: box.left + dx, right: box.right + dx, top: box.top, bottom: box.bottom }; };
  export function where(turn: number, _channel: string, token: number): Box | null { return rested(text?.element({ turn, token })?.getClientRects()[0]); }
  /** Where a row of what the model has read before a passage stands: the letters before it are counted from there back. */
  export function whereText(turn: number, context: readonly string[], row: number): Box | null {
    const before = textOf(page.spans.slice(0, page.spans.findIndex((span) => span.turn === turn))).length, piece = context[row] ?? "", from = before - context.slice(row).join("").length + piece.length - piece.trimStart().length;
    return from < 0 || !piece.trim() ? null : rested(text?.letters(from, from + piece.trim().length));
  }
  let glows = $state.raw<Glow[]>([]), glowing = $state(0.5);
  export function glow(list: readonly Glow[] | null, depth = 0.5): void {
    if (!list || !text) { glows = []; return; }
    const own = text.box();
    glowing = depth;
    glows = list.map((box) => ({ ...box, left: box.left - x, right: box.right - x, top: box.top - own.top, bottom: box.bottom - own.top }));
  }
  export function word(turn: number, _channel: string, token: number): HTMLElement | null { return text?.element({ turn, token }) ?? null; }
  /** Look at another word in the place of one; null: as it was. */
  export function swap(turn: number, _channel: string, token: number, other: string | null): void { page.trying = other === null ? null : { turn, token, text: other }; }
  /** Where its words stand, for the way to the loom and back; null, while it isn't opened yet. */
  export function stand(): Stand | null {
    if (!set || !text) return null;
    const box = host.getBoundingClientRect(), bottom = box.bottom - foot, first = fresh && !down;
    return { words: text.placed(), seen: (_, y) => Math.max(0, Math.min(1, first ? 1 : (y - box.top) / 40, (bottom - 12 - y) / 32)) };
  }
  export function latest(): void { follow.away = away = false; follow.on(); }
  export function bring(turn: number, _channel: string, token: number, from: number, to: number, now = false): void {
    const box = text?.element({ turn, token })?.getBoundingClientRect();
    if (!box || (box.top >= from && box.bottom <= to)) return;
    follow.up();
    scroller.scrollBy({ top: box.top - (from + (to - from) * 0.5), behavior: now || reducedMotion() ? "auto" : "smooth" });
  }
</script>

<svelte:window onkeydown={(event) => { begun(event); escape(event); }} onpointerdowncapture={(event) => { by(event); if (menu && !(event.target as Element).closest?.(".more")) menu = false; }} />

<div bind:this={host} bind:clientHeight={high} class="writing" class:fresh class:down in:fadeIn|global={{ delay: unmoved() ? 0 : 90 }} out:fadeOut|global>
  {#if rests}<Rest top={bed} bottom={high - foot} {foot} beside={beside ? Math.max(0, place.w - place.read.left) : 0} />{/if}
  <!-- (A press beside the text or under it writes on at its end. By keys the text itself is where one writes.) -->
  <!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
  <div bind:this={scroller} class="scroller" data-own-place={simpleUi.reading || genStatus.active ? "" : undefined} role="region" aria-label="Text" data-ink-clip="40 {Math.round(foot) + 34}" style:--foot="{foot}px" onscroll={() => { follow.scrolled(); down = scroller.scrollTop > 6; lately = { root: loomTree.root_id ?? "", top: scroller.scrollTop }; }} onwheel={(event) => { if (event.deltaY < 0) { if (genStatus.active) follow.up(); else follow.stop(); } }} ontouchmove={() => { if (!genStatus.active) follow.stop(); else if (ends() > 28) follow.up(); }}
    onclick={(event) => { if ((event.target === scroller || event.target === column) && getSelection()?.isCollapsed) text.write(); }}>
    <div bind:this={column} class="column" class:grows style:width="{place.own}px" style:translate="{x}px" style:padding-top="{top}px" style:padding-bottom="{under + 48}px">
      {#if fresh}<div class="head" bind:clientHeight={headHigh} in:fadeIn={{ delay: 120 }} out:fadeOut={{ duration: 180 }}><Head /></div>{/if}
      <div class="page" style:min-height={kept ? `${kept}px` : undefined} style:--size="{size.font}px" style:--line="{size.line}px" style:--out="{place.narrow ? 0 : 12}px">
        <div bind:clientHeight={long}>
          <Text bind:this={text} {spans} writing={genStatus.active && page.fan === null} {touch} turned={page.last !== "you" && !(fresh && !page.text)} other={page.trying} pressed={simpleUi.reading ? { turn: simpleUi.reading.turnIdx, token: simpleUi.reading.tokenIdx } : null} parts={pair?.parts != null ? { turn: spans.at(-1)?.turn ?? -1, token: pair.parts } : null} {glows} depth={glowing}
            ontype={type} onread={read} onkey={key} oncaret={(at) => { page.caret = at; }} onhold={(typing) => { if (!typing) void page.settle(); }} />
        </div>
        {#if page.fan}
          <div class="under listed" use:lists in:fadeIn out:leaves onintrostart={(event) => event.currentTarget.removeAttribute("style")}><Others list={page.on} onpick={(way, event) => act(() => page.choose(way), event)} onleave={(event) => act(() => page.leave(), event)} /></div>
        {:else if wrote}
          {@const all = page.beside}
          {@const at = all.findIndex(({ id }) => id === wrote.nodeId)}
          {@const few = close && (all.length > 1 || (page.gone !== null && place.own < 372))}
          <div bind:this={row} class="acts under" class:open={menu} in:rise={{ y: 4, delay: 120 }}>
            {#if all.length > 1 && at >= 0}
              <span class="pager">
                <button type="button" aria-label="The way before" disabled={at === 0} onclick={(event) => void turn(-1, event)}><Icon name="left" size={14} /></button>
                <button type="button" class="of" data-tip="See all of them" onclick={(event) => act(() => page.see(), event)}>{at + 1} of {all.length}</button>
                <button type="button" aria-label="The way after" disabled={at === all.length - 1} onclick={(event) => void turn(1, event)}><Icon name="right" size={14} /></button>
              </span>
            {/if}
            {#if !(few && page.gone)}<button type="button" onclick={(event) => act(() => page.another(), event)}>Another way</button>{/if}
            {#if !few}<button type="button" onclick={(event) => act(() => page.back(), event)}>Take back</button>{/if}
            {#if page.gone}<button type="button" in:fadeIn onclick={(event) => act(() => page.forth(), event)}>Bring back</button>{/if}
            {#if !close}<button type="button" onclick={copy}>{copied ? "Copied" : "Copy"}</button>{/if}
            <div class="more">
              <button type="button" aria-haspopup="menu" aria-expanded={menu} onclick={() => { menu = !menu; }}>{close && copied ? "Copied" : "More"}</button>
              {#if menu}
                <div class="menu" data-catch role="menu" aria-label="More for this text" use:keys in:fadeIn out:fadeOut>
                  {#if few}
                    {#if page.gone}<button type="button" role="menuitem" onclick={(event) => act(() => page.another(), event)}>Another way</button>{/if}
                    <button type="button" role="menuitem" onclick={(event) => act(() => page.back(), event)}>Take back</button>
                  {/if}
                  {#if traces && wrote.tokens?.length}<button type="button" role="menuitem" onclick={() => openCircuit(wrote.nodeId ?? null)}>See what led to it</button>{/if}
                  {#if close}<button type="button" role="menuitem" onclick={copy}>Copy the text</button>{/if}
                  <button type="button" role="menuitem" onclick={() => { menu = false; simpleUi.shareTurnIdx = chatLog.turns.lastIndexOf(wrote); }}>Share as a picture</button>
                  {#if wrote.appliedSteering?.trim()}<button type="button" role="menuitem" onclick={(event) => act(unsteered, event)}>Compare without steering</button>{/if}
                </div>
              {/if}
            </div>
            {#if steered && !pair}<button type="button" class="steered" onclick={(event) => act(unsteered, event)}>{steered}</button>{/if}
          </div>
        {:else if page.gone && !page.busy && !page.typed}
          <div class="acts under" in:rise={{ y: 4, delay: 480 }}><button type="button" onclick={(event) => act(() => page.forth(), event)}>Bring back</button></div>
        {/if}
      </div>
    </div>
  </div>
</div>
{#if away && genStatus.active}<button type="button" class="latest" data-catch style:left="{x + place.own / 2}px" style:bottom="{foot + 14}px" in:fadeIn out:fadeOut onclick={() => follow.back()}><Icon name="down" size={15} />Back to what it's writing</button>{/if}

<style>
  .writing { position: absolute; inset: 0; }
  .scroller { position: absolute; inset: 0; overflow: hidden auto; overscroll-behavior: contain; overflow-anchor: none; scrollbar-gutter: stable; scrollbar-width: thin; scrollbar-color: var(--wash2) transparent; -webkit-mask-image: linear-gradient(transparent, #000 40px calc(100% - var(--foot) - 44px), transparent calc(100% - var(--foot) - 12px)); mask-image: linear-gradient(transparent, #000 40px calc(100% - var(--foot) - 44px), transparent calc(100% - var(--foot) - 12px)); cursor: text; }
  /* (Its first page has the model under it, which is pressed where nothing is written.) */
  .fresh .scroller { pointer-events: none; }
  .fresh:not(.down) .scroller { -webkit-mask-image: linear-gradient(#000 calc(100% - var(--foot) - 44px), transparent calc(100% - var(--foot) - 12px)); mask-image: linear-gradient(#000 calc(100% - var(--foot) - 44px), transparent calc(100% - var(--foot) - 12px)); }
  .fresh .head, .fresh .page { pointer-events: auto; }
  .column { position: relative; box-sizing: border-box; min-height: 100%; transition: translate var(--shift) var(--ease), padding-bottom var(--shift) var(--ease); }
  .column.grows { transition: translate var(--shift) var(--ease); }
  :global(.sizing) .column { transition: none; }
  .head { position: absolute; left: 0; top: 0; width: 100%; cursor: auto; }
  .page { position: relative; }
  .under { margin-top: 14px; cursor: auto; }
  .latest { position: absolute; z-index: 8; display: inline-flex; align-items: center; gap: 6px; height: 36px; padding: 0 16px 0 12px; border: 0; border-radius: 18px; background: var(--wash2); color: var(--ink); font: var(--type-control); white-space: nowrap; translate: -50% 0; cursor: pointer; }

  /* (The rows under a reply: panels/simple/SimpleChat.) */
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: 2px; min-height: 32px; margin-left: -10px; color: var(--ink3); font: var(--type-small); font-variant-numeric: tabular-nums; }
  .acts.open { position: relative; z-index: 3; }
  .acts button { height: 32px; padding: 0 10px; border: 0; border-radius: var(--r-pill); background: none; color: var(--ink3); font: inherit; font-weight: 500; white-space: nowrap; cursor: pointer; transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  .acts button:active:not(:disabled) { scale: 0.96; }
  .acts button:disabled { color: var(--ink-off); cursor: default; }
  .pager { display: inline-flex; align-items: center; margin-left: 2px; }
  .pager button { display: grid; place-items: center; width: 28px; padding: 0; }
  .acts .pager .of { width: auto; padding: 0 4px; }
  .acts .steered { max-width: 100%; height: auto; min-height: 32px; margin-left: 6px; padding: 5px 12px; white-space: normal; overflow-wrap: anywhere; text-align: start; line-height: 20px; background: color-mix(in oklab, var(--tint) 12%, transparent); color: var(--ink2); }
  .more { position: relative; }
  .menu { position: absolute; z-index: 6; left: 0; bottom: calc(100% + 6px); display: grid; min-width: 232px; padding: 6px; border-radius: 20px; background: var(--menu); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); }
  .acts .menu button { height: 40px; padding: 0 12px; border-radius: 12px; color: var(--ink); font: var(--type-control); text-align: left; }
  @media (hover: hover) { .acts button:hover:not(:disabled) { background: color-mix(in oklab, var(--tint) 10%, transparent); color: var(--ink); } }
  @media (max-width: 859px) { .acts button { padding: 0 9px; } }
  /* (A finger needs more to press than a pointer.) */
  @media (hover: none) { .acts { min-height: 44px; } .acts.under { margin-top: 8px; } .acts button { height: 44px; padding: 0 9px; } .acts .menu button { height: 44px; } .pager button { width: 38px; padding: 0; } }
</style>
