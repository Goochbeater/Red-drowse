// Panes of glass that stand in the light of a picture: the fields one writes in, and notices. The picture that is behind such a pane
// draws it, too, so that its edge shows the light there is beside it at that moment, and what lies behind it shines
// through. Where there is no picture behind it, it is the page's own frosted pane.
import type { Attachment } from "svelte/attachments";
import { cssColor } from "../cssColor";
import { night } from "../night";
import type { Slab } from "./engine";

interface Lamp { wake(): void; stir(x: number, y: number, much: number): void }
export interface Glazed {
  readonly el: HTMLElement;
  /** How round its corners are, in px. */
  round: number;
  /** It keeps its place in the window while the page and its pictures go by under it. */
  readonly stays: boolean;
  /** Where it stood over its picture the last time, and since when it hasn't been moved over it. */
  at: [number, number];
  rests: number;
  /** The picture that draws it, and the scene of it that does. */
  by: Lamp | null;
  scene: object | null;
  /** A scene that is on its way out, and draws it no longer. */
  not: object | null;
  /** How much of it is drawn there, and how near somebody is to using it. */
  much: number;
  near: number;
  /** How far the light beside it has come to its edge, from 0 to 1. */
  light: number;
  since: number;
  /** Nothing lies over it, as of the last time somebody looked. */
  open: boolean;
  looked: number;
}

export const panes = new Set<Glazed>();

/** An element that is a pane of glass: `{@attach glazed(28)}`. Its style says what it looks like while `data-lit` is on it: only what stands in it. */
export const glazed = (round?: number, { stays = false }: { stays?: boolean } = {}): Attachment<HTMLElement> => (el) => {
  const own = () => round ?? (Number.parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0);
  const pane: Glazed = { el, round: own(), stays, at: [0, 0], rests: -1e9, by: null, scene: null, not: null, much: 0, near: 0, light: 0, since: 0, open: false, looked: -1e9 };
  panes.add(pane);
  const sized = new ResizeObserver(() => { pane.round = own(); pane.by?.wake(); });
  sized.observe(el);
  return () => { panes.delete(pane); sized.disconnect(); };
};

/** Two panes stand in the same place, whatever their heights. */
export const same = (a: DOMRect, b: DOMRect): boolean => a.width > 1 && Math.abs(a.left + a.width / 2 - b.left - b.width / 2) < 40 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 0.4 * Math.min(a.height, b.height);

/** Whether a pane can be seen: a sheet may lie over it, with a picture of its own that reaches as far down. */
export function uncovered(pane: Glazed, box: DOMRect, now: number): boolean {
  if (now - pane.looked < 120) return pane.open;
  pane.looked = now;
  // (A page that is being made ready under another can't be pressed, and neither can one that is on its way out: that one keeps what it has.)
  const y = box.top + box.height / 2, asleep = pane.el.closest("[inert]") !== null && !pane.open;
  return (pane.open = [0.2, 0.8].some((part) => { const hit = document.elementFromPoint(box.left + part * box.width, y); return hit === null || pane.el.contains(hit) || (hit.contains(pane.el) && !asleep); }));
}

const step = (from: number, aim: number, slow: number, dt: number) => (Math.abs(aim - from) < 0.01 ? aim : from + (aim - from) * (1 - Math.exp(-dt / slow)));
/** The panes that stand over a picture (`all`, where it lies in the window; `middle`, how high its light is there), as it is to draw them now, and whether any of them is still coming or going. */
export function standsOver(by: Lamp, scene: object, all: DOMRect, middle: number, now: number, dt: number): { slabs: Slab[]; on: boolean } {
  const slabs: Slab[] = [];
  let on = false;
  for (const pane of panes) {
    const box = pane.el.getBoundingClientRect(), at: [number, number] = [box.left - all.left, box.top - all.top];
    if (pane.by === by || !pane.by) { if (Math.hypot(at[0] - pane.at[0], at[1] - pane.at[1]) > 0.6) pane.rests = now; pane.at = at; }
    // (While the page is scrolled under a pane that stays, the picture would draw it a moment late: it is the page's own until then.)
    const still = !pane.stays || now - pane.rests > 140;
    // (And one that is on its way out goes in the light it stood in.)
    const goes = pane.stays && pane.scene === scene && pane.el.closest("[inert]") !== null;
    const mine = goes || pane.not !== scene && still && box.width > 1 && box.left > all.left - 1 && box.right < all.right + 1 && box.top > all.top - 1 && box.bottom < all.bottom + 1 && uncovered(pane, box, now);
    if (!still) on = true;
    if (mine && pane.scene !== scene) {
      // (Where another stood just here on the page before, this one goes on in its light.)
      let was: Glazed | null = null;
      for (const one of panes) if (one !== pane && one.by === by && one.scene !== scene && same(one.el.getBoundingClientRect(), box)) was = one;
      Object.assign(pane, { by, scene, much: was?.much ?? 0, light: was?.light ?? 0, since: was ? now - 500 : now });
      if (was) Object.assign(was, { by: null, scene: null });
    }
    if (pane.scene !== scene) continue;
    // (A pane that is coming to light takes its glass along.)
    const own = getComputedStyle(pane.el), to = mine ? Number(own.opacity) * Number(own.getPropertyValue("--here") || 1) : 0, near = pane.el.matches(":focus-within, :hover") ? 1 : 0;
    pane.much = step(pane.much, to, 0.07, dt);
    pane.near = step(pane.near, near, 0.34, dt);
    // (Its light comes from when the page's own pane has gone from before it, and slower: there all at once, it would flash.)
    pane.light = Math.max(0, Math.min(1, pane.light + (mine ? ("lit" in pane.el.dataset ? dt / 1.1 : 0) : -dt / 0.35)));
    if (pane.much !== to || pane.near !== near || pane.light !== (mine && to > 0 ? 1 : 0) || (mine && now - pane.since < 500)) on = true;
    // (The page's own pane goes once this one is there: whatever the picture stands in may still be fading in.)
    if (mine && pane.much > 0.98 && now - pane.since > 420) pane.el.dataset.lit = ""; else if (!mine) delete pane.el.dataset.lit;
    if (pane.much > 0.004) slabs.push({ x: at[0], y: at[1], w: box.width, h: box.height, round: pane.round, much: pane.much, near: pane.near, lit: pane.light ** 2 * (3 - 2 * pane.light), reach: Math.max(210, Math.min(420, Math.abs(middle - box.top - box.height / 2) * 1.05)) });
    else if (!mine) Object.assign(pane, { by: null, scene: null });
  }
  return { slabs, on };
}
/** What the glass itself is made of, as the page has it. */
export function ground(): [number, number, number] {
  const own = getComputedStyle(document.documentElement), [paper, wash] = ["--paper", "--wash"].map((name) => cssColor(own.getPropertyValue(name).trim())), much = night() ? 0.8 : 0;
  return [0, 1, 2].map((i) => paper[i] + (wash[i] - paper[i]) * much) as [number, number, number];
}
/** A picture draws none of them any longer. */
export function dull(by: Lamp): void { for (const pane of panes) if (pane.by === by) { delete pane.el.dataset.lit; Object.assign(pane, { by: null, scene: null, much: 0, light: 0 }); } }

/** The picture behind the panes goes: they are the page's again at once. */
export function unlit(): void { for (const pane of panes) { pane.not = pane.scene; delete pane.el.dataset.lit; } }

/** Something was done in a pane at this place of the window: the light about it answers. */
export function stir(el: HTMLElement | null | undefined, x: number, y: number, much = 1): void {
  for (const pane of panes) if (el && (pane.el === el || pane.el.contains(el))) pane.by?.stir(x, y, much);
}

let fades: ReturnType<typeof setTimeout> | undefined;
/** Light at a place of the window that no picture draws, as of a word that is being written: it falls on the edge of every pane that is under it, the fainter the farther away. */
export function shine(x: number, y: number): void {
  for (const { el, by } of panes) {
    if (by) continue;
    const box = el.getBoundingClientRect(), off = box.top - y, across = Math.max(0, Math.min(1, (x - box.left) / Math.max(1, box.width)));
    if (off < -4) continue;
    el.style.setProperty("--shine-x", `${Math.round(x - box.left)}px`);
    el.style.setProperty("--shine-c", `color-mix(in oklch, var(--late) ${Math.round(100 * across)}%, var(--deep))`);
    el.style.setProperty("--shine", (0.3 + 0.7 / (1 + (off / 210) ** 2)).toFixed(3));
  }
  clearTimeout(fades);
  fades = setTimeout(() => { for (const { el } of panes) el.style.setProperty("--shine", "0"); }, 420);
}
