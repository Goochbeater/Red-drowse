// The browser's Back and Forward inside the app: each step (lib/viewSteps) remembers what was on screen, and going to it puts
// that there again. The address stays as it is; the Technical view's rooms have addresses of their own (`goto` in rooms).
import { tick, untrack } from "svelte";
import { brought } from "../river/moves";
import { alike, stepFor, stepOf, steps, withStep, type Stand } from "../viewSteps";
import { runtimeClient } from "../runtime/client";
import { replayCapabilities, unitReadsAvailable } from "../runtime/contracts";
import { chatLog } from "./chat.svelte";
import { closeDrawer, drawerState } from "./drawers.svelte";
import { loomTree } from "./loom.svelte";
import { closeWordReading, openWordReading, setAppMode, setSimpleSurface, simpleUi, viewMode } from "./mode.svelte";
import { closePalette, paletteState } from "./palette.svelte";
import { route } from "./rooms.svelte";

/** Somebody has just gone back or forward: what is put up now stands where it stood, and doesn't glide there. */
export const viewHistory: { returning: boolean } = $state({ returning: false });

function stand(): Stand {
  const { mode, surface } = viewMode, { reading, shareTurnIdx } = simpleUi;
  return $state.snapshot({
    mode, surface, room: `${route.room}/${route.section ?? ""}`, dialog: drawerState.open !== null || paletteState.open,
    over: shareTurnIdx !== null ? "share" : simpleUi.chatsOpen ? "chats" : simpleUi.steerOpen ? "steer" : reading ? "word" : null,
    word: reading ? { node: chatLog.turns[reading.turnIdx]?.nodeId ?? null, turn: reading.turnIdx, token: reading.tokenIdx, channel: reading.channel, tab: simpleUi.readingTab } : null,
    share: shareTurnIdx !== null ? chatLog.turns[shareTurnIdx]?.nodeId ?? null : null,
    focus: simpleUi.loomFocusNodeId, field: simpleUi.field, unit: simpleUi.unit, circuit: simpleUi.circuit,
  }) as Stand;
}

const turnOf = (node: string | null): number => (node === null ? -1 : chatLog.turns.findIndex(({ nodeId }) => nodeId === node));

/** Put up what a step remembers, as far as it is still there: the conversation may have gone another way since. */
function show(to: Stand): void {
  if (drawerState.open !== null) closeDrawer();
  if (paletteState.open) closePalette();
  if (to.mode !== viewMode.mode) setAppMode(to.mode);
  if (to.mode === "technical") return;
  const there = to.surface === "circuits" ? replayCapabilities(runtimeClient.instruments).circuit : to.surface === "neurons" ? unitReadsAvailable(runtimeClient) : true;
  const surface = there ? to.surface : "chat";
  simpleUi.unit = to.unit;
  simpleUi.field = to.field;
  simpleUi.circuit = to.circuit.node === null || turnOf(to.circuit.node) >= 0 ? to.circuit : { node: null, thinking: false, at: null, pressed: null };
  simpleUi.loomFocusNodeId = to.focus !== null && loomTree.nodes.has(to.focus) ? to.focus : null;
  if (surface !== viewMode.surface) setSimpleSurface(surface);
  const word = to.over === "word" && surface === to.surface ? to.word : null, turn = word ? turnOf(word.node) : -1;
  const tokens = word && turn >= 0 ? (word.channel === "thinking" ? chatLog.turns[turn].thinkingTokens : chatLog.turns[turn].tokens) : null;
  simpleUi.chatsOpen = to.over === "chats";
  simpleUi.steerOpen = to.over === "steer";
  const shared = to.over === "share" ? turnOf(to.share) : -1;
  simpleUi.shareTurnIdx = shared >= 0 ? shared : null;
  if (word && tokens && word.token < tokens.length) openWordReading(turn, word.token, { channel: word.channel, tab: word.tab });
  else if (simpleUi.reading) closeWordReading();
}

/** What begins to come in or go out in these next pictures of the page has done so. */
async function there(more = 8): Promise<void> {
  if (more) requestAnimationFrame(() => void there(more - 1));
  // (One of Svelte's transitions is two animations, one after the other, and what it lets in may bring another.)
  for (let i = 0; i < 5; i += 1) {
    await tick();
    for (const one of document.getAnimations()) {
      if (one.effect?.getComputedTiming().endTime === Infinity) continue;
      const { onfinish } = one;
      one.onfinish = null;
      one.finish();
      onfinish?.call(one, new AnimationPlaybackEvent("finish"));
    }
  }
}

/** Keep the browser's history in step with the app's views, from inside an effect. */
export function followViews(): () => void {
  /** The steps as this page knows them. After a reload only the one it is on. */
  const known: Stand[] = [], base = location.pathname + location.search;
  let shown = untrack(stand), href = location.href, turn = 0, busy = 0;
  let late: ReturnType<typeof setTimeout> | undefined, rested: ReturnType<typeof setTimeout> | undefined;

  const here = (): boolean => !steps.leaving && location.pathname + location.search === base;
  /** The step that somebody is on, written down for when the page is loaded again. */
  function write(): void {
    clearTimeout(late);
    late = undefined;
    if (here()) history.replaceState(withStep(history.state, { i: steps.at, stand: shown }), "");
    href = location.href;
  }
  function keep(how: "push" | "replace", now: Stand, soon = false): void {
    if (how === "push") {
      if (late) write();
      steps.at += 1;
      known.length = steps.at;
      history.pushState(withStep(null, { i: steps.at, stand: now }), "");
      href = location.href;
    }
    shown = known[steps.at] = now;
    // (Safari refuses a page that writes too often, as when somebody holds a key down to go through the words.)
    if (how === "replace" && !soon) write(); else if (how === "replace") { clearTimeout(late); late = setTimeout(write, 300); }
  }
  function settle(): void {
    // (Somebody is going back or forward, and the rooms have heard of it before this has: nothing new has been opened.)
    if (busy || !here() || (stepOf(history.state)?.i ?? steps.at) !== steps.at) return;
    const now = untrack(stand);
    // (A room has gone to its address by itself: that is the step.)
    if (location.href !== href) { steps.at += 1; known.length = steps.at; keep("replace", now); return; }
    if (JSON.stringify(now) !== JSON.stringify(shown)) keep(stepFor(shown, now, known[steps.at - 1] ?? null), now, true);
  }

  steps.at = stepOf(history.state)?.i ?? steps.at + 1;
  steps.first = steps.at;
  steps.open = true;
  steps.leaving = false;
  keep("replace", shown);

  // (One press may change several things, one right after the other: they are one step. It is there before the page is drawn
  // with them, however long that takes.)
  $effect(() => { stand(); const mine = (turn += 1); void tick().then(tick).then(tick).then(() => { if (mine === turn) settle(); }); });

  async function gone(event: PopStateEvent): Promise<void> {
    clearTimeout(late);
    late = undefined;
    if (!here()) return;
    turn += 1;
    href = location.href;
    const to = stepOf(history.state);
    // An address that was typed in, or a link to a room.
    if (!to) { steps.at += 1; known.length = steps.at; keep("replace", untrack(stand)); return; }
    const mine = (busy += 1);
    const back = to.i < steps.at, wanted = known[to.i] ??= to.stand;
    steps.at = to.i;
    // (From the first of them the next is out of the app, and the model with it: that takes a press of its own.)
    const was = shown, over = back && to.i !== 0 && to.i !== steps.first;
    if (over && (wanted.dialog || alike(wanted, was))) { busy = 0; history.back(); return; }
    viewHistory.returning = true;
    clearTimeout(rested);
    // (Safari has slid the page of before over this one by now: it is there at once, and doesn't come in once more.)
    const swiped = event.hasUAVisualTransition === true;
    if (swiped) brought();
    show(wanted);
    await tick();
    if (swiped) void there();
    if (mine !== busy) return;
    busy = 0;
    const now = untrack(stand);
    // (What it showed is gone, as after another chat was opened.)
    if (over && alike(now, was)) { viewHistory.returning = false; history.back(); return; }
    keep("replace", now);
    rested = setTimeout(() => { viewHistory.returning = false; }, 400);
  }
  addEventListener("popstate", gone);
  return () => { turn += 1; clearTimeout(late); clearTimeout(rested); viewHistory.returning = false; steps.open = false; removeEventListener("popstate", gone); };
}
