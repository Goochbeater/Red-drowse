// Whether anything on the page may be moving, or about to look otherwise. Where a body stands is asked of the page while
// something may move it, and only now and then while nothing does.

/** For how long after a sign of life, in ms: what somebody does may move something a little later. */
const CALM = 700;
const SIGNS = ["scroll", "resize", "pointerdown", "pointerup", "pointerover", "keydown", "focusin", "input", "transitionrun", "transitionend", "animationstart"] as const;
let last = -1e9, scrolled = -1e9, sized = -1e9;
const told = new Set<() => void>(), signs = new Set<() => void>();
if (typeof addEventListener === "function") {
  for (const sign of SIGNS) addEventListener(sign, () => { last = performance.now(); if (sign === "scroll" || sign === "resize") { scrolled = last; if (sign === "resize") sized = last; for (const tell of told) tell(); } else for (const tell of signs) tell(); }, { capture: true, passive: true });
}

/** For a film, whose clock is moved by hand: all there is to be seen is reckoned anew at every picture of the page, and at once, so that the same moments give the same pictures. */
export const film = { exact: false };

export const unsettled = (now: number): boolean => now - last < CALM;
/** It goes by under what stays where it is. */
export const passing = (now: number): boolean => now - scrolled < 60;
/** It gets another size. */
export const sizing = (now: number): boolean => now - sized < 60;
/** Be told each time the page goes by, or gets another size. */
export function onPassing(tell: () => void): () => void { told.add(tell); return () => { told.delete(tell); }; }
let swiped = -1e9;
/** The browser has moved the page here itself, as an iPhone does when somebody swipes back from its edge: everything is where it is to be from the first picture. */
export function brought(): void { swiped = performance.now(); }
export const wasBrought = (): boolean => performance.now() - swiped < 700;
/** Whether it is time to look again at what was looked at `then`: once for each picture of the page at most, whoever asks. */
export const due = (now: number, then: number, seldom = 250): boolean => (film.exact ? now !== then : now - then > (unsettled(now) ? 5 : seldom));
/** Be told of every other sign of life. */
export function onSign(tell: () => void): () => void { signs.add(tell); return () => { signs.delete(tell); }; }
/** Something that is to be seen, so much later as the page tells time: a film moves its clock by hand. */
export function later(ms: number, tell: () => void): () => void {
  let from = -1, frame = requestAnimationFrame(function on(now) { if (from < 0) from = now; if (now - from >= ms) tell(); else frame = requestAnimationFrame(on); });
  return () => cancelAnimationFrame(frame);
}
