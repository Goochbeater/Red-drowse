// From the page that lets someone in to the app itself, as one page becoming the other. The app has been put up behind it
// and stands there finished. What is on both (the model's name, the field, the message that waits) goes from its place on
// the one to its place on the other in both at once, so that it is seen to move and not to be replaced; the rest of the
// first page goes out over the app. The river's own lights go over by themselves (lib/river/stage).
import type { TransitionConfig } from "svelte/transition";
import { SHIFT, reducedMotion } from "@stdlogits/logprob";
import { along, clamp, smooth, told } from "../../lib/river/courses";
import { SAMPLES } from "../../lib/river/engine";
import { pictures } from "../../lib/river/stage.svelte";
import { goesOn } from "./become";

/** What stands on both pages: how to find it on the first and in the app, and which of its edges it is held by. */
const SAME: readonly [first: string, app: string, by: 0 | 0.5 | 1][] = [
  [".arrival:not(.base) .who h1", ".home h2", 0.5],
  [".arrival.base .who h1", ".writing h2", 0],
  [".arrival .text", ".writing .text", 0],
  ["form.door-field, .arrival form.writing-bar", ".dock form", 0.5],
  [".said p", ".asked p", 1],
  [".door-top .dw-mark", ".dw-top .dw-mark", 0],
  [".door-top .mode", ".dw-top .mode-switch", 1],
  [".door-top .end > :last-child", ".dw-top .dw-top-end > :last-child", 1],
];
/** What only one of them has, or says in other words: the first page's is gone before the app's comes, so that no two lines lie over each other. */
const GOES = ".who .line, .arrival form.writing-bar .row > :not(.go), .arrival .go.waits .shown, .door-top nav, .slot .state, .slot .row, .slot .note, .down", COMES = ".home .who p, .home .about, .writing .who > :not(h2), .writing .acts, .dock form.writing-bar .row > :not(.go), .dock .go.stop .shown, .dw-top .views, .dw-top .start > .quiet, .dw-top .start > .chat-name, .dw-top > nav, .dw-top .dw-model";
const EASE = "cubic-bezier(.3,0,.1,1)";
/** The first page goes, evenly: what is under it is what it was. */
const PASSING = 520;
export const passes = (_node: Element): TransitionConfig => ({ duration: reducedMotion() ? 0 : PASSING, css: (t) => `opacity: ${t * t * (3 - 2 * t)}` });

const there = (box: DOMRect | undefined): box is DOMRect => box !== undefined && box.width > 0 && box.height > 0;
/** (What was scrolled out of the window comes to light in its place on the next page: it would fly in from beyond the edge.) */
const seen = (box: DOMRect | undefined): box is DOMRect => there(box) && box.bottom > 0 && box.top < innerHeight;

/** Whatever the app does as it comes (its lines rising, its page fading in) has been done, before anyone sees it. */
export async function settled(app: HTMLElement): Promise<void> {
  for (let i = 0; i < 3; i += 1) {
    for (const one of app.getAnimations({ subtree: true })) if (Number.isFinite(Number(one.effect?.getComputedTiming().endTime))) one.finish();
    await new Promise((done) => requestAnimationFrame(done));
  }
}

const goes = (one: Element) => one.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 170, easing: "ease-out", fill: "forwards" });
const comes = (one: Element) => one.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 280, delay: 190, easing: "ease-out", fill: "backwards" });

export function carry(first: HTMLElement, app: HTMLElement): void {
  if (reducedMotion()) return;
  const how = { duration: SHIFT, easing: EASE, fill: "both" } as const, by = (x: number, y: number) => (x || y ? `translate(${x}px, ${y}px)` : "none");
  // (Words on their way are drawn over both pages, and come as the ones already there do.)
  app.parentElement?.querySelector(":scope > .ink-sheet")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: PASSING, easing: "cubic-bezier(.45,0,.55,1)" });
  for (const one of first.querySelectorAll(GOES)) goes(one);
  for (const one of app.querySelectorAll(COMES)) comes(one);
  const main = first.querySelector("main"), its = app.querySelector("main");
  // (The list of chats has nothing the chat has: it goes, and the chat comes. So it does where the model's name was, which stands over no conversation.)
  if (main && its) { const who = first.querySelector(".who"); if (!who) goes(main); if (!who || !app.querySelector(".home h2, .writing h2")) comes(its); }
  for (const [mine, theirs, edge] of SAME) {
    const from = first.querySelector<HTMLElement>(mine), to = app.querySelector<HTMLElement>(theirs), a = from?.getBoundingClientRect(), b = to?.getBoundingClientRect();
    if (!seen(a)) { if (to && there(b)) comes(to); continue; }
    if (!from || !to || !there(b)) { if (from) goes(from); continue; }
    const dx = b.left + b.width * edge - (a.left + a.width * edge), dy = b.top - a.top;
    if (from instanceof HTMLFormElement) {
      // The field grows downward to the app's size, and nothing around it is pushed; the app's own, over it, comes to light as far as it has grown. What is written in it and the button go along in both.
      const more = b.height - a.height, inside = (whole: Element, part: string, box: DOMRect) => { const own = whole.querySelector(part)?.getBoundingClientRect(); return own ? own.top - box.top : 0; };
      const text = inside(to, "textarea", b) - inside(from, "textarea", a), send = inside(to, ".send", b) - inside(from, ".send", a);
      from.animate([{ transform: "none", height: `${a.height}px`, marginBottom: "0px" }, { transform: by(dx, dy), height: `${b.height}px`, marginBottom: `${-more}px` }], how);
      to.animate([{ transform: by(-dx, -dy), clipPath: `inset(-40px -40px ${Math.max(0, more)}px -40px round 28px)` }, { transform: "none", clipPath: "inset(-40px round 28px)" }], { ...how, fill: "backwards" });
      from.querySelector("textarea")?.animate([{ transform: "none" }, { transform: by(0, text) }], how);
      to.querySelector("textarea")?.animate([{ transform: by(0, -text) }, { transform: "none" }], { ...how, fill: "backwards" });
      to.querySelector(".send")?.animate([{ transform: by(0, -send) }, { transform: "none" }], { ...how, fill: "backwards" });
    } else if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) {
      // (It may still be on its way to where it goes away from.)
      goesOn(from, to);
      from.animate([{ transform: "none" }, { transform: by(dx, dy) }], how);
      to.animate([{ transform: by(-dx, -dy) }, { transform: "none" }], { ...how, fill: "backwards" });
    }
  }
}

/** How long the lights take to draw together, and to go out in what they have drawn together to, in ms. */
const GATHERS = 950, SINKS = 320;
/** How many lines of a conversation the lights run into at most, and how many places each is told at. */
const LINES = 6, EACH = Math.floor(SAMPLES / LINES);
/** The lines that are in sight of what the model has said, or of the text it goes on with: the last ones, from the left end of each to its right. */
function written(app: HTMLElement): DOMRect[] {
  const replies = [...app.querySelectorAll<HTMLElement>('[aria-label^="Reply."], .writing .text')].filter((one) => seen(one.getBoundingClientRect())), field = app.querySelector(".dock, .desk")?.getBoundingClientRect(), low = Math.min(innerHeight, there(field) ? field.top : innerHeight) - 8;
  const rows: DOMRect[] = [];
  for (const reply of replies.slice(-2)) for (const box of textBoxes(reply)) {
    if (box.width < 1 || box.top < 72 || box.bottom > low) continue;
    const own = rows.find((row) => Math.abs(row.top + row.height / 2 - box.top - box.height / 2) < box.height * 0.4);
    if (!own) { rows.push(box); continue; }
    const left = Math.min(own.left, box.left), top = Math.min(own.top, box.top);
    rows[rows.indexOf(own)] = new DOMRect(left, top, Math.max(own.right, box.right) - left, Math.max(own.bottom, box.bottom) - top);
  }
  rows.sort((a, b) => a.top - b.top);
  // (Where there are more of them than the lights can be shared out to, they run into some all the way down.)
  return rows.length <= LINES ? rows : Array.from({ length: LINES }, (_, i) => rows[Math.round((i * (rows.length - 1)) / (LINES - 1))]);
}
function* textBoxes(of: HTMLElement): Generator<DOMRect> {
  const range = document.createRange(), texts = document.createTreeWalker(of, NodeFilter.SHOW_TEXT);
  while (texts.nextNode()) { if (!texts.currentNode.textContent?.trim() || texts.currentNode.parentElement?.closest("button:not(.w), .sr-only")) continue; range.selectNodeContents(texts.currentNode); yield* range.getClientRects(); }
}
/** One course through all of them, line after line. It is dark at the ends of each, and on the way from one to the next. */
const through = (rows: readonly DOMRect[]) => told((s) => {
  const n = Math.round(s * (SAMPLES - 1)), each = Math.max(EACH, Math.floor(SAMPLES / rows.length)), i = Math.min(rows.length - 1, Math.floor(n / each)), u = clamp((n - i * each) / (each - 1)), { left, right, top, height } = rows[i];
  return [left + (right - left) * u, top + height / 2, height * 0.17, smooth(Math.min(u, 1 - u) / 0.14)];
});

/** The app has no river where something has been said. A message that goes along is being read: the lights draw together into the thread of light that its answer is waited for on. In a conversation that is opened again they run into its lines. */
export function gather(first: HTMLElement, app: HTMLElement, stage: HTMLElement, /** It has a picture of its own, and the lights are on their way into that. */ taken: boolean): void {
  const waits = app.querySelector(".answer .light-bar")?.getBoundingClientRect(), line = there(waits) ? waits : null, before = first.querySelector(".arrival canvas"), rows = line || taken ? [] : written(app);
  if (reducedMotion() || !pictures.able || !before || (!line && !rows.length)) return;
  const host = document.createElement("div");
  Object.assign(host.style, { position: "fixed", inset: "0", zIndex: "42", pointerEvents: "none" });
  stage.append(host);
  const scene = pictures.open(host);
  scene.over = true;
  // (They are here now, and not on the page that goes as well.)
  for (const still of first.querySelectorAll(".arrival canvas")) still.remove();
  // (On its own page it stood under what is written there. What was kept from sight comes to light as that goes.)
  const room = first.querySelector(".arrival .room")?.getBoundingClientRect(), began = performance.now();
  if (room) { const over = room.top + 16, opens = (now: number) => { const u = Math.min(1, (now - began) / 520); scene.ceiling = u < 1 ? over * (1 - u * u * (3 - 2 * u)) : null; if (u < 1 && host.isConnected) requestAnimationFrame(opens); }; opens(began); requestAnimationFrame(opens); }
  app.querySelector(".answer .waits")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SINKS, delay: GATHERS - 120, fill: "backwards" });
  const to = line ? { light: 0.5, at: along([[line.left + 3, line.top + line.height / 2], [line.right - 3, line.top + line.height / 2]], () => 1.5, () => 0.03) } : { light: 0.42, at: through(rows).map((v, i) => (i % 4 === 3 ? v * 0.16 : v)) };
  scene.lay([{ key: "river", units: true, lights: 0, speed: 0.15, gather: 0, ...to }], { seconds: GATHERS / 1000, swerve: line ? 0 : 0.35 });
  host.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SINKS, delay: GATHERS - 120, easing: "ease-in-out", fill: "forwards" }).finished.finally(() => { scene.close(); host.remove(); });
}
