<script lang="ts" module>
  /** What the workbench adds to it (Technical): it is drawn in lines, its text just as it was written with the numbers of
      each answer, and these are done with it there. */
  export interface Bench {
    /** What goes on from here, in the order it is wanted in. */
    kids: (id: string) => readonly string[];
    /** What follows these is folded away. */
    folded: ReadonlySet<string>;
    /** Those that were looked for, or null; and the words they were found by, in small letters. */
    found: ReadonlySet<string> | null;
    words: string;
    /** Those that are to be compared. */
    picked: ReadonlySet<string>;
    /** Something more that is told of an answer, as what a probe reads in it. */
    reading: (node: LoomNodeJSON) => string | null;
    look: (id: string, raw: number, thought: boolean) => void;
    menu: (id: string, at: { x: number; y: number }) => void;
    pick: (id: string) => void;
    find: () => void;
    open: () => void;
  }
</script>

<script lang="ts">
  // The loom: a conversation and every way it could have gone, as the water runs. Answers that begin alike are one stream
  // up to the word they part at, and each way on is as wide as the model thought it likely. The way that is being read is
  // the chat's: what is chosen here is what stands there. It is laid out as a map; made round it is all of it on one ball
  // (`round`), to be turned until what is looked for is at the front.
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { Icon, IconButton, Soft, fadeIn, fadeOut, reducedMotion, rise } from "@stdlogits/logprob";
  import type { LoomNodeJSON, LoomTreeJSON } from "../../lib/types";
  import { formatSteeringSummary } from "../../lib/simple/wordReplace";
  import { percent } from "../../lib/simple/word";
  import { stripped, type Place } from "../../lib/simple/place";
  import { loomRun } from "../../lib/stores/loomWay.svelte";
  import { Ball } from "../../lib/loom/ball";
  import { Camera, LEAST } from "../../lib/loom/camera";
  import { FULL, LINE, OFF, UNDER, bywayOf, byways, columnAt, headed, labels, lineAt, lineOf, partsOf, passages, piecesOf, place as placed, settled, streamOf, undecided, wordAt, type Bounds, type Byway, type Knot, type Label, type Line, type Passage, type Run, type Spot, type Word } from "../../lib/loom/delta";
  import { TOKENS, held, progress, swap, ways, write, writing, type Start } from "../../lib/loom/ways.svelte";
  import { along, clamp, evenly, longOf, smooth, type Point } from "../../lib/river/courses";
  import { lines, threads, type Course, type Scene } from "../../lib/river/stage.svelte";
  import River from "../../lib/river/River.svelte";
  import { look as looks } from "../../lib/look.svelte";
  import { chatLog, chatOr, effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { currentLoomTreeSnapshot, loomDelete, loomNavigate, loomNodeIntersectsGeneration, loomNote, loomStar, loomTree, refreshLoomTree } from "../../lib/stores/loom.svelte";
  import { endsWell, upTo } from "../../lib/ends";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { madeIn } from "../../lib/units";
  import { apiTree } from "../../lib/runtime/services";
  import { closeWordReading, openWordReading, setSimpleSurface, simpleUi } from "../../lib/stores/mode.svelte";
  import { crossing, reaches, solid, wordsIn, type Placed, type Stand } from "../../lib/writing/crossing";
  import Find from "./Find.svelte";
  import Fork from "./Fork.svelte";

  let { place, round = false, foot, beside = false, bench = null }: {
    place: Place;
    /** On a ball instead of a map. */
    round?: boolean;
    /** How much of the bottom the field takes. */
    foot: number;
    /** A reading stands beside it. */
    beside?: boolean;
    bench?: Bench | null;
  } = $props();
  const exact = $derived(bench !== null);

  let host: HTMLElement, ground = $state.raw<HTMLElement | null>(null), scene = $state.raw<Scene | null>(null);
  const cam = new Camera();

  // ---- the conversation, as passages ---------------------------------------------------------------

  const WIDE = 420;
  let pen: CanvasRenderingContext2D | null = null, face = $state(0);
  /** How wide a piece of text is in a passage's type. A new one once the fonts are in, so nothing measured before is kept. */
  const measure = $derived.by(() => { void face; pen ??= document.createElement("canvas").getContext("2d")!; const own = pen; own.font = `400 16px ${getComputedStyle(document.documentElement).getPropertyValue("--text") || "sans-serif"}`; return (text: string) => own.measureText(text).width; });
  const run = $derived<Run>(round ? "across" : loomRun(place));
  /** Down one column: how far from the window's edge it begins. */
  const COLUMN = 34, wide = $derived(run === "down" ? Math.min(520, place.w - 36 - COLUMN) : place.narrow ? Math.min(WIDE, place.w - 2 * 34) : WIDE);
  const margin = $derived(Math.max(18, (place.w - wide - COLUMN) / 2));
  /** How many lines of a passage stand one under another before it goes on beside itself: three ways of an answer can be seen at once. */
  const rows = $derived(clamp(Math.floor((place.h - 330) / LINE), 7, 12));

  /** Every passage in full, or by its beginning and its end; and those that are the other way about. */
  const KEPT = "drowse.loom.whole";
  let whole = $state(globalThis.localStorage?.getItem(KEPT) !== "no"), opened = $state.raw<ReadonlyMap<string, boolean>>(new Map());
  function inFull(on: boolean): void { whole = on; opened = new Map(); localStorage.setItem(KEPT, on ? "yes" : "no"); if (inHand) { const { key } = inHand; void tick().then(() => { const one = laid.keys.get(key); if (one) bring(one); }); } }
  const folded = (one: Passage): boolean => one.lines.some(({ at }) => at < 0);
  function fold(one: Passage): void { grip = one.key; opened = new Map([...opened, [one.key, folded(one)]]); if (run === "across") { const { key } = one; void tick().then(() => { const now = laid.keys.get(key); if (now) bring(now); }); } }
  const words = new WeakMap<LoomNodeJSON, Word[]>();
  type Row = { text: string; id?: number | null; token_id?: number | null; tokenId?: number | null; logprob?: number | null; odds?: { id: number; text: string; logprob: number }[] | null; top_alts?: { id: number; text: string; logprob: number }[] | null; topAlts?: { id: number; text: string; logprob: number }[] | null; raw_index?: number | null; rawIndex?: number | null };
  const word = (row: Row): Word => {
    const id = row.token_id ?? row.tokenId ?? null, list = row.odds?.length ? row.odds : row.top_alts ?? row.topAlts ?? [], own = id !== null ? row.odds?.find((one) => one.id === id)?.logprob : undefined, p = own ?? row.logprob;
    return { id, text: row.text, p: typeof p === "number" ? Math.min(1, Math.exp(p)) : null, raw: row.raw_index ?? row.rawIndex ?? null, others: list.filter((one) => one.id !== id).slice(0, 6).map(({ id: other, text, logprob }) => ({ id: other, text, p: Math.exp(logprob) })) };
  };
  const steering = (node: LoomNodeJSON) => (node.applied_steering ?? node.recipe?.steering ?? "").trim();

  /** All of it is one text that the model goes on with. */
  const base = $derived(effectiveRawMode());
  const tree = $derived.by(() => {
    const root = loomTree.root_id, live = writing(), knots = new Map<string, Knot>();
    if (!root) return { first: [], all: [], byKnot: new Map<string, Passage>() };
    for (const [id, node] of loomTree.nodes) {
      if (id === root) continue;
      let own: Word[] | null = null;
      const all = (thoughts: readonly Row[] | null | undefined, said: readonly Row[]): Word[] => [...(thoughts ?? []).map((row) => ({ ...word(row), thought: true })), ...said.map(word)];
      if (live?.id === id) own = all(live.thoughts, live.tokens);
      else if (node.role === "assistant" && (node.tokens?.length || node.thinking_tokens?.length)) { own = words.get(node) ?? null; if (!own) words.set(node, (own = all(node.thinking_tokens, node.tokens ?? []))); }
      knots.set(id, { id, up: node.parent_id, role: node.role, text: node.text, words: own, name: node.role_label?.trim() || null, steered: steering(node) || null, starred: node.starred, note: node.notes ?? "", live: live?.id === id, runs: base });
    }
    return passages(knots, (id) => (bench ? (bench.folded.has(id) ? [] : bench.kids(id)) : loomTree.children_of.get(id) ?? []), root, new Set(loomTree.activePath), exact);
  });
  interface About { text: string; as?: "by" | "by made" | "pick" | "note" }
  /** What stands over a passage: whose it is, how likely it was, what steered it, its numbers, a note. */
  function about(one: Passage, after = 0): About[] {
    const out: About[] = [], say = (text: string | false | null | undefined, as?: About["as"]) => { if (text) out.push({ text, as }); }, hidden = away(one);
    say(bench && one.ends.some((id) => bench.picked.has(id)) && "Comparing", "pick");
    say(one.name);
    say(one.thought && "Thinking");
    say(one.share !== null && percent(one.share));
    say(after > 0 && `${after} more after it`);
    say(hidden > 0 && `${hidden} folded after it`);
    say(one.steered && upTo(formatSteeringSummary(one.steered), 48), one.steered && madeIn(one.steered, sessionState.info?.architecture) ? "by made" : "by");
    if (one.numbers) {
      const end = one.kids.length && !one.ends.length ? null : endOf(one), own = end ? node(end) : null, seed = own?.recipe?.sampling?.seed ?? own?.recipe?.seed;
      say(one.words.some(({ id }) => id !== null) && (one.from ? (one.from + 1 === one.to ? `token ${one.to}` : `tokens ${one.from + 1}–${one.to}`) : `${one.to} ${one.to === 1 ? "token" : "tokens"}`));
      say(one.ends.length > 1 && `×${one.ends.length}`);
      say(own?.mean_logprob != null && `perplexity ${Math.exp(-own.mean_logprob).toFixed(2)}`);
      say(own && seed != null && `seed ${seed}`);
      say(own && bench?.reading(own));
    }
    say(one.note && upTo(one.note, 48), "note");
    return out;
  }
  let chosen = $state<string | null>(null);
  /** The answer that is being written. */
  const busy = $derived(writing()?.id ?? null);
  /** How many lines of it there will likely be, going by the answers before it, and how many there may be. */
  const ahead = $derived.by((): readonly [number, number] => busy === null ? [0, 0] : untrack(() => {
    const most = progress() ? Math.ceil((TOKENS[ways.long] * 36) / wide) + 1 : Infinity;
    const long = [...loomTree.nodes.values()].flatMap(({ id, role, text }) => (role === "assistant" && id !== busy && text ? [text.split("\n").reduce((sum, some) => sum + Math.max(1, Math.ceil(measure(some) / wide)), 0)] : [])).sort((a, b) => a - b);
    return [Math.min(most, long[long.length >> 1] ?? 2), most];
  }));
  const laid = $derived.by((): { all: Passage[]; box: Bounds; keys: Map<string, Passage> } => {
    const { all, ...box } = placed(tree, { run, wide, rows, ahead, measure, over: (one) => about(one).map(({ text }) => text), whole, opened, picked: chosen });
    return { all: [...all], box, keys: new Map(all.map((one) => [one.key, one])) };
  });
  const empty = $derived(tree.all.length === 0);
  /** Nothing is being written, and nothing is about to be. */
  let resting = $state(true);
  $effect(() => { if (busy !== null || progress()) { resting = false; return; } const soon = setTimeout(() => { resting = true; ways.asked = 0; }, 700); return () => clearTimeout(soon); });
  /** Words are on their way here from their page: until they are there the way they are of is alone. */
  let alone = $state(crossing.on && !untrack(() => round));
  if (crossing.on) crossing.landed(() => { alone = false; });
  /** From near by, and while nothing is being written: the words the model nearly wrote, wherever there is room for them under what it did write. */
  let detail = $state(true);
  const nearly = $derived(!exact && !round && !alone && detail && resting && laid.all.length ? byways(laid.all, run, { wide, measure }) : []), bywaysOf = $derived.by(() => { const own = new Map<string, Byway[]>(); for (const way of nearly) own.set(way.one.key, [...(own.get(way.one.key) ?? []), way]); return own; });

  /** The passage in hand: what "go on", "cut" and the rest are about. */
  const inHand = $derived.by((): Passage | null => {
    const own = chosen ? laid.keys.get(chosen) : null;
    if (own) return own;
    const end = loomTree.active_node_id ? tree.byKnot.get(loomTree.active_node_id) : null;
    return end ?? laid.all.findLast(({ on }) => on) ?? null;
  });
  let over = $state<{ key: string; word: number | null; /** A word it nearly wrote. */ way?: Byway | null } | null>(null);
  /** A word in the middle of it to go on from: what comes after it would be written anew. */
  let from = $state<{ key: string; n: number } | null>(null);
  const parted = $derived(from && inHand?.key === from.key && inHand.words[from.n]?.raw != null ? from.n : null);
  /** What else could have stood at that word is up. */
  let asking = $state(false);
  $effect(() => { if (parted === null || genStatus.active) asking = false; });
  let wanted = $state.raw<ReadonlySet<string> | null>(null), finding = $state(false), said = $state("");
  const searched = $derived(bench ? bench.words : said);
  const sought = $derived(bench?.found ? new Set(tree.all.filter(({ knots }) => knots.some((id) => bench.found!.has(id))).map(({ key }) => key)) : wanted);

  // ---- what can be done from here --------------------------------------------------------------------

  const node = (id: string) => loomTree.nodes.get(id) ?? null;
  /** Of the answers that run through a passage, the one that is read: what is written from there is written as it was. */
  const knotOf = (one: Passage): string => one.knots.find((id) => loomTree.activePath.includes(id)) ?? one.knots[0];
  /** The answer that a passage ends, on the way that is read if there are several. */
  const endOf = (one: Passage): string | null => one.ends.find((id) => loomTree.activePath.includes(id)) ?? one.ends[0] ?? null;
  const finished = (one: Passage): boolean => { const end = endOf(one), own = end ? node(end) : null; return one.role === "assistant" && one.ends.length === one.knots.length && Boolean(own) && own!.finish_reason !== "length" && own!.finish_reason !== "cancelled"; };
  function startOf(one: Passage): Start | null {
    if (one.live) return null;
    if (one.role === "user") return { kind: "answer", parent: one.ends[0] };
    const up = node(one.knots[0])?.parent_id;
    if (finished(one)) return up ? { kind: "answer", parent: up } : null;
    const last = one.words.findLast(({ raw, id }) => raw !== null && id !== null);
    return last ? { kind: "on", node: knotOf(one), raw: last.raw!, token: last.id! } : up ? { kind: "answer", parent: up } : null;
  }
  $effect(() => {
    const one = inHand;
    const at = one && parted !== null ? one.words[parted] : null;
    held.from = !one ? null : at ? { kind: "on", node: knotOf(one), raw: at.raw!, token: at.id! } : startOf(one);
    held.part = at !== null;
    held.whole = one && !at ? finished(one) : false;
    held.asks = one?.role === "user";
    held.ends = tree.all.filter((own) => !own.kids.length && !own.live && !finished(own)).map(startOf).filter((start): start is Start => start !== null);
    simpleUi.loomFocusNodeId = one ? endOf(one) : null;
  });
  held.follow = () => { following = true; fresh = false; };
  $effect(() => { held.far = near < 0.5; });
  onDestroy(() => { held.from = null; held.ends = []; held.follow = null; held.part = held.far = false; });

  /** The end of the way through a passage: where it was left off last, else on along the first of each. */
  const last = new Map<string, string>();
  $effect(() => { const id = loomTree.active_node_id, one = id ? tree.byKnot.get(id) : null; if (id) for (let up = one ?? null; up; up = up.up) last.set(up.key, id); });
  function leafOf(one: Passage): string | null {
    const known = last.get(one.key);
    if (known && loomTree.nodes.has(known)) return known;
    let own: Passage = one;
    while (!own.ends.length || own.kids.length) { const next: Passage | undefined = own.kids.reduce<Passage | undefined>((best, kid) => (!best || (kid.share ?? 1) > (best.share ?? 1) ? kid : best), undefined); if (!next) break; own = next; }
    return own.ends[0] ?? null;
  }
  let later: string | null = null;
  async function follow(one: Passage): Promise<void> {
    if (one.on) return;
    const leaf = leafOf(one);
    if (!leaf || leaf === loomTree.active_node_id) return;
    // (While something is being written the chat stays with it; it comes over when that is done.)
    if (genStatus.active) later = leaf; else await loomNavigate(leaf);
  }
  $effect(() => { if (!genStatus.active && later) { const to = later; later = null; if (loomTree.nodes.has(to)) untrack(() => void loomNavigate(to)); } });

  function choose(one: Passage, look = true, n: number | null = null): void {
    chosen = one.key;
    from = null;
    noting = false;
    // (Down one column the way that is read is the column: it has first to be laid anew.)
    if (look) { if (run === "down" && !one.on) coming = one.key; else bring(one, n); }
    void follow(one);
  }
  /** How wide the line of figures over what is in hand is: its card is at least that. */
  let figures = $state(0);
  $effect(() => { void inHand; void chosen; void run; void seen; void (near > 0.02); void tick().then(() => { figures = host?.querySelector<HTMLElement>(".held > .in > .head")?.offsetWidth ?? 0; }); });
  let coming: string | null = null;

  let noting = $state(false), cut = $state<{ tree: LoomTreeJSON; n: number } | null>(null), cutFor = 0;
  async function star(one: Passage): Promise<void> { const id = endOf(one) ?? one.knots[0]; await loomStar(id, !node(id)?.starred); }
  async function note(one: Passage, text: string): Promise<void> { const id = endOf(one) ?? one.knots[0]; if ((node(id)?.notes ?? "") !== text.trim()) await loomNote(id, text.trim()); }
  async function remove(one: Passage): Promise<void> {
    if (one.knots.some(loomNodeIntersectsGeneration)) return;
    const before = currentLoomTreeSnapshot(), count = (own: Passage): number => 1 + own.kids.reduce((sum, kid) => sum + count(kid), 0), n = count(one), up = one.up;
    chosen = up?.key ?? null;
    for (const id of one.knots) if (loomTree.nodes.has(id)) await loomDelete(id);
    if (!before) return;
    cut = { tree: before, n };
    clearTimeout(cutFor);
    cutFor = window.setTimeout(() => { cut = null; }, 9000);
  }
  async function undo(): Promise<void> { const back = cut; cut = null; if (back) { await apiTree.restore(back.tree); await refreshLoomTree(true); } }
  onDestroy(() => { clearTimeout(cutFor); clearTimeout(hold); clearTimeout(settling); });

  // ---- looking at it -----------------------------------------------------------------------------------

  /** The room there is for it: what the header, the field and a reading leave. */
  const room = $derived({ left: Math.max(place.narrow ? 0 : 26, place.shore), top: place.top + 6, right: beside && !place.narrow ? place.read.left - 30 : place.w - place.shore, bottom: beside && place.narrow ? place.read.top - 16 : place.h - foot - 10 });
  const middle = $derived<Point>([(room.left + room.right) / 2, (room.top + room.bottom) / 2]);
  /** What stands at the foot leaves no room beside it for what the loom is looked at with. */
  const crowded = $derived((place.w - (bench ? 680 : place.own + 24)) / 2 < 74);
  let following = false, looked = false;
  /** Nobody has moved it since it was opened: it still fits itself to the room there is. (The field grows a line as the loom comes.) */
  let fresh = true;
  // (What stands at the foot is glass: words end above it, and light goes on under it and comes out on the other side.)
  $effect(() => { if (scene) { scene.floor = null; scene.ceiling = place.top + 4; scene.wall = beside && !place.narrow ? room.right + 14 : null; wake(); } });

  /** Where to look for one column to stand at the window's left, at a zoom. */
  const column = (zoom: number): number => laid.box.left + (middle[0] - margin) / zoom;
  cam.keep = (x, y, zoom) => {
    const { left, top, right, bottom } = laid.box, w = (room.right - room.left) / zoom, h = (room.bottom - room.top) / zoom;
    if (run !== "down") return [clamp(x, left, right), clamp(y, top, bottom), false];
    const least = column(zoom), most = Math.max(least, right - w / 2 + margin / zoom), first = top + (middle[1] - room.top - 40) / zoom, last_ = Math.max(first, bottom - (room.bottom - 34 - middle[1]) / zoom);
    return [clamp(x, least, most), clamp(y, first, last_), true];
  };

  /** Where a passage ends: the last column of a long one, with what goes on from it. */
  const endBox = (one: Passage): Passage => { const { x } = one.columns.at(-1)!; return { ...one, x: one.x + x, w: one.w - x }; };
  const boxOf = (some: readonly Passage[]): Bounds => some.reduce((box, { x, y, w, tall }) => ({ left: Math.min(box.left, x), top: Math.min(box.top, y), right: Math.max(box.right, x + w), bottom: Math.max(box.bottom, y + tall) }), { left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity });
  /** As small as a passage can still be read: ten pixels to the letter. */
  const READS = 0.62;
  /** Look at a part of it: as near as shows all of it, but no nearer than reads well. (While it opens, what stands at its
   *  foot still grows: it is where it belongs at once, and doesn't drift there.) */
  const born = performance.now(), opening = (): boolean => performance.now() - born < 450;
  function frame(box: Bounds, { most = 1, least = LEAST, takes = 0.5, past = 0, end = false }: { most?: number; least?: number; takes?: number; /** How much is left free at the right for what is told of the last of them. */ past?: number; /** What doesn't fit is seen from where it ends. */ end?: boolean } = {}): void {
    if (!Number.isFinite(box.left)) return;
    // (The margin over and under it gives way before the text gets smaller than it should.)
    const pad = place.narrow ? 26 : 64, w = room.right - room.left - 2 * pad - past, high = room.bottom - room.top, h = Math.max(high - 2 * Math.min(pad, 40), Math.min(high - 24, (box.bottom - box.top) * least)), zoom = clamp(Math.min(w / Math.max(60, box.right - box.left), h / Math.max(40, box.bottom - box.top)), least, most);
    const go = { x: (box.left + box.right + past / zoom) / 2, y: (box.top + box.bottom) / 2, zoom, fx: middle[0], fy: middle[1] };
    if (run === "down") { go.zoom = clamp(h / Math.max(40, box.bottom - box.top), least, most); go.x = column(go.zoom); if ((box.bottom - box.top) * go.zoom > h + 2) go.y = box.bottom - h / 2 / go.zoom; if (looked && !opening()) cam.go(go, takes); else cam.set(go); looked = true; wake(); return; }
    // (What doesn't fit is seen from where it begins.)
    if ((box.right - box.left) * zoom > w + 2) go.x = end ? box.right - (w - past) / 2 / zoom : box.left + (w + past) / 2 / zoom;
    if ((box.bottom - box.top) * zoom > h + 2) go.y = end ? box.bottom - h / 2 / zoom : box.top + h / 2 / zoom;
    if (looked && !opening()) cam.go(go, takes); else cam.set(go);
    looked = true;
    wake();
  }
  export function all(): void {
    following = fresh = false;
    if (round) { big = 1; if (tree.first[0]) ball.go(tree.first[0].key); wake(); return; }
    // (Asked for again it goes back to what is being read.)
    const whole = Math.min(1, (room.bottom - room.top - 60) / Math.max(40, laid.box.bottom - laid.box.top));
    if (run === "down" && Math.abs(cam.aim.zoom - whole) < 0.02 && whole < 0.9) { first(); return; }
    // (Read from near by nothing reaches past its own end.)
    const fits = (room.right - room.left - 128) / Math.max(1, laid.box.right - laid.box.left);
    frame(laid.box, { most: 1, past: run === "across" && fits < 0.7 ? 120 : 0 });
  }
  export function find(): void { if (bench) bench.find(); else if (finding) finding = false; else seek(); }
  /** (What was open at a word is put away first.) */
  function seek(): void { asking = false; from = null; finding = true; }
  /** Go to a passage: the one of an answer that has a piece of text in it, or its last. */
  export function go(id: string, text = ""): void {
    const own = tree.all.filter(({ knots }) => knots.includes(id)), at = text.trim().toLowerCase(), one = (at ? own.find((some) => some.text.toLowerCase().includes(at)) : null) ?? tree.byKnot.get(id) ?? own.at(-1);
    if (one && run === "down" && !one.on) choose(one); else if (one) { chosen = one.key; from = null; const i = at ? one.text.toLowerCase().indexOf(at) : -1; bring(one, i < 0 ? null : wordAt(one, i)); }
  }
  /** Look at what is in hand. */
  export function here(): void { if (inHand) bring(inHand); }
  export function zoomTo(zoom: number): void { following = fresh = false; cam.go({ zoom }); wake(); }
  export const looking = (): { zoom: number; x: number; y: number } => { const { zoom, x, y } = cam.now; return { zoom, x, y }; };
  /** Move only as far as it takes to see a passage whole. Where there is no room for all of it: as far as it takes to see its beginning, its `n`th word, or what is being written. */
  function bring(one: Passage, n: number | null = null): void {
    fresh = false;
    if (round) { ball.go(one.key); wake(); return; }
    const aim = cam.aim, z = aim.zoom < READS - 0.05 ? 0.94 : aim.zoom, pad = place.narrow ? 24 : 56, half = [(room.right - room.left) / 2 / z, (room.bottom - room.top) / 2 / z];
    if (run === "down") { const y = one.y + one.h / 2, tall = one.h * z > 2 * half[1] * z - 120; cam.go({ zoom: 1, x: Math.max(column(1), one.x + one.w + 14 - half[0]), y: tall ? one.y + half[1] - 60 : clamp(aim.y, y - half[1] + one.h / 2 + 70, y + half[1] - one.h / 2 - 90), fx: middle[0], fy: middle[1] }); wake(); return; }
    const near = (lo: number, hi: number, at: number, room_: number) => (hi - lo > 2 * (room_ - pad / z) ? lo + room_ - pad / z : clamp(at, hi - room_ + pad / z, lo + room_ - pad / z));
    n ??= one.rides === null ? null : Math.min(one.rides, one.words.length - 1);
    const word = n === null ? null : boxAt(one, n), beside = one.live ? one.columns.at(-1)! : word ? columnAt(one, word.x) : null, part = beside && one.w > 2 * (half[0] - pad / z) ? [one.x + beside.x, one.x + Math.min(one.w, beside.x + wide)] : [one.x, one.x + one.w];
    cam.go({ zoom: z, x: near(part[0] - 20, part[1], aim.x, half[0]), y: near(one.y - 30, one.y + one.tall + (one.live ? 14 : 0), aim.y, half[1]), fx: middle[0], fy: middle[1] });
    wake();
  }
  /** Where the eye goes when the loom is opened: all of it if that reads well, else what is being read and what is about it. */
  function first(): void {
    const one = inHand;
    if (!one) return;
    if (run === "down") { frame(laid.box, { most: 1, least: 1 }); return; }
    const fits = Math.min((room.right - room.left - 128) / Math.max(1, laid.box.right - laid.box.left), (room.bottom - room.top - 80) / Math.max(1, laid.box.bottom - laid.box.top));
    const least = place.w >= 900 ? 0.84 : 0.74;
    if (fits > least) { frame(laid.box, { most: 1 }); return; }
    const about = boxOf([one, ...(one.up ? [endBox(one.up), ...one.up.kids] : []), ...one.kids]);
    // (A text is seen where it ends, as its page is.)
    // (In a low window what a long passage answers is far under its beginning: then it is seen by itself.)
    frame(one.up && one.up.y > about.top + (room.bottom - room.top) / least ? boxOf([one]) : about, { most: 1, least, end: base });
  }
  // From the map to the ball and back every light goes from its place on one to its place on the other.
  const ball = new Ball();
  let was = false, big = $state(1);
  $effect(() => {
    const now = round;
    if (now === was) return;
    was = now;
    untrack(() => {
      following = false;
      if (now) ball.arrange(tree.first); else scene?.glass(null);
      if (inHand) { if (now) ball.go(inHand.key, 0); else if (looked) bring(inHand); }
      if (keysNow) scene?.lay(lay().map((course) => ({ ...course, carried: false })), { seconds: reducedMotion() ? 0.01 : 1.15, swerve: 0.24 });
      wake();
    });
  });
  $effect(() => { const w = room.right - room.left, h = room.bottom - room.top; ball.cx = middle[0]; ball.cy = middle[1]; ball.r = Math.max(110, Math.min(h * 0.455, w * 0.455)) * big; untrack(() => { if (round) { redraw = true; wake(); } }); });
  // The first look, once there is something to look at; and later what the eye follows: ways that are being written.
  $effect(() => { if (!empty && !looked) untrack(first); });
  // (An answer to something that was asked from here, too. Of several ways it is the first that is gone to: whoever then looks at something else isn't called back by the next.)
  $effect(() => { if (busy !== null) untrack(() => { if (!progress()) following = true; }); });
  // Everything finds a new place when something comes to it or goes, and what is being read stays where it is on the screen.
  let grip: string | null = null, gone = false;
  $effect(() => {
    const { all: now, keys } = laid;
    untrack(() => {
      const one = [now.find((own) => own.live || own.rides !== null), grip === null ? null : keys.get(grip), inHand].flatMap((own) => (!own ? [] : spots.has(own.key) ? [own] : own.up && spots.has(own.up.key) ? [own.up] : []))[0];
      grip = null;
      if (!one || round) return;
      const { to } = spots.get(one.key)!, dx = one.x - to[0], dy = one.y - to[1];
      if (!dx && !dy) return;
      for (const soft of spots.values()) for (const v of [soft.at, soft.to]) { v[0] += dx; v[1] += dy; }
      cam.along(dx, dy);
      scene?.along(dx, dy, cam.view());
      gone = true;
    });
  });
  // (What was taken up is gone to after that: before, it would be moved on once more by as far as it has come itself.)
  $effect(() => { const { keys } = laid, one = coming ? keys.get(coming) : null; if (one?.on) untrack(() => { coming = null; bring(one); }); });
  /** All of it is in sight already, or will be. */
  function within({ left, top, right, bottom }: Bounds): boolean { const { x, y, zoom, fx, fy } = cam.aim; return zoom > READS - 0.01 && fx + (left - x) * zoom > room.left + 8 && fx + (right - x) * zoom < room.right - 8 && fy + (top - y) * zoom > room.top + 26 && fy + (bottom - y) * zoom < room.bottom - 20; }
  let kids = 0, wrote = false;
  const under = (one: Passage): Passage[] => [one.kids.length ? endBox(one) : one, ...one.kids.flatMap(under)];
  $effect(() => {
    const one = inHand, n = one ? one.kids.length : 0, now = laid.all.find((own) => own.live || own.rides !== null), live = now !== undefined;
    void laid;
    untrack(() => {
      if (following && one && !round && (n !== kids || live)) {
        const box = boxOf(n ? [endBox(one), ...one.kids] : [one, ...(one.up?.kids ?? [])]), fits = Math.min((room.right - room.left - 128) / (box.right - box.left), (room.bottom - room.top - 80) / (box.bottom - box.top));
        // (Where they can't all be read at once, it is the one being written that is looked at.)
        if (run !== "down" && fits < READS && now) bring(now); else if (run === "down" || !within(box)) frame(box, { most: Math.max(0.8, Math.min(1, cam.aim.zoom)), least: run === "down" ? 1 : READS, takes: 0.7 });
      }
      // (Written, all that came of it is seen together.)
      if (following && one && !round && run !== "down" && wrote && !live && !progress() && !within(boxOf(under(one)))) frame(boxOf(under(one)), { most: Math.max(0.8, Math.min(1, cam.aim.zoom)), least: READS, takes: 0.9 });
      wrote = live;
      kids = n;
    });
  });
  // The room changed: what was in its middle stays there. (Laid out the other way, that is somewhere else.)
  // (And what is in hand stays in sight, if it was.)
  let ranAs: Run | null = null, turning = 0, inSight = false;
  $effect(() => { const [fx, fy] = middle, anew = ranAs !== null && ranAs !== run; ranAs = run; if (anew) turning = performance.now() + 700; untrack(() => { if (!looked) return; if (fresh && !round) { first(); const read = pressed ? laid.keys.get(pressed.key) : null; if (read) { bring(read, pressed!.n); fresh = true; } return; } cam.go({ fx, fy }); if ((inSight || performance.now() < turning) && !round && inHand) bring(inHand); const read = pressed ? laid.keys.get(pressed.key) : null; if (read) bring(read, pressed!.n); wake(); }); });

  // ---- to the page and back -------------------------------------------------------------------------------

  /** The passages of the way that is read, from its beginning. */
  function way(): Passage[] { const all: Passage[] = []; for (let one = laid.all.findLast(({ on, kids }) => on && !kids.some((kid) => kid.on)) ?? null; one; one = one.up) all.unshift(one); return all; }
  /** Where the words of that way stand, for them to go to their page or come from it; null, where they can't be read. */
  export function stand(): Stand | null {
    if (!looked || round || !spots.size || near < 0.99) return null;
    const own = host.getBoundingClientRect(), [up] = reaches(16), words: Placed[] = [];
    let before = 0;
    for (const one of way()) {
      const columns = els.get(one.key)?.querySelectorAll<HTMLElement>(".column") ?? [], { key } = one, at = spots.get(key)?.at;
      // (One that is out of sight isn't there.)
      if (!at || columns.length !== one.columns.length) { before += solid(one.text); continue; }
      const [left, top] = cam.screen(at[0], at[1]), { zoom } = cam.now;
      one.columns.forEach(({ from, to }, i) => one.lines.slice(from, to).forEach((line, n) => {
        const el = columns[i].children[n] as HTMLElement | undefined;
        if (line.at < 0 || !el) return;
        for (const { at: n, text, box, by } of wordsIn(el, before + solid(one.text.slice(0, line.at)))) {
          const x = (box.left - own.left - left) / zoom, y = (box.top - own.top - top) / zoom + up;
          words.push({ at: n, text, now: () => { const to = spots.get(key)?.at ?? at, [px, py] = cam.screen(to[0] + x, to[1] + y); return [px + own.left, py + own.top, 16 * cam.now.zoom] as const; }, color: () => getComputedStyle(by).color });
        }
      }));
      before += solid(one.text);
    }
    return !words.length ? null : { words, seen: (x, y) => (x < own.left - 400 || x > own.right + 40 ? 0 : clamp(Math.min((y - own.top - place.top + 8) / 26, (own.bottom - foot + 6 - (y - own.top) - own.top) / 40), 0, 1)) };
  }
  /** After how many letters of that way the word is that was pressed, or the passage in hand ends where that isn't the end of it all. */
  export function left(word = false): number | null {
    let before = 0;
    for (const one of way()) {
      if (one === inHand && parted !== null) return before + solid(one.text.slice(0, one.starts[parted + 1] ?? one.text.length));
      before += solid(one.text);
      if (one === inHand) return !word && chosen !== null && one.kids.some(({ on }) => on) ? before : null;
    }
    return null;
  }

  // ---- drawing it ----------------------------------------------------------------------------------------

  /** How much of their width the streams are drawn with: in lines, so much less of it is enough to tell a wide way from a thin one. */
  const slim = $derived(exact ? 0.42 : looks.plain ? 0.6 : 1);
  const spots = new Map<string, Soft>(), els = new Map<string, HTMLElement>();
  let courses = new Map<string, { sign: string; at: Float32Array[]; long: number[] }>();
  /** A passage that is drawn. What it is made of changes in place when the loom is laid out anew: each laying has its own of these, so that it is drawn anew too. */
  interface Shown { one: Passage }
  let shown = new Map<string, Shown>(), shownOf: object | null = null;
  let seen = $state.raw<Shown[]>([]), near = $state(1), brief = $state(0), z = $state(1), moved = $state(0), step8 = $state(0);
  /** From far off: which passages are told, in steps of the zoom so that they don't flicker while it changes. */
  const told = $derived(brief > 0.01 ? labels(laid.all, { zoom: Math.exp(step8 * 0.08), run, measure, first: inHand, across: place.w - margin - 18, slim }) : new Map<string, Label>());
  let loop = 0, before = 0, ran = 0, keysNow = "";

  function hung(el: HTMLElement, key: string): { update: (key: string) => void; destroy: () => void } {
    let own = key;
    els.set(own, el);
    put(own);
    return { update: (next) => { if (next !== own) { els.delete(own); own = next; } els.set(own, el); put(own); }, destroy: () => { if (els.get(own) === el) els.delete(own); } };
  }
  function put(key: string): void { const el = els.get(key), at = spots.get(key)?.at; if (el && at) el.style.transform = `translate(${at[0].toFixed(2)}px, ${at[1].toFixed(2)}px)`; }
  const spot: Spot = (one) => { const at = spots.get(one.key)?.at; return at ? [at[0], at[1], at[2]] : settled(one); };

  /** How far along the way each passage is, for its color: the first word asked is where the ramp begins. */
  const reach = $derived.by(() => { const far = new Map<string, number>(); let most = 1; const go = (one: Passage, from: number) => { const to = from + Math.max(1, one.lines.length); far.set(one.key, from); most = Math.max(most, to); for (const kid of one.kids) go(kid, to); }; for (const one of tree.first) go(one, 0); void laid; return { far, most }; });
  const lineage = $derived.by(() => { const own = new Set<string>(); for (let one = over ? laid.keys.get(over.key) ?? null : null; one; one = one.up) own.add(one.key); return own; });

  function source(): Point {
    const one = tree.first[0], ends = tree.first.map((own) => { const [x, y, down] = spot(own); return [x + own.w / 2, y + down] as const; }), mid = ends.reduce((sum, [x, y]) => [sum[0] + x / ends.length, sum[1] + y / ends.length], [0, 0]);
    const [x, y] = spot(one);
    return run === "across" ? [x - 250, mid[1]] : run === "down" ? [mid[0], y - 150] : [mid[0], y + one.h + 260];
  }
  function lay(): Course[] {
    if (!tree.first.length) return [];
    if (round) return wound();
    const from = source(), next = new Map<string, { sign: string; at: Float32Array[]; long: number[] }>(), out: Course[] = [], calm = sought !== null, { far, most } = reach;
    // The water comes from the model's own river, at the window's edge.
    const well: Point = run === "across" ? [from[0] - 4200, from[1]] : run === "down" ? [from[0], from[1] - 4200] : [from[0], from[1] + 1500];
    out.push({ key: "loom:well", at: along(evenly([well, from], 12), () => FULL * slim), lights: 2600, from: 0, to: 0, world: true, carried: true, loose: 0, gather: 1, grain: 0.62, bed: 0.12, speed: 40, fade: 0.001, light: calm ? 0.3 : 1 });
    for (const one of laid.all) {
      if (alone && !one.on) continue;
      const [x, y, down] = spot(one), up = one.up ? spot(one.up) : from, sign = `${run}|${slim}|${x.toFixed(1)}|${y.toFixed(1)}|${down.toFixed(1)}|${one.w}|${one.h}|${one.lane.toFixed(2)}|${one.half.toFixed(2)}|${up[0].toFixed(1)}|${up[1].toFixed(1)}|${up[2]?.toFixed(1)}|${one.up?.w}|${one.up?.h}|${one.kids.length > 0}|${one.up?.kids.length}|${one.live || !one.kids.length ? one.lines.at(-1)?.wide.toFixed(0) : ""}`;
      let own = courses.get(one.key);
      if (!own || own.sign !== sign) { const points = streamOf(one, run, from, spot); own = { sign, ...(() => { const parts = partsOf(one, run, points); return { at: parts.map((some) => along(some, () => one.half * slim)), long: parts.map(longOf) }; })() }; }
      next.set(one.key, own);
      const lit = one.on || lineage.has(one.key), found = sought?.has(one.key) ?? false, a = (far.get(one.key) ?? 0) / most, b = Math.min(1, ((far.get(one.key) ?? 0) + one.lines.length) / most);
      const { at: parts, long } = own, n = parts.length;
      const hue = (line: number) => a + (b - a) * (n > 1 ? line / one.lines.length : line ? 1 : 0);
      parts.forEach((at, i) => out.push({ key: i ? `loom:${one.key}/${i}` : `loom:${one.key}`, at, lights: Math.min(7000, long[i] * one.half * 1.4), from: hue(one.columns[i].from), to: hue(i < n - 1 ? one.columns[i].to : one.lines.length), world: true, carried: true, loose: 0, gather: 1, grain: 0.62, bed: 0.16, speed: 40, fade: 0.001, tail: one.kids.length || i < n - 1 ? 0 : 39, pale: calm ? (found ? 0 : 0.92) : one.on ? 0 : lit ? 0.12 : 0.62, light: calm ? (found ? 1.1 : 0.3) : one.on ? 1 : lit ? 0.95 : 0.6 }));
    }
    courses = next;
    for (const way of nearly) {
      const { one, key, p } = way, [x, y, down] = spot(one), a = (far.get(one.key) ?? 0) / most, b = Math.min(1, ((far.get(one.key) ?? 0) + one.lines.length) / most), hue = a + (b - a) * Math.min(1, way.x / Math.max(1, one.w)), lit = over?.way?.key === key;
      out.push({ key: `loom:${key}`, at: along(bywayOf(way, [x, y + down]), (s) => Math.max(0.7, one.half * p) * slim * (1 - 0.35 * s)), lights: 260 + 520 * p, from: hue, to: hue, world: true, carried: true, loose: 0, gather: 1, grain: 0.56, bed: lit ? 0.2 : 0.1, speed: 26, fade: 0.01, tail: 34, pale: calm ? 0.92 : lit ? 0 : 0.5, light: calm ? 0.2 : lit ? 1.1 : 0.55 });
    }
    return out;
  }

  /** The same on the ball. (In the map's own px, so that the lights can go from one to the other.) */
  function wound(): Course[] {
    const calm = sought !== null, { far, most } = reach, { now } = cam, out: Course[] = [];
    const add = (key: string, at: Float32Array | null, more: Partial<Course>, wide: number) => { if (at) out.push({ key: `loom:${key || "well"}`, at, lights: Math.min(5200, ball.r * 0.5 * wide * 1.6), world: true, loose: 0, gather: 1, grain: 0.62, bed: 0.16, speed: 26 / now.zoom, fade: 0.001, ...more }); };
    add("", ball.course("", now), { from: 0, to: 0, light: calm ? 0.3 : 1 }, FULL);
    for (const one of laid.all) {
      const found = sought?.has(one.key) ?? false, lit = one.on || lineage.has(one.key), a = (far.get(one.key) ?? 0) / most, b = Math.min(1, ((far.get(one.key) ?? 0) + one.lines.length) / most);
      add(one.key, ball.course(one.key, now), { from: a, to: b, fade: one.kids.length ? 0.001 : 0.04, pale: calm ? (found ? 0 : 0.92) : lit ? 0 : 0.4, light: calm ? (found ? 1.1 : 0.3) : one.on ? 1.05 : lit ? 1 : 0.78 }, one.half);
    }
    return out;
  }

  interface Tag { one: Passage; x: number; y: number; /** How far it is at the front. */ o: number; wide: number; text: string }
  let tags = $state.raw<Tag[]>([]), card = $state(0);
  const TAG = 13 / 16 * 1.03;
  /** What of it is told on the ball: what is in hand in full, and about it as much as there is room for, the nearest first. */
  function tell(): void {
    const before = new Set(tags.map(({ one }) => one.key)), hand = inHand, taken: Bounds[] = [], next: Tag[] = [];
    const list = tree.all.flatMap((one) => { const at = ball.seen(one.key); return at && at.z > (before.has(one.key) || one === hand ? 0.36 : 0.42) ? [{ one, at, rank: one === hand ? -9 : -2.4 * at.z - (one.asks ? 0.7 : 0) - (one.on ? 0.5 : 0) - (before.has(one.key) ? 0.35 : 0) }] : []; }).sort((a, b) => a.rank - b.rank);
    for (const { one, at } of list) {
      const own = one === hand, asks = one.asks && !own, past = asks ? 22 : 18, text = own ? one.text : endsWell(one.text.slice(0, 80).replace(/\n/g, " "), (part) => measure(part) * TAG <= 150 - past), wide = own ? CARD : Math.min(150, Math.ceil(measure(text) * TAG) + past);
      if (!own && (!/[\p{L}\p{N}]{2}/u.test(one.text) || next.length > 44)) continue;
      const box = own ? { left: at.x - wide / 2 - 8, right: at.x + wide / 2 + 8, top: at.y - card - 24, bottom: at.y + 6 } : { left: at.x - wide / 2 - 5, right: at.x + wide / 2 + 5, top: at.y - (asks ? 13 : 27), bottom: at.y + (asks ? 13 : -5) };
      if (!own && taken.some((it) => it.left < box.right && it.right > box.left && it.top < box.bottom && it.bottom > box.top)) continue;
      taken.push(box);
      next.push({ one, x: at.x, y: at.y, o: own ? smooth((at.z - 0.26) / 0.34) : 1, wide, text });
    }
    tags = next;
  }
  const CARD = $derived(Math.min((inHand?.text.length ?? 0) > 420 ? 600 : 360, place.w - 40));

  /** Whole passages from near by, their beginnings from far off. One goes before the other comes, whatever the zoom does meanwhile, so that no two texts ever lie on each other; and it takes a little more than a touch of the wheel to go back. */
  let close = true, told01 = 1;
  function turnTo(dt: number): boolean {
    const { zoom } = cam.now;
    if (close ? zoom < READS - 0.05 : zoom > READS - 0.01) { close = !close; detail = close; }
    const goal = close ? 1 : 0;
    if (told01 === goal) return false;
    told01 = !shown.size || reducedMotion() ? goal : clamp(told01 + (close ? dt : -dt) / 0.3, 0, 1);
    return true;
  }
  /** What a passage said when it was last drawn, and how far down it stood. */
  const drawn = new Map<string, { lines: string[]; over: string; y: number }>();
  /** The loom is laid out anew. A line that is gone goes out where it stood and one that is new comes in once it has its room; and a passage that goes past others goes out and comes in at its new place, so that no two texts ever lie on each other. */
  function turns(): void {
    const before = new Map(drawn), going: HTMLElement[] = [], coming_: (() => Animation[])[] = [];
    drawn.clear();
    const now = laid.all.filter(({ key }) => els.has(key)).map((one) => ({ one, was: before.get(one.key), lines: one.lines.map(({ text }) => text), over: about(one, one.side ? one.after : 0).map(({ text }) => text).join(" "), y: settled(one)[1] }));
    for (const { one, lines, over, y } of now) drawn.set(one.key, { lines, over, y });
    if (reducedMotion() || near < 0.5 || !before.size) return;
    const passes = new Set<string>(), known = now.filter(({ was }) => was);
    if (run === "down") for (const a of known) for (const b of known) if (a.was!.y < b.was!.y - 1 && a.y > b.y + 1) passes.add(Math.abs(a.y - a.was!.y) >= Math.abs(b.y - b.was!.y) ? a.one.key : b.one.key);
    const leaves = (el: HTMLElement, keeps: (old: HTMLElement) => void): void => { const old = el.cloneNode(true) as HTMLElement; old.removeAttribute("role"); old.ariaHidden = "true"; old.classList.add("left"); keeps(old); ground!.append(old); going.push(old); };
    for (const { one, was, lines, over } of known) {
      const el = els.get(one.key)!;
      if (one.live) continue;
      let same = 0;
      while (same < lines.length && same < was!.lines.length && lines[same] === was!.lines[same]) same += 1;
      if (passes.has(one.key) || !same) { leaves(el, () => {}); hides(one.key, el); continue; }
      const less = same < was!.lines.length, more = same < lines.length, other = over !== was!.over;
      if (!less && !more && !other) continue;
      if (less || other && was!.over) leaves(el, (old) => { let n = 0; for (const line of old.querySelectorAll<HTMLElement>(".column > div")) if (n++ < same) line.style.visibility = "hidden"; for (const mark of old.querySelectorAll<HTMLElement>(".lines > i, .byway, .caret, .under, .pressed")) mark.remove(); if (!other) old.querySelector(".head")?.remove(); });
      coming_.push(() => { const all: Element[] = more ? [...el.querySelectorAll(".column > div")].slice(same) : [...el.querySelectorAll(".lines > i")], head = other ? el.querySelector(".head") : null; if (head) all.push(head); return all.map((line) => line.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 200, delay: 230, easing: "ease-out", fill: "backwards" })); });
    }
    // (One that is told otherwise from now on, as an answer that is parted or put together again, goes and comes in the same way.)
    for (const key of before.keys()) { const el = laid.keys.has(key) ? null : els.get(key); if (el?.isConnected) leaves(el, () => {}); }
    if (run === "down") { const anew = laid.all.filter((one) => !one.live && !before.has(one.key)); coming_.push(() => { for (const one of anew) { const el = els.get(one.key); if (el) hides(one.key, el); } return []; }); }
    for (const old of going) void old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 90, easing: "ease-out", fill: "forwards" }).finished.catch(() => {}).then(() => old.remove());
    void tick().then(() => { for (const comes of coming_) comes(); });
  }
  /** Those that are on their way past others: each comes in once nothing lies where it is. */
  const past = new Map<string, { since: number; hidden: Animation }>();
  function hides(key: string, el: HTMLElement): void { past.get(key)?.hidden.cancel(); past.set(key, { since: performance.now(), hidden: el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 1, fill: "forwards" }) }); }
  function comesIn(now: number, still: boolean): void {
    for (const [key, { since, hidden }] of past) {
      const one = laid.keys.get(key), el = els.get(key);
      if (one && el && !still) {
        const [x, y] = spot(one), own = spots.get(key), free = own !== undefined && Math.abs(own.at[1] - own.to[1]) + Math.abs(own.at[0] - own.to[0]) < 9 && laid.all.every((other) => { if (other === one || past.has(other.key)) return true; const [a, b] = spot(other); return a > x + one.w || a + other.w < x || b - 22 > y + one.h - 4 || b + other.h - 4 < y - 22; });
        if (now - since < 120 || !free) continue;
      }
      past.delete(key);
      hidden.cancel();
      el?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 190, easing: "ease-out" });
    }
  }
  /** What of it is on the screen, and how it is told there. */
  function look(): void {
    const { zoom } = cam.now, pad = 260;
    ground!.style.transform = cam.css();
    ground!.style.setProperty("--z", String(zoom));
    z = zoom;
    // (From high up the lights keep some of their size, or there would be nothing left of them.)
    scene?.look(cam.view(), Math.pow(zoom, 0.45));
    near = smooth(told01 * 2 - 1);
    brief = smooth(1 - told01 * 2);
    step8 = Math.round(Math.log(zoom) / 0.08);
    if (shownOf !== laid) { if (shownOf) turns(); shownOf = laid; shown = new Map(laid.all.map((one) => [one.key, { one }])); }
    const inside = laid.all.filter((one) => {
      const [x, y] = spot(one), [left, top] = cam.screen(x, y), [right, bottom] = cam.screen(x + one.w, y + one.h);
      return right > -pad && left < place.w + pad && bottom > -pad && top < place.h + pad;
    }).map(({ key }) => shown.get(key)!);
    if (inHand) { const { x, y, w, h } = inHand, [left, top] = cam.screen(x, y), [right, bottom] = cam.screen(x + w, y + h); inSight = left > -4 && top > -4 && right < place.w + 4 && bottom < place.h + 4; }
    if (inside.length !== seen.length || inside.some((one, i) => one !== seen[i])) seen = inside;
    moved += 1;
  }

  function step(now: number): void {
    loop = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - before) / 1000));
    before = now;
    if (now - sized < 260) arrive();
    let going = cam.step(dt), shifted = false;
    for (const [key, soft] of spots) if (soft.step(dt)) { shifted = true; put(key); }
    if (round) { if (ball.step(dt, !beside && !finding && !dragging && !over && !document.hidden && now - used < 80_000 && !reducedMotion())) going = true; redraw ||= going; }
    if (shifted || redraw) { scene?.shift(lay()); redraw = false; }
    // (The ball is one of glass, and the streams are in it.)
    if (round) { tell(); scene?.look(cam.view(), Math.pow(cam.now.zoom, 0.45)); scene?.glass({ x: ball.cx, y: ball.cy, r: ball.r * 1.075, clear: true }); } else if (ground) { if (turnTo(dt)) going = true; look(); }
    if (going || shifted) { ran = now; }
    if (past.size) { comesIn(now, !going && !shifted && now - ran > 60); ran = Math.max(ran, now - 60); }
    if (now - ran < 120) loop = requestAnimationFrame(step);
  }
  let redraw = false;
  /** When the window last got another size. What is somewhere else because of that is there at once. */
  let sized = -1e4, size = "";
  $effect.pre(() => { const now = `${place.w}|${place.h}`; if (size && now !== size) sized = performance.now(); size = now; });
  function arrive(): void { cam.arrive(); for (const [key, soft] of spots) { soft.snap([...soft.to]); put(key); } redraw = true; }
  /** When anybody last did anything here. */
  let used = performance.now();
  function wake(): void { used = performance.now(); if (ended) return; if (!loop) { before = performance.now(); ran = before; loop = requestAnimationFrame(step); } else ran = performance.now(); }

  $effect(() => {
    const { all: now, keys } = laid, ways = nearly;
    untrack(() => {
      const still = spots.size === 0;
      for (const one of now) {
        const soft = spots.get(one.key);
        if (soft) soft.aim([...settled(one)], 0.34);
        else {
          // One that is new comes from where the passage before it is.
          const up = one.up ? spots.get(one.up.key) : null, start = up && !still ? [one.x + (up.at[0] - one.up!.x), one.y + (up.at[1] - one.up!.y), lineOf(one)] : [...settled(one)], own = new Soft(start, 0.34);
          own.aim([...settled(one)]);
          spots.set(one.key, own);
        }
      }
      // (One that goes is put where it is once more: the ground may just have gone elsewhere under it.)
      for (const key of spots.keys()) if (!keys.has(key)) { put(key); spots.delete(key); last.delete(key); }
      // (The ground went elsewhere under all of this: the text and the streams go with it, in the same picture.)
      if (gone) { gone = false; for (const key of spots.keys()) put(key); if (ground) look(); redraw = false; scene?.shift(lay()); }
      if (round) { ball.arrange(tree.first); if (inHand && !still && !keysNow.includes(inHand.key)) ball.go(inHand.key); }
      const names = [...now.map((one) => `${one.key}/${piecesOf(one, run)}`), ...ways.map(({ key }) => key)].join();
      if (names !== keysNow) { scene?.lay(lay(), keysNow ? { seconds: 0.6, swerve: 0.05 } : { seconds: 1.3 }); keysNow = names; } else redraw = true;
      wake();
    });
  });
  // What is lit changes without anything moving.
  $effect(() => { if (!alone) untrack(() => { if (keysNow) scene?.lay(lay(), { seconds: 0.6, swerve: 0.05 }); }); });
  $effect(() => { void lineage; void sought; void over?.way; void loomTree.activePath; untrack(() => { if (keysNow) scene?.lay(lay(), { seconds: 0.4, swerve: 0 }); }); });
  // (What it is drawn on may come after it has been worked out.)
  $effect(() => { if (scene) untrack(() => { if (tree.first.length) { scene!.look(cam.view(), Math.pow(cam.now.zoom, 0.45)); scene!.lay(lay(), { seconds: 1.3 }); if (crossing.on) grows(); } }); });
  /** Under words that come from their page the stream runs in from its beginning, in one piece. */
  function grows(): void {
    const light = host.querySelector<HTMLElement>(".light");
    if (!light || round) return;
    scene!.settle();
    const down = run === "down", from = down ? "50% 100%" : "100% 50%", to = down ? "50% 0%" : "0% 50%";
    Object.assign(light.style, { maskImage: `linear-gradient(to ${down ? "bottom" : "right"}, #000 42%, transparent 58%)`, maskSize: down ? "100% 260%" : "260% 100%", maskRepeat: "no-repeat" });
    void light.animate([{ maskPosition: from }, { maskPosition: to }], { duration: 640, delay: 300, easing: "cubic-bezier(.4,0,.3,1)", fill: "both" }).finished.catch(() => {}).then(() => { for (const what of ["mask-image", "mask-size", "mask-repeat"]) light.style.removeProperty(what); });
  }
  /** (What it is asked on its way out changes nothing any more.) */
  let ended = false;
  onDestroy(() => { ended = true; cancelAnimationFrame(loop); });

  // ---- a word of it ------------------------------------------------------------------------------------------

  interface Hit { one: Passage; line: Line | null; word: number | null; way?: Byway }
  function hit(px: number, py: number): Hit | null {
    if (round) {
      const tag = tags.find(({ one, x, y, wide }) => (one === inHand ? Math.abs(px - x) < wide / 2 && py > y - card - 20 && py < y - 4 : Math.abs(px - x) < wide / 2 + 8 && Math.abs(py - y + (one.asks ? 0 : 16)) < 16)), key = tag ? null : ball.nearest(px, py), one = tag?.one ?? tree.all.find((own) => own.key === key);
      return one ? { one, line: null, word: null } : null;
    }
    const [gx, gy] = cam.ground(px, py), { zoom } = cam.now, pad = Math.min(60, Math.max(8, 9 / zoom));
    const way = near > 0.5 ? nearly.find(({ one, x, wide: long }) => { const [left, top, down] = spot(one), level = top + down + UNDER; return gx > left + x + OFF - 14 && gx < left + x + OFF + long + 46 && gy > level - 34 && gy < level + 9; }) : null;
    if (way) return { one: way.one, line: null, word: null, way };
    let best: Passage | null = null, far = Infinity;
    for (const one of laid.all) {
      const [x, y] = spot(one), dx = Math.max(x - pad - gx, 0, gx - x - one.w - pad), dy = Math.max(y - pad - gy, 0, gy - y - one.h - pad), d = Math.hypot(dx, dy);
      if (d < far) { far = d; best = one; }
    }
    if (!best || far > 0) return null;
    const [x, y] = spot(best), top = best.asks ? 10 : 0, column = columnAt(best, gx - x), i = column.from + Math.floor((gy - y - top) / LINE), line = i >= column.from && i < column.to ? best.lines[i] : null;
    if (!line || line.at < 0 || best.words.length < 2) return { one: best, line, word: null };
    const own = gx - x - column.x;
    if (own < -4 || own > line.wide + 4) return { one: best, line, word: null };
    let lo = 0, hi = line.text.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (measure(line.text.slice(0, mid + 1)) < own) lo = mid + 1; else hi = mid; }
    let n = wordAt(best, line.at + Math.min(lo, line.text.length - 1));
    if (!best.words[n].text.trim()) n = Math.max(0, n - 1);
    return { one: best, line, word: best.words[n].text.trim() ? n : null };
  }
  /** Where a word of a passage lies on the ground. */
  function boxAt(one: Passage, n: number): { x: number; y: number; w: number; text: string } | null {
    const from = one.starts[n], to = one.starts[n + 1] ?? one.text.length, raw = one.text.slice(from, to), lead = raw.length - raw.trimStart().length, start = from + lead, own = raw.trim();
    const i = one.lines.findIndex((line) => line.at >= 0 && start >= line.at && start <= line.at + line.text.length), line = one.lines[i];
    if (!line || !own) return null;
    const before_ = measure(line.text.slice(0, start - line.at)), [x, y] = lineAt(one, i);
    return { x: x + before_, y, w: measure(line.text.slice(0, start - line.at + own.length)) - before_, text: line.text.slice(start - line.at, start - line.at + own.length) };
  }
  /** Where in a passage the words that are looked for stand. (Words that go over the end of a line aren't marked.) */
  function hitsIn(one: Passage): { x: number; y: number; w: number }[] {
    return one.lines.flatMap((line, i) => {
      const out: { x: number; y: number; w: number }[] = [], low = line.at < 0 ? "" : line.text.toLowerCase();
      for (let at = low.indexOf(searched); at >= 0; at = low.indexOf(searched, at + searched.length)) { const before_ = measure(line.text.slice(0, at)), [x, y] = lineAt(one, i); out.push({ x: x + before_, y, w: measure(line.text.slice(0, at + searched.length)) - before_ }); }
      return out;
    });
  }
  /** What is marked in a passage: the words at which the model was of two minds, each as strongly as it was, and the word
      by which a way differs from those beside it. */
  interface Marks { of: readonly [Word, Word]; near: { x: number; y: number; w: number; much: number }[]; first: { x: number; y: number; w: number } | null }
  const marked_ = new WeakMap<Line[], Marks>();
  function marksOf(one: Passage): Marks {
    // (The same lines can be another passage's: they are kept by what they say.)
    const known = marked_.get(one.lines), of = [one.words[0], one.words.at(-1)!] as const;
    if (known?.of[0] === of[0] && known.of[1] === of[1]) return known;
    const own: Marks = { of, near: [], first: null };
    let begins: { x: number; y: number; w: number } | null = null;
    one.words.forEach((word, n) => {
      if (word.id === null || (n > 3 && undecided(word) < NEAR)) return;
      const box = boxAt(one, n), much = undecided(word);
      if (!box) return;
      begins ??= box;
      if (!own.first && /[\p{L}\p{N}]/u.test(box.text)) {
        // (From where the ways part, which can be a comma before it: the share over them is that one's.)
        own.first = begins.y === box.y ? { ...begins, w: box.x + box.w - begins.x } : { ...box };
        // (A word the model writes in pieces is one word to whoever reads it.)
        for (let m = n + 1; !exact && m < one.words.length && /^[\p{L}\p{N}]/u.test(one.words[m].text); m += 1) { const next = boxAt(one, m); if (!next || next.y !== box.y) break; own.first.w = next.x + next.w - box.x; }
      }
      if (much >= NEAR) own.near.push({ ...box, much: (much - NEAR) / (1 - NEAR) });
    });
    marked_.set(one.lines, own);
    return own;
  }
  const NEAR = 0.4;
  /** The passage that has a reply's nth word in it, and which of its own that is. */
  function holding(id: string, n: number, channel: "response" | "thinking" = "response"): [Passage, number] | null { const at = n + (channel === "response" ? before_(id) : 0), one = laid.all.find((own) => own.knots.includes(id) && own.role === "assistant" && at >= own.from && at < own.to); return one ? [one, at - one.from] : null; }
  /** How many words were thought before an answer began. */
  const before_ = (id: string): number => (writing()?.id === id ? writing()!.thoughts.length : node(id)?.thinking_tokens?.length ?? 0);

  /** Where a word of the chat stands on the screen, for a reading's wire. */
  export function where(turnIdx: number, channel: "response" | "thinking", token: number): { left: number; top: number; right: number; bottom: number } | null {
    void moved;
    const id = chatLog.turns[turnIdx]?.nodeId, found = id ? holding(id, token, channel) : null, own = found ? boxAt(...found) : null;
    if (!found || !own) return null;
    const [x, y] = spot(found[0]), [left, top] = cam.screen(x + own.x, y + own.y), [right, bottom] = cam.screen(x + own.x + own.w, y + own.y + LINE);
    return { left, top, right, bottom };
  }
  export const count = (): number => moved;
  const pressed = $derived.by(() => { const spot_ = simpleUi.reading, id = spot_ ? chatLog.turns[spot_.turnIdx]?.nodeId : null; if (!spot_ || !id) return null; const found = (void laid, holding(id, spot_.tokenIdx, spot_.channel)); return found ? { key: found[0].key, n: found[1] } : null; });

  /** Held: the ways on are written from that word. */
  function mark(at: Point): boolean {
    const found = near > 0.5 && !round ? hit(...at) : null, word = found?.word != null ? found.one.words[found.word] : null;
    if (!found || found.one.role !== "assistant" || found.one.live || word?.raw == null || word.id === null) return false;
    if (!found.one.on) choose(found.one);
    chosen = found.one.key;
    from = { key: found.one.key, n: found.word! };
    asking = true;
    return true;
  }
  /** Go the way the model nearly went. */
  function goBeside({ one, n, id }: Byway): void { if (genStatus.active) return; closeWordReading(); chosen = null; over = null; swap(knotOf(one), one.words[n].raw!, id); }
  function press(px: number, py: number): void {
    const found = hit(px, py);
    from = null;
    if (!found) { return; }
    const { one, line, word: n, way } = found;
    if (way) { goBeside(way); return; }
    // (What is in hand on the ball is gone into: on the map it can be read word by word.)
    if (round && one === inHand) { setSimpleSurface("loom"); return; }
    if (line && line.at < 0 && near > 0.5) { fold(one); return; }
    // A word of the way that is being read is where another can begin; anything else is first taken up.
    if (one.on && n !== null && near > 0.7 && !round && one.words[n].raw !== null && one.words[n].id !== null) { closeWordReading(); chosen = one.key; from = { key: one.key, n }; asking = true; return; }
    choose(one);
  }
  /** Read a word of the way that is read as a word of the chat is. */
  function inside(one: Passage, n: number): void {
    const { raw, thought = false } = one.words[n], at = one.from + n, id = knotOf(one);
    asking = false; from = null;
    if (bench) { bench.look(id, raw!, thought); return; }
    const turnIdx = chatLog.turns.findIndex(({ nodeId }) => nodeId === id);
    if (turnIdx >= 0) openWordReading(turnIdx, thought ? at : at - before_(id), { channel: thought ? "thinking" : "response" });
  }
  /** Where the menu of a word stands: under it, or over it where there is no room below. */
  const fork = $derived.by(() => {
    void moved;
    const one = asking && !round && !dragging && near > 0.6 ? inHand : null, box = one && parted !== null ? boxAt(one, parted) : null;
    if (!one || !box || parted === null) return null;
    const [x, y] = spot(one), [left, top] = cam.screen(x + box.x, y + box.y), [right, bottom] = cam.screen(x + box.x + box.w, y + box.y + LINE);
    if (bottom < place.top || top > room.bottom + 20) return null;
    const own = { one, n: parted, taken: new Map(parted === 0 ? siblings(one).flatMap((kin) => (kin !== one && kin.words[0].id !== null ? [[kin.words[0].id, kin] as const] : [])) : []) };
    const rows = Math.min(6, 1 + (one.words[parted].others?.length ?? 0)), tall = finger ? 62 + 46 * rows : 58 + 38 * rows, high = place.top + 4, low = room.bottom + 6, under = low - bottom - 8, over_ = top - 8 - high;
    // Under the word, or over it where there is more room; and beside it on a screen that has not enough of either.
    if (Math.max(under, over_) >= Math.min(tall, 236)) { const up = tall > under && over_ > under; return { ...own, side: up ? "over" as const : "under" as const, x: clamp((left + right) / 2, 146, room.right - 146), y: up ? top - 8 : bottom + 8, most: up ? over_ : under }; }
    const all = Math.min(tall, low - high);
    return { ...own, side: "beside" as const, x: right + 290 < room.right ? right + 14 : Math.max(8, left - 282), y: clamp((top + bottom - all) / 2, high, low - all), most: all };
  });
  const finger = globalThis.matchMedia?.("(pointer: coarse)").matches ?? false;

  // ---- a hand on it ---------------------------------------------------------------------------------------------

  const fingers = new Map<number, Point>();
  let far = 0, hold = 0, marked = false, settling = 0, dragging = $state(false), trail: { at: number; x: number; y: number }[] = [];
  const own = (event: MouseEvent): Point => { const box = host.getBoundingClientRect(); return [event.clientX - box.left, event.clientY - box.top + (exact ? host.offsetTop : 0)]; };
  const span = (): [Point, number] => { const all_ = [...fingers.values()]; return [[all_.reduce((sum, [x]) => sum + x, 0) / all_.length, all_.reduce((sum, [, y]) => sum + y, 0) / all_.length], all_.length > 1 ? Math.hypot(all_[1][0] - all_[0][0], all_[1][1] - all_[0][1]) : 1]; };
  function down(event: PointerEvent): void {
    if (event.button > 0 || (event.target as Element).closest(".keep")) return;
    if (!fingers.size) { far = 0; trail = []; }
    cam.hold();
    ball.hold();
    fingers.set(event.pointerId, own(event));
    clearTimeout(hold);
    marked = false;
    if (fingers.size === 1) hold = window.setTimeout(() => { const at = [...fingers.values()][0]; if (fingers.size === 1 && !dragging && at) marked = mark(at); }, 440);
    host.setPointerCapture(event.pointerId);
    host.focus({ preventScroll: true });
  }
  function move(event: PointerEvent): void {
    if (!fingers.has(event.pointerId)) { if (event.pointerType === "mouse" && !genStatus.active) hover(own(event)); return; }
    const [mid, apart] = span();
    fingers.set(event.pointerId, own(event));
    const [to, wider] = span();
    far += Math.hypot(to[0] - mid[0], to[1] - mid[1]) + Math.abs(wider - apart);
    if (far < (event.pointerType === "mouse" ? 4 : 9)) return;
    clearTimeout(hold);
    dragging = true;
    following = fresh = false;
    over = null;
    if (round) { ball.pull(to[0] - mid[0], to[1] - mid[1]); big = clamp(big * (wider / Math.max(1, apart)), 0.75, 3); }
    else cam.pull(mid, to, wider / Math.max(1, apart));
    trail.push({ at: event.timeStamp, x: to[0], y: to[1] });
    if (trail.length > 8) trail.shift();
    wake();
  }
  function up(event: PointerEvent): void {
    if (!fingers.delete(event.pointerId)) return;
    if (fingers.size) { trail = []; return; }
    clearTimeout(hold);
    if (!dragging && !marked && event.type === "pointerup" && event.button === 0) {
      const pick = bench && (event.metaKey || event.ctrlKey) ? hit(...own(event))?.one : null, id = pick?.role === "assistant" ? endOf(pick) : null;
      if (id) bench!.pick(id); else press(...own(event));
    }
    const now = trail.at(-1), then = trail.find(({ at }) => now && now.at - at < 90);
    if (dragging && now && then && event.timeStamp - now.at < 60 && now.at > then.at && !reducedMotion()) { const s = (now.at - then.at) / 1000; (round ? ball : cam).fling((now.x - then.x) / s, (now.y - then.y) / s); wake(); }
    else if (dragging && !round && cam.back()) wake();
    dragging = false;
  }
  function wheel(event: WheelEvent): void {
    if ((event.target as Element).closest(".keep")) return;
    event.preventDefault();
    following = fresh = false;
    const at = own(event), unit = event.deltaMode === 1 ? 18 : 1;
    if (round) { if (event.ctrlKey || event.metaKey) big = clamp(big * Math.exp(-event.deltaY * unit * (Math.abs(event.deltaY) > 40 ? 0.0022 : 0.011)), 0.75, 3); else ball.pull(-event.deltaX * unit, -event.deltaY * unit); wake(); return; }
    if (event.ctrlKey || event.metaKey) cam.pull(at, at, Math.exp(-event.deltaY * unit * (Math.abs(event.deltaY) > 40 ? 0.0022 : 0.011)));
    else cam.pull(at, [at[0] - event.deltaX * unit, at[1] - event.deltaY * unit]);
    clearTimeout(settling);
    settling = window.setTimeout(() => { if (cam.back()) wake(); }, 140);
    wake();
  }
  function hover(at: Point): void {
    const found = hit(...at), next = found?.way ? { key: found.one.key, word: null, way: found.way } : found ? { key: found.one.key, word: near > 0.7 && found.one.on && !round && found.word !== null && found.one.words[found.word].raw !== null ? found.word : null } : null;
    if (next?.key !== over?.key || next?.word !== over?.word || next?.way?.key !== over?.way?.key) over = next;
  }
  const nearer = (by: number) => { if (round) { big = clamp(big * by, 0.75, 3); wake(); return; } const { zoom } = cam.aim; cam.go({ zoom: zoom * by }); following = fresh = false; wake(); };

  /** A passage said in words; and the one the keys went to last, for those who hear the loom. */
  let spoken = $state("");
  const called = (one: Passage): string => { const kin = siblings(one); return `${base ? (one.role === "user" ? "Typed" : "Written by the model") : one.role === "user" ? "Asked" : "Answered"}${kin.length > 1 ? `, ${kin.indexOf(one) + 1} of ${kin.length}` : ""}${one.share !== null ? `, ${percent(one.share)} likely` : ""}: ${one.text.slice(0, 200)}`; };
  function keys(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as Element).tagName ?? "") || simpleUi.reading) return;
    // (On the workbench there are other things beside it that keys are for.)
    if (bench && event.target !== document.body && !host.contains(event.target as Node)) return;
    const one = inHand, k = event.key, [back, on_, less, more] = run === "across" ? ["ArrowLeft", "ArrowRight", "ArrowUp", "ArrowDown"] : ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"];
    const beside_ = one ? (one.up ? one.up.kids : tree.first) : [], at = one ? beside_.indexOf(one) : -1;
    const to = !one ? null : k === back ? one.up : k === on_ ? one.kids.find((kid) => kid.on) ?? one.kids[0] : k === less ? beside_[at - 1] : k === more ? beside_[at + 1] : null;
    // (With a word in hand the arrow keys go along the words, and out of the passage at its ends.)
    if (one && asking && parted !== null && (k === "ArrowLeft" || k === "ArrowRight")) {
      event.preventDefault();
      let n = parted + (k === "ArrowRight" ? 1 : -1);
      while (one.words[n] && (one.words[n].raw === null || !boxAt(one, n))) n += k === "ArrowRight" ? 1 : -1;
      if (one.words[n]) { from = { key: one.key, n }; spoken = one.words[n].text; }
      return;
    }
    if (to) { event.preventDefault(); choose(to); spoken = called(to); return; }
    if (k === "/") { event.preventDefault(); if (bench) bench.find(); else seek(); }
    else if (bench && one && (k === "ContextMenu" || (k === "F10" && event.shiftKey))) { event.preventDefault(); menuOf(one); }
    else if (k === "0" || k === "f") { event.preventDefault(); all(); }
    else if (k === "+" || k === "=") { event.preventDefault(); nearer(1.3); }
    else if (k === "-") { event.preventDefault(); nearer(1 / 1.3); }
    else if (one && document.activeElement === host) {
      if (k === "w" && one.role === "assistant" && !one.live && near > 0.6) { event.preventDefault(); if (!one.on) choose(one); const n = one.words.findIndex((word, i) => word.raw !== null && undecided(word) >= NEAR && boxAt(one, i)); from = { key: one.key, n: Math.max(0, n) }; asking = true; }
      else if (k === "Enter") { event.preventDefault(); if (bench) bench.open(); else setSimpleSurface("chat"); }
      else if (k === "s") { event.preventDefault(); void star(one); }
      else if (k === "n") { event.preventDefault(); noting = true; }
      else if (k === "Delete" || k === "Backspace") { event.preventDefault(); void remove(one); }
    }
  }

  /** Everything else that can be done with it, beside the row at its upper right. */
  function menuOf(one: Passage): void { const id = endOf(one) ?? knotOf(one), box = host.getBoundingClientRect(), at = tools ?? { x: middle[0], y: middle[1] }; bench?.menu(id, { x: box.left + at.x, y: box.top + at.y + 4 }); }
  /** How many passages are folded away after it. */
  function away(one: Passage): number {
    if (!bench?.folded.size) return 0;
    const count = (id: string): number => (loomTree.children_of.get(id) ?? []).reduce((sum, kid) => sum + 1 + count(kid), 0);
    return one.ends.reduce((sum, id) => sum + (bench.folded.has(id) ? count(id) : 0), 0);
  }

  /** The row of what can be done with the passage in hand, at its upper right. */
  const tools = $derived.by((): { x: number; y: number } | null => {
    void moved;
    const one = inHand;
    if (!one || !chosen || one.live || round || near < 0.6 || dragging) return null;
    const [x, y] = spot(one), [right, top] = cam.screen(x + one.w, y), [left] = cam.screen(x, y);
    if (top < place.top - 10 || top > room.bottom - 10 || right < 40 || left > room.right - 20) return null;
    // (Over what is said of it, where something is.)
    const eye = run === "down" ? place.h : place.h - (beside || crowded ? foot + 14 : 28) - 36 * (place.h - foot > 380 ? 6 : 4) - 18;
    return { x: clamp(Math.max(right, left + 150), 172, room.right - (top > eye ? 82 : 12)), y: Math.max(place.top + 40, top - 8 - (headed(one) ? 24 * cam.now.zoom : 0)) };
  });
  /** All of a passage where the window has the height for it, and else as many whole phrases as it has. */
  const inRoom = (text: string, wide: number, high: number, type: number): string => { const row = wide / (type * 0.56); return endsWell(text, (part) => part.split("\n").reduce((n, line) => n + Math.max(1, Math.ceil(line.length / row)), 0) <= high, true); };
  const free = $derived(place.h - foot - place.top - 24), broad = (text: string): number => Math.min(text.length > 420 ? 600 : 380, place.w - 24);
  let tall = $state(0);
  const previewed = $derived(over && !round && near < 0.4 ? laid.keys.get(over.key) ?? null : null), previewText = $derived(previewed ? inRoom(previewed.text, broad(previewed.text) - 32, Math.floor((free - 24) / 21), 14.5) : "");
  const preview = $derived.by(() => { void moved; const one = previewed; if (!one) return null; const [x, y] = spot(one), [sx, sy] = cam.screen(x + one.w / 2, y), wide = broad(one.text), half = wide / 2, top = place.top + 10, over_ = sy - 12 - tall; return { x: clamp(sx, half + 12, place.w - half - 12), y: over_ >= top ? over_ : clamp(sy + 18, top, Math.max(top, top + free - tall)), wide, text: previewText }; });
  const siblings = (one: Passage) => (one.up ? one.up.kids : tree.first);

  onMount(() => { void document.fonts?.ready.then(() => { face += 1; }); void tick().then(() => host?.focus({ preventScroll: true })); });
</script>

<svelte:window onkeydown={keys} />

{#snippet head(one: Passage, after = 0)}
  {#if one.starred}<Icon name="star" size={13} />{/if}{#each about(one, after) as { text, as }}{#if as === "note"}<em>{text}</em>{:else if as}<b class={as}>{text}</b>{:else}<span>{text}</span>{/if}{/each}
{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div bind:this={host} class="loom" class:bench={exact} class:dragging class:word={over?.word != null} class:hand={over !== null} role="application" aria-label="{base ? 'Every way this text has gone' : 'Every way this conversation has gone'}. The arrow keys go from one passage to another." tabindex="0" style:--near={near} style:--brief={brief}
  onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={up} onpointerleave={() => { over = null; }} onwheel={wheel} oncontextmenu={(event) => { if ((event.target as Element).closest(".keep")) return; event.preventDefault(); if (event.button !== 2) return; const one = bench ? hit(...own(event))?.one : null; if (bench && one) bench.menu(endOf(one) ?? knotOf(one), { x: event.clientX, y: event.clientY }); else if (!bench) mark(own(event)); }}>
  <p class="sr-only" aria-live="polite">{spoken}</p>
  <River bind:scene stage={exact ? lines : threads} />
  {#if round}
    <div class="round" class:walled={beside && !place.narrow} style:--top="{place.top}px" style:--foot="{foot}px" style:--wall="{room.right + 14}px" role="tree" aria-label="Passages" in:fadeIn={{ duration: 420 }} out:fadeOut>
      {#each tags as { one, x, y, o, wide, text } (one.key)}
        {#if one === inHand}
          <div class="card" data-catch class:asks={one.asks} bind:clientHeight={card} style:width="{wide}px" style:opacity={o} style:transform="translate({(x - wide / 2).toFixed(1)}px, {Math.max(place.top + 10, y - card - 18).toFixed(1)}px)" role="treeitem" aria-selected="true" tabindex="-1" in:fadeIn>
            {#if headed(one)}<p class="head">{@render head(one)}</p>{/if}
            <p class="said">{inRoom(one.text, wide - 32, Math.floor((free - 50) / 23), 15)}</p>
          </div>
        {:else}
          <div class="tag" data-catch class:asks={one.asks} class:on={one.on} class:over={over?.key === one.key} class:dim={sought !== null && !sought.has(one.key)} style:width="{wide}px" style:--o={o} style:transform="translate({(x - wide / 2).toFixed(1)}px, {(y - (one.asks ? 12 : 25)).toFixed(1)}px)" role="treeitem" aria-selected="false" tabindex="-1" in:fadeIn={{ duration: 160 }} out:fadeOut={{ duration: 120 }}>{text}</div>
        {/if}
      {/each}
    </div>
  {:else}
  <div class="scene" class:down={run === "down"} class:walled={beside && !place.narrow} style:--top="{place.top}px" style:--foot="{foot}px" style:--wall="{room.right + 14}px" in:fadeIn={{ duration: 420 }} out:fadeOut>
    <div bind:this={ground} class="ground" class:down={run === "down"} role="tree" aria-label="Passages">
      {#each seen as { one } (one.key)}
        {@const kin = siblings(one)}
        {@const label = told.get(one.key)}
        <div class="passage" class:question={one.asks} class:wrote={base && one.role === "assistant"} class:on={one.on} class:held={one === inHand && chosen !== null} class:thought={one.thought} class:headed={headed(one) || (one.side && one.after > 0)} class:told={label !== undefined} class:over={over?.key === one.key} class:dim={sought !== null && !sought.has(one.key)} use:hung={one.key} style:width="{one.w}px" style:height="{one.h}px" style:--rest="{wide - (one.side ? one.x : 0)}px" style:--figures={one === inHand ? `${figures}px` : undefined}
          role="treeitem" aria-selected={one === inHand} aria-level={1} aria-posinset={kin.indexOf(one) + 1} aria-setsize={kin.length} aria-label={called(one)}>
          <div class="in" data-catch={one.asks ? "" : undefined} in:fadeIn={{ duration: one.live ? 360 : 260, delay: one.live ? 140 : 0 }}>
            {#if (headed(one) || (one.side && one.after && (one.asks || resting)) || away(one)) && near > 0.02}
              <p class="head">{@render head(one, one.side ? one.after : 0)}</p>
            {/if}
            {#if near > 0.02}
              {@const stop = one.rides !== null ? one.starts[one.rides] ?? one.text.length : one === inHand && parted !== null ? one.starts[parted + 1] ?? one.text.length : Infinity}
              <div class="lines">{#each one.columns as { x, from: first, to } (first)}<div class="column" style:translate="{x}px 0">{#each one.lines.slice(first, to) as line, i (i)}<div class:more={line.at < 0} class:rest={line.at >= stop}>{#if line.at >= 0 && line.at < stop && line.at + line.text.length > stop}{line.text.slice(0, stop - line.at)}<span class="rest">{line.text.slice(stop - line.at)}</span>{:else}{line.text}{/if}</div>{/each}</div>{/each}{#if one.rides !== null}{@const box = one.rides ? boxAt(one, one.rides - 1) : null}<i class="caret" style:left="{box ? box.x + box.w + 3 : 0}px" style:top="{(box?.y ?? 0) + 2}px"></i>{:else if one.live}{@const [x, y] = lineAt(one, one.lines.length - 1)}<i class="caret" style:left="{x + (one.lines.at(-1)?.wide ?? 0) + 3}px" style:top="{y + 2}px"></i>{:else if one.role === "assistant" && near > 0.5}{@const marks = marksOf(one)}{#if marks.first && one.share !== null && siblings(one).length > 1 && !(one === inHand && parted !== null)}<i class="first" style:left="{marks.first.x - 3}px" style:top="{marks.first.y}px" style:width="{marks.first.w + 5}px"></i>{/if}{#each one.on || over?.key === one.key ? marks.near : [] as { x, y, w, much }, i (i)}<i class="undecided" style:left="{x}px" style:top="{y + 21}px" style:width="{w}px" style:--much={(0.28 + 0.72 * much).toFixed(2)}></i>{/each}{/if}</div>
            {/if}
            {#each bywaysOf.get(one.key) ?? [] as way (way.key)}<div class="byway" class:over={over?.way?.key === way.key} style:translate="{way.x + OFF}px {lineOf(one) + UNDER - 27}px" in:fadeIn={{ duration: 420, delay: 260 }} out:fadeOut={{ duration: 120 }}>{way.text}<small>{percent(way.p)}</small></div>{/each}
            {#if searched && near > 0.3 && sought?.has(one.key)}{#each hitsIn(one) as { x, y, w }, i (i)}<span class="hit" style:left="{x - 2}px" style:top="{y}px" style:width="{w + 4}px"></span>{/each}{/if}
            {#if over?.way?.one.key === one.key}{@const box = boxAt(one, over.way.n)}{#if box}<span class="under" style:left="{box.x - 3}px" style:top="{box.y}px" style:width="{box.w + 6}px"></span>{/if}{/if}
            {#if label}<div class="brief" style:width="{label.wide}px" style:--lines={label.lines} style:--over="{label.over}px" style:--inset="{label.inset}px" in:fadeIn={{ duration: 180 }} out:fadeOut={{ duration: 120 }}>{label.text}</div>{/if}
            {#if one === inHand && parted !== null}{@const box = boxAt(one, parted)}{#if box}<i class="caret" style:left="{box.x + box.w + 1}px" style:top="{box.y + 2}px" in:fadeIn></i>{/if}{/if}
            {#if pressed?.key === one.key}{@const box = boxAt(one, pressed.n)}{#if box}<span class="pressed" style:left="{box.x - 2}px" style:top="{box.y - 1}px" style:width="{box.w + 4}px">{box.text}</span>{/if}
            {:else if over?.key === one.key && over.word !== null}{@const box = boxAt(one, over.word)}{#if box}<span class="under" style:left="{box.x - 3}px" style:top="{box.y}px" style:width="{box.w + 6}px"></span>{/if}{/if}
          </div>
        </div>
      {/each}
    </div>
  </div>
  {/if}

  {#if empty}
    <div class="none" in:fadeIn style:left="{middle[0]}px" style:top="{middle[1]}px"><h2>{chatOr("Nothing has been said yet", "Nothing has been written yet")}</h2><p>{bench ? chatOr("Every way the conversation goes is kept here. You can go back to any of them.", "Every way the text goes is kept here. You can go back to any of them.") : chatOr("Ask something below. Every way the answer goes is kept here. You can go back to any of them.", "Every way the text goes is kept here. You can go back to any of them.")}</p></div>
  {/if}

  {#if preview}<div class="preview" data-catch bind:clientHeight={tall} style:left="{preview.x}px" style:top="{preview.y}px" style:max-width="{preview.wide}px" style:visibility={tall ? null : "hidden"} transition:fadeIn={{ duration: 120 }}>{preview.text}</div>{/if}

  {#if fork}
    {@const { one, n } = fork}
    <Fork word={one.words[n]} taken={fork.taken} {exact} x={fork.x} y={fork.y} side={fork.side} most={fork.most} busy={genStatus.active} onclose={() => { asking = false; from = null; host.focus({ preventScroll: true }); }}
      ongo={(way) => { asking = false; from = null; choose(way); }} onswap={(id) => { const raw = one.words[n].raw!, answer = knotOf(one); asking = false; from = null; chosen = null; swap(answer, raw, id); }}
      onwrite={() => { if (held.from) write([held.from]); asking = false; }} onlook={() => inside(one, n)} />
  {/if}

  {#if tools && inHand && !finding && !fork}{#key inHand.key}
    <div class="tools keep" data-catch style:left="{tools.x}px" style:top="{tools.y}px" in:rise={{ y: 4 }} out:fadeOut>
      {#if noting}
        {@const id = endOf(inHand) ?? inHand.knots[0]}
        <!-- svelte-ignore a11y_autofocus -->
        <form onsubmit={(event) => { event.preventDefault(); void note(inHand!, new FormData(event.currentTarget).get("note") as string); noting = false; }}><input name="note" autofocus value={node(id)?.notes ?? ""} placeholder="A note on this passage" aria-label="Note" maxlength="400" onkeydown={(event) => { if (event.key === "Escape") { event.stopPropagation(); noting = false; } }} onblur={(event) => { if (noting) { void note(inHand!, event.currentTarget.value); noting = false; } }} /></form>
      {:else}
        <IconButton icon="star" label={inHand.starred ? "Take the mark off" : "Mark it"} pressed={inHand.starred} onclick={() => void star(inHand!)} />
        <IconButton icon="pencil" label="Write a note" onclick={() => { noting = true; }} />
        {#if inHand.folds}<IconButton icon="expand" label={folded(inHand) ? "Show all of it" : "Fold it"} pressed={!folded(inHand)} onclick={() => fold(inHand!)} />{/if}
        <IconButton icon="trash" label="Cut it and what follows" disabled={inHand.knots.some(loomNodeIntersectsGeneration)} onclick={() => void remove(inHand!)} />
        {#if bench}<IconButton icon="menu" label="More" onclick={() => menuOf(inHand!)} />{/if}
      {/if}
    </div>
  {/key}{/if}

  {#if run !== "down" && (bench || !stripped(place))}
    <div class="eye keep" data-catch style:right="{place.w - room.right + (place.w < 860 ? 12 : 24)}px" style:bottom="{beside || crowded ? foot + 14 : 28}px">
      {#if !round}
        <IconButton icon="search" label="Find a passage (/)" pressed={finding} onclick={find} />
        {#if place.h - foot > 380}<IconButton icon="plus" label="Nearer (+)" onclick={() => nearer(1.35)} /><IconButton icon="minus" label="Farther (−)" onclick={() => nearer(1 / 1.35)} />{/if}
        <IconButton icon="focus" label="See all of it (0)" onclick={all} />
        <IconButton icon="expand" label={whole ? "Fold long passages" : "Show every word"} pressed={whole} onclick={() => inFull(!whole)} />
      {/if}
      {#if !exact}<IconButton icon="globe" label={round ? "Back to the map" : "See it on a globe"} pressed={round} onclick={() => setSimpleSurface(round ? "loom" : "immersive")} />{/if}
    </div>
  {/if}

  {#if finding}<Find {place} {foot} right={room.right} passages={tree.all} onfound={(found, words) => { wanted = found; said = words; }} ongo={(one, at) => choose(one, true, at < 0 ? null : wordAt(one, at))} onsee={(one, at) => { if (run === "down" && !one.on) return; chosen = one.key; from = null; bring(one, at < 0 ? null : wordAt(one, at)); }} onclose={() => { finding = false; wanted = null; said = ""; host.focus({ preventScroll: true }); }} />{/if}

  {#if cut}<div class="cut keep" data-catch style:left="{middle[0]}px" style:bottom="{foot + 18}px" in:rise out:fadeOut><span>{cut.n === 1 ? "One passage cut" : `${cut.n} passages cut`}</span><button type="button" onclick={undo}>Undo</button></div>{/if}
</div>

<style>
  /* (As large as the window, and not `fixed`: an iPhone would keep the last sheet's color behind its address bar.) */
  .loom { position: absolute; inset: calc(-1 * var(--top-h, 64px)) 0 0; overflow: hidden; outline: 0; cursor: grab; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; }
  .bench { inset: 0; }
  .loom.hand { cursor: pointer; }
  .loom.dragging { cursor: grabbing; }
  .scene, .ground { position: absolute; inset: 0; }
  .round { position: absolute; inset: 0; pointer-events: none; }
  /* (Under the header, and under what stands at the foot, it fades: no line of it is seen cut by either.) */
  .scene, .round { --open: linear-gradient(transparent calc(var(--top) - 8px), #000 calc(var(--top) + 18px) calc(100% - var(--foot) - 34px), transparent calc(100% - var(--foot) + 6px)); -webkit-mask-image: var(--open); mask-image: var(--open); }
  .walled { -webkit-mask-image: var(--open), linear-gradient(to right, #000 calc(var(--wall) - 56px), transparent var(--wall)); mask-image: var(--open), linear-gradient(to right, #000 calc(var(--wall) - 56px), transparent var(--wall)); -webkit-mask-composite: source-in; mask-composite: intersect; }
  /* (On the workbench it ends beside the thread and the instruments: it fades there, and isn't cut.) */
  .bench::before, .bench::after { content: ""; position: absolute; inset: 0 auto 0 0; z-index: 10; width: 32px; background: linear-gradient(to right, var(--paper), transparent); pointer-events: none; }
  .bench::after { inset: 0 0 0 auto; background: linear-gradient(to left, var(--paper), transparent); }
  .ground { --z: 1; width: 0; height: 0; transform-origin: 0 0; pointer-events: none; }
  .passage { position: absolute; left: 0; top: 0; color: var(--ink3); transition: color var(--glide) var(--ease), opacity var(--glide) var(--ease); }
  .on { color: var(--ink); }
  /* (In a text of two hands the model's words have its color, as on the page: panels/writing/Text.) */
  .wrote.on .lines, .wrote.on .brief { color: color-mix(in oklab, var(--tint) 58%, var(--ink)); }
  .thought.on { color: var(--ink2); }
  .told { z-index: 1; }
  .over:not(.on) { color: var(--ink2); }
  .dim { opacity: var(--dim); }
  .in { position: absolute; inset: 0; }
  /* (What the light beside it leaves on a bubble lies between its ground and its words.) */
  .question .in { isolation: isolate; border-radius: 20px; }
  .question .in::before { content: ""; position: absolute; z-index: -2; inset: 0; border-radius: 20px; background: color-mix(in oklab, var(--tint) 7%, var(--wash)); transition: background-color var(--glide) var(--ease); }
  /* (From far off, one whose words have no room is no empty box.) */
  .question:not(.told) .in::before, .question:not(.told) .in::after { opacity: var(--near); }
  .question.on .in::before { background: color-mix(in oklab, var(--tint) 16%, var(--wash)); }
  .held:not(.question) .in::before { content: ""; position: absolute; inset: -7px min(-13px, 100% - var(--figures, 0px) - 13px) 0 -11px; border-radius: 14px; background: color-mix(in oklab, var(--tint) 9%, transparent); opacity: var(--near); }
  .held.headed:not(.question) .in::before { top: -27px; }
  .down .held:not(.question) .in::before { bottom: -7px; }
  .lines { position: absolute; inset: 0; opacity: var(--near); font: 400 16px/24px var(--text); white-space: pre; }
  /* (A line with nothing in it is one all the same.) */
  .column > div { min-height: 24px; }
  .column { position: absolute; left: 0; top: 0; }
  .question .column { left: 16px; top: 10px; }
  .left { pointer-events: none; }
  .more { color: color-mix(in oklab, var(--tint) 80%, var(--ink)); font-weight: 500; }
  .head { position: absolute; left: 0; bottom: calc(100% + 3px); display: flex; align-items: center; gap: 8px; max-width: 420px; margin: 0; color: var(--ink3); font: 500 13px/18px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; opacity: var(--near); }
  .on .head { color: var(--ink2); }
  .head b { overflow: hidden; color: var(--tint); font-weight: 500; text-overflow: ellipsis; }
  .head em { overflow: hidden; font-style: normal; text-overflow: ellipsis; }
  .question .head { left: 14px; }
  .head .made { color: var(--made); }
  .head .pick { color: var(--ink); }
  .bench .head { max-width: 480px; }
  /* Down one column what has no room beside the rest is left out: it would come on a second line. */
  .down .head { flex-wrap: wrap; gap: 0 8px; width: max-content; max-width: var(--rest); height: 18px; overflow: hidden; }
  /* (A label keeps its size on the screen, whatever the loom's is.) */
  .brief { position: absolute; left: calc(var(--inset) / var(--z)); bottom: calc(-10px + var(--over) / var(--z)); display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: var(--lines); line-clamp: var(--lines); transform: scale(calc(1 / var(--z))); transform-origin: 0 100%; opacity: var(--brief); font: 500 13px/17px var(--text); white-space: normal; overflow-wrap: anywhere; }
  .question .brief { left: 50%; top: 50%; bottom: auto; padding: 3.5px 10px; border-radius: 12px; background: color-mix(in oklab, var(--tint) 9%, var(--wash)); transform: translate(-50%, -50%) scale(calc(1 / var(--z))); transform-origin: 50% 50%; text-align: center; text-wrap: balance; }
  .question:not(.on) .brief { color: var(--ink2); }
  .question.on .brief { background: color-mix(in oklab, var(--tint) 18%, var(--wash)); }
  .down .brief { top: 50%; bottom: auto; transform: translateY(-50%) scale(calc(1 / var(--z))); transform-origin: 0 50%; }
  .down .question .brief { left: 0; text-align: left; }
  .tag, .card { position: absolute; left: 0; top: 0; }
  .tag { overflow: hidden; padding: 0 8px; border-radius: 9px; background: color-mix(in oklab, var(--paper) 88%, transparent); color: var(--ink2); font: 500 13px/20px var(--text); text-align: center; text-overflow: ellipsis; white-space: nowrap; opacity: var(--o); }
  .tag.on, .tag.over { color: var(--ink); }
  .tag.dim { opacity: var(--dim); }
  .tag.asks { padding: 0 10px; border-radius: 12px; background: color-mix(in oklab, var(--tint) 9%, var(--wash)); line-height: 24px; }
  .tag.asks.on { background: color-mix(in oklab, var(--tint) 18%, var(--wash)); }
  .card { padding: 12px 16px 13px; border-radius: 20px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(18px); backdrop-filter: blur(18px); color: var(--ink); }
  .card .head { position: static; margin-bottom: 4px; opacity: 1; }
  .said { margin: 0; font: 400 15px/23px var(--text); white-space: pre-line; }
  .rest { opacity: 0.6; }
  /* A word the model nearly wrote another in the place of, and the one a way differs by. */
  .undecided { position: absolute; height: 2px; border-radius: 1px; background: var(--tint); opacity: calc(var(--much) * 0.8); }
  .first { position: absolute; z-index: -1; height: 24px; border-radius: 7px; background: color-mix(in oklab, var(--tint) 17%, transparent); }
  .question .undecided, .question .first { display: none; }
  /* A word the model nearly wrote, on its own little stream. */
  .byway { position: absolute; left: 0; top: 0; z-index: 1; opacity: var(--near); color: var(--ink3); font: 400 16px/24px var(--text); white-space: pre; transition: color var(--fast) var(--ease); }
  .byway small { margin-left: 7px; color: var(--ink3); font: 500 12px/24px var(--text); font-variant-numeric: tabular-nums; }
  .byway.over { color: var(--ink); }
  /* (Between two words there are 4 px: any wider, and it stands on the next one's first letter.) */
  .caret { position: absolute; width: 2px; height: 19px; border-radius: 1px; background: var(--tint); }
  .pressed { position: absolute; height: 26px; padding: 0 2px; border-radius: 6px; background: var(--tint); color: var(--paper); font: 400 16px/26px var(--text); white-space: pre; }
  .hit { position: absolute; z-index: -1; height: 24px; border-radius: 7px; background: color-mix(in oklab, var(--tint) 34%, transparent); opacity: var(--near); }
  .under { position: absolute; height: 24px; border-radius: 7px; background: color-mix(in oklab, var(--tint) 24%, transparent); }

  .none { position: absolute; width: min(420px, 84vw); translate: -50% -50%; text-align: center; }
  .none h2 { margin: 0 0 8px; color: var(--ink); font: 600 28px/1.2 var(--display); letter-spacing: -0.01em; }
  .none p { margin: 0; color: var(--ink2); font: 400 16px/25px var(--text); text-wrap: balance; }
  .tools, .eye, .cut { position: absolute; z-index: 22; display: flex; align-items: center; padding: 4px; border-radius: 24px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px); cursor: default; }
  .tools { translate: -100% -100%; }
  .tools input { width: 240px; height: 40px; padding: 0 14px; border: 0; outline: 0; background: none; color: var(--ink); font: 500 15px/20px var(--text); }
  .eye { flex-direction: column; }
  .cut { gap: 12px; padding: 6px 6px 6px 18px; translate: -50% 0; color: var(--ink); font: var(--type-control); }
  .cut button { height: 36px; padding: 0 16px; border: 0; border-radius: 18px; background: var(--ink); color: var(--paper); font: inherit; cursor: pointer; }
  .preview { position: absolute; z-index: 21; box-sizing: border-box; width: max-content; padding: 12px 16px; translate: -50% 0; border-radius: 16px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(20px); backdrop-filter: blur(20px); color: var(--ink); font: 400 14.5px/21px var(--text); white-space: pre-wrap; pointer-events: none; }
</style>
