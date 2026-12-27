// How wide a line of text stands in the page's own type, so that what is drawn beside it can begin where it ends. Whoever
// asked is told again once the fonts are in.
let pen: CanvasRenderingContext2D | null = null, faces = $state(0);
const kept = new Map<string, number>();
if (typeof document !== "undefined") document.fonts?.addEventListener?.("loadingdone", () => { kept.clear(); faces += 1; });

/** In px at `size`. (Without a page to measure on: about right for an even mix of letters.) */
export function textWidth(text: string, size: number, { weight = 600, family = "--display" }: { weight?: number; family?: "--display" | "--text" } = {}): number {
  void faces;
  if (typeof document === "undefined") return text.length * size * 0.58;
  const key = `${weight}${family}${text}`;
  let wide = kept.get(key);
  if (wide === undefined) {
    pen ??= document.createElement("canvas").getContext("2d");
    if (!pen) return text.length * size * 0.58;
    pen.font = `${weight} 100px ${getComputedStyle(document.documentElement).getPropertyValue(family) || "sans-serif"}`;
    wide = pen.measureText(text).width / 100;
    if (kept.size > 400) kept.clear();
    kept.set(key, wide);
  }
  return wide * size;
}
