/** A color of the page as four numbers from 0 to 1, whatever way it is written in. */
export type Rgba = [number, number, number, number];

const known = new Map<string, Rgba>();
let probe: CanvasRenderingContext2D | null = null;
/** (What a name stands for changes with the theme.) */
export const forgetColors = (): void => known.clear();
export function cssColor(css: string): Rgba {
  let own = known.get(css);
  if (own) return own;
  const plain = /^rgba?\(([\d.]+),? ([\d.]+),? ([\d.]+)(?:[,/ ]+([\d.]+))?\)$/.exec(css);
  if (plain) own = [Number(plain[1]) / 255, Number(plain[2]) / 255, Number(plain[3]) / 255, plain[4] === undefined ? 1 : Number(plain[4])];
  else {
    probe ??= Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true })!;
    probe.clearRect(0, 0, 1, 1); probe.fillStyle = css; probe.fillRect(0, 0, 1, 1);
    const [r, g, b, a] = probe.getImageData(0, 0, 1, 1).data;
    own = a ? [r / 255, g / 255, b / 255, a / 255] : [0, 0, 0, 0];
  }
  known.set(css, own);
  return own;
}
