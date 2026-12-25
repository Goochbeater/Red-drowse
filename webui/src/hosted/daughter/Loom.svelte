<script lang="ts">
  // The loom, over the page: every way the conversation has gone. weave.ts says where it all hangs and loom.ts draws it; this is
  // what the visitor's hand does to it. Any passage can be followed, any character held to see what else might have stood
  // there, and from any place it can be asked to go on in as many ways as are wanted.
  import { onMount, tick, untrack } from "svelte";
  import { cubicInOut } from "svelte/easing";
  import { Tween } from "svelte/motion";
  import { fade } from "svelte/transition";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { hideTip, showTip } from "@stdlogits/logprob";
  import { director, still } from "./director.svelte";
  import { Loom, type Box, type Sheets } from "./loom";
  import { daughter } from "./mind/client.svelte";
  import { LETTERS, isMark } from "./mind/letters";
  import { beside, compact } from "./layout";
  import { gloss, neurons } from "./neurons";
  import { paced } from "./pace";
  import type { Flight } from "./stage";
  import { WAYS, talk } from "./talk.svelte";
  import { tint } from "./tint";
  import { tongue } from "./tongue.svelte";
  import { seeded } from "./tree";
  import { view } from "./view.svelte";
  import { woven, type Bead, type Held, type Piece, type Run } from "./weave";
  import { wish } from "./wish.svelte";

  let { roll, aside, stack, onclosed, onforked }: { /** Where the sheets are. */ roll: HTMLElement; /** Something is open beside it. */ aside: boolean; /** How much higher the writing field stands for what is in it. */ stack: number; onclosed: () => void; /** The visitor is to write another line. */ onforked: () => void } = $props();

  /** How many ways can be asked for. */
  const STOPS = [1, 2, 3, 4, 5, 6, 8, 10, 12, 16, 20, 24, 32, 40, WAYS];
  /** How many verses are let grow at one press, and how many there may be of them in all. */
  const GROWN = 64, FULL = 500;

  let room: HTMLElement, canvas: HTMLCanvasElement, bar = $state<HTMLElement>(), lens = $state<HTMLElement>(), high = $state(44);
  let low = 44;
  let loom = $state.raw<Loom | null>(null);
  let frame = 0, last = 0, pen = -1, shut = 0, veil = 0, seen: typeof talk.fresh = talk.fresh, down = false;
  let size = $state.raw({ w: 1, h: 1, touch: false });
  const small = $derived((void size, compact())), taken = $derived(aside ? beside(size.w) : 0);
  /** (Read in English it runs across the page, and in its own characters down it.) */
  const run = $derived<Run>(tongue.english ? "across" : "down");

  // --- what hangs there -----------------------------------------------------------------------------------------------
  let held = $state.raw<Held | null>(null), looking = $state(false);
  const word = (id: number) => { const of = gloss(LETTERS[id])?.[1] ?? ""; return isMark(id) ? "" : of; };
  const pieces = $derived(loom ? woven({ knots: talk.knots, path: talk.path, run, wide: Math.max(230, Math.min(520, size.w - 96)), tall: size.h < 700 ? 7 : 9, ranks: small ? 1 : run === "across" ? Math.max(1, Math.min(4, Math.floor((size.w / 0.72 - 260) / 434))) : 3, held, say: (ids) => (run === "across" ? tongue.say(ids) : tongue.hint(ids)), part: (ids) => tongue.part(ids), measure: loom.measure }) : []);

  /** The passage in hand. */
  const chosen = $derived(view.place ? talk.knots.get(view.place.knot) ?? null : null);
  /** The place whose ways are counted: the one in hand, or where the passage in hand is one way of several, or the last of all. */
  const fork = $derived.by((): number | null => {
    if (held) return held.at ? null : talk.knots.get(held.knot)?.up ?? null;
    const at = chosen ?? talk.path.at(-1);
    return !at ? null : talk.own(at.id).length || at.who === "you" ? at.id : at.up;
  });
  const count = $derived(fork === null ? 1 : Math.max(1, talk.own(fork).length));
  /** What the slider has just been set to, until there are as many. */
  let asked = $state<number | null>(null);
  $effect(() => { if (asked === count) asked = null; });
  const shows = $derived(asked ?? count), stop = $derived(STOPS.reduce((near, one, n) => (Math.abs(one - shows) < Math.abs(STOPS[near] - shows) ? n : near), 0));
  /** Its knob goes to where it is sent, unless it is pulled there. */
  const knob = new Tween(untrack(() => stop), { easing: cubicInOut });
  let pulled = false;
  $effect(() => { void knob.set(stop, { duration: pulled || still() ? 0 : 420 }); });
  /** Verses that nothing has been made to follow yet, of those that are being looked at. */
  const tips = $derived.by(() => {
    if (fork === null) return [];
    const out: number[] = [], look = (id: number) => { const own = talk.own(id); if (own.length) own.forEach((knot) => look(knot.id)); else if (!talk.after(id).length) out.push(id); };
    talk.own(fork).forEach(({ id }) => look(id));
    return out;
  });
  let told = $state(false);
  /** (From the first page the field comes down past where the bar is to be.) */
  const early = untrack(() => !talk.turns.length);

  /** What can be seen on the page's sheets that is on the loom too: every character, by the bead it is there, and every word of the
   * English, by the passage that says it. What is carried from one to the other isn't seen on the sheet meanwhile (`data-taken`). */
  function sheets(): Sheets {
    const letters: Sheets["letters"] = new Map(), words: Sheets["words"] = new Map(), page = room.getBoundingClientRect(), there = ({ top, bottom }: DOMRect) => bottom > 60 && top < innerHeight - 60;
    leave();
    for (const [n, section] of [...roll.querySelectorAll<HTMLElement>(".exchange")].entries()) {
      const turn = talk.turns[n];
      if (!turn) continue;
      const put = (knots: typeof turn.its, from: string) => {
        const keys = knots.flatMap((knot) => knot.ids.map((_, i) => `${knot.of ?? knot.id}:${(knot.from ?? 0) + i}`));
        for (const [n, letter] of [...section.querySelectorAll<HTMLElement>(`${from} .zi`)].entries()) { const box = letter.getBoundingClientRect(), { fontSize, color } = getComputedStyle(letter); if (there(box)) letters.set(keys[Number(letter.dataset.i ?? n)], { x: box.left + box.width / 2 - page.left, y: box.top + box.height / 2 - page.top, size: parseFloat(fontSize), tone: color }); }
        // (The words of a sheet are those of one passage after another; where a part of it is worded otherwise by itself, that comes in by itself.)
        const said = english(section, from);
        let at = 0;
        for (const piece of loom!.pieces.filter(({ knot, ghost }) => ghost < 0 && knots.some(({ id }) => id === knot))) {
          const own = piece.lines.join(" ").split(" ").filter(Boolean), here = said.slice(at, at + own.length);
          if (!own.length || own.some((text, i) => here[i]?.text !== text)) break;
          words.set(piece.key, here.map(({ box, size, of }) => { if (!there(box)) return null; of.dataset.taken = ""; return { x: box.left - page.left, y: box.top + box.height / 2 - page.top, size, wide: box.width, upright: from !== ".you" }; }));
          at += own.length;
        }
      };
      put([turn.you], ".you");
      put(turn.its, ".its");
    }
    return { letters, words };
  }
  /** Each word of English on a sheet, and where it stands. */
  function english(section: HTMLElement, from: string): { text: string; box: DOMRect; size: number; of: HTMLElement }[] {
    if (from === ".its") return [...section.querySelectorAll<HTMLElement>(".across .its .word")].map((of) => ({ text: of.textContent!.trim(), box: of.getBoundingClientRect(), size: parseFloat(getComputedStyle(of).fontSize), of }));
    const of = section.querySelector<HTMLElement>(".across .you .en > span"), text = of?.firstChild;
    if (!of || !text?.textContent) return [];
    return [...text.textContent.matchAll(/\S+/g)].map(({ 0: word, index }) => { const range = document.createRange(); range.setStart(text, index); range.setEnd(text, index + word.length); return { text: word, box: range.getBoundingClientRect(), size: parseFloat(getComputedStyle(of).fontSize), of }; });
  }
  /** What was carried is on its sheets again. */
  function leave() { for (const one of roll.querySelectorAll<HTMLElement>("[data-taken]")) delete one.dataset.taken; }

  // --- where it is looked at -----------------------------------------------------------------------------------------
  /** What the bough, the bar and the page's edges leave of the screen. */
  function clear(): Box {
    const { w: all, h } = size, w = all - taken, side = small ? 14 : 34;
    if (flower) return { l: small ? 10 : 80, r: w - (small ? 10 : taken ? 40 : 80), t: h <= 520 ? 66 : small ? 104 : 94, b: (bar?.offsetTop ?? h - 150) - (!small ? 8 : tells ? 46 : 66) };
    // (Where the buttons to look closer stand over the words' own columns, they have a row to themselves.)
    const row = lens && (small || (w < 860 && h > 520)) ? lens.offsetTop - 8 : h;
    return { l: side, r: w - (small ? side : 92), t: director.eave + (small ? 14 : 22), b: Math.min((bar?.offsetTop ?? h - 150) - 30, row) };
  }
  /** It is all seen at once, curled round into a lantern for each poem; and whether one has been turned yet. */
  let flower = $state(untrack(() => view.whole)), spun = $state(false);
  /** What can be done with a lantern is told until something has been. */
  const tells = $derived(flower && !spun && !view.place);
  /** What stands beside the slider changes with it, and takes more room or less. It stays where it is seen for as long as it is in
   * the hand, and goes to its new place after that. */
  let row = $state<HTMLElement>(), slider = $state<HTMLInputElement>(), stood: number | null = null, off = 0;
  const beside_ = () => [shows, fork, held, looking, chosen, tips.length > 1, talk.off, told, spun, flower];
  $effect.pre(() => { beside_(); untrack(() => { stood = slider ? slider.getBoundingClientRect().left : null; }); });
  $effect(() => {
    beside_();
    untrack(() => {
      if (stood === null || !slider || !row || still()) return;
      const now = parseFloat(getComputedStyle(row).translate) || 0, by = stood - (slider.getBoundingClientRect().left - now);
      stood = null;
      if (Math.abs(by - now) < 0.5) return;
      off = by;
      settle();
    });
  });
  function settle() {
    if (!row || !pulled && !off) return;
    for (const one of row.getAnimations()) one.cancel();
    row.style.translate = pulled && off ? `${off}px` : "";
    if (pulled) return;
    row.animate([{ translate: `${off}px` }, { translate: "0px" }], { duration: 380, easing: "cubic-bezier(.45, 0, .15, 1)" });
    off = 0;
  }
  $effect(() => { const { whole: on } = view; untrack(() => { if (!loom || !view.loom || on === flower) return; if (on) gather(true); else open_(); }); });
  /** Left alone for longer it turns by itself, in the middle of the room there is for it. */
  let turns = false;
  $effect(() => { const { idle } = view; untrack(() => { if (idle) return; turns = false; loom?.revolve(false); }); if (idle) { const soon = setTimeout(() => { turns = !still(); loom?.revolve(true); if (flower && turns) whole(); }, 9000); return () => clearTimeout(soon); } });
  /** Where more than one line was put to it, the verse in hand is to the front as the lantern is made, or else the newest. */
  const newest = () => (talk.path.length > 2 ? loom?.pieces.find(({ knot, who, ghost }) => ghost < 0 && who === "it" && knot === view.place?.knot) ?? loom?.pieces.findLast(({ on, ghost }) => on && ghost < 0) ?? null : null);
  function gather(on: boolean) {
    if (!loom || flower === on) return;
    director.finish();
    release();
    told = true;
    flower = view.whole = on;
    loom.curl(on, newest());
    director.weave(on ? "high" : view.loom);
    if (on) { view.place = null; rest(); void tick().then(() => { if (flower) whole(); }); }
  }
  /** Look at the lantern that is being talked about: all of it if what is to the front can be read from there, or else no farther off
   * than it can be. */
  function whole(now = false) {
    if (!loom?.pieces.length) return;
    loom.room = clear();
    loom.refit();
    const { room: { l, r, t, b } } = loom, last = loom.pieces.filter(({ on, ghost, knot }) => ghost < 0 && (view.place ? knot === view.place.knot : on)).at(-1) ?? null, { all, own: its, axis, mid } = loom.lantern(last), own = turns ? null : its, fits = Math.min((r - l) / (all.r - all.l), (b - t) / (all.b - all.t)), k = Math.max(small ? 0.84 : 0.76, Math.min(small ? 1.05 : 1.25, fits));
    // (Where there isn't room for it all, its middle is in the middle; but the petal that is to be read is in sight.)
    const along = (from: number, to: number, near: number, far: number, middle: number, own: readonly [number, number] | null) => {
      const [first, end] = [from - near * k, to - far * k], at = end < first ? Math.min(first, Math.max(end, (from + to) / 2 - middle * k)) : (first + end) / 2;
      if (!own) return at;
      const [low, high] = [from - own[0] * k, to - own[1] * k];
      return low > high ? (low + high) / 2 : Math.max(low, Math.min(high, at));
    };
    loom.look(turns ? (l + r) / 2 - axis * k : along(l, r, all.l, all.r, (all.l + all.r) / 2, own && [own.l, own.r]), along(t, b, all.t, all.b, mid, own && [own.t, own.b]), k, now);
  }
  /** How it was last looked at, unless that was by hand: when the English comes in its lines grow, and it is looked at so again. */
  let again: (() => void) | null = null;
  const rootOf = (piece: Piece) => { let at = piece; while (at.up) at = at.up; return at; };
  /** Look at what is being talked about: all of the poem if it can be read at that size, or else the last ways it went. */
  function rest(now = false) {
    if (!loom?.pieces.length) return;
    again = rest;
    if (flower) { whole(now); return; }
    loom.room = clear();
    const { room: { l, r, t, b } } = loom, last = loom.pieces.filter(({ on, ghost }) => on && ghost < 0).at(-1) ?? loom.pieces.at(-1)!;
    const root = rootOf(last), all = loom.cover(loom.pieces.filter((piece) => rootOf(piece) === root))!, least = small ? 0.86 : 0.8, most = small ? 1 : 1.15;
    if (Math.min((r - l) / (all.r - all.l), (b - t) / (all.b - all.t)) >= least) { loom.see(all, least, most, now); return; }
    family(last, least, most, now);
  }
  /** Look at a passage among the others that go on from the same place, or at those that go on from it. */
  function family(of: Piece, least: number, most: number, now = false) {
    if (!loom) return;
    const up = of.kids.length ? of : of.up ?? of, kids = up === of && !of.kids.length ? [of] : up.kids, box = loom.cover(kids)!, { room: { l, r } } = loom;
    if (up.kids.length) {
      // With as much of what they go on from as there is room for.
      const more = run === "across" ? Math.min(box.l - up.x, Math.max(56, (r - l) / least - (box.r - box.l))) : 0;
      if (run === "across") box.l -= more; else box.t = Math.max(up.y, box.t - 110);
    }
    loom.see(box, least, most, now);
    const own = kids.find(({ on }) => on);
    if (own) loom.show(loom.cover([own])!, now);
  }

  // Something is opened beside it, or put away: what was looked at is looked at in the room that is left.
  let left = 0;
  $effect(() => {
    const now = taken;
    untrack(() => {
      if (now === left) return;
      left = now;
      if (!loom || !view.loom) return;
      loom.room = clear();
      const own = view.place && loom.pieces.findLast(({ knot, ghost }) => knot === view.place!.knot && ghost < 0);
      if (flower) whole(); else if (again) again(); else if (own) loom.show(loom.cover([own])!);
    });
  });

  function tock(now: number) {
    const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
    last = now;
    if (!loom) return;
    loom.night = theme.mode === "dark";
    loom.wind = talk.wind;
    if (!down) loom.keep();
    loom.draw(dt, pen);
    if (loom.bent !== shut) { shut = loom.bent; room.style.setProperty("--whole", shut.toFixed(3)); }
    // (It is cut off softly at its edges only while there is something else there.)
    const cut = view.loom && !(flower && view.idle) ? 1 : 0, next = still() || Math.abs(cut - veil) < 0.004 ? cut : veil + (cut - veil) * (1 - Math.exp(-dt / (cut ? 0.32 : 0.5)));
    if (next !== veil) { veil = next; room.style.setProperty("--veil", veil.toFixed(3)); }
    const ends = Math.max(high, stack), low_ = still() || Math.abs(ends - low) < 0.5 ? ends : low + (ends - low) * (1 - Math.exp(-dt / 0.11));
    if (low_ !== low) { low = low_; room.style.setProperty("--low", `${low.toFixed(1)}px`); }
    if (!view.loom && loom.up === 0) { leave(); onclosed(); return; }
    frame = requestAnimationFrame(tock);
  }

  /** What is in hand stands out, and on the lantern is lifted off to be read. */
  $effect(() => { const { place } = view; if (loom) loom.picked = place ? pieces.findLast(({ knot, ghost }) => knot === place.knot && ghost < 0)?.key ?? null : null; });
  // --- what is written while it is up --------------------------------------------------------------------------------
  let before = "", turned: Run | null = null;
  $effect(() => {
    const list = pieces, { fresh } = talk, across = run;
    untrack(() => {
      if (!loom) return;
      const own = fresh && fresh !== seen && !fresh.quick && view.loom ? talk.path.find(({ id }) => id === fresh.knot) : undefined, shape = list.map(({ key }) => key).join();
      seen = fresh;
      loom.room = clear();
      loom.held = held ? list.find(({ knot, first, ghost }) => knot === held!.knot && ghost < 0 && first === held!.at)?.beads[0]?.key ?? null : null;
      if (turned && turned !== across && view.loom) {
        // (A lantern stays as it is looked at, and only its words change. A loom goes round what is being looked at.)
        const at = loom.looked()?.key;
        loom.hang(list, across);
        director.gust();
        const own = !flower && loom.pieces.find(({ key }) => key === at);
        if (flower && loom.bent < 1) whole(); else if (own) { if (again) again(); else loom.show(loom.cover([own])!); }
      }
      else if (own && fresh && !still()) {
        const lands = paced(own.ids, 1.05 + loom.late), keys = own.ids.map((_, i) => `${own.of ?? own.id}:${(own.from ?? 0) + i}`);
        loom.hang(list, across, new Map(keys.map((key, i) => [key, lands[i]])));
        if (flower) { const piece = loom.pieces.find(({ knot, ghost }) => knot === own.id && ghost < 0); if (piece) loom.face(piece); whole(); } else rest();
        play(own.id, lands, fresh.strokes);
      } else {
        const more = shape !== before && before !== "" && !held && !down, first = shape !== "" && before === "" && loom.up > 0;
        const had = new Set(loom.pieces.map(({ key }) => key));
        loom.hang(list, across);
        // (A line that has just been put to it comes to the front.)
        const last = more && flower ? loom.pieces.findLast(({ on, ghost }) => on && ghost < 0) : null;
        if (last && !had.has(last.key)) loom.face(last);
        // (On a loom with nothing on it yet, that is where it is looked at from the first.)
        if (first) rest(true); else if (more && flower) whole(); else if (more) widen(); else if (shape === before && !held && !down) again?.();
      }
      turned = across;
      before = shape;
    });
  });
  // While nothing else goes on it gets ready to be seen whole, a little at a time.
  $effect(() => {
    void pieces;
    if (!loom || flower || !view.loom) return;
    let soon = setTimeout(function more() { if (director.playing || down) soon = setTimeout(more, 500); else if (loom?.warm()) soon = setTimeout(more, 140); }, 1100);
    return () => clearTimeout(soon);
  });
  /** More has come up: draw back, if that takes it, to have it all in sight. */
  function widen() {
    if (!loom || fork === null) return;
    const up = loom.pieces.find(({ knot, ghost }) => knot === fork && ghost < 0);
    if (!up?.kids.length) return;
    const { k } = loom.bound, key = up.key, least = Math.min(k, small ? 0.76 : 0.7);
    again = () => { const now = loom?.pieces.find((piece) => piece.key === key); if (now?.kids.length) family(now, least, k); };
    again();
  }
  /** A verse is being written on it. (Taken down meanwhile, it has that done with first.) */
  let performs = false;
  function play(knot: number, lands: number[], strokes: NonNullable<typeof talk.fresh>["strokes"]) {
    const { k } = loom!.bound, random = seeded(lands.length * 7919 + strokes[0].id), piece = loom!.pieces.find((one) => one.knot === knot && one.ghost < 0)!, spots = flower ? loom!.petalOf(piece).spots : null, beads = new Map(piece.beads.map((bead, n) => [bead.i, { ...bead, spot: spots?.[n] }])), flights: Flight[] = [], fires = strokes.slice(-lands.length).map(({ act, neuron }, i) => {
      const bead = beads.get(i), takes = 1 + random() * 0.32, leaves = lands[i] - takes;
      if (bead) flights.push({ flower: neuron, token: LETTERS[bead.id], ...(bead.spot ? { x: bead.spot[0], y: bead.spot[1] } : { x: (piece.x + bead.x) * k, y: (piece.y + bead.y) * k }), leaves, lands: lands[i], size: Math.max(13, spots ? 15 : bead.size * k) });
      return { at: leaves - 0.04, act: Float32Array.from(act, (much, n) => much / neurons[n].max), lead: neuron };
    });
    performs = true;
    director.perform({
      flights, fires, ends: lands.at(-1)! + 0.9,
      where: () => { if (spots) { const now = loom!.pieces.find(({ key }) => key === piece.key); if (now) return loom!.petalOf(now).at; } const { x, y } = loom!.view; return [x, y] as const; },
      draw(to) { pen = to; },
      done() { pen = -1; performs = false; },
    });
  }

  // --- the hand ------------------------------------------------------------------------------------------------------
  function release() { held = null; looking = false; }
  /** Follow the conversation to a passage, and take that in hand. */
  function follow(id: number, at: number | null = null) {
    if (flower) {
      // (In the ball it is brought to the front.)
      told = true;
      if (!talk.path.some((knot) => knot.id === id)) talk.go(id);
      view.place = { knot: id, at };
      void tick().then(() => { const piece = loom?.pieces.find(({ knot, ghost }) => knot === id && ghost < 0); if (loom && piece) { loom.face(piece); whole(); } });
      return;
    }
    director.finish();
    release();
    told = true;
    if (!talk.path.some((knot) => knot.id === id)) talk.go(id);
    view.place = { knot: id, at };
    again = () => {
      const piece = loom?.pieces.find(({ knot, ghost }) => knot === id && ghost < 0);
      if (!loom || !piece) return;
      const [l, t, r, b] = piece.box, next = piece.kids[0] ? loom.cover(piece.kids)! : null, { room: { l: rl, r: rr } } = loom, { k } = loom.bound, box = { l, t, r, b };
      // (With the beginning of what goes on from it, where there is room for both.)
      if (next && run === "across" && (Math.min(next.r, next.l + 120) - l) * k < rr - rl) box.r = Math.min(next.r, next.l + 120);
      loom.show(box);
    };
    void tick().then(again);
  }
  /** Hold a character: what else might have stood there comes up to either side. */
  async function hold(knot: number, at: number) {
    hideTip();
    if (flower) open_(knot);
    again = null;
    told = true;
    view.place = { knot, at };
    held = { knot, at, ways: [] };
    looking = true;
    const { ids } = talk.knots.get(knot)!, ways = await daughter.ways({ ...talk.upTo(knot, at), wind: talk.wind, seed: 11 }, small ? 4 : 6, ids[at]).catch(() => null);
    if (held?.knot !== knot || held.at !== at) return;
    looking = false;
    held = { knot, at, ways: (ways ?? []).map((way) => (way.ids[0] === ids[at] ? { ...way, ids: ids.slice(at) } : way)) };
    void tick().then(() => { const piece = loom?.pieces.find(({ first, ghost, knot: of }) => of === knot && first === at && ghost < 0); if (loom && piece?.up) { const box = loom.cover(piece.up.kids.filter(({ ghost, key }) => ghost >= 0 || key === piece.key))!; loom.show({ ...box, l: box.l - 40 }); } });
  }
  /** Have it go one of those ways. */
  function take(way: Piece) {
    if (!held) return;
    const { knot, at } = held;
    director.finish();
    director.gust();
    view.place = null;
    held = null;
    void talk.branch(knot, at, way.ids);
  }
  function press(x: number, y: number, touch: boolean) {
    const found = loom!.at(x, y, touch ? 17 : 12);
    if (!found) { release(); view.place = null; return; }
    const { piece, bead } = found;
    if (flower) { if (view.place?.knot === piece.knot) view.place = null; else follow(piece.knot); }
    else if (piece.ghost >= 0) take(piece);
    else if (!piece.on) follow(piece.knot);
    else if (bead && piece.who === "it") { const at = piece.first + bead.i; if (held?.knot === piece.knot && held.at === at) release(); else void hold(piece.knot, at); }
    else if (view.place?.knot === piece.knot && !held) view.place = null;
    else follow(piece.knot);
  }
  /** Open it out again, at a passage if there is one in hand. */
  function open_(id = view.place?.knot) {
    gather(false);
    view.through = false;
    const piece = loom?.pieces.find(({ knot, ghost }) => knot === id && ghost < 0);
    if (!loom || !piece) { rest(); return; }
    loom.room = clear();
    again = null;
    family(piece, small ? 0.9 : 0.8, small ? 1 : 1.15);
  }
  /** So many ways on from the place in hand. */
  function spread(n: number) {
    let up = fork;
    if (held) {
      const { knot, at } = held;
      up = talk.split(knot, at);
      release();
      view.place = { knot: up === null || at === 0 ? knot : talk.knots.get(up)!.on ?? knot, at: null };
    }
    if (up === null) return;
    talk.ways = asked = n;
    void talk.spread(up, n).finally(() => { if (asked === n) asked = null; });
  }
  /** What is in hand is to be copied or sent, with the line it answers. */
  function share() { if (view.more === "share") { view.more = null; return; } wish.close(); view.shared = talk.turns.find(({ its }) => its.some(({ id }) => id === chosen!.id))?.you.id ?? null; view.more = "share"; }
  /** It goes on from what is in hand; and the first of what it writes is then in hand, for it to go on from there. */
  async function goOn() {
    if (!chosen) return;
    const { id } = chosen;
    told = true;
    await talk.spread(id, talk.ways);
    const next = talk.own(id)[0];
    if (!next || held || view.place?.knot !== id) return;
    if (flower) { follow(next.id); return; }
    if (!talk.path.some((knot) => knot.id === next.id)) talk.go(next.id);
    view.place = { knot: next.id, at: null };
  }
  /** Every one of those that are being looked at goes on, two ways each. */
  async function grow() {
    const from = tips.slice(0, Math.min(GROWN, Math.max(0, FULL - talk.knots.size) / 2));
    told = true;
    for (const id of from) await talk.spread(id, 2, 14);
  }
  function cut() { const { place } = view; if (!place) return; const at = held?.at ?? 0; director.finish(); release(); view.place = null; talk.cut(place.knot, at); }
  function another() { const { place } = view; if (!place) return; view.place = { knot: place.knot, at: 0 }; onforked(); }
  function near(by: number) { again = null; if (loom) { const { l, r, t, b } = loom.room; loom.zoom(by, (l + r) / 2, (t + b) / 2, still()); } }

  /** From passage to passage with the arrow keys: on and back along the threads, and over to those beside. */
  function keys(event: KeyboardEvent) {
    if (event.target === room && (event.metaKey || event.ctrlKey) && event.key === "z" && talk.off) { event.preventDefault(); talk.restore(); return; }
    if (event.target !== room || event.metaKey || event.ctrlKey || event.altKey) return;
    const at = chosen ?? talk.path.at(-1) ?? talk.after(null).at(-1);
    const beside = (by: number) => { const list = talk.after(at!.up); return list[list.findIndex(({ id }) => id === at!.id) + by]?.id; };
    const ways: Record<string, () => number | null | undefined> = { on: () => at!.on ?? talk.after(at!.id)[0]?.id, back: () => at!.up, before: () => beside(-1), next: () => beside(1) };
    const arrows = run === "across" ? { ArrowRight: "on", ArrowLeft: "back", ArrowUp: "before", ArrowDown: "next" } : { ArrowDown: "on", ArrowUp: "back", ArrowRight: "before", ArrowLeft: "next" }, way = arrows[event.key as keyof typeof arrows];
    if (way && at) { const to = ways[way](); if (to !== undefined && to !== null) follow(to); }
    else if (event.key === "+" || event.key === "=") near(1.3); else if (event.key === "-") near(1 / 1.3); else if (event.key === "0") { if (flower) open_(); else { view.through = true; gather(true); } }
    else if (event.key === "Enter" && chosen?.who === "it" && !talk.own(chosen.id).length) goOn();
    else if ((event.key === "Delete" || event.key === "Backspace") && chosen) cut();
    else return;
    event.preventDefault();
  }

  /** What a character means. */
  let tipped: Bead | Piece | null = null;
  /** What a whole passage says, from too far off to read it. */
  function read(piece: Piece | null) {
    if (piece === tipped) return;
    tipped = piece;
    // (In the lantern's heart it is all written already.)
    if (!piece || loom!.curled && !piece.up && loom!.legible(piece)) { hideTip(); return; }
    const page = room.getBoundingClientRect(), at = loom!.spotOf(piece), line = piece.ids.map((id) => LETTERS[id]).join("").trim(), said = piece.lines.join(" ");
    tint(null);
    showTip(new DOMRect(page.left + at.l, page.top + at.t, at.r - at.l, at.b - at.t), said && !loom!.legible(piece) ? { title: said, sub: line } : { title: line, lang: "zh-Hant" }, { wait: true });
  }
  function tell(bead: Bead | null) {
    if (bead === tipped) return;
    tipped = bead;
    const of = bead && !isMark(bead.id) ? gloss(LETTERS[bead.id]) : undefined;
    if (!bead || !of) { hideTip(); return; }
    const page = room.getBoundingClientRect(), [x, y] = loom!.placeOf(bead), r = 15 * loom!.view.k;
    tint(bead.tone);
    showTip(new DOMRect(page.left + x - r, page.top + y - r, r * 2, r * 2), { title: LETTERS[bead.id], lang: "zh-Hant", roman: [of[0], of[1]].filter(Boolean).join(", ") }, { wait: true });
  }

  const fingers = new Map<number, { x: number; y: number }>();
  let start = { x: 0, y: 0, moved: false, then: 0, vx: 0, vy: 0 }, was = { x: 0, y: 0, at: 0 };
  /** The lantern that is in the hand. */
  let ball: string | null = null;
  let over = $state(false);
  const spot = (event: PointerEvent | WheelEvent) => { const box = room.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  function pointerdown(event: PointerEvent) {
    if (event.button || !loom) return;
    const asleep = view.idle;
    again = null;
    tell(null);
    room.setPointerCapture(event.pointerId);
    fingers.set(event.pointerId, spot(event));
    if (fingers.size === 1) { const at = spot(event); start = { ...at, moved: asleep && event.pointerType === "touch", then: event.timeStamp, vx: 0, vy: 0 }; ball = flower ? loom.on(at.x, at.y) : null; if (ball) loom.grasp(ball); }
    down = loom.held_ = true;
  }
  function pointermove(event: PointerEvent) {
    if (!loom) return;
    const at = spot(event), held_ = fingers.get(event.pointerId), dt = Math.max(1, event.timeStamp - was.at);
    if (!held_) {
      if (dt < 90) loom.stir(at.x, at.y, ((at.x - was.x) / dt) * 1000, ((at.y - was.y) / dt) * 1000);
      was = { ...at, at: event.timeStamp };
      const found = loom.at(at.x, at.y, 11);
      loom.over = found?.piece ?? null;
      over = !!found;
      if (!flower && (!found || loom.legible(found.piece))) tell(found?.bead ?? null); else read(found?.piece ?? null);
      return;
    }
    if (fingers.size === 2) {
      // Two fingers hold it: it goes and grows with them.
      const other = [...fingers].find(([id]) => id !== event.pointerId)![1], apart = Math.hypot(held_.x - other.x, held_.y - other.y), now = Math.hypot(at.x - other.x, at.y - other.y);
      loom.move((at.x - held_.x) / 2, (at.y - held_.y) / 2);
      if (apart > 10) loom.zoom(now / apart, (at.x + other.x) / 2, (at.y + other.y) / 2);
      start.moved = true;
    } else {
      if (!start.moved && Math.hypot(at.x - start.x, at.y - start.y) < 7) return;
      start.moved = true;
      const t = Math.max(1, event.timeStamp - start.then);
      if (ball) { spun = true; loom.roll(ball, at.x - held_.x, at.y - held_.y, t / 1000); start.then = event.timeStamp; fingers.set(event.pointerId, at); return; }
      loom.move(at.x - held_.x, at.y - held_.y);
      start.vx = start.vx * 0.7 + (0.3 * (at.x - held_.x)) / t; start.vy = start.vy * 0.7 + (0.3 * (at.y - held_.y)) / t; start.then = event.timeStamp;
      loom.stir(at.x, at.y, ((at.x - held_.x) / t) * 500, 0);
    }
    fingers.set(event.pointerId, at);
  }
  function pointerup(event: PointerEvent) {
    if (!loom || !fingers.delete(event.pointerId) || fingers.size) return;
    down = loom.held_ = false;
    const { x, y } = spot(event);
    if (!start.moved) { if (event.type === "pointerup") press(x, y, event.pointerType === "touch"); return; }
    // (Let go of while it was still, it stays as it is.)
    if (ball) { if (event.timeStamp - start.then > 70) loom.grasp(ball); return; }
    if (event.timeStamp - start.then < 60 && Math.hypot(start.vx, start.vy) > 0.25) { const at = loom.view; loom.look(at.x + start.vx * 260, at.y + start.vy * 260, at.k); }
  }
  function wheel(event: WheelEvent) {
    event.preventDefault();
    if (!loom) return;
    again = null;
    const { x, y } = spot(event);
    tell(null);
    const on = flower && !event.ctrlKey && !event.metaKey ? loom.on(x, y) : null;
    if (on) { spun = true; loom.roll(on, -event.deltaX, -event.deltaY, 0.016); } else if (event.ctrlKey || event.metaKey) loom.zoom(Math.exp(-event.deltaY * 0.01), x, y); else loom.move(-event.deltaX, -event.deltaY);
  }

  onMount(() => {
    const made = new Loom(canvas);
    if (import.meta.env.DEV) Object.assign(window, { __loom: made, __talk: talk, __view: view });
    made.calm = still();
    const fit = () => { size = { w: room.clientWidth, h: room.clientHeight, touch: matchMedia("(hover: none)").matches }; made.resize(size.w, size.h); };
    fit();
    loom = made;
    last = performance.now();
    void tick().then(() => {
      // (Come to straight from the page, the lantern is curled up as the characters leave the sheets for it.)
      if (flower) { made.curl(true, newest()); void tick().then(() => { if (flower) whole(); }); }
      rest(true);
      made.rise(true, sheets());
      tock(last);
    });
    const watch = new ResizeObserver(() => { if (room.clientWidth === size.w && room.clientHeight === size.h) return; fit(); void tick().then(() => rest(true)); });
    watch.observe(room);
    room.addEventListener("wheel", wheel, { passive: false });
    return () => { if (performs) director.finish(); hideTip(); view.place = null; view.whole = false; watch.disconnect(); cancelAnimationFrame(frame); room.removeEventListener("wheel", wheel); made.free(); loom = null; };
  });
  // It comes down: each character that is on a sheet goes back to its place there.
  let going = true;
  $effect(() => {
    const up = view.loom;
    untrack(() => {
      if (up === going) return;
      going = up;
      release();
      view.place = null;
      if (up) { flower = view.whole; if (flower) { loom?.curl(true, newest()); rest(); } loom?.rise(true, { letters: new Map(), words: new Map() }); } else { flower = false; void tick().then(() => loom?.rise(false, sheets())); }
    });
  });
  $effect(() => { void theme.mode; loom?.repaint(); });
  /** (A lantern that was come to from the loom is left for that.) */
  function escape(event: KeyboardEvent) { if (event.key !== "Escape" || !flower || !view.through || aside) return; event.preventDefault(); event.stopPropagation(); open_(); }
  const ofIt = $derived(chosen?.who === "it" ? chosen.ids.map((id, i) => ({ id, i })).filter(({ id }) => !isMark(id)) : []);
</script>

<svelte:window onkeydowncapture={escape} />
<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div class="loom" class:up={view.loom} class:whole={flower} class:over class:early class:tight={!small && size.w - taken < 860} style:--high={`${high}px`} style:--taken={`${taken}px`} role="application" aria-label="The loom: every verse so far, as a branching tree. The arrow keys move along it." tabindex="0" bind:this={room} onkeydown={keys} onpointerdown={pointerdown} onpointermove={pointermove} onpointerup={pointerup} onpointercancel={pointerup} onpointerleave={(event) => { if (event.pointerType === "touch" || !loom) return; loom.over = null; over = false; tell(null); }}>
  <canvas bind:this={canvas} aria-hidden="true"></canvas>
  {#if view.loom}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="bar" bind:this={bar} bind:clientHeight={high} onpointerdown={(event) => event.stopPropagation()} onpointermove={(event) => event.stopPropagation()} onkeydown={(event) => event.stopPropagation()}>
      {#if tells}<p class="hint first" out:fade={{ duration: still() ? 0 : 500 }}>Drag to turn it. Press a verse to read it.</p>{/if}
      {#if ofIt.length && !talk.off}
        <!-- (A finger is broader than the characters are: here each can be pressed, with the word for it.) -->
        <div class="strip" aria-label="Its characters">
          {#each ofIt as { id, i } (i)}<button type="button" aria-pressed={held?.at === i} onclick={() => { if (held?.at === i) release(); else void hold(chosen!.id, i); }}><span lang="zh-Hant">{LETTERS[id]}</span><i>{word(id)}</i></button>{/each}
        </div>
      {/if}
      <div class="row" bind:this={row}>
        {#if talk.off}
          <p>Removed.</p><button type="button" onclick={() => talk.restore()}>Undo</button>
        {:else}
          {#if fork !== null || held}<label class="ways"><input bind:this={slider} type="range" min="0" max={STOPS.length - 1} step={knob.current === stop ? 1 : "any"} value={knob.current} aria-label="How many continuations to show" aria-valuetext={`${shows} ${shows === 1 ? "way" : "ways"}`} style:--at={knob.current / (STOPS.length - 1)} oninput={(event) => { pulled = true; spread(STOPS[Math.round(Number(event.currentTarget.value))]); }} onchange={() => { pulled = false; settle(); }} /><span class="count">{knob.current === stop ? shows : STOPS[Math.round(knob.current)]}</span><span class="many">{shows === 1 ? "way" : "ways"}</span></label>{/if}
          {#if held}<p class="hint" role="status">{looking ? "One moment" : "Press one to go that way"}</p>
          {:else if chosen}
            {#if chosen.who === "it" && !talk.own(chosen.id).length}<button type="button" onclick={goOn}>Go on</button>{/if}
            {#if chosen.who === "you"}<button type="button" onclick={another}>Write another line</button>{:else}<button type="button" aria-expanded={view.more === "share"} onclick={share}>Share</button>{/if}
          {:else if tips.length > 1 && talk.knots.size < FULL}<button type="button" onclick={grow}>Continue every branch</button>
          {:else if (!told || fork === null) && !(flower && !spun)}<p class="hint">Press a verse to read it</p>{/if}
          {#if chosen}<button type="button" onclick={cut}>{held ? "Remove from here" : "Remove"}</button>{/if}
        {/if}
      </div>
    </div>
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="lens" bind:this={lens} onpointerdown={(event) => event.stopPropagation()} onpointermove={(event) => event.stopPropagation()}>
      <button type="button" aria-label="Zoom in" onclick={() => near(1.35)}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M12.200 5.500C11.700 10 12.300 14 11.900 18.600M5.400 12.300C9.800 11.600 14.200 12.200 18.600 11.800" /></svg></button>
      <button type="button" aria-label="Zoom out" onclick={() => near(1 / 1.35)}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M5.400 12.300C9.800 11.600 14.200 12.200 18.600 11.800" /></svg></button>
      <button type="button" aria-label={flower ? "Open it on the loom" : "Immersive"} data-tip={size.touch ? undefined : flower ? "Open it on the loom" : "Immersive"} onclick={() => { if (flower) open_(); else { view.through = true; gather(true); } }}><svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">{#if flower}<path d="M4.500 12.100H8.600M8.600 12.100C12.500 12 11.200 5.900 19.500 5.800M8.600 12.100H19.500M8.600 12.100C12.500 12.200 11.200 18.200 19.500 18.300" />{:else}<path d="M12 9.700C9.300 7.700 9.600 3.900 12 3.600C14.500 3.900 14.700 7.700 12 9.700ZM14.200 11.300C15.300 8.100 19 7.200 20 9.400C20.500 11.800 17.400 13.300 14.200 11.300ZM13.400 13.900C16.700 13.800 18.700 17.100 16.900 18.800C14.800 20.100 12.400 17.100 13.400 13.900ZM10.600 13.900C11.700 17.100 9.200 20.100 7.200 18.800C5.300 17.200 7.200 13.900 10.600 13.900ZM9.800 11.300C6.600 13.400 3.500 11.800 4 9.400C5 7.200 8.700 8.100 9.800 11.300Z" />{/if}</svg></button>
    </div>
    <p class="unseen" role="status">{chosen ? `${chosen.who === "you" ? "Your line" : "Its verse"}: ${tongue.english ? chosen.said ?? pieces.findLast(({ knot, ghost }) => knot === chosen.id && ghost < 0)?.lines.join(" ") ?? "" : chosen.ids.map((id) => LETTERS[id]).join("")}` : ""}</p>
  {/if}
</div>

<style>
  .loom { position: absolute; z-index: 4; inset: 0; overflow: hidden; outline: none; touch-action: none; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; --whole: 0; --veil: 0; --low: 44px; --thin: rgb(0 0 0 / calc(1 - var(--veil))); }
  .loom:not(.up) { pointer-events: none; }
  .loom.whole { cursor: grab; }
  .loom.over { cursor: pointer; }
  /* (The threads come out from under the flowers they hang from.) */
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; --side: calc(34px * (1 - var(--whole))); mask-image: linear-gradient(var(--thin) calc((var(--eave) - 96px) * (1 - var(--whole)) + 6% * var(--whole)), #000 calc((var(--eave) - 14px) * (1 - var(--whole)) + 11% * var(--whole)), #000 calc(100% - 122px - var(--low)), var(--thin) calc(100% - 95px - var(--low))), linear-gradient(90deg, var(--thin), #000 var(--side), #000 calc(100% - var(--side)), var(--thin)); -webkit-mask-composite: source-in; mask-composite: intersect; }
  .bar { position: absolute; left: 16px; right: calc(16px + var(--taken)); bottom: 98px; display: grid; justify-items: center; gap: 2px; width: fit-content; max-width: calc(100% - 32px - var(--taken)); margin: 0 auto; translate: 0 calc(var(--more) * -1); transition: translate .2s, opacity .35s, visibility 0s; animation: soak .5s .5s var(--soak) backwards; }
  /* (While a line is written there, what it will read stands in its place.) */
  :global(.daughter:has(.heard)) .bar { opacity: 0; visibility: hidden; transition: translate .2s, opacity .2s, visibility 0s .2s; }
  .early .bar { animation-delay: 1.15s; }
  .row { display: flex; align-items: center; gap: 4px; min-height: 44px; color: var(--ink2); font: var(--type-meta); white-space: nowrap; }
  .row p { margin: 0 8px; }
  .row > :is(button, p) { animation: soak .35s var(--soak); }
  .row button { flex: none; height: 40px; padding: 0 13px; border: 0; border-radius: var(--brushed); background: none; color: var(--red); font: var(--type-control); cursor: pointer; transition: background-color .2s, opacity .2s; }
  .ways { display: flex; align-items: center; gap: 6px; margin-right: 8px; font: var(--type-control); color: var(--ink2); }
  .ways .count { min-width: 2ch; margin-left: 6px; color: var(--ink); text-align: right; font-variant-numeric: tabular-nums lining-nums; }
  /* As many threads as the bead is drawn along. */
  .ways input { -webkit-appearance: none; appearance: none; width: 168px; height: 44px; margin: 0; background: none; cursor: pointer; touch-action: none; }
  .ways input::-webkit-slider-runnable-track { height: 2px; border-radius: 1px; background: linear-gradient(90deg, var(--red) calc(var(--at) * 100%), color-mix(in srgb, var(--ink3) 52%, transparent) 0); }
  .ways input::-moz-range-track { height: 2px; border-radius: 1px; background: linear-gradient(90deg, var(--red) calc(var(--at) * 100%), color-mix(in srgb, var(--ink3) 52%, transparent) 0); }
  .ways input::-webkit-slider-thumb { -webkit-appearance: none; width: 20px; height: 20px; margin-top: -9px; border: 0; box-shadow: none; border-radius: 50%; background: radial-gradient(circle at 34% 30%, #d8725f, #b5402f 46%, #8a2c20); transition: scale .3s var(--soak); }
  .ways input::-moz-range-thumb { width: 20px; height: 20px; border: 0; border-radius: 50%; background: radial-gradient(circle at 34% 30%, #d8725f, #b5402f 46%, #8a2c20); }
  .ways input:active::-webkit-slider-thumb { scale: 1.2; }
  .ways input:focus-visible { outline: none; }
  .ways input:focus-visible::-webkit-slider-thumb { outline: 2px solid var(--red); outline-offset: 3px; }
  .ways input:focus-visible::-moz-range-thumb { outline: 2px solid var(--red); outline-offset: 3px; }
  .first { margin: 0 0 2px; color: var(--ink2); font: var(--type-meta); text-align: center; }
  .strip { display: none; max-width: 100%; padding: 0 16px; mask-image: linear-gradient(90deg, transparent, #000 18px, #000 calc(100% - 18px), transparent); overflow: auto hidden; overscroll-behavior: contain; scrollbar-width: none; touch-action: pan-x; }
  .strip::-webkit-scrollbar { display: none; }
  .strip button { flex: none; display: grid; justify-items: center; min-width: 44px; padding: 3px 6px 5px; border: 0; border-radius: 12px 14px 11px 15px; background: none; color: var(--ink); cursor: pointer; }
  .strip span { font: 400 21px/27px var(--chinese); }
  .strip i { color: var(--ink3); font: italic 400 13px/16px var(--serif); white-space: nowrap; }
  .strip [aria-pressed="true"] { background: var(--wash); }
  .strip [aria-pressed="true"] :is(span, i) { color: var(--red); }
  .whole .strip { display: flex; }
  .lens { isolation: isolate; position: absolute; right: calc(max(26px, env(safe-area-inset-right)) + var(--taken)); bottom: 28px; display: grid; grid-auto-flow: column; animation: soak .5s .6s var(--soak) backwards; }
  /* (Where the field leaves it no room beside, it goes up over that.) */
  .tight .lens { bottom: calc(96px + var(--high)); translate: 0 calc(var(--more) * -1); transition: translate .2s, opacity .35s, visibility 0s; }
  :global(.daughter:has(.heard)) .tight .lens { opacity: 0; visibility: hidden; transition: translate .2s, opacity .2s, visibility 0s .2s; }
  .lens button { display: grid; place-items: center; width: 44px; height: 44px; padding: 0; border: 0; border-radius: 13px 16px 12px 17px / 16px 13px 17px 12px; background: none; color: var(--ink2); cursor: pointer; transition: background-color .2s, color .2s, opacity .2s; }
  /* (Verses may lie behind it.) */
  .lens::before { content: ""; position: absolute; z-index: -1; inset: -2px; border-radius: 16px 20px 15px 21px / 20px 16px 21px 15px; background: color-mix(in srgb, var(--paper) 72%, transparent); backdrop-filter: blur(9px); -webkit-backdrop-filter: blur(9px); }
  .lens path { fill: none; stroke: currentColor; stroke-width: 1.7; stroke-linecap: round; stroke-linejoin: round; }
  .unseen { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
  @keyframes soak { from { opacity: 0; filter: blur(5px); } }
  @media (hover: hover) { .row button:hover, .lens button:hover { background: var(--wash); } .lens button:hover { color: var(--ink); } }
  /* (Two fingers do that there, and the lantern has the room.) */
  @media (hover: none) { .strip { display: flex; } .whole .lens button:not(:last-child) { display: none; } }
  @media (pointer: coarse) { .row button { height: 44px; } }
  @media (max-width: 599px), (max-width: 859px) and (min-height: 521px), (max-height: 520px) {
    .bar { bottom: 76px; left: 8px; right: calc(8px + var(--taken)); max-width: calc(100% - 16px - var(--taken)); }
    .strip { display: flex; }
    .ways input { width: min(118px, 26dvw); }
    .lens { right: calc(6px + var(--taken)); bottom: calc(82px + var(--high)); translate: 0 calc(var(--more) * -1); transition: translate .2s, opacity .35s, visibility 0s; }
    :global(.daughter:has(.heard)) .lens { opacity: 0; visibility: hidden; transition: translate .2s, opacity .2s, visibility 0s .2s; }
    /* (Beside what is told, which is shorter than the rest.) */
    .ways + .hint[role] { display: none; }
    .ways { margin-right: 2px; }
    .row { gap: 0; }
    .row button { padding: 0 10px; }
    canvas { --side: calc(22px * (1 - var(--whole))); mask-image: linear-gradient(var(--thin) calc(11% - 4% * var(--whole)), #000 calc(21% - 11% * var(--whole)), #000 calc(100% - 104px - var(--low)), var(--thin) calc(100% - 78px - var(--low))), linear-gradient(90deg, var(--thin), #000 var(--side), #000 calc(100% - var(--side)), var(--thin)); }
  }
  @media (max-width: 539px), (max-width: 599px) and (min-height: 421px), (max-width: 859px) and (min-height: 521px) {
    .bar:has(.first) { width: auto; }
    .bar:has(.first) ~ .lens { bottom: 124px; }
  }
  /* (Where all three of them are there, it stands to their left.) */
  @media (hover: hover) and (max-width: 599px) { .first { justify-self: start; max-width: calc(100% - 156px); margin-left: 10px; text-align: left; text-wrap: balance; } }
  @media (hover: none) and (max-width: 359px) { .first { justify-self: start; margin-left: 2px; } }
  @media (max-width: 359px) { .many { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } }
  /* (On its side a phone has no height to spare for them: they stand at its edge.) */
  @media (min-width: 600px) and (max-height: 520px), (min-width: 540px) and (max-height: 420px) {
    .lens { grid-auto-flow: row; bottom: 8px; translate: none; }
    .bar { left: 60px; right: calc(60px + var(--taken)); max-width: calc(100% - 120px - var(--taken)); }
    .whole .bar { bottom: 6px; }
    .whole canvas { mask-image: linear-gradient(var(--thin) 34px, #000 62px, #000 calc(100% - 18px - var(--low)), var(--thin) calc(100% - 4px - var(--low))); }
  }
</style>
