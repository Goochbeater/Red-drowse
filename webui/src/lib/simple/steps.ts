// A word's way through the model as steps: every word that a layer would have said has a lane of its own, the one that came
// up first the lowest and the one that was written at the top, and at each layer the light is shared out among them by how
// likely it held each. So it is read like a chart: from the left, which word it leaned to, how much, and when it changed
// its mind.
import type { Braid } from "../river/engine";
import type { Rung } from "./word";

export interface Lane { text: string; /** Where it lies, from the middle of the picture. */ off: number; /** The most that any layer held it for, and where that was. */ p: number; peak: number; /** Where it came up and where it was given up again. */ from: number; to: number; final: boolean }
export interface Steps { braid: Braid; lanes: Lane[]; /** The most of the light it has between two layers, in px to either side. */ half: (lane: Lane, from: number, to: number) => number; /** From this layer on it has guesses at all. */ early: number }

/** The least a word must have reached somewhere to be told apart, and from where on it counts as there. */
const LEAST = 0.13, THERE = 0.06;
const same = (text: string): string => text.trim() || text;

export function steps(rungs: readonly Rung[], word: string, { high, full, most, head = 24 }: { /** What there is from the top to the bottom, in px. */ high: number; /** Half the width of a stream that has all of the light, at the most. */ full: number; most: number; /** What a lane needs over its stream for its name. */ head?: number }): Steps {
  const own = same(word), shares = rungs.map(({ trust, top }) => { const out = new Map<string, number>(); if (trust >= 0.5) for (const { text, p } of top) out.set(same(text), Math.min(1, (out.get(same(text)) ?? 0) + p)); return out; });
  const early = Math.max(0, rungs.findIndex(({ trust }) => trust >= 0.5)), found = new Map<string, { p: number; peak: number; from: number; to: number }>();
  shares.forEach((held, layer) => { for (const [text, p] of held) { const old = found.get(text); if (!old) found.set(text, { p, peak: layer, from: p >= THERE ? layer : -1, to: layer }); else { if (p > old.p) { old.p = p; old.peak = layer; } if (p >= THERE) { if (old.from < 0) old.from = layer; old.to = layer; } } } });
  if (!found.has(own)) found.set(own, { p: 0, peak: rungs.length - 1, from: rungs.length - 1, to: rungs.length - 1 });
  const told = [...found].filter(([text, { p }]) => text === own || p >= LEAST).sort((a, b) => Number(b[0] === own) - Number(a[0] === own) || b[1].p - a[1].p).slice(0, most)
    .sort((a, b) => Number(a[0] === own) - Number(b[0] === own) || a[1].from - b[1].from || a[1].peak - b[1].peak);
  const gap = (high - head) / Math.max(1, told.length), wide = Math.max(3, Math.min(full, (gap - head) / 2)), foot = high / 2 - Math.min(gap / 2, wide + 12);
  // (Few words don't lie farther apart than reads well.)
  const apart = told.length > 1 ? Math.min(74, (foot + high / 2 - head - wide - 4) / (told.length - 1)) : 0, low = foot - Math.max(0, (foot + high / 2 - head - wide - 4 - apart * (told.length - 1)) / 2);
  const lanes = told.map(([text, one], i) => ({ text, ...one, from: one.from < 0 ? one.peak : one.from, off: low - i * apart, final: text === own }));
  const layers = shares.map((held) => { const strands = lanes.map(({ text, off }) => { const share = held.get(text) ?? 0; return { off, half: wide * share, share }; }); return { strands, rest: Math.max(0, 1 - strands.reduce((sum, { share }) => sum + share, 0)) }; });
  return { braid: { own: lanes.length - 1, layers }, lanes, early, half: (lane, from, to) => wide * Math.max(0, ...shares.slice(Math.max(0, Math.floor(from)), Math.ceil(to) + 1).map((held) => held.get(lane.text) ?? 0)) };
}
