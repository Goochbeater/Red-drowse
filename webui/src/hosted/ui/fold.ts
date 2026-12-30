// A model on a page of its own, and the same model as a row among all of them: one folds up into the other and opens out
// of it again. Its name goes there word by word in one piece, its button becomes the row's button, and its river draws
// together into the small picture the row has of it (Arrival). What only one of the pages has goes, or comes, around that.
import { reducedMotion } from "@stdlogits/logprob";
import { become, lookOfButton } from "./become";

/** How long the name and the button are on their way, and until the page that is left has nothing left to do. */
const TAKES = 580;
export const FOLDS = 640;
/** The same way as the button's (become). */
const way = (u: number): number => { const x = u ** 0.86; return x * x * x * (x * (6 * x - 15) + 10); };
const STEPS = Array.from({ length: 41 }, (_, i) => i / 40);

const PAGE = ".who .line, .slot .row > :not(.go), .slot .note, .slot .state, .slot .sheet, .slot .write, .slot .said, .slot .ask, .slot .missing, .desk .on, .down, .front";
const LIST = ":scope > .device, section > .to, section > h1, section > .lead, section > .told, .models > li, .kind, .compare";
/** The parts of either page as wholes: whatever comes into one of them as it goes isn't seen any more. (The river goes by itself.) */
const WHOLES = ".who, .slot, .desk, .down, .front, :scope > section:not(.arrival)";
/** What the name goes by on its way: it comes once that has passed. */
const PASSED = ".line, .to, h1, .lead, .told";

interface Word { text: string; left: number; right: number; top: number; bottom: number }
/** Each word of a name where it is seen. (A long one takes two lines on a phone.) */
function wordsOf(el: Element): Word[] {
  const text = document.createTreeWalker(el, NodeFilter.SHOW_TEXT).nextNode() as Text | null, out: Word[] = [];
  for (const { 0: word, index } of (text?.data ?? "").matchAll(/\S+/g)) {
    const range = document.createRange(); range.setStart(text!, index); range.setEnd(text!, index + word.length);
    const { left, right, top, bottom } = range.getBoundingClientRect();
    out.push({ text: word, left, right, top, bottom });
  }
  return out;
}
const inSight = (el: Element): boolean => { const { top, bottom, width } = el.getBoundingClientRect(); return width > 0 && bottom > 0 && top < innerHeight; };

/** The name and the button in the model's row, or on its page: null where they aren't in sight. */
function stood(page: HTMLElement, row: HTMLElement | null): { name: HTMLElement | null; button: HTMLElement | null } {
  const name = (row ?? page).querySelector<HTMLElement>(row ? ".name" : ".who h1 > span"), button = (row ?? page).querySelector<HTMLElement>(row ? ".does button" : ".slot .go");
  return { name: name && inSight(name) ? name : null, button: button && inSight(button) ? button : null };
}
/** Where a row has the picture of its model: where there is no room for that, all of the row. */
export function pictureOf(row: Element | null): DOMRect | null {
  if (!row || !inSight(row)) return null;
  const own = row.querySelector(".glyph")?.getBoundingClientRect();
  return own?.width ? own : row.getBoundingClientRect();
}

const going = new Set<Animation>();
const play = (el: Element, frames: Keyframe[], how: KeyframeAnimationOptions): void => { const own = el.animate(frames, how); going.add(own); own.finished.catch(() => {}).finally(() => { if (how.fill !== "forwards") going.delete(own); }); };
/** Whatever was still on its way is over. */
export function calm(): void { for (const one of going) one.cancel(); going.clear(); for (const one of document.querySelectorAll(".name-folding")) one.remove(); }

/**
 * `first` is left and `next` is there, both on the page; `row`: the model's own row, in whichever of them is the list.
 * `opens`: the row becomes the page. `button`: what the page's button was pressed as goes on by itself (a field opens out of it).
 */
export function fold(first: HTMLElement, next: HTMLElement, { row, opens, holder, button = true }: { row: HTMLElement | null; opens: boolean; holder: HTMLElement; button?: boolean }): void {
  if (reducedMotion()) return;
  const a = stood(first, opens ? row : null), b = stood(next, opens ? null : row), middle = row?.getBoundingClientRect().top ?? 0;
  // What goes is gone before most of what comes is there: no two lines lie over each other.
  for (const one of first.querySelectorAll(WHOLES)) play(one, [{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" });
  for (const one of next.querySelectorAll(opens ? PAGE : LIST)) if (inSight(one)) {
    // (The rows come from the model's own outward.)
    const far = opens ? 0 : Math.min(7, Math.abs(one.getBoundingClientRect().top - middle) / 72), own = one === row, delay = one.matches(PASSED) ? 430 : own ? 100 : opens ? 320 : 240 + 28 * far;
    play(one, own || opens ? [{ opacity: 0 }, { opacity: 1 }] : [{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay, easing: "cubic-bezier(.2,.6,.2,1)", fill: "backwards" });
  }

  if (a.name && b.name) {
    const from = wordsOf(a.name), to = wordsOf(b.name), look = getComputedStyle(a.name), then = getComputedStyle(b.name), large = Number.parseFloat(look.fontSize) >= Number.parseFloat(then.fontSize);
    if (from.length && from.length === to.length) {
      // (Drawn as large as it gets, and made smaller from there: so its letters keep their shape all the way.)
      const drawn = large ? look : then, at = large ? from : to;
      from.forEach((one, i) => {
        const last = to[i], own = at[i], el = document.createElement("span"), w = own.right - own.left, h = own.bottom - own.top;
        el.className = "name-folding"; el.textContent = one.text; el.setAttribute("aria-hidden", "true");
        Object.assign(el.style, { position: "fixed", left: "0", top: "0", zIndex: "43", pointerEvents: "none", whiteSpace: "pre", transformOrigin: "0 0", willChange: "transform", color: drawn.color, font: drawn.font, letterSpacing: drawn.letterSpacing, lineHeight: `${h}px` });
        holder.append(el);
        const mix = (p: number, q: number, u: number) => p + (q - p) * u;
        const frames = STEPS.map((u) => { const v = way(u); return { transform: `translate(${mix(one.left, last.left, v)}px, ${mix(one.top, last.top, v)}px) scale(${mix(one.right - one.left, last.right - last.left, v) / w}, ${mix(one.bottom - one.top, last.bottom - last.top, v) / h})` }; });
        el.animate(frames, { duration: TAKES, fill: "both" });
        // (The page's own name is under it by then: what was drawn small goes off what is set small, and nothing jumps.)
        void el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 160, delay: TAKES, easing: "ease-in-out", fill: "both" }).finished.then(() => { el.remove(); }, () => {});
      });
      play(a.name, [{ opacity: 0 }, { opacity: 0 }], { duration: FOLDS, fill: "forwards" });
      play(b.name, [{ opacity: 0 }, { opacity: 0 }], { duration: TAKES });
    }
  } else if (b.name) play(b.name, [{ opacity: 0 }, { opacity: 1 }], { duration: 340, delay: 200, easing: "ease-out", fill: "backwards" });
  if (button && a.button && b.button) { const look = lookOfButton(a.button); play(a.button, [{ opacity: 0 }, { opacity: 0 }], { duration: FOLDS, fill: "forwards" }); become(look, b.button, lookOfButton(b.button), { takes: TAKES, holder, asleep: true }); }
  else if (b.button && !row?.contains(b.button)) play(b.button, [{ opacity: 0 }, { opacity: 1 }], { duration: 340, delay: 200, easing: "ease-out", fill: "backwards" });
}
