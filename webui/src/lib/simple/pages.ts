// How one page of the Simple view gives way to the next. The Loom and the circuits are drawn in the same light, and from
// one of them to the other it goes on: only what stands in it comes and goes. Every other page fades as a whole.
import { ease, fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
import type { TransitionConfig } from "svelte/transition";
import { look } from "../look.svelte";
import { viewMode, type SimpleSurface } from "../stores/mode.svelte";

const LIT: ReadonlySet<SimpleSurface> = new Set(["loom", "immersive", "circuits"]);

/** All there is on a page but its light, and what the light lies in. */
function besides(page: HTMLElement): HTMLElement[] {
  const all: HTMLElement[] = [];
  for (let at = page.querySelector<HTMLElement>(".light"); at && at !== page; at = at.parentElement) for (const one of at.parentElement!.children) if (one !== at) all.push(one as HTMLElement);
  return all;
}
/** Where nothing goes over from one page to the next, the next one comes as the last one goes: there is no empty one between them. */
export const unmoved = (): boolean => reducedMotion() || look.plain;
const by = (page: HTMLElement, { delay, duration }: TransitionConfig): TransitionConfig => {
  const all = besides(page);
  return { delay, duration, easing: ease, tick: (t) => { for (const one of all) one.style.opacity = t < 1 ? t.toFixed(3) : ""; } };
};

/** For an element with `data-shines`: the other one that has it is still there when this one comes from it. */
export function pageIn(page: HTMLElement): TransitionConfig {
  const plain = fadeIn(page, { delay: unmoved() ? 0 : 90 }), from = [...page.parentElement!.querySelectorAll(":scope > [data-shines]")].some((one) => one !== page);
  return from && !reducedMotion() ? by(page, plain) : plain;
}
export function pageOut(page: HTMLElement): TransitionConfig {
  const plain = fadeOut(page), light = page.querySelector<HTMLElement>(".light");
  if (!light || !LIT.has(viewMode.surface) || reducedMotion()) return plain;
  // (The light is in the next page by now. No picture of it stays behind.)
  light.dataset.over = "";
  return by(page, plain);
}
