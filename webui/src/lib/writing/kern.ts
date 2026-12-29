// A word that is written in two tokens stands in two elements, and Safari then sets the second as if nothing were before it:
// the letters where they meet lose what the font takes in between them, and a line may break elsewhere than in the field
// the same text is typed into. What is missing is put back, in em.
let needed: boolean | null = null, pen: CanvasRenderingContext2D | null = null, face = "";
const known = new Map<string, number>();

/** Whether this browser needs it, for the font `el` is set in. (Asked again when the font has come.) */
export function kerns(el: HTMLElement): void {
  const { fontFamily, fontWeight } = getComputedStyle(el), own = `${fontWeight} 100px ${fontFamily}`;
  if (own === face && needed !== null) return;
  forget();
  face = own;
  const probe = document.createElement("div");
  probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font:${own}`;
  probe.innerHTML = "<b>VoToVAYe</b><b><i>V</i><i>o</i><i>T</i><i>o</i><i>V</i><i>A</i><i>Y</i><i>e</i></b>";
  for (const one of probe.querySelectorAll<HTMLElement>("*")) one.style.font = "inherit";
  el.append(probe);
  const [whole, apart] = [...probe.children].map((one) => one.getBoundingClientRect().width);
  probe.remove();
  needed = Math.abs(whole - apart) > 0.5;
}
export function forget(): void { needed = null; known.clear(); }

/** What has to be put between two letters, em. */
export function kern(before: string, after: string): number {
  if (!needed || !before || !after || /\s/.test(before) || /\s/.test(after)) return 0;
  const pair = before + after, had = known.get(pair);
  if (had !== undefined) return had;
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) return 0;
  pen.font = face;
  const wide = (text: string) => pen!.measureText(text).width, by = Math.round((wide(pair) - wide(before) - wide(after)) * 100) / 10000;
  known.set(pair, by);
  return by;
}
