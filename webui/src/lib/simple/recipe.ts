// What is steering the next answer, as chips: each with its name, how strongly, and the depth it acts at.
import type { ModelArchitectureJSON, SteerEntry } from "../types";
import { isFitted, isMade, parseUnit, unitTitle } from "../units";

export interface Chip { key: string; name: string; amount: string; /** The depth its color stands for; null for what acts all along. */ depth: number | null; /** On the gold ramp: it was made for the model. */ second: boolean }

const bare = (key: string) => key.slice(key.indexOf("/") + 1);
const plain = (label: string) => label.replaceAll("_", " ");
const signed = (value: number, places: number) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(places)}`;

export function chips(entries: Iterable<[string, SteerEntry]>, along: number, shape: ModelArchitectureJSON | null): Chip[] {
  const out: Chip[] = [], layers = shape?.layers ?? 24;
  for (const [key, entry] of entries) {
    if (!entry.enabled) continue;
    if (entry.mode === "unit") {
      const unit = parseUnit(key);
      out.push({ key, name: unitTitle(key), amount: entry.ablate ? "silenced" : signed(entry.alpha, 1), depth: unit ? unit.layer / Math.max(1, layers - 1) : null, second: unit !== null && isFitted(unit, shape) });
    } else if (entry.mode === "subspace") out.push({ key, name: plain(entry.label ?? bare(key)), amount: entry.ablate ? "taken out" : signed(entry.along ?? along, 2), depth: null, second: false });
    else if (entry.mode === "manifold") out.push({ key, name: plain(entry.label ?? bare(key)), amount: entry.blend.toFixed(2), depth: null, second: false });
    else out.push({ key, name: plain(bare(key)), amount: "alpha" in entry && typeof entry.alpha === "number" ? signed(entry.alpha, 2) : "", depth: key.startsWith("sae/") ? 0.5 : null, second: isMade(key, shape) });
  }
  return out;
}
