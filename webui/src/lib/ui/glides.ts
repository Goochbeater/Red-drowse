// A column whose parts come and go or change their height: what that moves glides to its new place instead of jumping there.
// (Not where the window gets another size: see lib/theme.ts.)
import { reducedMotion } from "@stdlogits/logprob";
import { look } from "../look.svelte";

const TAKES = 280, EASE = "cubic-bezier(.2, .8, .2, 1)";

export function glides(host: HTMLElement): { destroy(): void } {
  let was = new Map<Element, number>();
  const moving = new Map<Element, Animation>(), parts = (): HTMLElement[] => [...host.children].filter((one): one is HTMLElement => one instanceof HTMLElement);
  /** (Told of after the page has been laid out and before it is painted: nobody sees the jump.) */
  const settle = (): void => {
    const now = new Map<Element, number>(), still = reducedMotion() || look.plain || "resized" in document.documentElement.dataset;
    for (const one of parts()) {
      const top = one.offsetTop, before = was.get(one);
      now.set(one, top);
      if (still) moving.get(one)?.cancel();
      if (before === undefined || Math.abs(before - top) < 0.5 || still) continue;
      const by = before - top + (Number.parseFloat(getComputedStyle(one).translate.split(" ")[1]) || 0);
      moving.get(one)?.cancel();
      const own = one.animate([{ translate: `0 ${by}px` }, { translate: "0 0" }], { duration: TAKES, easing: EASE });
      moving.set(one, own);
      own.onfinish = own.oncancel = () => { if (moving.get(one) === own) moving.delete(one); };
    }
    was = now;
  };
  const sized = new ResizeObserver(settle), watch = (): void => { for (const one of parts()) sized.observe(one); };
  sized.observe(host);
  watch();
  const kept = new MutationObserver(watch);
  kept.observe(host, { childList: true });
  return { destroy() { sized.disconnect(); kept.disconnect(); for (const own of moving.values()) own.cancel(); } };
}
