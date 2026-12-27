// Panes of glass that stand in the light of a picture: the fields one writes in. The picture that is behind such a pane
// draws it, too, so that its edge shows the light there is beside it at that moment, and what lies behind it shines
// through. Where there is no picture behind it, it is the page's own frosted pane.
import type { Attachment } from "svelte/attachments";

interface Lamp { wake(): void; stir(x: number, y: number, much: number): void }
export interface Glazed {
  readonly el: HTMLElement;
  /** How round its corners are, in px. */
  readonly round: number;
  /** The picture that draws it, and the scene of it that does. */
  by: Lamp | null;
  scene: object | null;
  /** A scene that is on its way out, and draws it no longer. */
  not: object | null;
  /** How much of it is drawn there, and how near somebody is to using it. */
  much: number;
  near: number;
  since: number;
}

export const panes = new Set<Glazed>();

/** An element that is a pane of glass: `{@attach glazed(28)}`. Its style says what it looks like while `data-lit` is on it: only what stands in it. */
export const glazed = (round: number): Attachment<HTMLElement> => (el) => {
  const pane: Glazed = { el, round, by: null, scene: null, not: null, much: 0, near: 0, since: 0 };
  panes.add(pane);
  const sized = new ResizeObserver(() => pane.by?.wake());
  sized.observe(el);
  return () => { panes.delete(pane); sized.disconnect(); };
};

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
