// What the homepage has under the sea comes when it is scrolled to. A heading is written in light, word by word, as the
// app writes its words (lib/ink); everything else rises into its place, one thing after another in the order it is read.
// Its room is there all along, so nothing on the page moves. Without script, on paper and with less motion asked for it is
// simply there.
import { reducedMotion } from "@stdlogits/logprob";
import { sheet } from "../../lib/ink/change";

export interface Comes { /** Written word by word; or as one piece, as everything else is. */ written?: boolean; /** In ms, how long after its turn. */ after?: number; /** It has begun to come. */ then?: () => void }
const waiting = new Map<HTMLElement, Comes>(), STEP = 65, MOST = 420, EASE = "cubic-bezier(.2,.65,.2,1)";
let watch: IntersectionObserver | null = null, turn = 0;

/** A heading's words, each a piece of its own that can be drawn. */
function words(el: HTMLElement): HTMLElement[] {
  const kept = [...el.querySelectorAll<HTMLElement>("[data-w]")];
  if (kept.length) return kept;
  return (el.textContent ?? "").trim().split(/\s+/).map((text, i) => {
    const one = document.createElement("span");
    one.dataset.w = ""; one.textContent = text;
    if (!i) el.replaceChildren(); else el.append(" ");
    el.append(one);
    return one;
  });
}
function come(el: HTMLElement, { written = false, after = 0, then }: Comes, delay: number): void {
  delay += after;
  el.classList.remove("to-come");
  if (then) setTimeout(then, delay);
  if (written && sheet.lively) words(el).forEach((one, i) => sheet.set(one, { host: el, after: delay / 1000 + 0.075 * i, takes: 0.85, heat: [0, 1, 1] }));
  else el.animate([{ opacity: 0, translate: "0 20px" }, { opacity: 1, translate: "0 0" }], { duration: 700, delay, easing: EASE, fill: "backwards" });
}
function seen(entries: IntersectionObserverEntry[]): void {
  const now = performance.now(), here = entries.filter(({ isIntersecting }) => isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
  if (!here.length) return;
  for (const { target } of here) {
    const el = target as HTMLElement, own = waiting.get(el);
    if (!own) continue;
    turn = Math.max(now, Math.min(turn + STEP, now + MOST));
    waiting.delete(el); watch!.unobserve(el);
    come(el, own, turn - now);
  }
  // (Whatever a jump down the page went past is there when somebody comes back up to it.)
  for (const [el, { then }] of waiting) if (el.getBoundingClientRect().bottom < 0) { waiting.delete(el); watch!.unobserve(el); el.classList.remove("to-come"); then?.(); }
}
/** `use:comes`: this part of the page isn't there until it is scrolled to. */
export function comes(el: HTMLElement, own: Comes = {}): { destroy(): void } | void {
  if (reducedMotion() || typeof IntersectionObserver === "undefined") { own.then?.(); return; }
  watch ??= new IntersectionObserver(seen, { rootMargin: "0px 0px -9% 0px" });
  el.classList.add("to-come");
  waiting.set(el, own); watch.observe(el);
  return { destroy() { waiting.delete(el); watch?.unobserve(el); } };
}
