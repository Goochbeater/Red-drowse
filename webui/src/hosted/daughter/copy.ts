// What is copied off the page. On a sheet each character and each word stands by itself, and a browser would put each on a line of
// its own: they are put together again as they are read, a sentence to a line, the English before what it was made from.
import { numberOf, ends, spelled } from "./mind/letters";
import type { Part } from "./picture";
import { sentences } from "./talk.svelte";

/** A poem as text. */
export function written(parts: readonly Part[], english: boolean) {
  const all = (of: (part: Part) => (string | string[])[]) => parts.flatMap((part) => of(part).map((one) => (typeof one === "string" ? one : one.join("\n"))).filter(Boolean)).join("\n\n");
  const own = all(({ you, its }) => [spelled(you), sentences(its).map(({ ids }) => spelled(ids))]);
  return english ? [all(({ asked, lines }) => [asked, lines.map(({ words }) => words.map(({ text }) => text).join(" ")).filter(Boolean)]), own].filter(Boolean).join("\n\n") : own;
}

/** Whether a selection has any of a text in it. */
export const holds = (range: Range, text: Text) => range.intersectsNode(text) && !(range.startContainer === text && range.startOffset >= text.length) && !(range.endContainer === text && !range.endOffset);

/** What is selected, if there are characters of a sheet in it. (A word that is pressed is taken whole.) */
export function selected(): string | null {
  const picked = getSelection();
  if (!picked?.rangeCount || picked.isCollapsed) return null;
  const range = picked.getRangeAt(0), { commonAncestorContainer: within } = range, root = within instanceof Element ? within : within.parentElement!;
  if (!root.closest(".sheet") && !root.querySelector(".sheet")) return null;
  type Line = { text: string; asked: boolean };
  const sheets = new Map<Element | null, { said: Line[]; own: Line[] }>(), walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  let line: Element | null = null;
  for (let node = walk.nextNode() as Text | null; node; node = walk.nextNode() as Text | null) {
    const within = node.parentElement!, whole = within.dataset.picked !== undefined, text = holds(range, node) ? node.data.slice(!whole && node === range.startContainer ? range.startOffset : 0, !whole && node === range.endContainer ? range.endOffset : undefined) : "", at = within.closest(".reads") ? null : within.closest(".en, .zh, .you, .its");
    if (!text || !at) continue;
    const exchange = at.closest(".exchange"), { said, own } = sheets.get(exchange) ?? sheets.set(exchange, { said: [], own: [] }).get(exchange)!, on = at.matches(".en") ? said : own, asked = !!at.closest(".you");
    if (at !== line || !on.length) on.push({ text: "", asked });
    line = at;
    on.at(-1)!.text += on === own ? text.trim() : text;
    if (on === own && !asked && ends(numberOf(text.trim().slice(-1)))) on.push({ text: "", asked });
  }
  const put = (lines: Line[]) => [true, false].map((you) => lines.filter(({ asked }) => asked === you).map(({ text }) => text.trim()).filter(Boolean).join("\n"));
  return [...sheets.values()].flatMap(({ said, own }) => [...put(said), ...put(own)]).filter(Boolean).join("\n\n");
}

/** Put text on the clipboard. */
export async function clip(text: string) { await navigator.clipboard.writeText(text); }
