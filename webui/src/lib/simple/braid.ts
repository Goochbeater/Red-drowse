// A word's way through the model as strands: at each layer the light is shared out among the words that layer would have
// said, by how likely it held each; what no word on the page has is loose. So how sure the model was is how far its light
// has gathered. Each word keeps a lane of its own, the one that was written the middle one.
import type { Braid } from "../river/engine";
import type { Rung } from "./reading.svelte";

export interface Label { text: string; layer: number; off: number; p: number; final: boolean }

/** The most words told apart, and the least a word must have reached somewhere to be one of them. */
const MOST = 7, LEAST = 0.13;

export function braid(rungs: readonly Rung[], word: string, { full, gap, most = MOST, step }: { /** Half the width of a strand that has all of the light. */ full: number; /** From lane to lane. */ gap: number; most?: number; /** From layer to layer, in px. */ step: number }): { braid: Braid; labels: Label[]; off: (layer: number) => number } {
  const peak = new Map<string, { p: number; layer: number; from: number; to: number }>();
  for (const { layer, trust, top } of rungs) if (trust >= 0.5) for (const { text, p } of top) {
    const old = peak.get(text);
    if (!old) peak.set(text, { p, layer, from: layer, to: layer });
    else { if (p > old.p) { old.p = p; old.layer = layer; } if (p > 0.04) { if (old.p <= 0.04) old.from = layer; old.to = layer; } }
  }
  const told = [...peak].filter(([text, { p }]) => text === word || p >= LEAST).sort((a, b) => Number(b[0] === word) - Number(a[0] === word) || b[1].p - a[1].p).slice(0, most);
  // Two words may have the same lane where neither they nor their names meet in it.
  const lanes: { from: number; to: number }[][] = [[], [], [], []], off = new Map<string, number>([[word, 0]]);
  for (const [text, { from, to, layer }] of told.slice().sort((a, b) => a[1].layer - b[1].layer)) {
    if (text === word) continue;
    const half = (text.length * 4 + 10) / Math.max(1, step), span = { from: Math.min(from, layer - half), to: Math.max(to, layer + half) };
    const free = lanes.findIndex((lane) => lane.every((other) => other.to < span.from || other.from > span.to)), lane = free < 0 ? lanes.length - 1 : free;
    lanes[lane].push(span);
    off.set(text, (lane % 2 ? 1 : -1) * gap * (1 + Math.floor(lane / 2)));
  }
  const order = [...off.keys()].filter((text) => text === word || told.some(([one]) => one === text)).sort((a, b) => off.get(a)! - off.get(b)!);
  const layers = rungs.map(({ trust, top }) => {
    const strands = order.map((text) => { const share = trust >= 0.5 ? top.find((one) => one.text === text)?.p ?? 0 : 0; return { off: off.get(text)!, half: full * share, share }; });
    return { strands, rest: Math.max(0, 1 - strands.reduce((sum, { share }) => sum + share, 0)) };
  });
  const labels = told.map(([text, { p, layer }]) => ({ text, layer, off: off.get(text)!, p, final: text === word }));
  return { braid: { own: order.indexOf(word), layers }, labels, off: (layer) => { const best = layers[layer]?.strands.reduce((a, b) => (b.share > a.share ? b : a), { off: 0, half: 0, share: 0.12 }); return best?.off ?? 0; } };
}
