// From the page that lets someone in to the app itself, as one page becoming the other. The app has been put up behind it
// and stands there finished. What is on both (the model's name, the field, the message that waits) goes from its place on
// the one to its place on the other in both at once, so that it is seen to move and not to be replaced; the rest of the
// first page goes out over the app. The river's own lights go over by themselves (lib/river/stage).
import type { TransitionConfig } from "svelte/transition";
import { SHIFT, reducedMotion } from "@stdlogits/logprob";
import { along } from "../../lib/river/courses";
import { pictures } from "../../lib/river/stage.svelte";
import { goesOn } from "./become";

/** What stands on both pages: how to find it on the first and in the app, and which of its edges it is held by. */
const SAME: readonly [first: string, app: string, by: 0 | 0.5 | 1][] = [
  [".arrival:not(.base) .who h1, .entry-loading h1", ".home h2", 0.5],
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
  // (The list of chats has nothing the chat has: it goes, and the chat comes.)
  if (main && its && !first.querySelector(".who, .entry-loading")) { goes(main); comes(its); }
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
/** Where a message goes along and is being read, the app has no river: the lights draw together into the thread of light that the answer is waited for on. */
export function gather(first: HTMLElement, app: HTMLElement, stage: HTMLElement): void {
  const line = app.querySelector(".answer .light-bar")?.getBoundingClientRect(), before = first.querySelector(".arrival canvas");
  if (reducedMotion() || !pictures.able || !before || !there(line)) return;
  const host = document.createElement("div"), y = line.top + line.height / 2;
  Object.assign(host.style, { position: "fixed", inset: "0", zIndex: "42", pointerEvents: "none" });
  stage.append(host);
  const scene = pictures.open(host);
  // (They are here now, and not on the page that goes as well.)
  for (const still of first.querySelectorAll(".arrival canvas")) still.remove();
  // (On its own page it stood under what is written there. What was kept from sight comes to light as that goes.)
  const room = first.querySelector(".arrival .room")?.getBoundingClientRect(), began = performance.now();
  if (room) { const over = room.top + 16, opens = (now: number) => { const u = Math.min(1, (now - began) / 520); scene.ceiling = u < 1 ? over * (1 - u * u * (3 - 2 * u)) : null; if (u < 1 && host.isConnected) requestAnimationFrame(opens); }; opens(began); requestAnimationFrame(opens); }
  app.querySelector(".answer .waits")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: SINKS, delay: GATHERS - 120, fill: "backwards" });
  scene.lay([{ key: "river", units: true, lights: 0, speed: 0.15, light: 0.5, gather: 0, at: along([[line.left + 3, y], [line.right - 3, y]], () => 1.5, () => 0.03) }], { seconds: GATHERS / 1000, swerve: 0 });
  host.animate([{ opacity: 1 }, { opacity: 0 }], { duration: SINKS, delay: GATHERS - 120, easing: "ease-in-out", fill: "forwards" }).finished.finally(() => { scene.close(); host.remove(); });
}
