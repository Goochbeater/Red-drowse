<script lang="ts">
  // The circuits of an answer. Its words stand side by side, and each is a stream that rises through the model's layers
  // from the word that was read to the one that was written. Beside it stand the neurons that pushed for it, each where its
  // layer is: what one gave runs along with the stream from there on, as wide as its share, and what attention brought
  // comes along a thread from the word it was read at. Press a word, or what the lens read of it on its way up, and all
  // that led to it is followed back through the words before.
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { IconButton, Segmented, expand, fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
  import type { CircuitNode } from "../../lib/circuit";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { cellOf } from "../../lib/lensGrid";
  import { Camera } from "../../lib/loom/camera";
  import { look as looks } from "../../lib/look.svelte";
  import { wasBrought } from "../../lib/river/moves";
  import { along, clamp, longOf, smooth } from "../../lib/river/courses";
  import { threads, type Course, type Scene, type Spot as Mark } from "../../lib/river/stage.svelte";
  import River from "../../lib/river/River.svelte";
  import { FOOT, HEAD, TOLD, layMap, looksOf, mains, turns, wholeOf, type Asked, type Bead, type Box, type Column, type Laid, type Open, type Stand, type Thread } from "../../lib/simple/circuitMap";
  import { circuits, spotKey, type Spot } from "../../lib/simple/circuits.svelte";
  import { MARK } from "../../lib/simple/explore";
  import { factWords, spoken } from "../../lib/simple/looks";
  import { arrive, going, step as onward, type Going } from "../../lib/simple/moving";
  import { Named } from "../../lib/simple/named.svelte";
  import type { Place } from "../../lib/simple/place";
  import { percent } from "../../lib/simple/word";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { chatLog, chatOr, effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { lensGrid } from "../../lib/stores/lensGrid.svelte";
  import { openCircuit, openNeuron, setSimpleSurface, simpleUi, viewMode } from "../../lib/stores/mode.svelte";
  import { checkReadingData, hasLens, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { setUnitTerm, steerRack } from "../../lib/stores/steering.svelte";
  import { replayIndex } from "../../lib/tokenRows";
  import { canPush, UNIT_PUSH_MAX } from "../../lib/unitTerms";
  import { sheet } from "../../lib/ink/change";
  import { textWidth } from "../../lib/ui/textWidth.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import Waits from "../../lib/ui/Waits.svelte";
  import WhyGold from "../../lib/ui/WhyGold.svelte";
  import { UnitLabels } from "../../drawers/token/labels.svelte";
  import Dial from "./Dial.svelte";
  import UnitRow from "./UnitRow.svelte";

  let { place, ontry }: { place: Place; ontry: () => void } = $props();

  const layers = $derived(sessionState.info?.architecture?.layers ?? 24), depth = (layer: number) => layer / Math.max(1, layers - 1);
  const tintOf = (node: { layer: number; fitted: boolean }) => (node.fitted ? depthTint2 : depthTint)(depth(node.layer)) ?? "var(--tint)";
  const tidy = (text: string): string => formatTokenDisplay(text).trim() || formatTokenDisplay(text);

  // ---- the answer, and what is read of it -----------------------------------------------------------------------------

  const answers = $derived(chatLog.turns.flatMap(({ generated, nodeId, tokens }, turnIdx) => (nodeId && tokens?.length && (generated || nodeId === simpleUi.circuit.node) ? [{ turnIdx, node: nodeId }] : [])));
  /** Which of them it is: the one that was asked for, else the last. */
  const nth = $derived.by(() => { const at = answers.findIndex(({ node }) => node === simpleUi.circuit.node); return at >= 0 ? at : answers.length - 1; });
  const answer = $derived.by(() => {
    const own = answers[nth], turn = own ? chatLog.turns[own.turnIdx] : null;
    if (!turn?.tokens?.length) return null;
    const thought = turn.thinkingTokens ?? [], thinking = simpleUi.circuit.thinking && thought.length > 0;
    return { ...own, thinks: thought.length > 0, thinking, tokens: thinking ? thought : turn.tokens, all: thought.length + turn.tokens.length };
  });
  const raw = $derived(effectiveRawMode()), lens = $derived(hasLens()), needs = $derived(lens && readingDataMissing()), ready = $derived(answer !== null && lens && readingData.state !== "unknown" && !needs);
  const piece = $derived(raw ? "text" : answer?.thinking ? "thinking" : "answer");
  const PARTS = [{ value: "thinking" as const, label: "Thinking" }, { value: "answer" as const, label: "Answer" }];
  onMount(() => void checkReadingData());
  /** The answer the lens has been opened on. */
  let held = $state<string | null>(null);
  $effect(() => {
    const now = ready && answer ? { nodeId: answer.node, tokens: answer.all, family: "R" as const, site: "out" as const, steered: true, raw } : null;
    if (!genStatus.active) untrack(() => { lensGrid.open(now); held = now?.nodeId ?? null; });
  });
  const shape = $derived(answer && held === answer.node ? lensGrid.shape : null), prompt = $derived(shape?.prompt ?? null), last = $derived(shape?.layers.at(-1)?.layer ?? layers - 1);
  /** Its words: where each was read from, and which it was. */
  const words = $derived.by(() => {
    if (!answer || prompt === null) return [];
    return answer.tokens.flatMap((token, i) => { const at = replayIndex(token); return at === null || token.tokenId == null ? [] : [{ position: prompt + at - 1, id: token.tokenId, text: tidy(token.text), read: i ? tidy(answer.tokens[i - 1].text) : "" }]; });
  });
  $effect(() => { const list = words, node = answer?.node; if (!genStatus.active) untrack(() => circuits.open(ready && node && list.length ? { node, raw, list } : null)); });
  onDestroy(() => { circuits.rest(); lensGrid.rest(); });

  /** What the lens read of a word at each layer. */
  function cells(position: number): Box[] {
    const own = lensGrid.at(position);
    return !own || !shape ? [] : shape.layers.flatMap(({ layer }, l) => { const cell = cellOf(own.run.grid, l, own.column, true); return cell ? [{ layer, id: cell.id, text: tidy(cell.token), p: cell.value }] : []; });
  }
  /** What was read at a place. */
  const readAt = (position: number): string => { const own = lensGrid.at(position); return own ? tidy(own.run.grid.columns[own.column].token) : words.find((one) => one.position === position)?.read ?? ""; };

  // ---- the box that is open ---------------------------------------------------------------------------------------------

  const spot = $derived(simpleUi.circuit.at && words.some(({ position }) => position === simpleUi.circuit.at!.position) ? simpleUi.circuit.at : null);
  $effect(() => { const now = spot; if (now && ready && !genStatus.active) untrack(() => void circuits.want(now)); });
  // (One that was pressed in the chat: where the lens reads it from is known once the answer has been read.)
  const pressed = $derived(simpleUi.circuit.pressed);
  $effect(() => {
    if (!pressed || prompt === null || !words.length) return;
    const own = words.find(({ position }) => position === prompt + pressed.index - 1), { layer, id, text } = pressed;
    untrack(() => { simpleUi.circuit = { ...simpleUi.circuit, pressed: null, at: own ? { position: own.position, layer, id: id ?? own.id, text } : null }; });
  });
  const got = $derived(spot ? circuits.boxes.get(spotKey(spot)) ?? null : null), whole = $derived(spot ? words.find(({ position }) => position === spot.position) ?? null : null);
  const titled = $derived(!spot ? tidy(pressed?.text ?? "") : spot.layer === null ? whole?.text ?? "" : cells(spot.position).find(({ layer, id }) => layer === spot.layer && (spot.id === null || id === spot.id))?.text ?? tidy(spot.text ?? got?.value?.box.token ?? ""));
  /** As much as is known of it: a word's own strands are there before all that led to them has been followed. */
  const traced = $derived(got?.value ?? (spot?.layer === null ? circuits.words.get(spot.position) ?? null : null));

  const stands = $derived.by(() => { const layer = (spot ?? pressed)?.layer ?? null; return layer === null ? "The word it wrote" : !whole ? `At layer ${layer}` : layer === last ? `In place of “${whole.text}”` : titled === whole.text ? `Already there at layer ${layer}` : `At layer ${layer} on the way to “${whole.text}”`; });

  const show = (at: Spot | null): void => { unit = null; openCircuit(answer?.node ?? null, { thinking: answer?.thinking, at }); };
  /** Another answer, or what was thought before it. */
  const turnTo = (to: number, thinking = false): void => { unit = null; if (answers[to]) openCircuit(answers[to].node, { thinking }); };
  /** The unit that is taken in hand, in the list and on the map: `unit@position`; and what is pointed at. */
  let unit = $state<string | null>(null), over = $state<string | null>(null), all = $state<string | null>(null);

  // ---- names ------------------------------------------------------------------------------------------------------------

  const labels = new UnitLabels();
  /** What did the most in all of it. While words are still being followed it is told again only now and then. */
  let ranked = $state.raw<ReturnType<typeof mains>>([]), told = 0, telling = 0;
  $effect(() => {
    const next = mains(columnsOf(), 10), [had, wanted] = circuits.done;
    untrack(() => {
      clearTimeout(telling);
      const now = performance.now();
      if (!next.length) { told = 0; ranked = next; return; }
      if (!told) told = now;
      const wait = had >= wanted ? 0 : told + 2200 - now;
      if (wait > 0) telling = window.setTimeout(() => { told = performance.now(); ranked = next; }, wait); else { told = now; ranked = next; }
    });
  });
  onDestroy(() => clearTimeout(telling));
  const sum = $derived(wholeOf(traced));
  const led = $derived(!traced ? [] : traced.nodes.filter(({ flow }) => flow / sum >= 0.02).sort((a, b) => b.flow - a.flow).slice(0, place.narrow ? 8 : 12));
  const back = $derived(!traced ? [] : traced.nodes.filter(({ flow }) => -flow / sum >= 0.04).sort((a, b) => a.flow - b.flow).slice(0, 4));
  $effect(() => { const list = [...led, ...back, ...ranked]; if (list.length) labels.want(list); });
  const named = new Named(() => labels, () => (spot ? [...led, ...back] : ranked).filter(({ facts }) => !facts).slice(0, 8));
  function called(one: Pick<CircuitNode, "unit" | "kind" | "pole" | "facts" | "looks">): { text: string; sure: boolean } {
    const own = named.of(one.unit, one.kind, one.pole, true), facts = !own.sure && one.facts ? factWords(one.kind, one.facts) : null;
    if (facts) return { text: `Carries ${facts.join(", ")}`, sure: true };
    const from = !own.sure && one.looks.length ? readAt(looksOf(one)[0].position) : "";
    return from ? { text: `Brought from “${from}”`, sure: true } : own;
  }

  // ---- where everything stands --------------------------------------------------------------------------------------------

  const h = $derived(place.h - place.top), narrow = $derived(place.narrow), lying = $derived(narrow && h < 420);
  const margin = $derived(narrow ? 16 : 32), outer = $derived(Math.max(margin, place.shore));
  const panel = $derived(narrow ? (lying ? Math.round(place.w * 0.46) : place.w) : Math.round(clamp(place.w * 0.33, 340, 460)) + Math.max(0, place.shore - 32));
  const mw = $derived(lying ? place.w - panel : narrow ? place.w : place.w - panel - margin), mh = $derived(narrow && !lying ? Math.round(clamp(h * 0.55, 240, 620)) : h);
  /** What the way through the answer takes at the foot, and what is left above it. */
  const under = $derived(narrow ? 0 : 14), foot = $derived(narrow ? 26 : 40 + under), high = $derived(mh - foot), pad = $derived(narrow ? 4 : 8), row = $derived(clamp((high - 2 * pad - HEAD - 16 - FOOT - 14) / layers, lying ? 6 : 9.5, 30));
  const WORD = 16.5, SMALL = 13;
  const measure = { word: (text: string) => textWidth(text, WORD, { weight: 500, family: "--text" }), read: (text: string) => textWidth(text, SMALL, { weight: 500, family: "--text" }), box: (text: string) => textWidth(text, SMALL, { weight: 500, family: "--text" }) + 20, name: (text: string) => textWidth(text, 13.5, { weight: 500, family: "--text" }) + 17 };

  function columnsOf(): Column[] { return words.map(({ position, id, text, read }) => ({ position, read, word: text, id, trace: circuits.words.get(position) ?? null, boxes: [] })); }
  const columns = $derived<Column[]>(columnsOf().map((one) => { const own = spot?.position === one.position, list = cells(one.position); return { ...one, boxes: turns(list.slice(0, -1), one.id, own ? { sure: 0.12, most: 9, least: 0.12 } : { most: spot ? 0 : narrow ? 2 : 3 }) }; }));
  const open = $derived<Open | null>(spot ? { position: spot.position, layer: spot.layer, id: spot.id, text: titled, trace: got?.value ?? null } : null);

  /** The words of the question that something of it came from. */
  const read = $derived(new Set(spot && traced ? traced.nodes.flatMap((node) => [...(node.flow > 0 ? [node.position] : []), ...looksOf(node).filter(({ flow }) => flow / sum >= TOLD / 2).map(({ position }) => position)]) : []));
  /** What was asked, with the place of each of its words where that is known. */
  const question = $derived(answer ? chatLog.turns.slice(0, answer.turnIdx).findLast(({ role }) => role === "user")?.text.trim() ?? "" : "");
  const asks = $derived.by(() => {
    if (prompt === null || !question) return [];
    const tail: { position: number; text: string }[] = [];
    let said = "", at = prompt - 1;
    for (; at >= 0 && said.length < question.length + 200; at -= 1) { const own = lensGrid.at(at); if (!own) break; const { token } = own.run.grid.columns[own.column]; tail.unshift({ position: at, text: token }); said = token + said; }
    if (!said.includes(question)) return [];
    const own = spoken(tail.map(({ text }) => text), tail.length, [question]);
    return tail.filter((_, i) => own[i]).slice(-120);
  });
  /** Where a word's letters are. (The space before it may still be on the line above.) */
  function within(el: HTMLElement, of: HTMLElement): { x: number; y: number; w: number } {
    const text = el.firstChild as Text | null, range = document.createRange(), from = of.getBoundingClientRect(), first = text?.data.search(/\S/u) ?? -1;
    if (text && first >= 0) { range.setStart(text, first); range.setEnd(text, text.length); } else range.selectNodeContents(el);
    const box = [...range.getClientRects()].sort((a, b) => b.width - a.width)[0] ?? el.getBoundingClientRect();
    return { x: box.left - from.left, y: box.top - from.top, w: box.width };
  }
  let bubble = $state<HTMLElement | null>(null), asked = $state.raw<Asked | null>(null);
  $effect(() => {
    void asks; void question; void measure.word("a");
    asked = bubble ? { w: bubble.offsetWidth, h: bubble.offsetHeight, words: [...bubble.querySelectorAll<HTMLElement>("[data-p]")].map((el) => ({ position: Number(el.dataset.p), ...within(el, bubble!) })) } : null;
  });

  const laid = $derived<Laid | null>(columns.length ? layMap({ columns, asked, open, layers, row, measure, name: (node) => called(node).text, most: narrow ? 4 : 5, named: narrow ? 3 : 5, wide: narrow ? clamp((mw / 0.94 - 112) / 2, 92, 152) : undefined, apart: narrow ? 72 : undefined }) : null);

  // ---- drawing it --------------------------------------------------------------------------------------------------------

  let host: HTMLElement, ground = $state<HTMLElement | null>(null), scene = $state.raw<Scene | null>(null);
  const cam = new Camera(), TAKES = 0.5, RISES = 1.05, ENTERS = 1.1;
  interface Way extends Going { thread: Thread; out: Float32Array; lit: number; pale: number; gone: boolean }
  /** Where something written, or a mark, is. It is told of the word at `of` (-1: of the question), and goes where that goes, also while it goes out. */
  interface Held extends Going { of: number; gone: boolean; stand: Stand | null; since: number }
  const ways = new Map<string, Way>(), places = new Map<string, Held>(), els = new Map<string, HTMLElement>();
  /** Since when a word has been traced: its light is still on its way up. */
  const rises = new Map<number, number>();
  let now_: Laid | null = null, moving = false, tones = true, looked = false;
  /** Of the map: from which column to which it is drawn. */
  let drawn = $state.raw<readonly [number, number]>([0, -1]), window_ = $state.raw<readonly [number, number]>([0, 1]), moved = $state(0), shades = $state.raw<ReadonlySet<number>>(new Set());

  function hung(el: HTMLElement, key: string): { update: (key: string) => void; destroy: () => void } {
    let own = key;
    els.set(own, el); put(own);
    return { update: (next) => { if (next !== own) { if (els.get(own) === el) els.delete(own); own = next; } els.set(own, el); put(own); }, destroy: () => { if (els.get(own) === el) els.delete(own); if (places.get(own)?.gone) places.delete(own); } };
  }
  function put(key: string): void { const el = els.get(key), at = places.get(key)?.at; if (el && at) el.style.transform = `translate(${at[0].toFixed(2)}px, ${at[1].toFixed(2)}px)`; }

  const middle = $derived({ x: mw / 2, y: high / 2 });
  const LEAST = $derived(Math.min(0.62, (high - 2 * pad) / (layers * row + HEAD + FOOT + 30)));
  cam.keep = (x, y, zoom) => {
    if (!laid) return [x, y, false];
    const w = mw / zoom, room = high / zoom, { left, right, top, bottom } = laid, side = (narrow ? 22 : 44) / zoom, tall = bottom - top + 2 * pad / zoom;
    const least = left - side + w / 2, most = right + side * 1.6 - w / 2;
    return [clamp(x, Math.min(least, Math.max(least, most)), Math.max(least, most)), tall <= room + 1 ? (top + bottom) / 2 : clamp(y, top - pad / zoom + room / 2, bottom + pad / zoom - room / 2), false];
  };
  function kept(to: { x: number; zoom?: number }): { x: number; y: number; zoom: number; fx: number; fy: number } {
    const zoom = clamp(to.zoom ?? cam.aim.zoom, LEAST, 1.6), [x, y] = cam.keep!(to.x, cam.aim.y, zoom);
    return { x, y, zoom, fx: middle.x, fy: middle.y };
  }
  /** The first look: from where the question ends on. */
  function first(): void {
    if (!laid || !scene) return;
    const zoom = clamp((high - 2 * pad) / (laid.bottom - laid.top), LEAST, 1), from = laid.asked && asked && asked.w > mw * 0.42 ? laid.columns[0].left - (narrow ? 26 : 90) : laid.left - (narrow ? 22 : 44);
    cam.set(kept({ x: from + mw / 2 / zoom, zoom }));
    looked = true;
    if (spot) bring(spot.position, 0);
    arise();
  }
  /** Look so far along, and from so far off, that a word is seen with all that led to it; where that is too far away for it, with as much as there is room for. */
  function bring(position: number, takes = TAKES): void {
    const own = laid?.columns.find((one) => one.position === position);
    if (!laid || !own) return;
    const names = laid.stands.flatMap(({ name, node }) => (name && node.position === position ? [name.x, name.x + name.w] : [])), side = narrow ? 34 : 46;
    // (What stands beside it, and beyond that what it was brought from. The words that are read come second where there isn't room for both.)
    const near = Math.min(own.left, ...names, ...laid.stands.filter(({ against, node }) => !against && node.position === position).map(({ x }) => x)) - side, to = Math.max(own.right, ...names) + side;
    const from = Math.min(near, ...laid.stands.filter(({ against }) => !against).map(({ x }) => x - side), ...laid.threads.filter(({ kind, share }) => kind === "look" && share / sum > TOLD).map(({ points }) => points[0][0] - side), ...(laid.asked && !narrow && [...read].some((at) => at < words[0].position) ? [laid.asked.x + 4 - side] : []));
    // (Never nearer than from where a word is seen from its foot to its head, unless it was looked at from nearer already.)
    const whole_ = Math.max(LEAST, (high - 2 * pad) / (laid.bottom - laid.top)), zoom = clamp(mw / (to - from), Math.min(whole_, narrow ? 0.94 : 0.78), Math.max(cam.aim.zoom, Math.min(whole_, 1))), w = mw / zoom, x = cam.aim.x - w / 2;
    const aim = kept({ x: (to - near > w ? (near + to - w) / 2 : to - from > w ? to - w : clamp(x, to - w, from)) + w / 2, zoom });
    if (takes) cam.go(aim, takes); else cam.set(aim);
    wake();
  }

  /** What each part of it is lit with: how bright, and how gray. */
  function tone({ kind, of, position }: Thread): readonly [light: number, pale: number] {
    // (In plain lines a word's own stream is gray, so that what joins it is told from it.)
    const own_ = looks.plain ? 0.8 : 0.42;
    const some = over ?? unit, mine = some !== null && of.includes(some), same = all !== null && of.some((key) => key.startsWith(`${all}@`));
    if (open) {
      if (position !== open.position && kind === "trunk") return [0.42, 0.94];
      if (kind === "past") return [0.24, 0.94];
      if (kind === "trunk") return [some ? 0.4 : 0.62, own_];
      return some === null ? [kind === "strand" ? 1 : 0.86, 0] : mine ? [1.2, 0] : [0.34, 0.3];
    }
    const mute = (some !== null && !mine) || (all !== null && !same);
    if (kind === "trunk") return circuits.words.has(position) ? [mute ? 0.34 : 0.6, own_] : [0.34, Math.max(0.7, own_)];
    if (kind === "look") return mine || same ? [1, 0] : [mute ? 0.14 : 0.3, 0.12];
    return [mine || same ? 1.15 : mute ? 0.4 : 0.96, 0];
  }
  /** When something written beside a stream comes: with the light that first runs up it, or by and by. */
  const comes = (y: number, soonest: number): { delay: number } => ({ delay: Math.max(wasBrought() ? 0 : soonest, reducedMotion() || wasBrought() ? 0 : ENTERS * 1000 * (0.12 + 0.72 * heightOf(y)) - (entered ? performance.now() - entered : 0)) });
  /** How far up the light of a word has come, from 0 at its foot to 1 at the word; null: it is there. */
  function risen(position: number, now: number): number | null { const since = rises.get(position); return since === undefined ? null : -0.06 + 1.24 * smooth((now - since) / 1000 / RISES) ** 0.9; }
  const heightOf = (y: number): number => (FOOT - y) / (FOOT + layers * row + HEAD);

  function draw(dt: number, now: number): boolean {
    if (!scene || !laid || !looked) return false;
    // (The streams run in first, all the way up. What joins them comes after.)
    if (!entered) entered = now;
    const alone = !reducedMotion() && !wasBrought() && now - entered < ENTERS * 1000;
    const much = reducedMotion() ? 1 : 1 - Math.exp(-dt / 0.1), near = mw / cam.now.zoom, { x } = cam.now, left = x - near, right = x + near, next: Course[] = [];
    let on = false;
    for (const [key, way] of ways) {
      const { thread, at, out } = way, [light, pale] = way.gone ? [0, way.pale] : tone(thread), end = at.length - 4;
      way.lit = Math.abs(light - way.lit) < 0.006 ? light : way.lit + (light - way.lit) * much;
      way.pale = Math.abs(pale - way.pale) < 0.006 ? pale : way.pale + (pale - way.pale) * much;
      if (way.lit !== light || way.pale !== pale) on = true;
      if (way.gone && way.lit === 0) { ways.delete(key); continue; }
      if (alone && thread.kind !== "trunk") { on = true; continue; }
      if (Math.max(at[0], at[end]) < left || Math.min(at[0], at[end]) > right) continue;
      out.set(at);
      const front = risen(thread.position, now);
      if (front !== null) {
        // (A stream is there before it is traced; what joins it comes with the light that rises in it, what was brought a little before.)
        const stood = thread.kind === "look" || thread.kind === "link" ? heightOf(at[end + 1]) : 0, before = thread.kind === "trunk" ? 0.52 : 0;
        for (let i = 0; i <= end; i += 4) { const place_ = stood ? stood - 0.1 * (1 - i / end) : heightOf(at[i + 1]); out[i + 3] = before + (1 - before) * smooth((front - place_) / 0.09); }
      }
      const { half, from, to, gold, kind } = thread, thin = kind === "look" || kind === "link";
      next.push({ key, at: out, lights: clamp(longOf_(at) * (0.9 + half * 1.5), 60, 5200), from, to, ...(gold ? { gold } : {}), world: true, loose: 0, gather: 1, grain: thin ? 0.56 : 0.62, bed: thin ? 0.3 : 0.14, speed: thin ? 54 : 38, fade: kind === "trunk" || kind === "past" ? 0.03 : kind === "strand" ? 0.02 : 0.05, light: way.lit, pale: way.pale });
    }
    const names = next.map(({ key }) => key).join("|");
    if (names !== keyed) { scene.lay(next, { seconds: keyed ? 0.001 : ENTERS, swerve: 0 }); keyed = names; } else scene.shift(next);
    const some = over ?? unit;
    scene.mark([...places].flatMap(([key, { stand, at, gone, since }]): Mark[] => {
      if (!stand) return [];
      const left_ = gone ? 1 - (now - since) / 260 : 1;
      if (left_ <= 0) { places.delete(key); return []; }
      if (gone) on = true;
      if (at[0] < left || at[0] > right) return [];
      const front = risen(stand.node.position, now), lit = front === null ? 1 : smooth((front - heightOf(at[1])) / 0.06), mine = some === stand.key || (all !== null && stand.key.startsWith(`${all}@`)), mute = (some !== null || all !== null) && !mine;
      return lit * left_ < 0.02 ? [] : [{ key: stand.key, x: at[0], y: at[1], size: (at[2] / 2) * (mine ? 1.24 : 1), kind: MARK[stand.node.kind], depth: depth(stand.node.layer), second: stand.node.fitted, light: lit * smooth(left_) * (mine ? 2 : mute ? 0.55 : stand.against ? 0.7 : 1.4), pale: stand.against ? 0.75 : 0, world: true, set: true }];
    }));
    return on;
  }
  let keyed = "", entered = 0;
  function longOf_(at: Float32Array): number { let sum = 0; for (let i = 8; i < at.length; i += 8) sum += Math.hypot(at[i] - at[i - 8], at[i + 1] - at[i - 7]); return sum; }

  function look(): void {
    if (!laid) return;
    if (ground) ground.style.transform = cam.css();
    scene?.look(cam.view(), Math.pow(cam.now.zoom, 0.45));
    const w = mw / cam.now.zoom, from = cam.now.x - w / 2, to = from + w, list = laid.columns, a = Math.max(0, list.findIndex(({ right }) => right > from)), b = list.findLastIndex(({ left }) => left < to), far = Math.max(0, a - 8), near = Math.min(list.length - 1, b + 8);
    if (b < 0) return;
    circuits.see(a, b);
    lensGrid.see(laid.asked && from < list[0].left ? Math.max(0, (prompt ?? 0) - Math.max(1, asks.length || 30) - 6) : list[a].position, list[b].position);
    if (far !== drawn[0] || near !== drawn[1]) drawn = [far, near];
    const reach = Math.max(1, list[list.length - 1].x - list[0].x), over_ = [clamp((from - list[0].x) / reach), clamp((to - list[0].x) / reach)] as const;
    if (Math.abs(over_[0] - window_[0]) + Math.abs(over_[1] - window_[1]) > 0.0005) window_ = over_;
    moved += 1;
  }

  let loop = 0, before = 0, ran = 0;
  function frame(now: number): void {
    loop = 0;
    // (On its way out nothing is worked out any more.)
    if (viewMode.surface !== "circuits") return;
    const dt = clamp((now - before) / 1000, 0.001, 0.05);
    before = now;
    let on = cam.step(dt);
    if (moving) { if (reducedMotion()) { arrive(ways.values()); arrive(places.values()); moving = false; } else moving = onward(both(), dt, TAKES); for (const key of els.keys()) put(key); on = true; }
    for (const [position, since] of rises) { on = true; if (now - since > RISES * 1000 + 80) { rises.delete(position); shades = new Set(rises.keys()); } }
    if (draw(dt, now)) on = true;
    look();
    if (on) ran = now;
    if (now - ran < 160) loop = requestAnimationFrame(frame);
  }
  function* both(): Iterable<Going> { yield* ways.values(); yield* places.values(); }
  let closed = false;
  function wake(): void { const now = performance.now(); ran = now; if (!loop && !closed) { before = now; loop = requestAnimationFrame(frame); } }
  onDestroy(() => { closed = true; cancelAnimationFrame(loop); });

  /** What holds still while everything else finds its place: the word that is open, or the first in view. */
  function anchor(): number | null {
    if (spot) return spot.position;
    const from = cam.now.x - mw / 2 / cam.now.zoom;
    return now_?.columns.find(({ x }) => x > from)?.position ?? null;
  }
  // Another answer is another map: what is there goes out, and the new one comes in as the first did.
  let mapOf: string | null = null;
  $effect(() => {
    const own = answer ? `${answer.node}|${answer.thinking}` : null;
    untrack(() => {
      if (mapOf !== null && own !== mapOf) { ways.clear(); places.clear(); rises.clear(); now_ = null; looked = false; entered = 0; keyed = ""; scene?.lay([], { seconds: 0.3, swerve: 0 }); scene?.mark([]); }
      mapOf = own;
    });
  });
  // Everything is sent to its new place, from where it is.
  let roomed = "";
  $effect(() => {
    const next = laid;
    // (The first look is laid out with the question, so that has to have been measured.)
    if (!next || !scene || (question && !asked && !looked)) return;
    untrack(() => {
      const still = places.size === 0 || !looked, hold = still ? null : anchor(), was = hold === null ? null : places.get(`w:${hold}`), to = next.columns.find(({ position }) => position === hold);
      // (A column that has got wider would push the others along. What is being looked at stays: the ground goes the other way.)
      if (was && to && was.to[0] !== to.x) {
        const by = to.x - was.to[0];
        for (const { at, to: ends, gone } of places.values()) { at[0] += by; if (gone) ends[0] += by; }
        for (const { at, to: ends, gone } of ways.values()) for (let i = 0; i < at.length; i += 4) { at[i] += by; if (gone) ends[i] += by; }
        cam.along(by);
      }
      now_ = next;
      const wanted = new Set<string>(), aim = (key: string, at: number[], position: number, by = 0, stand: Stand | null = null): void => {
        wanted.add(key);
        const own = places.get(key);
        if (own) { own.to.set(at); Object.assign(own, { of: position, gone: false, stand }); } else places.set(key, { ...going(at, by ? [at[0] + by, ...at.slice(1)] : at), of: position, gone: false, stand, since: 0 });
      };
      const top = -layers * row - HEAD;
      for (const { position, x } of next.columns) { aim(`w:${position}`, [x, top], position); aim(`r:${position}`, [x, FOOT], position); }
      if (next.asked) aim("asked", [next.asked.x, next.asked.y], -1);
      /** How far a word still is from where it is going. */
      const off = (position: number): number => { const own = places.get(position < 0 ? "asked" : `w:${position}`); return own ? own.at[0] - own.to[0] : 0; };
      for (const stand of next.stands) { const { key, node, x, y, size, name } = stand, position = next.columns.some((one) => one.position === node.position) ? node.position : -1, by = off(position); aim(`m:${key}`, [x, y, size], position, by, stand); if (name) aim(`n:${key}`, [name.x, name.y], position, by); }
      for (const { key, position, x, y } of next.beads) aim(`b:${key}`, [x, y], position, off(position));
      const now = performance.now();
      for (const [key, one] of places) if (!wanted.has(key) && !one.gone) {
        if (still || (!one.stand && !els.has(key))) { places.delete(key); continue; }
        one.to.set(one.at); one.to[0] -= off(one.of); one.speed.fill(0); Object.assign(one, { gone: true, since: now });
      }
      const own = new Set<string>();
      for (const thread of next.threads) {
        own.add(thread.key);
        const at = along(thread.points, () => thread.half), old = ways.get(thread.key);
        if (old) { old.to.set(at); old.thread = thread; old.gone = false; continue; }
        const way: Way = { ...going(at), thread, out: at.slice(), lit: 0, pale: tone(thread)[1], gone: false }, a = off(thread.since), b = off(thread.position), end = at.length - 4;
        if (a || b) for (let i = 0; i <= end; i += 4) way.at[i] += a + ((b - a) * i) / end;
        ways.set(thread.key, way);
      }
      // (What is no longer there goes out on the way along with its word.)
      for (const [key, way] of ways) if (!own.has(key) && !way.gone) { way.gone = true; const a = -off(way.thread.since), b = -off(way.thread.position), end = way.at.length - 4; for (let i = 0; i <= end; i += 4) { way.to[i] = way.at[i] + a + ((b - a) * i) / end; way.to[i + 1] = way.at[i + 1]; way.to[i + 2] = way.at[i + 2]; } }
      // (Where the window gets another size, all of it is at its new place at once.)
      const room = `${place.w} ${place.h}`;
      if (still || room !== roomed) { arrive(places.values()); arrive(ways.values()); for (const [key, { gone }] of ways) if (gone) ways.delete(key); }
      roomed = room;
      if (still) first();
      moving = true;
      for (const key of els.keys()) put(key);
      wake();
    });
  });
  // A word that has just been traced lights up from its foot.
  let known = new Set<number>(), of: string | null = null;
  $effect(() => {
    const own = answer?.node ?? null, list = [...circuits.words.keys()];
    untrack(() => {
      if (own !== of) { of = own; known = new Set(); rises.clear(); }
      if (looked) arise(list);
    });
  });
  function arise(list: Iterable<number> = circuits.words.keys()): void {
    // (On coming in, all that is known lights up after the streams.)
    const now = performance.now(), coming = !entered || now - entered < ENTERS * 1000, side = cam.now.x - mw / 2 / cam.now.zoom, from = coming ? Math.max(0, laid?.columns.findIndex(({ right }) => right > side) ?? 0) : drawn[0], to = coming ? Infinity : drawn[1];
    for (const position of list) {
      if (known.has(position)) continue;
      known.add(position);
      const at = words.findIndex((one) => one.position === position);
      if (!reducedMotion() && !wasBrought() && at >= from && at <= to && (coming || !spot)) rises.set(position, coming ? (entered || now) + ENTERS * 400 + Math.min(at - from, 14) * 45 : now);
    }
    shades = new Set(rises.keys());
    wake();
  }
  $effect(() => { void over; void unit; void all; void open; void looks.plain; untrack(wake); });
  // The light has all of the page, so that what comes from another page or goes to one isn't cut off at the map's side. What is the map's own goes out beside what is written next to it, as its words do: over a long way, or a bright neuron there would end in a line.
  $effect(() => { if (scene) { const by = narrow && !lying ? 0 : 44; scene.wall = mw - by; scene.floor = narrow && !lying ? mh - 22 : null; scene.ceiling = 0; scene.rim = { left: 0, top: 44, right: by && by + (lying ? 16 : 26), bottom: 22 }; } });
  // The room changed.
  $effect(() => { const { x, y } = middle; void mh; untrack(() => { if (looked && laid) { cam.set({ fx: x, fy: y }); cam.set(kept({ x: cam.now.x })); if (spot) bring(spot.position); wake(); } }); });
  // What is opened is brought into view, and so is what comes of it and the names that are told of it; unless somebody has taken the map in hand since.
  let brought = "", handled = false;
  $effect(() => {
    if (!laid || !looked) return;
    const at = spot?.position, own = laid.columns.find(({ position }) => position === at), names = own ? laid.stands.flatMap(({ name, node }) => (name && node.position === at ? [name.x + name.w - own.x] : [])) : [];
    const key = own ? `${at}|${got?.value ? "all" : ""}|${Math.round(Math.max(0, ...names))}` : "", same = key !== "" && brought.startsWith(`${at}|`);
    if (key === brought) return;
    brought = key;
    if (!same) handled = false;
    if (own && !handled) untrack(() => bring(own.position));
  });

  // ---- a hand on it ------------------------------------------------------------------------------------------------------

  type Hit = { stand: Stand; box: null } | { stand: null; box: Spot & { text: string; p: number | null } };
  function hit(px: number, py: number, finger = false): Hit | null {
    if (!laid) return null;
    const [gx, gy] = cam.ground(px, py), near = (finger ? 24 : 15) / cam.now.zoom;
    let best: Stand | null = null, far = near;
    for (const stand of laid.stands) { const d = Math.hypot(stand.x - gx, stand.y - gy); if (d < far) { far = d; best = stand; } }
    const box = (position: number, layer: number | null, id: number | null, text: string, p: number | null): Hit => ({ stand: null, box: { position, layer, id, text, p } });
    if (best && far < near * 0.62) return { stand: best, box: null };
    const bead = laid.beads.find(({ x, y, w }) => gx > x - 4 && gx < x + w + 4 && Math.abs(gy - y) < (finger ? 17 : 13));
    if (bead) return box(bead.position, bead.layer, bead.id, bead.text, bead.open ? null : bead.p);
    if (best) return { stand: best, box: null };
    const top = -layers * row, column = laid.columns.reduce<{ position: number; x: number } | null>((own, one) => (Math.abs(one.x - gx) < (own ? Math.abs(own.x - gx) : 46) ? one : own), null), word = column ? words.find(({ position }) => position === column.position) : null;
    if (!column || !word) return null;
    if (gy < top - 8 && gy > top - HEAD - 24) return box(word.position, null, word.id, word.text, circuits.words.get(word.position)?.box.probability ?? null);
    if (gy > top - 8 && gy < 0 && Math.abs(gx - column.x) < (finger ? 20 : 15)) { const layer = clamp(Math.floor(-gy / row), 0, layers - 1), cell = cells(word.position).find((one) => one.layer === layer); return cell && layer < layers - 1 ? box(word.position, layer, cell.id, cell.text, cell.p) : null; }
    return null;
  }
  let pointed = $state.raw<Hit | null>(null);
  function press(found: Hit | null): void {
    pointed = null;
    if (!found) { if (spot) show(null); return; }
    if (found.stand) {
      const { key, node } = found.stand;
      if (!spot) { const own = words.find(({ position }) => position === node.position); if (own) { show({ position: own.position, layer: null, id: own.id }); unit = key; void tick().then(() => reveal(key)); } return; }
      unit = unit === key ? null : key;
      if (unit) reveal(key);
      return;
    }
    const { position, layer, id } = found.box;
    show(spot && spotKey(spot) === spotKey({ position, layer, id }) ? null : { position, layer, id });
  }
  let panel_ = $state<HTMLElement | null>(null);
  function reveal(key: string): void { panel_?.querySelector(`[data-key="${CSS.escape(key)}"]`)?.scrollIntoView({ block: "nearest", behavior: reducedMotion() ? "auto" : "smooth" }); }

  const fingers = new Map<number, readonly [number, number]>();
  let far = 0, dragging = $state(false), settling = 0, trail: { at: number; x: number; y: number }[] = [];
  const point = (event: MouseEvent): readonly [number, number] => { const box = host.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top]; };
  const span = (): readonly [readonly [number, number], number] => { const own = [...fingers.values()]; return [[own.reduce((sum, [x]) => sum + x, 0) / own.length, own.reduce((sum, [, y]) => sum + y, 0) / own.length], own.length > 1 ? Math.hypot(own[1][0] - own[0][0], own[1][1] - own[0][1]) : 1]; };
  const nearer = (by: number): number => clamp(cam.now.zoom * by, LEAST, 1.6) / cam.now.zoom;
  function down(event: PointerEvent): void {
    if (event.button > 0 || (event.target as Element).closest(".keep")) return;
    if (!fingers.size) { far = 0; trail = []; }
    cam.hold();
    fingers.set(event.pointerId, point(event));
    host.setPointerCapture(event.pointerId);
    host.focus({ preventScroll: true });
  }
  function move(event: PointerEvent): void {
    if (!fingers.has(event.pointerId)) { if (event.pointerType === "mouse") { pointed = hit(...point(event)); over = pointed?.stand?.key ?? null; } return; }
    const [mid, apart] = span();
    fingers.set(event.pointerId, point(event));
    const [to, wider] = span();
    far += Math.hypot(to[0] - mid[0], to[1] - mid[1]) + Math.abs(wider - apart);
    if (far < (event.pointerType === "mouse" ? 4 : 9)) return;
    dragging = handled = true; pointed = null; over = null;
    cam.pull(mid, to, nearer(wider / Math.max(1, apart)));
    trail.push({ at: event.timeStamp, x: to[0], y: to[1] });
    if (trail.length > 8) trail.shift();
    wake();
  }
  function up(event: PointerEvent): void {
    if (!fingers.delete(event.pointerId)) return;
    if (fingers.size) { trail = []; return; }
    if (!dragging && event.type === "pointerup") press(hit(...point(event), event.pointerType !== "mouse"));
    const last = trail.at(-1), then = trail.find(({ at }) => last && last.at - at < 90);
    if (dragging && last && then && last.at > then.at && event.timeStamp - last.at < 60 && !reducedMotion()) { const s = (last.at - then.at) / 1000; cam.fling((last.x - then.x) / s, (last.y - then.y) / s); wake(); } else if (dragging && cam.back()) wake();
    dragging = false;
  }
  function wheel(event: WheelEvent): void {
    if ((event.target as Element).closest(".keep")) return;
    event.preventDefault();
    const at = point(event), by = event.deltaMode === 1 ? 18 : 1, tall = laid ? (laid.bottom - laid.top) * cam.now.zoom > high + 4 : false;
    // (There is only one way to go, so a wheel goes along it.)
    const [dx, dy] = !tall && Math.abs(event.deltaY) > Math.abs(event.deltaX) ? [event.deltaY, 0] : [event.deltaX, tall ? event.deltaY : 0];
    if (event.ctrlKey || event.metaKey) cam.pull(at, at, nearer(Math.exp(-event.deltaY * by * (Math.abs(event.deltaY) > 40 ? 0.0022 : 0.011)))); else cam.pull(at, [at[0] - dx * by, at[1] - dy * by]);
    handled = true; pointed = null;
    clearTimeout(settling);
    settling = window.setTimeout(() => { if (cam.back()) wake(); }, 140);
    wake();
  }
  onDestroy(() => clearTimeout(settling));

  /** Another word, or another layer of the same. */
  function step(by: { word?: number; layer?: number }): void {
    const n = spot ? words.findIndex(({ position }) => position === spot.position) : -1;
    if (by.word) {
      const from = n >= 0 ? n : by.word > 0 ? words.findIndex(({ position }) => position === anchor()) - 1 : words.length, to = clamp(from + by.word, 0, words.length - 1), own = words[to];
      if (!own) return;
      const cell = spot && spot.layer !== null ? cells(own.position).find(({ layer }) => layer === spot.layer) : null;
      show({ position: own.position, layer: cell ? cell.layer : null, id: cell ? cell.id : own.id });
      return;
    }
    if (!spot || !by.layer) return;
    const list_ = cells(spot.position).slice(0, -1), at = spot.layer === null || spot.layer === last ? list_.length : list_.findIndex(({ layer }) => layer === spot.layer), to = clamp(at + by.layer, 0, list_.length);
    show(to === list_.length ? { position: spot.position, layer: null, id: whole!.id } : { position: spot.position, layer: list_[to].layer, id: list_[to].id });
  }
  function keys(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as Element).tagName ?? "")) return;
    const go = ({ ArrowLeft: { word: -1 }, ArrowRight: { word: 1 }, ArrowUp: { layer: 1 }, ArrowDown: { layer: -1 } } as Record<string, { word?: number; layer?: number }>)[event.key];
    if (go) { event.preventDefault(); if (go.layer && !spot) step({ word: 1 }); else step(go); return; }
    if (event.key === "+" || event.key === "=" || event.key === "-") { event.preventDefault(); zoomBy(event.key === "-" ? 1 / 1.3 : 1.3); }
  }
  /** Through the answer by its strip. */
  function along_(event: PointerEvent & { currentTarget: HTMLElement }): void {
    if (event.type === "pointerdown") event.currentTarget.setPointerCapture(event.pointerId); else if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    const box = event.currentTarget.getBoundingClientRect(), list = laid?.columns;
    if (!list) return;
    const x = list[0].x + clamp((event.clientX - box.left) / box.width) * (list[list.length - 1].x - list[0].x);
    cam.go(kept({ x }), 0.3);
    handled = true;
    wake();
  }
  const zoomBy = (by: number): void => { cam.go(kept({ x: cam.aim.x, zoom: cam.aim.zoom * by })); handled = true; wake(); };

  // ---- what is said of it ----------------------------------------------------------------------------------------------------

  const share = (of_: number): string => percent(clamp(of_ / sum));
  /** What is told of what is pointed at. */
  const tip = $derived.by(() => {
    void moved;
    if (!pointed || dragging) return null;
    const { stand, box } = pointed;
    if (stand) { const own = called(stand.node), [x, y] = cam.screen(stand.x, stand.y); return { x, y: y - (stand.size / 2) * cam.now.zoom - 9, text: own.text, more: stand.against ? "Held it back" : percent(clamp(stand.share)) }; }
    if (box.layer === null || (spot && spotKey(spot) === spotKey(box))) return null;
    const column = laid?.columns.find(({ position }) => position === box.position);
    if (!column) return null;
    const [x, y] = cam.screen(column.x, -(box.layer + 0.5) * row);
    return { x, y: y - 15, text: box.text, more: `Layer ${box.layer}${box.p !== null ? ` · ${percent(box.p)}` : ""}` };
  });
  const term = (id: string) => { const entry = steerRack.entries.get(id); return entry?.mode === "unit" && entry.enabled ? entry : null; };
  const amount = (alpha: number) => `${alpha > 0 ? "+" : alpha < 0 ? "−" : ""}${Math.abs(alpha).toFixed(1)}`;
  function setTerm(id: string, alpha: number): void { setUnitTerm(id, Math.abs(alpha) < 0.25 ? null : { ablate: false, alpha }); }
  const rowsMost = $derived(Math.max(1e-6, ...led.map(({ flow }) => flow), ...back.map(({ flow }) => -flow))), mainMost = $derived(Math.max(1e-6, ranked[0]?.share ?? 0));
  const golden = $derived((spot ? [...led, ...back] : ranked).some(({ fitted }) => fitted));
  const [had, wanted] = $derived(circuits.done);
  /** The words as the strip tells them: each as a stroke, lit once it has been followed. */
  const strokes = $derived.by(() => { const n = Math.min(words.length, 140); return Array.from({ length: n }, (_, i) => { const some = words.slice(Math.floor((i * words.length) / n), Math.max(Math.floor((i * words.length) / n) + 1, Math.floor(((i + 1) * words.length) / n))); return { lit: some.every(({ position }) => circuits.words.has(position)), at: some.some(({ position }) => position === spot?.position) }; }); });
  const visible = $derived(laid ? laid.columns.slice(drawn[0], drawn[1] + 1).map(({ position }) => position) : []);
  /** The words that something of it came from. */
  const gave = $derived(new Set(!laid || !spot ? [] : [spot.position, ...laid.threads.flatMap(({ kind, since }) => (kind === "look" || kind === "link" ? [since] : []))]));
  const beads = $derived<Bead[]>(laid ? laid.beads.filter(({ position }) => visible.includes(position)) : []);
  const names = $derived(laid ? laid.stands.filter(({ name }) => name !== null) : []);
  const byPosition = $derived(new Map(words.map((one) => [one.position, one])));
  const spokenOf = $derived(!spot ? "" : `${spot.layer === null ? titled : `${titled}, layer ${spot.layer}`}. ${led.slice(0, 3).map((node) => `${called(node).text}, ${share(node.flow)}`).join(". ")}`);
</script>

{#snippet line(node: CircuitNode)}
  {@const key = `${node.unit}@${node.position}`}
  {@const own = called(node)}
  {@const now = term(node.unit)}
  {@const toward = node.pole === "-" ? -1 : 1}
  {@const at = spot && node.position !== spot.position ? readAt(node.position) : ""}
    <UnitRow unit={node.unit} kind={node.kind} fitted={node.fitted} late={(node.index % 7) * 0.5} text={own.text} sure={own.sure} tint={tintOf(node)} at={at || null} share={Math.abs(node.flow) / rowsMost} told="{share(Math.abs(node.flow))}{node.flow < 0 ? ', against it' : ''}" amount={now ? (now.ablate ? "silenced" : amount(now.alpha)) : null}
      over={over === key} held={unit === key} onover={(on) => { over = on ? key : over === key ? null : over; }} onclick={() => { unit = unit === key ? null : key; }} />
    {#if unit === key}
      {@const reads = looksOf(node).filter(({ position }) => readAt(position)).slice(0, 4)}
      <div class="hand" transition:expand>
        <p>{share(Math.abs(node.flow))} {node.flow < 0 ? "against it" : "of what raised it"}.{#if reads.length}&nbsp;It read {#each reads as { position }, i (position)}{i ? (i === reads.length - 1 ? " and " : ", ") : ""}“{readAt(position)}”{/each}.{/if}</p>
        {#if canPush(node.kind) && !now?.ablate}<Dial snug value={toward * (now?.alpha ?? 0)} min={-UNIT_PUSH_MAX} max={UNIT_PUSH_MAX} step={0.5} start={3} ends={["Less", "More"]} name="Less or more of this" amount={amount(now?.alpha ?? 0)} tint={tintOf(node)} onset={(value) => setTerm(node.unit, toward * value)} />{/if}
        <div class="does">
          <button type="button" aria-pressed={now?.ablate ?? false} onclick={() => setUnitTerm(node.unit, now?.ablate ? null : { ablate: true, alpha: 1 })}>{now?.ablate ? "Silenced" : "Silence it"}</button>
          <button type="button" onclick={() => openNeuron(node.unit, node.pole)}>Look closer</button>
          {#if now}<button type="button" class="go" in:fadeIn onclick={ontry}>Try it</button>{/if}
        </div>
      </div>
    {/if}
{/snippet}
{#snippet several(title: string, nodes: readonly CircuitNode[])}
  <!-- (What is known of it at once stands there first. Where the rest takes a place, it comes to light there: no row goes across another.) -->
  <div class="rows"><h3>{title}</h3>{#each nodes as node, i (i)}{#key `${node.unit}@${node.position}`}<div class="row" class:dim={unit !== null && unit !== `${node.unit}@${node.position}`} data-key="{node.unit}@{node.position}" style:--own={tintOf(node)} in:fadeIn={{ duration: 320 }}>{@render line(node)}</div>{/key}{/each}</div>
{/snippet}

<section class="circuits" class:narrow class:lying>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div bind:this={host} class="map" class:at={spot !== null} class:dragging class:hand={pointed !== null} style:width="{mw}px" style:height="{mh}px" role="application" tabindex="0" aria-label="{chatOr('The words of the answer', 'The words the model wrote')} and what led to each. Left and right go from word to word, up and down through the layers of one."
    onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onpointerleave={() => { pointed = null; over = null; }} onwheel={wheel} onkeydown={keys}>
    <p class="sr-only" aria-live="polite">{spokenOf}</p>
    <River bind:scene stage={threads} edge={{ left: 0, top: place.top, right: place.w - mw, bottom: h - mh }} />
    <div class="over">
      <div bind:this={ground} class="ground">
        {#if question && words.length}
          <p bind:this={bubble} class="asked" data-catch={raw ? undefined : ""} class:plain={raw} class:back={spot !== null} use:hung={"asked"} in:fadeIn>{#if asks.length}{#each asks as { position, text } (position)}<span data-p={position} class:gave={spot !== null && read.has(position)}>{text}</span>{/each}{:else}{question.length > 420 ? `…${question.slice(-420)}` : question}{/if}</p>
        {/if}
        {#each visible as position (position)}
          {@const own = byPosition.get(position)}
          {#if own}
            <span class="word" class:waits={!circuits.words.has(position) || shades.has(position)} class:open={spot?.position === position && spot.layer === null} class:own={spot?.position === position} class:back={spot !== null && spot.position !== position} class:over={pointed?.box?.position === position && pointed.box.layer === null} use:hung={`w:${position}`} in:fadeIn><b>{own.text}</b></span>
            {#if own.read}<span class="read" class:back={spot !== null && !gave.has(position)} use:hung={`r:${position}`} in:fadeIn><b>{own.read}</b></span>{/if}
          {/if}
        {/each}
        {#each beads as bead (bead.key)}
          <span class="bead" class:open={bead.open} class:back={spot !== null && spot.position !== bead.position} class:over={pointed?.box?.position === bead.position && pointed.box.layer === bead.layer} style:--own={depthTint(depth(bead.layer))} style:width="{bead.w}px" use:hung={`b:${bead.key}`} in:fadeIn={comes(bead.y, 120)} out:fadeOut><b data-catch>{bead.text}</b></span>
        {/each}
        {#each names as { key, node, name } (key)}<span class="name" class:dim={(over ?? unit) !== null && (over ?? unit) !== key} style:width="{name!.w}px" use:hung={`n:${key}`} in:fadeIn={{ delay: 140 }} out:fadeOut><b>{name!.text}</b></span>{/each}
      </div>
    </div>
    {#if tip}<div class="tip" data-catch class:below={tip.y < 46} style:left="{clamp(tip.x, 110, mw - 110)}px" style:top="{tip.y}px" in:fadeIn={{ duration: 120 }}><b>{tip.text}</b><span>{tip.more}</span></div>{/if}
    {#if answer && lens && !needs && !words.length}<div class="wait"><Waits what="{genStatus.active ? 'Waiting for' : 'Reading'} the {piece}" /></div>{/if}
    {#if words.length}
      <div class="way keep" style:height="{foot}px" style:padding-bottom="{under}px" in:fadeIn>
        <!-- (For a keyboard there are the arrow keys, on the map.) -->
        <div class="strip" class:whole={window_[0] < 0.01 && window_[1] > 0.99} style:width="{Math.min(words.length * (narrow ? 7 : 9), mw - (narrow ? 60 : 190))}px" aria-hidden="true" onpointerdown={along_} onpointermove={along_}>
          {#each strokes as { lit, at }, i (i)}<i class:lit class:at class:in={(i + 0.5) / strokes.length >= window_[0] && (i + 0.5) / strokes.length <= window_[1]}></i>{/each}
        </div>
        {#if !narrow}<div class="near"><IconButton icon="minus" label="Farther (−)" onclick={() => zoomBy(1 / 1.25)} /><IconButton icon="plus" label="Nearer (+)" onclick={() => zoomBy(1.25)} /></div>{/if}
      </div>
    {/if}
  </div>

  <div class="panel" class:alone={!answer || !lens} bind:this={panel_} style:top="{narrow && !lying && answer && lens ? mh : 0}px" style:width={answer && lens ? `${panel}px` : "100%"} style:padding-inline="{lying ? 24 : margin}px {outer}px">
    {#if !answer}
      <div class="body"><h2>Nothing to follow yet</h2><p class="lead">{chatOr("Ask something. Each word of the answer appears here with the words and neurons that led to it.", "Write something and press Continue. Each word the model writes appears here with the words and neurons that led to it.")}</p><button type="button" class="dw-button" onclick={() => setSimpleSurface("chat")}>{chatOr("Ask something", "Start writing")}</button></div>
    {:else if !lens}
      <div class="body"><h2>No lens yet</h2><p class="lead">What led to a word is followed back through a lens. There is none for this model here yet. How hard its neurons fired can be seen without one.</p><button type="button" class="dw-button" onclick={() => setSimpleSurface("neurons")}>See its neurons</button></div>
    {:else if needs}
      <div class="body"><ReadingData /></div>
    {:else if spot || pressed}
      <header>
        <div class="top"><h2 aria-label={titled}><span use:sheet.says={titled}></span></h2><div class="ends"><IconButton icon="left" label="The word before (←)" disabled={!spot || words[0]?.position === spot.position} onclick={() => step({ word: -1 })} /><IconButton icon="right" label="The word after (→)" disabled={!spot || words.at(-1)?.position === spot.position} onclick={() => step({ word: 1 })} /><IconButton icon="close" label="Close (Esc)" onclick={() => show(null)} /></div></div>
        <p>{stands}{traced ? ` · ${percent(traced.box.probability)}` : ""}</p>
      </header>
      <div class="body">
        {#if got?.error}<p class="lead">{got.error}</p>
        {:else}
          {#if led.length}{@render several("What led to it", led)}{/if}
          {#if back.length && got?.value}{@render several("What held it back", back)}{/if}
          {#if !got?.value}<div class="rows"><Waits what="Following it back" /></div>
          {:else}<p class="rest" in:fadeIn>{share(got.value.parts.neurons)} came from neurons and {share(got.value.parts.attention)} from earlier words. {got.value.seen > got.value.nodes.length ? `Another ${(got.value.seen - got.value.nodes.length).toLocaleString("en-US")} neurons each did less.` : ""}</p>{/if}
          {#if golden}<WhyGold among />{/if}
        {/if}
      </div>
    {:else}
      {#if answers.length > 1 || answer.thinks}
        <header>
          {#if answers.length > 1}<div class="top"><h2 aria-live="polite">{raw ? "Text" : "Answer"} {nth + 1} of {answers.length}</h2><div class="ends"><IconButton icon="left" label="The {piece} before" disabled={nth === 0} onclick={() => turnTo(nth - 1)} /><IconButton icon="right" label="The {piece} after" disabled={nth === answers.length - 1} onclick={() => turnTo(nth + 1)} /></div></div>{/if}
          {#if answer.thinks}<div class="part"><Segmented label="What to follow" options={PARTS} value={answer.thinking ? "thinking" : "answer"} onchange={(to) => turnTo(nth, to === "thinking")} /></div>{/if}
        </header>
      {/if}
      <div class="body">
        <p class="lead">Each word rises through {layers} layers. Beside it stand the neurons that pushed for it. Press a word to see what led to it.</p>
        {#if circuits.error}<div class="lead"><p>{circuits.error}</p><button type="button" class="dw-button" onclick={() => circuits.again()}>Try again</button></div>{/if}
        {#if ranked.length}
          <div class="rows" in:fadeIn><h3>Did the most in this {piece}{#if had < wanted}<span class="so-far" out:fadeOut>{had} of {wanted} words</span>{/if}</h3>
            {#each ranked as one, i (i)}
              {@const own = called(one)}
              {#key `${one.unit}${one.pole ?? ""}`}<div class="row" in:fadeIn={{ duration: 320 }}><UnitRow unit={one.unit} kind={one.kind} fitted={one.fitted} text={own.text} sure={own.sure} tint={tintOf(one)} share={one.share / mainMost} told="{percent(one.share)} of what raised its words" over={all === one.unit} onover={(on) => { all = on ? one.unit : all === one.unit ? null : all; }} onclick={() => { all = null; const own_ = byPosition.get(one.words[0].position); if (own_) { show({ position: own_.position, layer: null, id: own_.id }); unit = `${one.unit}@${own_.position}`; } }} /></div>{/key}
            {/each}
          </div>
        {:else if words.length && had < wanted && !circuits.error}<div class="rows"><Waits what="Following the words back" /></div>
        {/if}
        {#if golden}<WhyGold among />{/if}
      </div>
    {/if}
  </div>
</section>

<style>
  .circuits { position: absolute; inset: 0; }
  .map { position: absolute; left: 0; top: 0; outline: 0; cursor: grab; touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .map.hand { cursor: pointer; }
  .map.dragging { cursor: grabbing; }
  /* (Once a word is open, that is where the keys are, and it is seen.) */
  .map:focus-visible:not(.at)::after { content: ""; position: absolute; inset: 6px; border-radius: var(--r-row); box-shadow: 0 0 0 2px var(--tint); pointer-events: none; }
  .over { position: absolute; inset: 0; overflow: hidden; pointer-events: none; -webkit-mask-image: linear-gradient(to right, transparent, #000 30px calc(100% - 44px), transparent); mask-image: linear-gradient(to right, transparent, #000 30px calc(100% - 44px), transparent); }
  .ground { position: absolute; left: 0; top: 0; width: 0; height: 0; transform-origin: 0 0; }
  .ground > * { position: absolute; left: 0; top: 0; margin: 0; white-space: pre; transition: opacity var(--glide) var(--ease), color var(--glide) var(--ease); }
  /* (Each hangs from the place it is told of.) */
  .word b, .read b { position: absolute; translate: -50% -50%; font: inherit; transition: inherit; }
  .bead b, .name b { position: absolute; translate: 0 -50%; width: 100%; font: inherit; }
  .word { color: var(--ink); font: 500 16.5px/24px var(--text); }
  .word b { padding: 0 7px; border-radius: 8px; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .word.waits { color: var(--ink3); }
  .word.back { color: var(--ink3); }
  .word.over b { background: color-mix(in oklab, var(--tint) 18%, transparent); }
  .word.own { color: var(--ink); }
  .word.open b { background: var(--tint); color: var(--paper); }
  .read { color: var(--ink2); font: 500 13px/18px var(--text); }
  .read.back { color: var(--ink3); }
  .bead b { box-sizing: border-box; border-radius: 10px; background: color-mix(in oklab, var(--own) 10%, color-mix(in oklab, var(--paper) 92%, transparent)); color: color-mix(in oklab, var(--own) 34%, var(--ink)); font: 500 13px/20px var(--text); text-align: center; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .bead.back b { background: color-mix(in oklab, var(--paper) 90%, transparent); color: var(--ink3); }
  .bead.over b { background: color-mix(in oklab, var(--own) 30%, var(--paper)); color: var(--ink); }
  .bead.open b { background: color-mix(in oklab, var(--own) 88%, var(--ink)); color: var(--paper); }
  .name { color: var(--ink); font: 500 13.5px/19px var(--text); }
  /* (There are many of them, and each is a word to be read.) */
  .bead b::after { opacity: var(--in-picture, 0.55); }
  .name b { box-sizing: border-box; overflow: hidden; padding: 0 8px; border-radius: 9px; background: color-mix(in oklab, var(--paper) 91%, transparent); text-align: center; text-overflow: ellipsis; }
  .name.dim { color: var(--ink3); }
  .asked { box-sizing: border-box; width: max-content; max-width: 200px; padding: 9px 14px; border-radius: 18px; background: color-mix(in oklab, var(--tint) 13%, var(--wash)); color: var(--ink); font: 400 15px/22px var(--text); white-space: pre-wrap !important; overflow-wrap: anywhere; }
  .asked.plain { padding: 0; background: none; }
  .asked span { transition: color var(--glide) var(--ease); }
  .asked.back span:not(.gave) { color: color-mix(in oklab, var(--ink3) 80%, var(--ink)); }
  .tip { position: absolute; z-index: 5; display: grid; justify-items: center; max-width: 280px; padding: 6px 12px 7px; translate: -50% -100%; border-radius: 13px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(16px); backdrop-filter: blur(16px); text-align: center; pointer-events: none; }
  .tip.below { translate: -50% 34px; }
  .tip b { max-width: 100%; overflow-wrap: anywhere; color: var(--ink); font: 600 14px/19px var(--text); text-wrap: balance; }
  .tip span { color: var(--ink2); font: 500 13px/17px var(--text); font-variant-numeric: tabular-nums; }
  .wait { position: absolute; left: 50%; top: 46%; width: 268px; translate: -50% -50%; }
  .way { position: absolute; left: 0; right: 0; bottom: 0; box-sizing: border-box; display: grid; place-items: center; cursor: default; }
  .strip { display: flex; align-items: center; height: 100%; cursor: pointer; touch-action: none; transition: opacity var(--glide) var(--ease); }
  .strip.whole { opacity: 0; pointer-events: none; }
  .strip i { flex: 1; min-width: 0; height: 3px; margin: 0 1px; border-radius: 1.5px; background: color-mix(in oklab, var(--ink) 13%, transparent); transition: background-color var(--glide) var(--ease), height var(--glide) var(--ease); }
  .strip .lit { background: color-mix(in oklab, var(--ink) 26%, transparent); }
  .strip .in { height: 5px; background: color-mix(in oklab, var(--tint) 45%, transparent); }
  .strip .in.lit { background: var(--tint); }
  .strip .at { height: 13px; background: var(--ink); }
  .near { position: absolute; right: 22px; display: flex; gap: 2px; }
  .near :global(.icon) { background: none; }

  .panel { position: absolute; right: 0; top: 0; bottom: 0; display: flex; flex-direction: column; gap: 10px; padding-top: 4px; }
  header { flex: none; display: grid; gap: 4px; }
  .top { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; }
  .ends { flex: none; display: flex; gap: 6px; margin: -4px -8px 0 0; }
  h2 { min-width: 0; margin: 0; color: var(--ink); font: 600 26px/32px var(--display); letter-spacing: -0.012em; overflow-wrap: anywhere; }
  header p { margin: 0; color: var(--ink2); font: 500 15px/22px var(--text); font-variant-numeric: tabular-nums; }
  .part { margin: 6px 0 8px -4px; }
  .body { container-type: inline-size; flex: 1; min-height: 0; margin: 0 -10px; padding: 12px 10px 32px; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; -webkit-mask-image: linear-gradient(transparent, #000 12px calc(100% - 32px), transparent); mask-image: linear-gradient(transparent, #000 12px calc(100% - 32px), transparent); }
  /* (With nothing on the map, what there is to say stands in the middle, as in the loom.) */
  .alone { align-items: center; justify-content: center; }
  .alone .body { flex: none; box-sizing: border-box; width: min(440px, 100%); margin: 0 0 6vh; padding-block: 12px; -webkit-mask-image: none; mask-image: none; text-align: center; }
  .alone .lead { margin-bottom: 22px; text-wrap: balance; }
  .lead, .rest { margin: 0 0 26px; color: var(--ink2); font: 400 16px/26px var(--text); text-wrap: pretty; }
  .lead p { margin: 0 0 14px; }
  .body h2 { margin-bottom: 8px; }
  .rows { margin-bottom: 26px; }
  h3 { display: flex; justify-content: space-between; gap: 12px; margin: 0 0 8px; color: var(--ink2); font: 600 14px/20px var(--text); }
  .so-far { color: var(--ink3); font-weight: 500; font-variant-numeric: tabular-nums; }
  .rows :global(.unit) { width: calc(100% + 20px); margin: 0 -10px; }
  .row { transition: opacity var(--glide) var(--ease); }
  .row.dim { --ink: var(--ink3); --ink2: var(--ink3); }
  .row.dim :global(:is(.mark, .bar)) { opacity: 0.5; }
  .hand { display: grid; gap: 10px; padding: 2px 0 18px 28px; }
  .hand p { margin: 0; color: var(--ink2); font: 400 15px/23px var(--text); text-wrap: pretty; }
  .does { display: flex; flex-wrap: wrap; gap: 8px; }
  .does button { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--own) var(--much), var(--ground, var(--wash))); color: var(--ink); font: var(--type-control); cursor: pointer; }
  .does button[aria-pressed="true"] { background: color-mix(in oklab, var(--own) 30%, var(--paper)); }
  .does .go { background: var(--ink); color: var(--paper); }
  @container (max-width: 480px) { .hand { padding-left: 0; } }
</style>
