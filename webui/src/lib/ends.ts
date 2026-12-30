// Where there isn't room for all of a text, it ends with a phrase or at least with a word, and is told whole to whoever
// points at it.

const TAIL = /[\s,;:([{–—-]+$/u;
/** The number of a list's next point, without the point. */
const NUMBER = /(?<=[:.!?])\s+\d{1,2}[.)]?$/u;
/** Words that only lead to what would come after them. */
const LEADS = /(\s(a|an|the|of|or|and|to|in|on|for|with|by|as|at|from|that|than|because|is|are|was|be|its|their))+$/iu;

/** As much of a text as fits: up to the end of a phrase if one ends late enough, else of a word. `more`: it always says that it goes on. */
export function endsWell(text: string, fits: (part: string) => boolean, more = false): string {
  if (fits(text)) return text;
  let last = 0, phrase = 0, sentence = 0;
  for (const { index } of text.matchAll(/\s+(?=\S)/gu)) {
    const part = text.slice(0, index);
    if (!index) continue;
    if (!fits(`${part.replace(TAIL, "")}…`)) break;
    last = index;
    if (/\p{L}{2}[.!?]["'”’]?$/u.test(part)) sentence = index;
    if (/[.!?,;:)]["'”’]?$/u.test(part) || /^\s+[(–—]/u.test(text.slice(index, index + 9))) phrase = index;
  }
  if (!last) return text;
  if (sentence >= last * 0.55) phrase = sentence;
  const well = phrase >= last * 0.55, part = text.slice(0, well ? phrase : last).replace(NUMBER, "").replace(TAIL, "").replace(LEADS, "");
  return !well || more ? `${part.replace(/[.]$/, "")}…` : part;
}

/** A piece of a text of so many letters at the most. */
export const upTo = (text: string, most: number): string => (text.length <= most ? text : endsWell(text.slice(0, most + 40), (part) => part.length <= most, true));

/** What stands around a place in a text, in whole words. */
export function around(text: string, at: number, length: number, before: number, after: number): [string, string, string] {
  let from = Math.max(0, at - before), to = Math.min(text.length, at + length + after);
  if (from) { const word = text.slice(from, at).search(/\s\S/u); from = word < 0 ? at : from + word + 1; }
  if (to < text.length) { const word = text.slice(at + length, to + 1).search(/\s\S*$/u); to = at + length + Math.max(0, word); }
  return [`${from ? "…" : ""}${text.slice(from, at)}`, text.slice(at, at + length), `${text.slice(at + length, to)}${to < text.length ? "…" : ""}`];
}

/** Sets a text in an element of so many lines, and gives the whole of it as a tip where it had to be cut. */
export function ends(node: HTMLElement, given: string | { text: string; /** It is told whole elsewhere. */ quiet: boolean }) {
  let whole = "", quiet = false, holder: HTMLElement | null = null;
  const fits = (part: string): boolean => { node.textContent = part; return node.scrollWidth <= node.clientWidth && node.scrollHeight <= node.clientHeight + 1; };
  function set(): void {
    if (holder) { delete holder.dataset.tip; holder = null; }
    node.textContent = whole;
    if (!node.clientWidth || fits(whole)) return;
    const part = endsWell(whole.slice(0, 600), fits);
    // (Where not even its first word has room there is none of it.)
    node.textContent = part === whole && /\s/u.test(whole) ? "" : part;
    const key = node.closest<HTMLElement>("button, a, [tabindex]") ?? node;
    if (!quiet && !key.dataset.tip) { key.dataset.tip = whole; holder = key; }
  }
  const take = (next: typeof given): boolean => { const text = typeof next === "string" ? next : next.text, same = text === whole; whole = text; quiet = typeof next !== "string" && next.quiet; return !same; };
  take(given);
  // (What holds it may be only as wide as the text, and stays so once that has been cut: whether there is room for more is told by what holds that.)
  const holds = [node.parentElement ?? node];
  for (let up = holds[0].parentElement; up && up !== document.body && holds.length < 4; up = up.parentElement) holds.push(up);
  const room = () => `${holds[0].clientHeight} ${holds.map((one) => one.clientWidth).join(" ")}`;
  let had = "";
  const sized = new ResizeObserver(() => { if (room() === had) return; set(); had = room(); });
  for (const one of holds) sized.observe(one);
  set();
  void document.fonts?.ready.then(() => { if (node.isConnected) set(); });
  return { update(next: typeof given) { if (take(next)) set(); }, destroy() { sized.disconnect(); if (holder) delete holder.dataset.tip; } };
}

/** What a field says while it is empty, as much of it as goes into it. */
export function hint(node: HTMLInputElement, whole: string) {
  const pen = document.createElement("canvas").getContext("2d")!;
  function set(): void {
    const { font, paddingLeft, paddingRight } = getComputedStyle(node), room = node.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight) - 2;
    pen.font = font;
    node.placeholder = room > 0 ? endsWell(whole, (part) => pen.measureText(part).width <= room) : whole;
  }
  const sized = new ResizeObserver(set);
  sized.observe(node);
  set();
  void document.fonts?.ready.then(() => { if (node.isConnected) set(); });
  return { update(next: string) { whole = next; set(); }, destroy() { sized.disconnect(); } };
}
