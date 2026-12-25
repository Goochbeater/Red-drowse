<script lang="ts">
  // An exchange in English, on the same letter paper turned on its side: the rules run across, the English is written large on them,
  // and what Daughter wrote stands small beneath, a line under a line. A verse that has just been written is played: each petal
  // brings its character to the word it is a part of, a brush writes it there at the size of the word, and when the last of them is
  // written they go down to their own places and the ink where they stood runs into the word.
  import { onDestroy, tick, untrack } from "svelte";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { director, still } from "./director.svelte";
  import { GLIDES, type Glide } from "./glide";
  import { pales, palesHere, regroup, release, stands, tops, type Stood } from "./gust";
  import { set } from "./hand";
  import Redo from "./Redo.svelte";
  import { BLEED, FORMS, Ink, WRITES, soaked, type Drop, type Soak } from "./ink";
  import { lined, size, worded, type Word } from "./lines";
  import { LETTERS, isMark, spelled } from "./mind/letters";
  import type { Stroke } from "./mind/writer";
  import { gloss, neurons, word } from "./neurons";
  import { paced, played } from "./pace";
  import type { Flight } from "./stage";
  import type { Start } from "./talk.svelte";
  import { tongue } from "./tongue.svelte";
  import { seeded } from "./tree";
  import { view } from "./view.svelte";

  let { turn, you, asked, reads, its, by, adds, strokes, quick, gone, brings, room, small, chosen, from, stood, onwrote, onheard, onredo, onchoose, onpoint }: {
    /** Which exchange of the page's it is, by the line it begins with. */
    turn: number;
    /** The visitor's line in Daughter's characters; what they wrote, if that was English; and what the characters say, where that is
     * something else. */
    you: readonly number[]; asked?: string; reads?: string;
    /** The verse, the neuron that did most for each character of it, and where something was written on to it. */
    its: readonly number[]; by: readonly number[]; adds: readonly number[];
    /** What was seen as it was written, for a verse that is to be played; and whether it is only gone over again. */
    strokes: Stroke[] | null; quick: boolean;
    /** The wind has taken it from this character on. */
    gone: number | null;
    /** What was chosen to be written there first is on its way. */
    brings: Glide | null;
    /** How wide the sheet is, how high it had best not be more than, and how much less there is over and under each line than there might be,
     * px (`--tight`, in daughter.css); and whether there is little room. */
    room: readonly [wide: number, high: number, tight: number]; small: boolean;
    /** The character that is being read. */
    chosen: number | null;
    /** Where on the screen the visitor's line comes from. */
    from: Start | null;
    /** Where all that was on the sheet stood that this one takes the place of. */
    stood: Stood;
    onwrote: () => void; onheard: (upTo: number) => void; /** The visitor would say it another way. */ onredo: () => void; onchoose: (at: number) => void; /** These characters are pointed at, or none. */ onpoint: (letters: readonly number[] | null) => void;
  } = $props();

  /** Words that say little by themselves. */
  const SMALL = new Set("a an the to of in on at by for from with and or but is are was were be it its that this do does did not".split(" "));
  // (It is as large as suits what was written first.)
  const lines = $derived(lined(its, adds, you)), big = $derived(size(you.length, lines.filter(([{ from }]) => from < (adds[0] ?? Infinity)), room, small));
  /** Every word of the verse in turn, and for each line where its own begin. */
  const said = $derived(worded(its, by, lines));
  /** The word a character turned into, or one that has something of it. */
  const home = (at: number | null) => { if (at === null) return -1; const own = said.words.findIndex((word) => word.own.includes(at)); return own < 0 ? said.words.findIndex((word) => word.of.includes(at)) : own; };
  const line = $derived(asked ?? tongue.say(you));
  /** A word is the same one if it is said the same and comes from the same place in the verse. (Of two that do, the first is the same as
   * the first.) */
  const names = $derived.by(() => {
    const many = new Map<string, number>();
    return said.words.map(({ of, line, text }) => { const name = `${of[0] ?? `- ${line}`} ${text.toLowerCase().replace(/[^\p{L}\p{N}’']/gu, "")}`, n = many.get(name) ?? 0; many.set(name, n + 1); return n ? `${name} ${n}` : name; });
  });

  let sheet = $state<HTMLElement>(), canvas = $state<HTMLCanvasElement>(), wrote = $state<HTMLElement>();
  let playing = $state(false), tall = $state(0), below = $state(false);
  /** What has been played of the verse, or is being: what hasn't been yet is not to be seen, nor what the wind has taken. */
  let begun = $state.raw<Stroke[] | null>(untrack(() => (strokes && played.has(strokes) ? strokes : null)));
  const fresh = $derived(strokes !== null && strokes !== begun && !view.loom), hushed = $derived(fresh || gone !== null);
  let stamped = $state(untrack(() => !hushed && its.length > 0));
  /** The first of its characters that is new, or is gone. */
  const since = $derived(gone ?? (strokes ? its.length - strokes.length : 0));
  let alive = true;
  // (It may be taken away while it is still being written.)
  onDestroy(() => { alive = false; if (playing) director.finish(); });
  /** Its line has only just been sent: there is nothing on it yet. */
  const comes = untrack(() => from !== null);
  let carried = false;

  /** Where something of the sheet's stands on it: its middle, and how wide it is. (Not where it is seen, if it is on its way.) */
  const spot = (of: HTMLElement) => {
    let [x, y] = [of.offsetWidth / 2, of.offsetHeight / 2];
    for (let at: HTMLElement | null = of; at && at !== sheet; at = at.offsetParent as HTMLElement | null) { x += at.offsetLeft; y += at.offsetTop; }
    return { x, y, wide: of.offsetWidth };
  };
  // What stays when the verse is written otherwise, or set in another size, goes from where it stood to where it stands now.
  let were: Stood = untrack(() => new Map(stood)), caught: unknown = untrack(() => (stood.size ? strokes : null)), held = untrack(() => room), runs: Animation[] = [];
  $effect.pre(() => {
    void [said, big, room, you];
    untrack(() => {
      if (!sheet || playing || fresh && caught === strokes) return;
      caught = strokes;
      were = held === room ? stands(sheet) : new Map();
      // (What is said otherwise now, as a better translation of it is there, pales where it stood.)
      if (!fresh && gone === null && were.size && !still()) { const stay = new Set(names), stood = tops(); void tick().then(() => regroup(stood)); palesHere([...sheet.querySelectorAll<HTMLElement>(".word")].filter((one) => !stay.has(one.dataset.key!))); }
      held = room;
    });
  });
  // (Its seal is set again where it ends then.)
  $effect.pre(() => { if (fresh && gone === null) untrack(() => { const seal = sheet?.querySelector<HTMLElement>(".seal.stamped"); if (seal) pales(seal); }); });
  /** Whatever it was doing it leaves off, for something else to take it on from there, if it is on its way at that speed. */
  const halts = (one: HTMLElement) => { const under = one.getAnimations().filter((run) => !(run instanceof CSSTransition || run instanceof CSSAnimation) && run.playState === "running"); for (const run of under) run.cancel(); return under.length ? "cubic-bezier(.25, .45, .2, 1)" : "cubic-bezier(.45, 0, .15, 1)"; };
  /** `waits`: it is still to stand where it stood, until it is known what is written with it. */
  function settle(new_ = true, waits = false) {
    const had = were;
    if (!waits) were = new Map();
    if (still() || !had.size) return;
    for (const run of runs) run.cancel();
    runs = [];
    for (const one of sheet!.querySelectorAll<HTMLElement>("[data-key]:not(.seal)")) {
      const was = had.get(one.dataset.key!), now = spot(one), rule = one.matches(".line");
      if (was) {
        const easing = rule ? "cubic-bezier(.45, 0, .15, 1)" : halts(one);
        const { opacity } = getComputedStyle(one);
        // (It may have been coming up.)
        if (was.shows < Number(opacity) - 0.01 && !waits) one.animate([{ opacity: was.shows }, { opacity }], { duration: 520, delay: was.shows ? 0 : 160, easing: "ease-out", fill: "backwards" });
        const dx = was.x - now.x, dy = rule ? was.y - one.offsetTop - one.offsetHeight : was.y - now.y, by = rule ? 1 : was.size / parseFloat(getComputedStyle(one).fontSize);
        // (It has no size where the sheet was away in between.)
        if (!(by > 0) || Math.abs(rule ? 0 : dx) + Math.abs(dy) <= 0.6 && Math.abs(by - 1) <= 0.004) continue;
        const run = one.animate([{ transform: rule ? `translateY(${dy}px)` : `translate(${dx}px, ${dy}px) scale(${by})` }, { transform: "none" }], { duration: 780, easing, pseudoElement: rule ? "::after" : undefined });
        if (waits) run.pause();
        runs.push(run);
      } else if (new_ && one.matches(".word")) halts(one), one.animate([{ opacity: 0, filter: "blur(5px)" }, { opacity: 1, filter: "blur(0)" }], { duration: 520, delay: 160, easing: "ease-out", fill: "backwards" });
    }
  }
  /** The dye that was there fades, as another spreads in its place. */
  function fade() {
    if (!canvas?.width || still()) return;
    const past = document.createElement("canvas");
    past.width = canvas.width;
    past.height = canvas.height;
    past.getContext("2d")!.drawImage(canvas, 0, 0);
    past.style.cssText = `position: absolute; z-index: -1; left: ${-BLEED}px; top: ${-BLEED}px; width: ${canvas.style.width}; height: ${canvas.style.height}; pointer-events: none;`;
    canvas.before(past);
    past.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 620, easing: "ease-in-out", fill: "forwards" }).finished.finally(() => past.remove());
  }
  const parts = () => ({ words: [...sheet!.querySelectorAll<HTMLElement>(".word")], letters: new Map([...sheet!.querySelectorAll<HTMLElement>(".its .zi")].map((one) => [Number(one.dataset.i), one])) });
  /** Each character's dye: under the word it turned into, its own share of it, or none. */
  function drops(at: (i: number) => number, due?: (word: number) => number): Drop[] {
    const { words, letters } = parts(), own = new Map(said.words.flatMap(({ own }, w) => own.map((i, k) => [i, { w, k, many: own.length }] as const))), high = big * 0.92;
    return its.flatMap((id, i): Drop[] => {
      const letter = letters.get(i), of = own.get(i);
      if (!letter) return [];
      const there = spot(letter), word = of && words[of.w] && spot(words[of.w]);
      if (!word) return [{ x: there.x, y: there.y, kind: neurons[by[i]]?.kind ?? 5, at: at(i), letter: "", plain: true, dry: true }];
      const { w, k, many } = of!, apart = Math.max(word.wide / many, high * 0.96), x = word.x + (k - (many - 1) / 2) * apart;
      return [{ x, y: word.y + big * 0.03, kind: neurons[by[i]]?.kind ?? 5, at: at(i), letter: LETTERS[id], plain: false, over: [Math.max(word.wide / many, high) * 0.5 + big * 0.62, big * 0.98], ...(due && i >= since ? { sinks: { x: there.x, y: there.y, size: parseFloat(getComputedStyle(letter).fontSize), at: due(w) } } : {}) }];
    });
  }
  function rest(calm = true) {
    if (!canvas || !sheet) return;
    const there = hushed ? since : its.length;
    // (The seal stands at the end of the last line, or under it where that is full.)
    const last = sheet.querySelector<HTMLElement>(".line:last-of-type .word:last-of-type");
    below = last !== null && spot(last).x + last.offsetWidth / 2 > sheet.offsetWidth - 56;
    tall = sheet.offsetHeight;
    new Ink(canvas, sheet.offsetWidth, sheet.offsetHeight, big * 0.92, drops((i) => (i < there ? -9 : 9))).draw(0, theme.mode === "dark");
    stamped = !hushed && its.length > 0;
    onheard(there);
    const seal = sheet.querySelector<HTMLElement>(".seal"), stood = were.get("seal");
    if (calm && !hushed) settle();
    if (seal && stood && !hushed && !still()) void tick().then(() => {
      const now = spot(seal), dx = stood.x - now.x, dy = stood.y - now.y;
      halts(seal);
      if (Math.abs(dx) + Math.abs(dy) > 0.6) seal.animate([{ translate: `${dx}px ${dy}px` }, { translate: "0 0" }], { duration: 780, easing: "cubic-bezier(.45, 0, .15, 1)" });
    });
  }

  // Dry, with nothing to play; or played, once, when it has just been written and there is English for it.
  $effect(() => {
    void [said, big, room, sheet, canvas, theme.mode, gone];
    const next = fresh ? strokes : null;
    untrack(() => {
      if (strokes && view.loom) { played.add(strokes); begun = strokes; }
      if (!canvas || !sheet || playing) return;
      if (next) { settle(false, true); void begin(next); } else { rest(); if (from && !carried && !still()) carry(from); }
    });
  });
  let waits: Stroke[] | null = null;
  async function begin(next: Stroke[]) {
    if (waits === next) return;
    waits = next;
    onheard(since);
    if (from && !carried && !still()) carry(from);
    await tongue.ready(lines.flat().map(({ ids }) => ids), 1100);
    await tick();
    if (!alive || strokes !== next) return;
    const start = since;
    played.add(next);
    begun = next;
    if (view.loom) { brings?.lose(); rest(); return; }
    perform(next, start);
  }
  $effect(() => {
    const watch = new ResizeObserver(() => { if (sheet && !playing && !hushed && sheet.offsetHeight !== tall) rest(); });
    watch.observe(sheet!);
    void document.fonts.ready.then(() => { if (alive && sheet && !playing && !hushed) rest(); });
    return () => watch.disconnect();
  });

  function perform(fresh: Stroke[], start: number) {
    const moved = start > 0;
    if (still()) { rest(); onwrote(); return; }
    if (moved) fade();
    rest(false);
    // (What it writes from its first character on, or only the end of the verse. The first may be on its way there by itself.)
    const { words, letters } = parts();
    // (A line break has no place to be brought to: its petal falls.)
    if (!letters.has(start)) brings?.lose();
    const glide = brings && !brings.over ? brings : null, ids = fresh.map(({ id }) => id), times = glide ? [GLIDES, ...paced(ids.slice(1), GLIDES + 0.42)] : paced(ids, quick ? 1.02 : from || moved ? 1.05 : 1.25, quick), lands = its.map((_, i) => (i < start ? -9 : times[i - start])), fires: { at: number; act: Float32Array; lead: number }[] = [], flights: Flight[] = [], random = seeded(its.length * 7919 + its[0]);
    // A word comes up when the last of its characters has formed. One that none turned into comes with the one it goes with, and one that
    // was said before the wind came is still there.
    const brought = glide ? bringing(start) : -1, stays = said.words.map((word, w) => word.last < start || word.of.length > 0 && word.of.every((i) => i < start) && were.has(names[w]));
    const due = said.words.map(({ own, last }, w) => (stays[w] ? -9 : w === brought ? GLIDES : own.length ? own.every((i) => i < start) && glide ? GLIDES + 0.06 : Math.max(times[0] - 0.2, ...own.map((i) => lands[i])) + WRITES + (quick ? 0.04 : 0.16) : -1));
    release(turn, (key) => names.some((name, w) => stays[w] && name === key));
    settle(false);
    said.words.forEach(({ own, of, line, last }, w) => { if (own.length || last < start || stays[w]) return; const with_ = home(of[0] ?? null), near = with_ >= 0 && due[with_] >= 0 ? due[with_] : due.find((at, k) => at >= 0 && said.words[k].line === line) ?? (lands.at(-1) ?? 0); due[w] = near - 0.08; });
    // (Where all of it may stand elsewhere now, the dye spreads anew.)
    const ink = drops((i) => (i < start && moved ? 0.18 + 0.1 * random() : lands[i]), (w) => due[w]).map((drop, k): Drop => { const i = [...letters.keys()][k]; return i < start || brought >= 0 && said.words[brought].own.includes(i) || glide && i === start ? { ...drop, plain: true, sinks: undefined } : drop; }), forms = new Map(its.map((_, i) => i).filter((i) => letters.has(i)).map((i, k) => [i, ink[k]]));
    fresh.forEach(({ id, neuron, near, p, act }, k) => {
      const i = start + k, drop = forms.get(i), takes = quick ? 0.66 + random() * 0.24 : 1.0 + random() * 0.32, leaves = lands[i] - takes;
      fires.push({ at: leaves - 0.04, act: Float32Array.from(act, (much, n) => much / neurons[n].max), lead: neuron });
      if (!drop || glide && !k) return;
      flights.push({ flower: neuron, token: LETTERS[id], x: drop.x, y: drop.y, leaves, lands: lands[i], size: drop.plain ? 17 : big * 0.86 });
      // What it might have written goes by, and falls.
      if (!quick && near.length && p < 0.62 && i % 3 === 0) {
        const other = near[Math.floor(random() * near.length)], own = neurons.findIndex(({ token }) => token === LETTERS[other]);
        flights.push({ flower: own < 0 ? neuron : own, token: LETTERS[other], x: drop.x - 60 - random() * 170, y: drop.y + 40 + random() * 160, leaves: leaves - 0.1, lands: lands[i] + 0.35, size: big * 0.72, falls: true });
      }
    });
    const events: [at: number, does: () => void][] = [];
    if (glide) {
      const word = words[brought], letter = letters.get(start)!, both = word ? [word, letter] : [letter], say = (how: string) => both.forEach((one) => { one.dataset.flies = how; });
      say("");
      glide.lead(word ?? null, letter);
      events.push([GLIDES, () => { say("there"); glide.end(); }], [GLIDES + 0.4, () => say("dries")]);
    }
    // The ink runs into a word from its own characters or, where it has none, from the word it goes with.
    const corner = sheet!.getBoundingClientRect(), soaks = words.flatMap((word, w): Soak[] => {
      if (due[w] < 0 || w === brought) return [];
      const { left, top } = word.getBoundingClientRect(), x = left - corner.left, { own, of } = said.words[w], with_ = own.length ? -1 : home(of[0] ?? null), size = set(word), from = own.length ? own.map((i) => forms.get(i)!.x - x) : [with_ >= 0 && with_ !== w ? spot(words[with_]).x - x : 0];
      return [{ x, y: top - corner.top - sheet!.clientTop, set: size, kind: said.words[w].kind, from, at: due[w], takes: Math.max(0.42, Math.min(0.9, 0.3 + size.wide / (big * 5.2))) * (quick ? 0.7 : 1) }];
    });
    words.filter((_, w) => due[w] >= 0 && w !== brought).forEach((word, k) => { word.dataset.wet = ""; events.push([soaked(soaks[k]), () => { delete word.dataset.wet; }]); });
    for (const [i, letter] of letters) { if (i < start || glide && i === start) continue; letter.dataset.wet = ""; const { sinks, plain } = forms.get(i)!; events.push([plain ? lands[i] : sinks!.at + 0.56, () => { delete letter.dataset.wet; }]); }
    events.sort((a, b) => a[0] - b[0]);
    const page = new Ink(canvas!, sheet!.offsetWidth, sheet!.offsetHeight, big * 0.92, ink, soaks), last = Math.max(lands.at(-1)! + WRITES + 0.1, ...soaks.map(({ at, takes }) => at + takes));
    playing = true;
    stamped = false;
    onheard(start);
    let next = 0, heard = start;
    director.perform({
      flights, fires, dark: quick, ends: Math.max(last + 0.4, ...soaks.map(soaked)),
      where: () => { const box = sheet!.getBoundingClientRect(); return [box.left, box.top] as const; },
      draw(pen: number) {
        for (; next < events.length && pen >= events[next][0]; next += 1) events[next][1]();
        glide?.at(pen / GLIDES);
        let n = heard;
        while (n < lands.length && pen >= lands[n] + (glide && n === start ? 0 : FORMS)) n += 1;
        page.draw(pen, theme.mode === "dark");
        if (n !== heard) { heard = n; onheard(n); }
        if (!stamped && pen >= last - 0.1) stamped = true;
      },
      done() {
        for (; next < events.length; next += 1) events[next][1]();
        glide?.end();
        playing = false;
        if (alive) rest();
        onwrote();
      },
    });
  }
  /** The word that a character is brought to its place as: the one it turned into, if that says what it means by itself. */
  function bringing(at: number) {
    const plain = (one: string) => one.toLowerCase().replace(/[^\p{L}]/gu, ""), means = plain(word(LETTERS[its[at]])), end = lines.flat().find((one) => one.at.includes(at))?.at.at(-1);
    const says = said.words.flatMap(({ text, last, of }, w) => { const is = plain(text); return last === end && (is === means || is.length > 3 && means.length > 3 && is.slice(0, 4) === means.slice(0, 4)) ? [{ w, far: Math.min(99, ...of.map((i) => Math.abs(i - at))) }] : []; }).sort((a, b) => a.far - b.far)[0];
    if (says) return says.w;
    const w = said.words.findIndex(({ own }) => own.includes(at));
    return w >= 0 && said.words[w].sure[said.words[w].own.indexOf(at)] > 0.5 && !SMALL.has(plain(said.words[w].text)) ? w : -1;
  }
  /** The visitor's line goes up from where it was written to the head of the sheet. */
  function carry({ letters, line: typed, goes }: Start) {
    carried = true;
    const moves = (one: HTMLElement, start: NonNullable<Start["line"]>, own: number, delay: number, edge: number) => {
      // (It has no size where the sheet has been taken away since.)
      if (!(own > 0)) return;
      const box = one.getBoundingClientRect(), dx = start.x - (box.left + box.width * edge), dy = start.y - (box.top + box.height / 2), transformOrigin = edge ? "center" : "left center";
      if (goes) { one.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${start.size / own}) rotate(${start.tilt ?? 0}deg)`, transformOrigin }, { transform: "none", transformOrigin }], { duration: goes, easing: "cubic-bezier(.3, .25, .2, 1)" }); return; }
      one.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${start.size / own})`, transformOrigin: edge ? "center" : "left center", easing: "cubic-bezier(.45, 0, .5, .7)" },
        { transform: `translate(${dx * 0.42 - 20}px, ${dy * 0.36}px) scale(${(1 + start.size / own) / 2}) rotate(${edge ? 5 : -1.5}deg)`, transformOrigin: edge ? "center" : "left center", offset: 0.55, easing: "cubic-bezier(.3, .4, .3, 1)" },
        { transform: "none", transformOrigin: edge ? "center" : "left center" },
      ], { duration: 860, delay, fill: "backwards" });
    };
    if (wrote && typed) moves(wrote, typed, parseFloat(getComputedStyle(wrote).fontSize), 0, 0);
    sheet!.querySelectorAll<HTMLElement>(".you .zi").forEach((one, i) => { const start = letters[Math.min(i, letters.length - 1)]; if (start) moves(one, start, parseFloat(getComputedStyle(one).fontSize), 60 + i * 24, 0.5); });
  }

  // A word under the pointer shows its characters, and a character its word.
  let over = $state.raw<{ word: number; letters: readonly number[] } | null>(null);
  function hover(event: PointerEvent) {
    if (event.pointerType === "touch") return;
    const on = (event.target as Element).closest<HTMLElement>(".word, .its .zi"), next = !on ? null : on.matches(".word") ? Number(on.dataset.w) : home(Number(on.dataset.i)), at = on?.dataset.i === undefined ? undefined : Number(on.dataset.i);
    if (next === (over?.word ?? null) && (at === undefined || over?.letters[0] === at)) return;
    over = next === null ? null : { word: next, letters: at === undefined ? said.words[next].of : [at] };
    onpoint(over?.letters ?? null);
  }
  const read = $derived(home(chosen));
  // (A drag selects, and chooses nothing.)
  function press(at: number | undefined) { if (at !== undefined && getSelection()?.isCollapsed !== false) onchoose(at); }
  function keys(event: KeyboardEvent) {
    const list = parts().words, at = list.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onchoose(said.words[at].of[0]); return; }
    let to = { ArrowRight: at + 1, ArrowLeft: at - 1 }[event.key];
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      const { x, y } = spot(list[at]), way = event.key === "ArrowDown" ? 1 : -1, others = list.map((one, k) => ({ k, ...spot(one) })).filter((one) => (one.y - y) * way > 8), near = way * Math.min(...others.map((one) => one.y * way));
      to = others.filter((one) => Math.abs(one.y - near) < 4).sort((a, b) => Math.abs(a.x - x) - Math.abs(b.x - x))[0]?.k;
    }
    if (to === undefined) return;
    event.preventDefault();
    list[Math.max(0, Math.min(list.length - 1, to))]?.focus();
  }
  const label = ({ text, of }: Word) => `${text}, ${of.map((at) => { const entry = gloss(LETTERS[its[at]]); return entry ? `${LETTERS[its[at]]} ${entry[0]}` : LETTERS[its[at]]; }).join(", ")}`;
</script>

{#snippet characters(ids: readonly number[], places: readonly number[])}
  {#each ids as id, k (places[k])}<span class="zi" class:late={places[k] >= since} class:stop={isMark(id)} class:on={over?.letters.includes(places[k])} class:chosen={chosen === places[k]} data-i={places[k]} data-key="its {places[k]}" aria-hidden="true">{LETTERS[id]}</span>{/each}
{/snippet}

<!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
<div class="sheet across" class:comes class:waits={!its.length} class:hushed class:taken={gone !== null} class:plays={playing || hushed} class:below style:--big="{big}px" bind:this={sheet} onkeydown={keys} onpointerover={hover} onpointerleave={() => { over = null; onpoint(null); }} onclick={(event) => { const on = (event.target as Element).closest<HTMLElement>(".word, .its .zi"); if (on) press(on.dataset.w === undefined ? Number(on.dataset.i) : said.words[Number(on.dataset.w)].of[0]); }}>
  <canvas bind:this={canvas} aria-hidden="true" style:left="{-BLEED}px" style:top="{-BLEED}px"></canvas>
  {#if you.length}
    <div class="line you" data-key="rule">
      <p class="en" class:wet={!line}><span data-key="you" bind:this={wrote}>{line}</span></p>
      {#if reads}<p class="reads">It read “{reads}”</p>{/if}
      <p class="zh" lang="zh-Hant" aria-label={spelled(you)}>{#each you as id, k (k)}<span class="zi" class:stop={isMark(id)} data-key="you {k}" aria-hidden="true">{LETTERS[id]}</span>{/each}</p>
      <Redo onclick={onredo} />
    </div>
  {/if}
  {#each lines as line, l (line[0].from)}
    <div class="line its" class:late={line[0].at[0] >= since} data-first={line[0].at[0]} data-key="rule {line[0].at[0]}" style:--l={l}>
      <p class="en">{#each said.words.slice(said.starts[l], said.starts[l + 1]) as word, k (`${k} ${word.text}`)}{@const w = said.starts[l] + k}<span class="word" role="button" class:late={word.last >= since} class:on={over?.word === w} class:chosen={read === w} data-w={w} data-key={names[w]} data-kind={word.kind} data-last={word.last} data-upto={word.of.length ? Math.max(...word.of) : undefined} tabindex={(read < 0 ? 0 : read) === w ? 0 : -1} aria-label={label(word)} aria-pressed={read === w}>{word.text}</span>{" "}{/each}</p>
      <p class="zh" lang="zh-Hant">{#each line as one (one.from)}{@render characters(one.ids, one.at)}{/each}</p>
    </div>
  {/each}
  {#if its.length}<span class="seal chop" data-key="seal" class:stamped={stamped && !hushed} lang="zh-Hant" aria-hidden="true">花兒</span>{/if}
</div>

<style>
  .sheet { position: relative; width: 100%; isolation: isolate; border-top: 1px solid transparent; }
  .sheet::before { content: ""; position: absolute; left: 0; right: 0; top: -1px; height: 1px; background: var(--rule); transform-origin: left; }
  .comes::before, .comes .you::after { animation: daughter-draws .8s cubic-bezier(.4, 0, .2, 1) backwards; }
  /* (With no answer yet, only if that takes a while.) */
  .waits::before, .waits .you::after { animation-delay: 1.4s; }
  /* A rule is drawn from the left, as a brush would, when there is something new to be written on it. */
  .line::after { content: ""; position: absolute; left: 0; right: 0; bottom: 0; height: 1px; background: var(--rule); transform-origin: left; transition: scale .8s cubic-bezier(.4, 0, .2, 1) calc(var(--l, 0) * 70ms); }
  .hushed .late::after { scale: 0 1; transition: none; }
  canvas { position: absolute; z-index: -1; pointer-events: none; }
  p { margin: 0; }
  .line { position: relative; padding: calc(var(--big) * .24 + 2px - var(--tight, 0px)) 2px calc(var(--big) * .16 + 6px - var(--tight, 0px)); }
  .en { color: var(--ink); font: 400 var(--big)/1.2 var(--serif); letter-spacing: -.012em; text-wrap: pretty; }
  .zh { display: flex; flex-wrap: wrap; gap: 0 .16em; margin-top: calc(var(--big) * .1 + 1px); color: var(--ink3); font: 400 clamp(15px, var(--big) * .46, 18px)/1.45 var(--chinese); }
  .zi { position: relative; border-radius: 6px; transition: color .3s, opacity .3s; }
  .its .zi { cursor: inherit; }
  .stop { margin-inline: -.16em .1em; }
  .you .en { color: var(--red); font: italic 400 clamp(19px, var(--big) * .66, 26px)/1.25 var(--serif); letter-spacing: 0; transition: opacity .6s, filter .6s; }
  .you .en { padding-right: 44px; }
  .you .en > span { display: inline-block; }
  .you .zh { color: color-mix(in srgb, var(--red) 86%, var(--paper)); font-size: clamp(14px, var(--big) * .42, 16px); }
  .you .wet { opacity: 0; filter: blur(6px); }
  .reads { margin-top: 2px; color: var(--ink2); font: italic 400 15px/21px var(--serif); }
  /* A word can be pressed, for how Daughter came to what it was made from. */
  .word { position: relative; display: inline-block; border-radius: 10px; cursor: inherit; -webkit-tap-highlight-color: transparent; }
  .word::before { content: ""; position: absolute; z-index: -1; inset: .02em -.16em -.02em; border-radius: 50% 46% 52% 48% / 48% 52% 46% 54%; background: color-mix(in srgb, var(--red) 0%, transparent); box-shadow: inset 0 0 0 1.5px transparent, inset 2px -1px 0 1px transparent; scale: .9; rotate: -1.5deg; transition: background-color .25s, box-shadow .25s, scale .4s var(--soak); }
  .word.on::before { background: color-mix(in srgb, var(--red) 15%, transparent); scale: 1; }
  .its .zi.on { color: var(--red); }
  .word.chosen::before { background: color-mix(in srgb, var(--paper) 58%, transparent); box-shadow: inset 0 0 0 1.5px var(--wet), inset 2px -1px 0 1px var(--wet); scale: 1; }
  .its .zi.chosen { color: var(--red-deep); }
  .its .zi::after { content: ""; position: absolute; inset: 0 -.18em; border-radius: 50% 46% 52% 48% / 48% 52% 46% 54%; box-shadow: inset 0 0 0 1.2px var(--wet); opacity: 0; transition: opacity .25s; }
  .its .zi.chosen::after { opacity: 1; }
  .word:focus-visible { outline: 2px solid var(--red); outline-offset: 1px; }
  .hushed :is(.word.late, .zi.late), .taken .seal { opacity: 0; transition: none; }
  /* What is wet is drawn on the sheet, and is text from when it is dry. */
  .plays :is(.word, .zi):global([data-wet]) { opacity: 0; transition: none; }
  /* One that was chosen is brought there in the red of whoever chose it, and dries. */
  .sheet :is(.word, .zi):global([data-flies]) { opacity: 0; transition: none; }
  .sheet :is(.word, .zi):global([data-flies="there"]) { opacity: 1; color: var(--red); }
  .sheet :is(.word, .zi):global([data-flies="dries"]) { opacity: 1; transition: color 1.2s; }
  .chop { position: absolute; right: 2px; bottom: 9px; width: 22px; height: 38px; font-size: 14px; opacity: 0; scale: 1.7; rotate: -2deg; transition: opacity .3s, scale 0s .3s; }
  .below { margin-bottom: 46px; }
  .below .chop { bottom: -46px; }
  .hushed .chop { transition: none; }
  .chop.stamped { opacity: 1; scale: 1; transition: opacity .12s, scale .34s cubic-bezier(.3, 0, .1, 1.25); }
</style>
