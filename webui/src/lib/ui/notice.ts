// A notice: a pane of glass in the corner of the window that says one thing. It is the glass one writes in (lib/river/panes):
// a picture that lies behind it draws it, with the light there is beside it along its edge, and a picture that lies beside
// it lights its rim (lib/river/shed). Where there is neither it is a frosted pane (drowse.css, `.notice`).
import { cubicOut } from "svelte/easing";
import type { Attachment } from "svelte/attachments";
import type { TransitionConfig } from "svelte/transition";
import { reducedMotion } from "@stdlogits/logprob";
import { glazed } from "../river/panes";

/** It comes to light where it stands. (Glass shows nothing of the page while what holds it is see-through: only its parts are.) */
export const noticeIn = (_node: Element, { delay = 0 }: { delay?: number } = {}): TransitionConfig => reducedMotion() ? { duration: 0 } : { delay, duration: 420, easing: cubicOut, css: (t, u) => `--here: ${t}; translate: 0 ${10 * u}px` };
export const noticeOut = (_node: Element): TransitionConfig => ({ duration: reducedMotion() ? 0 : 270, css: (t) => `--here: ${Math.max(0, 1.5 * t - 0.5)}` });

/** The glass of it: it stays where it is while the page goes by. */
export const glass = glazed(undefined, { stays: true });

/** What a notice never lies on: what one writes in or presses, and other notices. */
const CLEAR = "form.composer, form.writing-bar, .dock form, .arrival .slot > *, .beside .foot, .generation-actions, .undos > *, .dock, [data-notices]";
/** Keeps a corner of the window for notices, over whatever stands there now. */
export const afloat: Attachment<HTMLElement> = (el) => {
  el.dataset.notices = "";
  const place = () => {
    const { left, right, height } = el.getBoundingClientRect(), foot = Number.parseFloat(getComputedStyle(el).getPropertyValue("--foot")) || 24, first = document.querySelector("[data-notices]") === el;
    let up = 0;
    if (height) for (const one of [...document.querySelectorAll<HTMLElement>(CLEAR)].map((other) => ({ other, box: other.getBoundingClientRect() })).sort((a, b) => b.box.bottom - a.box.bottom)) {
      const { other, box } = one, from = Math.max(up, foot);
      if (other === el || (first && other.dataset.notices !== undefined) || !box.width || !box.height || box.right <= left || box.left >= right || other.closest("[inert]")) continue;
      if (box.top < innerHeight - from + 12 && box.bottom > innerHeight - from - height - 12 && innerHeight - box.top + 12 + height < innerHeight - 72) up = innerHeight - box.top + 12;
    }
    el.style.setProperty("--up", `${Math.round(up)}px`);
  };
  // (It is looked after only while something is in it.)
  let every: ReturnType<typeof setInterval> | undefined;
  const sized = new ResizeObserver(() => { clearInterval(every); place(); if (el.offsetHeight) every = setInterval(place, 200); });
  sized.observe(el);
  return () => { clearInterval(every); sized.disconnect(); };
};
