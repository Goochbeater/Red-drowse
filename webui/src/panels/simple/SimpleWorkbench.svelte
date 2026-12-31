<script lang="ts">
  // The Simple view: one conversation and one field. Pressing a word opens its reading beside the chat; the loom is the
  // same conversation seen whole. Where everything stands is worked out in one place (`place`).
  import { onMount, tick, untrack, type Snippet } from "svelte";
  import { expand, fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
  import { handover } from "../../lib/handover.svelte";
  import { chatLog, effectiveRawMode, genStatus, setGenUiMode } from "../../lib/stores/chat.svelte";
  import { loomNavigate, loomTree } from "../../lib/stores/loom.svelte";
  import { held } from "../../lib/loom/ways.svelte";
  import { sendFork, sendGenerate, sendStop, sendSubmit, sendTextFork } from "../../lib/stores/ws.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { refreshManifoldList, steerRack } from "../../lib/stores/steering.svelte";
  import { closeWordReading, setSimpleSurface, simpleUi, viewMode } from "../../lib/stores/mode.svelte";
  import { replayIndex } from "../../lib/tokenRows";
  import { onerow, place as placed, stripped } from "../../lib/simple/place";
  import { modelShape } from "../../lib/simple/modelName";
  import type { Look, Option } from "../../lib/simple/word";
  import { viewHistory } from "../../lib/stores/viewHistory.svelte";
  import { pictures } from "../../lib/river/stage.svelte";
  import WordReading from "../reading/WordReading.svelte";
  import Loom from "../loom/Loom.svelte";
  import Ways from "../loom/Ways.svelte";
  import Home from "./Home.svelte";
  import Circuits from "./Circuits.svelte";
  import Explorer from "./Explorer.svelte";
  import SimpleChat from "./SimpleChat.svelte";
  import SimpleComposer from "./SimpleComposer.svelte";
  import Page from "../writing/Page.svelte";
  import Tools from "../writing/Tools.svelte";
  import { after, crossing } from "../../lib/writing/crossing";
  import { page } from "../../lib/writing/page.svelte";
  import { keyboard } from "../../lib/writing/keyboard.svelte";
  import { unlit } from "../../lib/river/panes";
  import { pageIn, pageOut } from "../../lib/simple/pages";
  import Waits from "../../lib/ui/Waits.svelte";
  import Steer from "./Steer.svelte";
  import Share from "./Share.svelte";
  import Chats from "./Chats.svelte";
  import Closed from "./Closed.svelte";
  import { runsOnPhone } from "../../lib/phoneModel";

  let { onhome, onmodels, top = 68 }: { onhome?: () => Promise<void>; onmodels?: () => Promise<void>; /** The header's height. */ top?: number } = $props();

  let host: HTMLElement, probe: HTMLElement;
  let conversation: SimpleChat | null = $state(null);
  let paper: Page | null = $state(null);
  const chat = $derived<SimpleChat | Page | null>(conversation ?? paper);
  /** A model that goes on with a text has a page to write on, and no conversation. */
  const writes = $derived(effectiveRawMode());
  let loom: Loom | null = $state(null);
  let composer: SimpleComposer | null = $state(null);
  let draft = $state("");
  let w = $state(globalThis.innerWidth ?? 1280), h = $state(globalThis.innerHeight ?? 800), shore = $state(0), foot = $state(120), dock: HTMLElement | null = $state(null), slot = $state<number | null>(null);
  /** How high the dock will stand once the Loom's strip has unfolded in it. */
  let strip: HTMLElement | null = $state(null);
  const unfolded = $derived.by(() => { const now = foot; return dock && strip ? dock.clientHeight + Math.max(0, strip.scrollHeight - strip.clientHeight) : now; });

  // What was being written when the app opened, or in Technical, is gone on with here.
  $effect(() => { if (!handover.given) return; const { text, typing } = handover.take(); untrack(() => { if (writes) { if (text) page.type(text); } else draft ||= text; if (typing) void tick().then(() => (writes ? paper : composer)?.focus()); }); });
  // (What is typed on the page is put into the loom, and is there in every view.)
  onMount(() => handover.writes(() => (writes ? (void page.settle(), "") : draft)));

  /** A chat model that went on with a text is talked to again. */
  async function chatAgain(): Promise<void> { await page.settle(); setGenUiMode("chat"); await tick(); composer?.focus(); }

  const place = $derived(placed(w, h, top, shore));
  onMount(() => keyboard.watch());
  /** On a page that is written on, the bar stands on top of a phone's keyboard. */
  const lift = $derived(writes && viewMode.surface === "chat" ? keyboard.covers : 0);
  const empty = $derived(chatLog.turns.length === 0 && !genStatus.active);
  const readTurn = $derived(simpleUi.reading ? chatLog.turns[simpleUi.reading.turnIdx] ?? null : null);
  /** The loom, as a map or round. */
  const loomed = $derived(viewMode.surface === "loom" || viewMode.surface === "immersive");
  const reading = $derived((viewMode.surface === "chat" || loomed) && simpleUi.reading !== null && readTurn !== null);
  /** Something stands beside the chat, or over it as a sheet. */
  const beside = $derived(reading || simpleUi.steerOpen);
  const x = $derived(beside && !place.narrow ? place.beside : place.alone);
  const away = $derived(simpleUi.chatsOpen || simpleUi.shareTurnIdx !== null), covered = $derived(away || (beside && place.narrow));
  const shared = $derived(simpleUi.shareTurnIdx !== null ? chatLog.turns[simpleUi.shareTurnIdx] ?? null : null);

  /** The window is changing its size. What stands where it does because of that is there at once: only what someone does glides. */
  let sizing = $state(false);
  onMount(() => {
    let over: ReturnType<typeof setTimeout> | undefined;
    const sized = () => {
      // (Its own width, not the window's: on a phone that is as wide as whatever sticks out of the page, and it would never become narrow again.)
      const wide = host.clientWidth, high = host.getBoundingClientRect().bottom;
      if (settled && (wide !== w || high !== h)) { sizing = true; clearTimeout(over); over = setTimeout(() => { sizing = false; }, 200); }
      w = wide; h = high; shore = probe.offsetWidth;
    };
    const watch = new ResizeObserver(sized);
    watch.observe(host);
    addEventListener("resize", sized);
    sized();
    if (!steerRack.catalog.length && !steerRack.loading) void refreshManifoldList();
    return () => { watch.disconnect(); removeEventListener("resize", sized); clearTimeout(over); };
  });

  // The lights are the model's own neurons (until it is known which model it is they stay as they are).
  $effect(() => { if (!sessionState.info) return; const { layers, units } = modelShape(sessionState.info.architecture); pictures.take({ layers, units }); });
  // Once something new is written, the circuits are of that again, not of the word that was open in what came before.
  $effect(() => { if (genStatus.active) simpleUi.circuit = { node: null, thinking: false, at: null, pressed: null }; });
  // One of them at a time: whichever was asked for last.
  $effect(() => { if (simpleUi.steerOpen) untrack(closeWordReading); });
  $effect(() => { if (reading) untrack(() => { simpleUi.steerOpen = false; }); });

  /** What the reading beside it is of. (While it goes, it still asks for what it showed.) */
  let had: { spot: NonNullable<typeof simpleUi.reading>; turn: NonNullable<typeof readTurn> } | null = null;
  const read = $derived(simpleUi.reading && readTurn ? (had = { spot: simpleUi.reading, turn: readTurn }) : had);

  // ---- a word taken for another ----------------------------------------------------------------------

  /** Another word is being looked at: the chat shows it in its place, with what would be written anew after it held back. */
  function over(option: Option | null): void {
    const text = option && !option.chosen ? option.text : null, spot = simpleUi.reading;
    // (It is taken back where it was put, also when nothing is read any more or a word of another answer is.)
    if (tried && (text === null || !spot || spot.turnIdx !== tried.turnIdx || spot.channel !== tried.channel)) { chat?.swap(tried.turnIdx, tried.channel, tried.tokenIdx, null); tried = null; }
    if (text === null || !spot || place.narrow || genStatus.active) return;
    tried = spot;
    chat?.swap(spot.turnIdx, spot.channel, spot.tokenIdx, text);
  }
  let tried: NonNullable<typeof simpleUi.reading> | null = null;
  async function fork(act: (node: string, raw: number) => Promise<void>, text: string): Promise<void> {
    const spot = simpleUi.reading, turn = readTurn, token = spot && turn ? (spot.channel === "thinking" ? turn.thinkingTokens : turn.tokens)?.[spot.tokenIdx] : null, raw = token ? replayIndex(token) : null;
    if (!spot || !turn?.nodeId || raw === null) return;
    if (genStatus.active) sendStop();
    tried = null;
    chat?.swap(spot.turnIdx, spot.channel, spot.tokenIdx, text, true);
    simpleUi.versus = null;
    // Beside the chat the reading stays, to try another; a sheet goes, to show what is being written.
    if (place.narrow) closeWordReading();
    await act(turn.nodeId, raw);
  }
  /** On the page: the text up to there with the other word in it, and on from that. */
  async function instead(option: Pick<Option, "id" | "text">): Promise<void> {
    const spot = simpleUi.reading;
    if (!spot) return;
    tried = null;
    if (place.narrow) closeWordReading();
    paper?.latest();
    await page.instead(spot.turnIdx, spot.tokenIdx, option);
  }
  const pick = (option: Option) => writes ? instead(option) : fork((node, raw) => (option.id !== null ? sendFork(node, raw, option.id) : sendTextFork(node, raw, option.text)), option.text);
  function write(text: string): void {
    const spot = simpleUi.reading, old = spot ? readTurn?.tokens?.[spot.tokenIdx]?.text ?? "" : "";
    // (A word put in the place of one that had a space before it wants one too.)
    const word = old.startsWith(" ") && !/^[\s.,!?;:)'"\]]/.test(text) ? ` ${text}` : text;
    if (writes) void instead({ id: null, text: word });
    else void fork((node, raw) => sendTextFork(node, raw, word), word);
  }

  // From the page to the loom and back the words of the text go from their place in the one to their place in the other.
  let surface = untrack(() => viewMode.surface);
  $effect.pre(() => {
    const now = viewMode.surface;
    untrack(() => {
      const was = surface;
      surface = now;
      if (was === now) return;
      if (!writes || !(was === "chat" && now === "loom" || was === "loom" && now === "chat")) { crossing.end(); return; }
      if (now === "loom") { crossing.go(host, "loom", paper?.stand() ?? null, (late) => (page.typed && !late ? null : loom?.stand() ?? null)); return; }
      const from = loom?.stand() ?? null;
      page.opens = loom?.left() ?? null;
      crossing.go(host, "page", from, () => paper?.stand() ?? null);
    });
  });
  onMount(() => () => crossing.end());

  /** From the loom to the page, with the text up to the passage in hand on it, or up to the word that was pressed. */
  async function writeHere(): Promise<void> {
    const at = simpleUi.loomFocusNodeId;
    if (at && at !== loomTree.active_node_id) await loomNavigate(at);
    await tick();
    const word = loom?.left(true) ?? null;
    if (word !== null) { await page.cut(after(page.text, word)); await tick(); }
    simpleUi.loomFocusNodeId = null;
    setSimpleSurface("chat");
    await tick();
    if (matchMedia("(pointer: fine)").matches) paper?.focus();
  }

  /** Where a row of the model's context stands: in this reply by its token, in what came before by finding the text. */
  function whereRow(turnIdx: number, row: number, context: readonly string[], before: number): { left: number; top: number; right: number; bottom: number } | null {
    if (!chat) return null;
    if (row >= before) { const at = (chatLog.turns[turnIdx]?.tokens ?? []).findIndex((token) => replayIndex(token) === row - before); return at < 0 ? null : chat.where(turnIdx, "response", at); }
    return chat.whereText(turnIdx, context.slice(0, before), row);
  }

  /** Light the words of the chat that are being looked at. */
  function look(looks: { list: readonly Look[]; depth: number; context: readonly string[]; before: number } | null): void {
    const spot = simpleUi.reading;
    if (!looks || !spot) { chat?.glow(null); return; }
    chat?.glow(looks.list.flatMap(({ row, weight, gold }) => { const box = whereRow(spot.turnIdx, row, looks.context, looks.before); return box ? [{ ...box, weight, gold }] : []; }), looks.depth);
  }

  // ---- asking, and trying what steering does ------------------------------------------------------------

  async function ask(text: string): Promise<void> {
    trying = null;
    closeWordReading();
    if (place.narrow) simpleUi.steerOpen = false;
    simpleUi.versus = null;
    if (loomed) {
      const parent = simpleUi.loomFocusNodeId ?? loomTree.active_node_id ?? undefined;
      held.follow?.();
      await sendSubmit(text, "user", "assistant", { parent_node_id: parent });
      return;
    }
    const asked = sendSubmit(text, "user", "assistant");
    await tick();
    chat?.latest();
    await asked;
  }

  /** The reply that is being asked again under steering, until its other answer has been written. */
  let trying: { before: string; began: boolean } | null = $state(null);
  async function tryIt(): Promise<void> {
    if (genStatus.active) return;
    // (Beside the chat the dials stay at hand, to turn a little further and try again.)
    if (place.narrow) simpleUi.steerOpen = false;
    if (viewMode.surface !== "chat") setSimpleSurface("chat");
    const at = loomTree.nodes.get(chatLog.turns.findLast(({ role, nodeId }) => role === "assistant" && nodeId)?.nodeId ?? "");
    if (!at?.parent_id) { await tick(); (writes ? paper : composer)?.focus(); return; }
    // It is held against the answer as it was without any steering, where there is one, and written with the same dice.
    const all = (loomTree.children_of.get(at.parent_id) ?? []).flatMap((id) => loomTree.nodes.get(id) ?? []), plain = at.applied_steering?.trim() ? all.findLast(({ applied_steering, text }) => !applied_steering?.trim() && text.trim()) ?? at : at;
    closeWordReading();
    simpleUi.versus = null;
    trying = { before: plain.id, began: false };
    if (writes) { await page.settle(); await page.steered(null, plain); return; }
    await sendGenerate({ parent_node_id: at.parent_id, append_same_role: false, generate_seat: "assistant", seed: plain.recipe?.seed ?? plain.recipe?.sampling?.seed ?? undefined, label: "the steered answer" });
  }
  $effect(() => {
    if (!trying) return;
    if (genStatus.active) { trying.began = true; return; }
    const turn = chatLog.turns.findLast(({ role, nodeId }) => role === "assistant" && nodeId);
    if (!trying.began || !turn?.nodeId || turn.nodeId === trying.before || !turn.text.trim()) return;
    simpleUi.versus = { plain: trying.before, steered: turn.nodeId };
    trying = null;
  });

  // On an empty page the field stands under the model's name. With the first question it goes down to its place at the foot.
  const middle = $derived(empty && !writes && viewMode.surface === "chat" ? slot : null);
  /** Alone on that page it is as wide as on the page that let someone in; in a chat, as the chat's column. */
  const alone = $derived(middle !== null && !beside && !place.narrow), wide = $derived(alone ? Math.min(672, w - 2 * Math.max(32, shore)) : place.own), stands = $derived(alone ? Math.round((w - wide) / 2) : x);
  let stood = 0;
  $effect.pre(() => { void middle; if (dock) stood = dock.getBoundingClientRect().top; });
  let was: number | null = null;
  $effect(() => {
    if (!dock) { was = middle; return; }
    const by = stood - dock.getBoundingClientRect().top;
    if ((was === null) !== (middle === null) && Math.abs(by) > 2 && settled && !untrack(() => sizing)) dock.animate([{ transform: `translateY(${by}px)` }, { transform: "none" }], { duration: reducedMotion() ? 1 : 460, easing: "cubic-bezier(.3,0,.1,1)" });
    was = middle;
  });
  let settled = $state(false);
  onMount(() => { const soon = setTimeout(() => { settled = true; }, 400); return () => clearTimeout(soon); });

  /** What stands over the field. (It goes with the field to a page that has none, and isn't folded away first.) */
  let stoodOver: Snippet | undefined;
  const overField = $derived(viewMode.surface === "neurons" || viewMode.surface === "circuits" || viewMode.surface === "red" ? stoodOver : (stoodOver = loomed && !empty ? ways : undefined));

  /** The red-team view is fetched when it is first gone to: most visits never need it. */
  let red = $state.raw<typeof import("../red/RedView.svelte") | null>(null), redMissing = $state(false);
  $effect(() => { if (viewMode.surface === "red" && !red) void import("../red/RedView.svelte").then((found) => { red = found; redMissing = false; }, () => { redMissing = true; }); });

  /** In the loom: what the next message would go on from, said where that isn't the end of the way that is being read. */
  const goesOn = $derived.by(() => {
    const id = simpleUi.loomFocusNodeId;
    if (!loomed || !id || id === loomTree.active_node_id) return null;
    const node = loomTree.nodes.get(id);
    if (!node || node.parent_id === null) return null;
    const text = node.text.replace(/[*_`#]+/g, "").replace(/\s+/g, " ").trim();
    return text.length > 56 ? `…${text.slice(-54)}` : text;
  });
  // (Not while the end is on its way: for a moment what has just been asked is not the end yet.)
  let from: string | null = $state(null);
  $effect(() => { const next = genStatus.active ? null : goesOn; if (next === null) { from = null; return; } const soon = setTimeout(() => { from = next; }, 180); return () => clearTimeout(soon); });

  // A word pressed on a phone is brought above the sheet that comes up. And where the window gets another size, or somebody goes back to it, it stays in sight.
  $effect(() => {
    const spot = simpleUi.reading, now = sizing || viewHistory.returning;
    if (!spot || !reading || !(place.narrow || now)) return;
    const from = top + 30, to = place.narrow ? place.read.top - 26 : h - foot - 44;
    void tick().then(() => chat?.bring(spot.turnIdx, spot.channel, spot.tokenIdx, from, to, now));
  });
</script>

{#snippet ways()}<div bind:this={strip} transition:expand={{ duration: 220 }}><Ways narrow={stripped(place)} tight={onerow(place)} round={viewMode.surface === "immersive"} onall={() => loom?.all()} onfind={() => loom?.find()} onround={() => setSimpleSurface(viewMode.surface === "immersive" ? "loom" : "immersive")} /></div>{/snippet}

<div bind:this={host} class="simple" class:sizing>
  <i bind:this={probe} class="shore" aria-hidden="true"></i>
  {#if viewMode.surface === "chat"}
    {#if writes}
      <div class="layer" inert={away}><Page bind:this={paper} {place} {x} foot={foot + lift} beside={beside && !place.narrow} /></div>
    {:else if empty}<Home {place} {x} beside={beside && !place.narrow} {foot} bind:slot />{:else}
      <!-- (Under a word's sheet the chat still answers, to press another.) -->
      <div class="layer" inert={away} in:fadeIn|global={{ delay: 90 }} out:fadeOut|global>
        <SimpleChat bind:this={conversation} {place} {x} {foot} />
      </div>
    {/if}
  {:else if loomed}
    <div class="layer" data-shines inert={covered} onoutrostart={unlit} in:pageIn out:pageOut><Loom bind:this={loom} {place} foot={unfolded} round={viewMode.surface === "immersive"} beside={reading || simpleUi.steerOpen} /></div>
  {:else if (viewMode.surface === "circuits" || viewMode.surface === "neurons") && runsOnPhone(sessionState.info?.device)}
    <div class="layer" inert={covered} in:fadeIn={{ delay: 90 }} out:fadeOut><Closed {place} what={viewMode.surface} {onmodels} /></div>
  {:else if viewMode.surface === "circuits"}
    <div class="layer" data-shines inert={covered} onoutrostart={unlit} in:pageIn out:pageOut><Circuits {place} ontry={() => void tryIt()} /></div>
  {:else if viewMode.surface === "neurons"}
    <div class="layer" inert={covered} in:fadeIn={{ delay: 90 }} out:fadeOut><Explorer {place} ontry={() => void tryIt()} /></div>
  {:else if viewMode.surface === "red"}
    <div class="layer" inert={covered} in:fadeIn={{ delay: 90 }} out:fadeOut>
      {#if red}<red.default {place} />{:else}<Waits what={redMissing ? "This view could not be fetched. Reload the page." : "Opening"} />{/if}
    </div>
  {/if}

  {#if reading && simpleUi.reading && readTurn && read && (chat || loom)}
    <WordReading turn={read.turn} turnIdx={read.spot.turnIdx} tokenIdx={read.spot.tokenIdx} channel={read.spot.channel} {place} stands={(turnIdx, channel, token) => (chat ? chat.word(turnIdx, channel, token) != null : loom?.where(turnIdx, channel, token) != null)} onpick={pick} onwrite={write} onover={over} onlook={look} ontry={() => void tryIt()} />
  {/if}

  {#if simpleUi.steerOpen}<Steer {place} replies={!empty} ontry={() => void tryIt()} />{/if}

  {#if viewMode.surface === "chat" || loomed}
    <div bind:this={dock} class="dock" class:settled={settled && !sizing} in:fadeIn={{ delay: 90 }} out:fadeOut inert={covered} bind:clientHeight={foot} style:top={middle === null ? undefined : `${middle}px`} style:bottom={middle === null ? undefined : "auto"} style:width="{wide + (place.narrow ? 0 : 24)}px" style:translate="{stands - (place.narrow ? 0 : 12)}px {-lift}px" class:lifted={lift > 0}>
      {#if writes}<Tools narrow={wide < 560} tight={wide < 330} over={overField} onwrite={loomed ? () => void writeHere() : undefined} ongo={(at) => void paper?.go(at)} onways={(event) => void paper?.ways(event)} onstop={() => page.stop()} onchat={() => void chatAgain()} />
      {:else}<SimpleComposer bind:this={composer} bind:value={draft} over={overField} ask={loomed && !empty ? "Ask from here" : null} {from} onfrom={simpleUi.loomFocusNodeId ? () => { simpleUi.loomFocusNodeId = null; } : undefined} onsend={(text) => void ask(text)} onstop={sendStop} oneditlast={() => conversation?.editLast()} />{/if}
    </div>
  {/if}

  {#if shared}
    <Share spans={writes ? page.spans : null} question={writes ? "" : chatLog.turns.slice(0, simpleUi.shareTurnIdx ?? 0).findLast(({ role }) => role === "user")?.text ?? ""} turn={shared} onclose={() => { simpleUi.shareTurnIdx = null; }} />
  {/if}
  {#if simpleUi.chatsOpen}<Chats {place} {onhome} {onmodels} onclose={() => { simpleUi.chatsOpen = false; }} />{/if}
</div>

<style>
  .simple { position: relative; height: calc(100dvh - var(--top-h, 64px)); min-height: 180px; }
  .layer { position: absolute; inset: 0; }
  .shore { position: absolute; visibility: hidden; width: var(--shore); }
  .dock { position: absolute; left: 0; bottom: 0; z-index: 24; display: grid; gap: 8px; padding-bottom: max(18px, env(safe-area-inset-bottom)); }
  .settled { transition: translate var(--shift) var(--ease), width var(--shift) var(--ease); }
  @media (max-width: 859px) { .dock { padding-bottom: max(16px, env(safe-area-inset-bottom)); } }
  .dock.lifted { padding-bottom: 8px; }
  /* (On their way between the page and the loom: lib/writing/crossing.) */
  .simple :global(> .crossing) { position: absolute; inset: 0; z-index: 2; pointer-events: none; }
  .simple :global(> .crossing > span) { position: absolute; left: 0; top: 0; transform-origin: 0 0; white-space: pre; }
  :global([data-crossing="loom"] .writing .words), :global([data-crossing="page"] .writing .words), :global([data-crossing="loom"] .loom .passage.on .lines), :global([data-crossing="page"] .loom .passage.on .lines) { visibility: hidden; }
  /* (What isn't on the page waits until the words are there.) */
  :global([data-crossing="loom"] .loom .passage:not(.on)), :global([data-crossing="loom"] .loom .passage.on .head), :global([data-crossing="loom"] .loom .byway), :global([data-crossing="loom"] .loom .held .in::before) { opacity: 0 !important; }
  :global([data-crossing="landed"] .loom .passage:not(.on)), :global([data-crossing="landed"] .loom .passage.on .head), :global([data-crossing="landed"] .loom .byway), :global([data-crossing="landed"] .loom .held .in::before) { animation: later 220ms ease-out backwards; }
  :global([data-crossing="page"] .writing .under), :global([data-crossing="loom"] .loom .lines > i) { opacity: 0 !important; }
  :global(.writing .under), :global(.loom .lines > i:not(.caret)) { transition: opacity 220ms ease-out; }
  @keyframes -global-later { from { opacity: 0; } }
</style>
