// What the wind does to the sheets. When a verse gives way to another, or a part of it does, a breeze takes what was there: from the side
// it blows from, one word after another lets go and comes down swaying like a leaf, with petals of its colour. And when the page turns
// from one language to the other, every character goes from its place in a column to its place under a line, or back.
import { tick } from "svelte";
import { director, still, type Swept } from "./director.svelte";
import type { Glide } from "./glide";
import { upright } from "./layout";
import { view } from "./view.svelte";

/** How long it takes to cross a sheet, a word to come down, and one to be out of the way of another, in s. */
const CROSSES = 0.34, FALLS = 1.05, CLEARS = 0.84;

/** Where each thing that has a name on a sheet of English is seen on it, by that: its middle, and how large it is written; and of a line, its
 * rule. */
export type Stood = Map<string, { x: number; y: number; size: number; /** How much of it can be seen. */ shows: number }>;
export function stands(sheet: HTMLElement): Stood {
  const { left, top } = sheet.getBoundingClientRect(), edge = sheet.clientTop;
  return new Map([...sheet.querySelectorAll<HTMLElement>("[data-key]")].map((one) => {
    const box = one.getBoundingClientRect(), rule = one.matches(".line"), { transform, fontSize, opacity } = getComputedStyle(one), { a, b } = new DOMMatrix(transform);
    return [one.dataset.key!, { x: box.left + box.width / 2 - left, y: (rule ? box.bottom : box.top + box.height / 2) - top - edge, size: one.offsetHeight ? parseFloat(fontSize) * Math.hypot(a, b) : 0, shows: Number(opacity) }];
  }));
}

/** The parts of these sheets that can be seen, copied as they are to a layer over them, which is taken away after a while. */
function copied(sheets: readonly HTMLElement[], lasts: number) {
  const talk = sheets[0].closest<HTMLElement>(".talk")!, seen = talk.getBoundingClientRect(), layer = document.createElement("div"), out: { ghost: HTMLElement; box: DOMRect; of: number }[] = [];
  layer.className = "gone";
  layer.setAttribute("aria-hidden", "true");
  layer.inert = true;
  for (const [of, sheet] of sheets.entries()) {
    const box = sheet.getBoundingClientRect();
    if (box.bottom < seen.top || box.top > seen.bottom || !box.width) continue;
    const ghost = sheet.cloneNode(true) as HTMLElement, own = [...sheet.querySelectorAll("canvas")];
    ghost.querySelectorAll("canvas").forEach((canvas, i) => { canvas.width = own[i].width; canvas.height = own[i].height; if (own[i].width) canvas.getContext("2d")!.drawImage(own[i], 0, 0); });
    Object.assign(ghost.style, { position: "absolute", left: `${box.left - seen.left}px`, top: `${box.top - seen.top}px`, width: `${box.width}px`, margin: "0" });
    // (One that is dimmed is so here too.)
    const dim = getComputedStyle(sheet.parentElement!).opacity, own_ = dim === "1" ? ghost : document.createElement("div");
    if (own_ !== ghost) { own_.style.opacity = dim; own_.append(ghost); }
    layer.append(own_);
    out.push({ ghost, box, of });
  }
  talk.after(layer);
  setTimeout(() => layer.remove(), lasts);
  return out;
}

/** What stands under a sheet pales where it stood, whatever becomes of the sheet. */
export function pales(foot: HTMLElement) {
  if (still() || !foot.isConnected) return;
  for (const { ghost } of copied([foot], 320)) ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, easing: "ease-out", fill: "forwards" });
}

/** Words of a sheet pale where they stand. */
export function palesHere(words: readonly HTMLElement[]) {
  if (!words.length) return;
  const as = words.map((one) => { const { font, letterSpacing, color, opacity } = getComputedStyle(one); return { font, letterSpacing, color, opacity }; });
  for (const { ghost, of } of copied(words, 320)) { const { opacity, ...look } = as[of]; Object.assign(ghost.style, look, { whiteSpace: "nowrap" }); ghost.animate([{ opacity, filter: "blur(0)" }, { opacity: 0, filter: "blur(5px)" }], { duration: 260, easing: "ease-out", fill: "forwards" }); }
}

/** What can be done with a verse, and said back to it, pales under it. */
export function palesUnder(exchange: HTMLElement) { for (const one of exchange.querySelectorAll<HTMLElement>(".foot:not(.off), .replies:not(.off)")) pales(one); }

/** What stands over the field is about to be read otherwise, and what is returned has it go over once it is: of its characters those that
 * stay go to their new places and the others pale where they stood, and its card, if it has one, takes its new size. */
export function reread(card: HTMLElement, framed: boolean) {
  if (still()) return () => {};
  const home = card.parentElement!, line = card.querySelector(".line"), whole = line ? Number(getComputedStyle(line).opacity) : 1, was = card.getBoundingClientRect(), easing = "cubic-bezier(.3, 0, .15, 1)";
  const were = [...card.querySelectorAll<HTMLElement>(".held, .again")].map((one) => { const says = one.matches(".again"), { opacity, filter } = getComputedStyle(says ? one : one.firstElementChild!); return { one, name: says ? "paled again" : "paled", at: one.getBoundingClientRect(), shows: says ? Number(opacity) : whole * Number(opacity), filter: filter === "none" ? "blur(0)" : filter }; });
  return () => {
    const { left, top } = home.getBoundingClientRect();
    for (const { one, name, at, shows, filter } of were) {
      if (one.isConnected) {
        for (const goes of one.getAnimations()) goes.cancel();
        const to = one.getBoundingClientRect(), dx = at.left - to.left, dy = at.top - to.top;
        if (Math.abs(dx) + Math.abs(dy) > 0.5) one.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 380, easing });
        continue;
      }
      const ghost = one.cloneNode(true) as HTMLElement;
      ghost.className = name;
      ghost.setAttribute("aria-hidden", "true");
      Object.assign(ghost.style, { left: `${at.left - left}px`, top: `${at.top - top}px`, width: `${at.width}px` });
      home.append(ghost);
      void ghost.animate([{ opacity: shows, filter }, { opacity: 0, filter: "blur(5px)" }], { duration: 200, easing: "ease-out", fill: "forwards" }).finished.finally(() => ghost.remove());
    }
    if (!framed || !card.isConnected) return;
    const is = card.getBoundingClientRect(), wider = is.width - was.width, higher = is.height - was.height, { borderRadius } = getComputedStyle(card);
    if (wider < -1 || higher < -1) card.animate([{ padding: `${7 + Math.max(0, -higher)}px ${16 + Math.max(0, -wider)}px 8px 16px` }, { padding: "7px 16px 8px" }], { duration: 380, easing });
    if (wider > 1 || higher > 1) card.animate([{ clipPath: `inset(${Math.max(0, higher)}px ${Math.max(0, wider)}px 0 0 round ${borderRadius})` }, { clipPath: `inset(0 0 0 0 round ${borderRadius})` }], { duration: 380, easing });
  };
}
/** The line has been sent: its characters are on their way to the sheet, and what stood round them pales. */
export function sentOff(card: HTMLElement) {
  if (still()) return;
  const home = card.parentElement!, ghost = card.cloneNode(true) as HTMLElement, at = home.getBoundingClientRect(), { left, top, width, height } = card.getBoundingClientRect(), { backgroundColor, textAlign, alignItems } = getComputedStyle(card);
  ghost.className = "went";
  ghost.removeAttribute("role");
  ghost.setAttribute("aria-hidden", "true");
  Object.assign(ghost.style, { left: `${left - at.left}px`, top: `${top - at.top}px`, width: `${width}px`, height: `${height}px`, backgroundColor, textAlign, alignItems });
  home.append(ghost);
  void ghost.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" }).finished.finally(() => ghost.remove());
}

/** What is written on a sheet lets go of it: it is lifted a little, and then comes down swaying, as a leaf does, and is gone before it
 * lands. `wait`: how long it holds on, in s. `soon`: it makes room for something that is on its way there. `under`: how far it is to the
 * field. (Neither that nor the edge of the page is to cut it: with no room under it, it is only carried off.) */
function fall(piece: HTMLElement, { left, width: wide, height }: DOMRect, large: number, under: number, wait: number, soon = false) {
  const own = Math.random(), way = Math.random() < 0.5 ? -1 : 1, duration = (soon ? CLEARS : FALLS + 0.34 * own) * 1000, delay = wait * 1000, tilt = way * (15 + 15 * Math.random()) * Math.min(1, 80 / Math.max(wide, 20)), off = Math.min(30 + 74 * Math.random(), Math.max(4, left - 10)), sway = way * Math.min(7 + 8 * Math.random(), Math.max(3, left - 8 - off / 3)), falls = 78 + 88 * own + large, down = under < -height / 2 ? falls : Math.min(falls, Math.max(-16, under - 10)), slow = "cubic-bezier(.37, 0, .63, 1)";
  piece.animate([{ translate: "0 0", opacity: 1, easing: "cubic-bezier(.3, 0, .6, 1)" }, { translate: `${-off * 0.05}px ${-3 - large * 0.08}px`, opacity: 1, offset: 0.16, easing: soon ? "cubic-bezier(.4, .1, .8, .8)" : "cubic-bezier(.5, 0, .9, .8)" }, { opacity: soon ? 0.62 : 0.86, offset: 0.52 }, { translate: `${-off}px ${down}px`, opacity: 0 }], { duration, delay, fill: "forwards" });
  piece.animate([{ transform: "none", easing: slow }, { transform: `translateX(${sway}px) rotate(${tilt}deg)`, offset: 0.36, easing: slow }, { transform: `translateX(${-sway * 0.9}px) rotate(${-tilt * 0.8}deg)`, offset: 0.7, easing: slow }, { transform: `translateX(${sway * 0.5}px) rotate(${tilt * 0.5}deg)` }], { duration, delay, fill: "forwards" });
}

/** Words of a sentence that is being written otherwise, but come from what stays of it: they hold on until it is known which of them are
 * in what it says now. */
let holds: { turn: number; key: string; go: () => void; piece: HTMLElement }[] = [];
/** It is known now: those that stay are the sheet's own again, and the rest go too. */
export function release(turn: number, stays: (key: string) => boolean) {
  const own = holds.filter((one) => one.turn === turn);
  holds = holds.filter((one) => one.turn !== turn);
  for (const { key, piece, go } of own) if (stays(key)) piece.style.visibility = "hidden"; else go();
}

/** A breeze takes what is written on these sheets: of each its verse from character `from` on, or, with `from` under 0, everything. Every
 * so often a petal of its colour goes with a word. `wait`: how long until it blows, in s. `lands`: something is on its way to the place of
 * character `from`, or of the first line of all, and what stands there lets go before all the rest. */
export function breeze(sheets: readonly { sheet: HTMLElement; from: number; turn: number }[], wait = 0, lands = false) {
  if (!sheets.length || still()) return;
  const petals: Swept[] = [], ghosts = copied(sheets.map(({ sheet }) => sheet), (wait + CROSSES + FALLS + 2.2) * 1000);
  const field = document.querySelector(".daughter .composer")?.getBoundingClientRect().top ?? innerHeight;
  for (const { ghost, box, of } of ghosts) {
    const { from, sheet, turn } = sheets[of], kept = (piece: HTMLElement) => from >= 0 && (piece.closest(".you") !== null || Number(piece.dataset.last ?? piece.dataset.i ?? Infinity) < from), tall = Math.max(box.height, 320);
    // (The dye that stays is the sheet's own already: what is seen here is only what goes.)
    for (const piece of ghost.querySelectorAll(".on, .pointed")) piece.classList.remove("on", "pointed");
    const taken = lands && from >= 0 ? [[...ghost.querySelectorAll<HTMLElement>(".word")].find(({ dataset }) => Number(dataset.last) >= from), ghost.querySelector<HTMLElement>(`.its .zi[data-i="${from}"]`)].flatMap((one) => { if (!one) return []; const { left, top, right, bottom, height } = one.getBoundingClientRect(); return [{ left, top, right: one.matches(".word") ? Math.max(right, left + height * 3) : right, bottom }]; }) : [];
    const canvas = ghost.querySelector("canvas"), own = sheet.querySelector("canvas"), part = canvas?.getContext("2d");
    if (canvas?.width && own && part && from > 0) requestAnimationFrame(() => { if (own.width !== canvas.width) return; part.globalCompositeOperation = "destination-out"; for (let k = 0; k < 6; k += 1) part.drawImage(own, 0, 0); });
    canvas?.animate([{ maskPosition: "0 0" }, { maskPosition: "100% 0" }], { duration: (CROSSES + 0.5) * 1000, delay: wait * 1000, easing: "cubic-bezier(.4, 0, .6, 1)", fill: "forwards" });
    for (const line of ghost.querySelectorAll<HTMLElement>(".line")) if (line.closest(".you") || from >= 0 && Number(line.dataset.first ?? Infinity) < from) line.classList.add("kept"); else line.animate([{ scale: "1 1" }, { scale: "0 1" }], { duration: 760, delay: (wait + 0.1 + ((line.offsetTop + line.offsetHeight) / tall) * 0.2) * 1000, easing: "cubic-bezier(.5, 0, .3, 1)", pseudoElement: "::after", fill: "both" });
    for (const piece of ghost.querySelectorAll<HTMLElement>(".word, .zi, .en > span:not(.word), .reads, .seal")) {
      if (kept(piece)) { piece.style.visibility = "hidden"; continue; }
      const at = piece.getBoundingClientRect();
      if (!at.width || at.bottom < 0 || at.top > innerHeight) continue;
      // (It comes from the side the tree is on, and gets to some a little later than to others.)
      const soon = lands && from < 0 ? !of && piece.closest(".you") !== null : taken.some(({ left, top, right, bottom }) => at.left < right - 1 && at.right > left + 1 && at.top < bottom - 1 && at.bottom > top + 1), late = (1 - (at.left + at.width / 2 - box.left) / box.width) * CROSSES + ((at.top - box.top) / tall) * 0.12 + Math.random() * 0.13, later = wait + (soon ? 0 : late), word = piece.matches(".word, .en > span"), large = parseFloat(getComputedStyle(piece).fontSize), go = (wait: number) => fall(piece, at, large, field - at.bottom, wait, soon);
      if (from > 0 && Number(piece.dataset.upto ?? Infinity) < from) { holds.push({ turn, key: piece.dataset.key!, piece, go: () => go(0) }); continue; }
      go(later);
      if (!word && large < 20 || piece.matches(".seal, .reads")) continue;
      for (let k = Math.max(1, Math.round(at.width / 46)); k > 0; k -= 1) if (Math.random() < 0.42) petals.push({ x: at.left + at.width * Math.random(), y: at.top + at.height * (0.4 + 0.4 * Math.random()), size: Math.max(15, Math.min(26, large * 0.68)) * (0.7 + 0.6 * Math.random()), kind: Number(piece.dataset.kind ?? -1), wait: later + 0.16 + 0.3 * Math.random() });
    }
    const pen = ghost.querySelector<HTMLElement>(".redo"), shows = sheet.querySelector(".redo");
    if (pen && from >= 0) pen.style.visibility = "hidden"; else pen?.animate([{ opacity: shows ? getComputedStyle(shows).opacity : 0 }, { opacity: 0 }], { duration: 260, delay: wait * 1000, easing: "ease-out", fill: "both" });
    // (The ring round one that was read fades: it has to have been seen here first.)
    for (const piece of ghost.querySelectorAll(".chosen")) { void getComputedStyle(piece, "::before").opacity; piece.classList.remove("chosen"); }
  }
  director.shed(petals);
}

/** Have the wind take the verse that answers a line, from character `from` on, and all that came after it, while `does` has something else
 * written there; with no line, everything. `glide`: what was chosen to be written first, on its way there. */
export async function rewrite(turn: number | null, from: number, does: () => unknown, glide: Glide | null = null) {
  const own = [...document.querySelectorAll<HTMLElement>(".daughter .exchange")], at = turn === null ? -1 : own.findIndex((one) => one.dataset.turn === String(turn));
  // (On a phone the sheets come up again first, from under what was open.)
  breeze(own.slice(Math.max(0, at)).flatMap((one, k) => { const sheet = one.querySelector<HTMLElement>(".sheet"); return sheet ? [{ sheet, from: turn !== null && !k ? from : -1, turn: Number(one.dataset.turn) }] : []; }), glide && upright() ? 0.22 : 0, glide !== null);
  // (Of one that goes altogether, what stands under it does too.)
  for (const one of own.slice(turn === null ? 0 : at + 1)) palesUnder(one);
  const began = performance.now(), were = tops();
  view.gone = { turn, from };
  view.brings = turn !== null && glide ? { turn, at: from, glide } : null;
  try { await does(); } finally { view.gone = null; }
  // (What waits for a verse that doesn't come goes as well.)
  if (turn !== null) setTimeout(() => { glide?.lose(); release(turn, () => false); }, 1500);
  await tick();
  // (Once the wind has passed.)
  regroup(were, Math.max(0, 700 - (performance.now() - began)));
}

/** Where each sheet stands on the screen: its top; and one of columns, which begin on the right and are in the middle of the page however many
 * there are, its right side. And under its number and "foot", where what is under it stands. */
type Stands = readonly [x: number, y: number];
export const tops = () => new Map([...document.querySelectorAll<HTMLElement>(".daughter .exchange")].flatMap((one): [string, Stands][] => {
  const sheet = one.querySelector(".sheet")!, { right, top } = sheet.getBoundingClientRect(), foot = one.querySelector(".foot");
  return [[one.dataset.turn!, [sheet.matches(".across") ? 0 : right - one.getBoundingClientRect().right, top]], ...(foot ? [[`${one.dataset.turn} foot`, [0, foot.getBoundingClientRect().top]] as [string, Stands]] : [])];
}));
const going = new Map<string, Animation[]>();
/** Until when the wind blows where they are to go; and how much longer that is, in ms. */
let blows = 0;
export const blowing = () => Math.max(0, blows - performance.now());
/** A sheet that has become longer or shorter, or has one under it that has, stands elsewhere: it goes there, from where it has got to if it
 * was on its way already. */
export function regroup(were: ReadonlyMap<string, Stands>, delay = 0) {
  if (still()) return;
  // (An iPhone finds out only later that the page has become too short for how far down it is.)
  const seen = document.querySelector(".daughter .talk");
  if (seen) seen.scrollTop = Math.min(seen.scrollTop, seen.scrollHeight - seen.clientHeight);
  const on = new Set([...were.keys()].filter((name) => going.has(name)));
  for (const name of on) for (const run of going.get(name)!) run.cancel();
  blows = Math.max(blows, performance.now() + delay);
  for (const [name, at] of tops()) {
    const [dx, dy] = (were.get(name) ?? at).map((one, k) => one - at[k]), [turn, foot] = name.split(" ");
    if (Math.abs(dx) + Math.abs(dy) <= 0.5) continue;
    const runs = [...document.querySelectorAll(`.daughter .exchange[data-turn="${turn}"] > :is(${foot ? ".foot, .replies" : ".sheet"})`)].map((one) => one.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: "none" }], { duration: 820, delay: blowing(), easing: on.has(name) ? "cubic-bezier(.25, .45, .2, 1)" : "cubic-bezier(.45, 0, .15, 1)", fill: "backwards" }));
    going.set(name, runs);
    void Promise.allSettled(runs.map((run) => run.finished)).then(() => { if (going.get(name) === runs) going.delete(name); });
  }
}

const key = (sheet: number, zi: HTMLElement, k: number) => `${sheet} ${zi.matches(".seal") ? "seal" : zi.matches(".redo") ? "redo" : zi.closest(".you") ? `you ${k}` : `its ${zi.dataset.i}`}`;
function* standing(roll: HTMLElement) {
  for (const [n, sheet] of [...roll.querySelectorAll<HTMLElement>(".sheet")].entries()) for (const [k, zi] of [...sheet.querySelectorAll<HTMLElement>(".zi[data-i], .you .zi, .seal, .redo")].entries()) yield [key(n, zi, k), zi] as const;
}
/** Have the page turned by `change` from one language to the other, and every character that can be seen go to its new place. `settled`
 * is called once the new sheets are there, to have them seen from where they should be. */
export async function turned(roll: HTMLElement, change: () => void, settled: () => void) {
  if (still() || !roll.querySelector(".sheet")) { change(); await tick(); settled(); return; }
  const where = (zi: HTMLElement) => { const { left, top, width, height } = zi.getBoundingClientRect(); return { x: left + width / 2, y: top + height / 2, size: parseFloat(getComputedStyle(zi).fontSize) }; };
  const had = new Map([...standing(roll)].map(([name, zi]) => [name, where(zi)])), sheets = [...roll.querySelectorAll<HTMLElement>(".sheet")];
  // (What only the one side has is left to fade where it stood.)
  const ghosts = copied(sheets, 420);
  for (const sheet of sheets) palesUnder(sheet.parentElement!);
  for (const { ghost } of ghosts) { for (const zi of ghost.querySelectorAll<HTMLElement>(".zi, .seal, .redo")) zi.style.visibility = "hidden"; ghost.classList.add("whole"); ghost.animate([{ opacity: 1, filter: "blur(0)" }, { opacity: 0, filter: "blur(5px)" }], { duration: 380, easing: "ease-out", fill: "forwards" }); }
  change();
  await tick();
  settled();
  const high = innerHeight, moves = [...standing(roll)].map(([name, zi]) => ({ zi, from: had.get(name), to: where(zi) }));
  moves.forEach(({ zi, from, to }, n) => {
    if (!from || Math.min(from.y, to.y) > high || Math.max(from.y, to.y) < 0) return;
    const dx = from.x - to.x, dy = from.y - to.y, by = from.size / to.size, bow = Math.sign(dx || 1) * 18, seal = zi.matches(".seal");
    // (A seal stands askew, and goes straight there all the same.)
    const at = (x: number, y: number, by: number) => (seal ? { translate: `${x}px ${y}px` } : { transform: `translate(${x}px, ${y}px) scale(${by})` });
    zi.animate([
      { ...at(dx, dy, by), easing: "cubic-bezier(.5, 0, .6, .6)" },
      { ...at(dx * 0.46 - dy * 0.05, dy * 0.46 + bow, (1 + by) / 2), offset: 0.5, easing: "cubic-bezier(.35, .4, .3, 1)" },
      seal ? { translate: "0 0" } : { transform: "none" },
    ], { duration: 820, delay: Math.min(420, n * 13), fill: "backwards" });
  });
  for (const sheet of roll.querySelectorAll<HTMLElement>(".sheet")) {
    const box = sheet.getBoundingClientRect();
    sheet.querySelector("canvas")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 800, delay: 420, easing: "ease-out", fill: "backwards" });
    for (const under of sheet.parentElement!.querySelectorAll(".foot, .replies")) under.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, delay: 620, easing: "ease-out", fill: "backwards" });
    // (Its rules are drawn anew, the way the lines run now.)
    const drawn = (at: number): KeyframeAnimationOptions => ({ duration: 620, delay: 120 + at * 46, easing: "cubic-bezier(.4, 0, .2, 1)", fill: "backwards" });
    sheet.querySelectorAll<HTMLElement>(".rule").forEach((rule, i) => rule.animate([{ scale: "1 0", transformOrigin: "top" }, { scale: "1 1", transformOrigin: "top" }], drawn(i)));
    sheet.querySelectorAll<HTMLElement>(".line").forEach((line, i) => line.animate([{ scale: "0 1" }, { scale: "1 1" }], { ...drawn(i), pseudoElement: "::after" }));
    sheet.querySelectorAll<HTMLElement>(".word, .you .en > span").forEach((word) => {
      const at = word.getBoundingClientRect();
      word.animate([{ opacity: 0, filter: "blur(6px)", transform: "translateY(.22em)" }, { opacity: 1, filter: "blur(0)", transform: "none" }], { duration: 620, delay: 380 + ((at.left - box.left) / box.width) * 340 + ((at.top - box.top) / Math.max(box.height, 320)) * 260, easing: "cubic-bezier(.3, 0, .25, 1)", fill: "backwards" });
    });
  }
}
