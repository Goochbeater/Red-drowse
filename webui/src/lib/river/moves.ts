// Whether anything on the page may be moving, or about to look otherwise. Where a body stands is asked of the page while
// something may move it, and only now and then while nothing does.

/** For how long after a sign of life, in ms: what somebody does may move something a little later. */
const CALM = 700;
const SIGNS = ["scroll", "resize", "pointerdown", "pointerup", "pointerover", "keydown", "focusin", "input", "transitionrun", "transitionend", "animationstart"] as const;
let last = -1e9, scrolled = -1e9;
const told = new Set<() => void>();
if (typeof addEventListener === "function") {
  for (const sign of SIGNS) addEventListener(sign, () => { last = performance.now(); if (sign === "scroll" || sign === "resize") { scrolled = last; for (const tell of told) tell(); } }, { capture: true, passive: true });
}

export const unsettled = (now: number): boolean => now - last < CALM;
/** It goes by under what stays where it is. */
export const passing = (now: number): boolean => now - scrolled < 60;
/** Be told each time the page goes by, or gets another size. */
export function onPassing(tell: () => void): () => void { told.add(tell); return () => { told.delete(tell); }; }
/** Whether it is time to look again at what was looked at `then`: once for each picture of the page at most, whoever asks. */
export const due = (now: number, then: number, seldom = 250): boolean => now - then > (unsettled(now) ? 5 : seldom);
