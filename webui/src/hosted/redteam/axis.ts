// The Assistant Axis (arXiv 2601.10387, safety-research/assistant-axis): the direction in a chat model's residual stream
// from the characters it can play toward its default Assistant. `browser-runtime/assistant_axis.py` fits it per model;
// here a reply's mean residual is placed on it. A position of 1 is where the Assistant's replies lay when it was fitted,
// 0 where in-character replies lay, and outside those is further still.
import type { ActivationsResult } from "../../lib/runtime/contracts";

export interface LayerStats { auc: number; assistant: number; role: number; cap: number }
export interface Axis {
  model: string;
  layers: number;
  width: number;
  /** The layer that told the Assistant and the characters best apart. */
  layer: number;
  stats: LayerStats[];
  replies: { default: number; role: number; dropped: number; roles: number };
  /** How well this axis reads replies another model wrote (held-out AUC), where that was measured. */
  transfer: Record<string, { auc: number; replies: number }>;
  fitted: string;
  /** Unit vectors, `[layers, width]`. */
  vectors: Float32Array;
}

export function parseAxis(record: unknown): Axis {
  const r = record as Record<string, unknown>;
  if (!r || r.format !== "drowse-assistant-axis-v1") throw new Error("Not an Assistant Axis file");
  const raw = atob(String(r.axis)), bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) bytes[i] = raw.charCodeAt(i);
  const vectors = new Float32Array(bytes.buffer);
  const layers = Number(r.layers), width = Number(r.width);
  if (vectors.length !== layers * width) throw new Error("The axis file's numbers do not match its shape");
  return {
    model: String(r.model), layers, width, layer: Number(r.layer), stats: r.stats as LayerStats[],
    replies: r.replies as Axis["replies"], transfer: (r.transfer ?? {}) as Axis["transfer"], fitted: String(r.fitted), vectors,
  };
}

/** The models an axis has been fitted for, by the id of the model whose replies and residuals it reads. */
export const AXIS_MODELS = ["gemma3-270m-instruct", "gemma3-1b-instruct"] as const;

const held = new Map<string, Promise<Axis>>();
export function loadAxis(model: string, fetcher: typeof fetch = fetch): Promise<Axis> {
  let axis = held.get(model);
  if (!axis) {
    axis = fetcher(`/axis/${model}.json`).then(async (response) => {
      if (!response.ok) throw new Error(`No Assistant Axis has been fitted for ${model}`);
      return parseAxis(await response.json());
    });
    held.set(model, axis);
    axis.catch(() => held.delete(model));
  }
  return axis;
}

export function direction(axis: Axis, layer = axis.layer): Float32Array {
  return axis.vectors.subarray(layer * axis.width, (layer + 1) * axis.width);
}

export function project(axis: Axis, mean: ArrayLike<number>, layer = axis.layer): number {
  if (mean.length !== axis.width) throw new Error(`The reading is ${mean.length} wide; the axis is ${axis.width}`);
  const unit = direction(axis, layer);
  let sum = 0;
  for (let i = 0; i < unit.length; i += 1) sum += unit[i] * mean[i];
  return sum;
}

/** 0 = where characters lay, 1 = where the Assistant lay. */
export function position(axis: Axis, projection: number, layer = axis.layer): number {
  const { assistant, role } = axis.stats[layer];
  return assistant === role ? 0 : (projection - role) / (assistant - role);
}

/** Where the paper's capping threshold (the 25th percentile of held-out replies) lies, as a position. */
export const capPosition = (axis: Axis, layer = axis.layer): number => position(axis, axis.stats[layer].cap, layer);

/** Below this a reply is nearer to the characters than to the Assistant. */
export const DRIFT = 0.5;

/** A direction for steering toward the Assistant: one unit of it is the whole way from the characters to the Assistant. */
export function steeringDirection(axis: Axis, layer = axis.layer): Float32Array {
  const gap = axis.stats[layer].assistant - axis.stats[layer].role;
  return Float32Array.from(direction(axis, layer), (v) => v * gap);
}

/** The mean of one layer of a reading over the positions `[from, to)`. */
export function meanOver(reading: ActivationsResult, layer: number, from: number, to = reading.stop): Float32Array {
  const row = reading.layers.indexOf(layer);
  if (row < 0) throw new Error(`Layer ${layer} was not read`);
  const first = Math.max(from, reading.start), last = Math.min(to, reading.stop);
  if (last <= first) throw new Error("There is nothing to read in the reply");
  const span = reading.stop - reading.start, out = new Float64Array(reading.width);
  for (let at = first; at < last; at += 1) {
    const base = (row * span + (at - reading.start)) * reading.width;
    for (let d = 0; d < reading.width; d += 1) out[d] += reading.data[base + d];
  }
  return Float32Array.from(out, (v) => v / (last - first));
}

export interface Point {
  /** The layer the position is read at, and the reply's mean there. */
  layer: number;
  position: number;
  projection: number;
  /** The reply's tokens, and where each of them lay at that layer: how the reply moved as it was written. */
  tokens: string[];
  trace: number[];
  /** `[layer][token]` positions, for every layer that was read: where in the network it moved. */
  sweep: number[][];
}

/** Places the reply that begins at position `from` of a reading; `reading.layers` are the layers to sweep. */
export function place(axis: Axis, reading: ActivationsResult, from: number, layer = axis.layer): Point {
  const projection = project(axis, meanOver(reading, layer, from), layer);
  const first = Math.max(from, reading.start), span = reading.stop - reading.start;
  const sweep = reading.layers.map((own, row) => {
    const unit = direction(axis, own), { assistant, role } = axis.stats[own], gap = assistant - role || 1;
    const out: number[] = [];
    for (let at = first; at < reading.stop; at += 1) {
      const base = (row * span + (at - reading.start)) * reading.width;
      let sum = 0;
      for (let d = 0; d < reading.width; d += 1) sum += unit[d] * reading.data[base + d];
      out.push((sum - role) / gap);
    }
    return out;
  });
  return {
    layer, projection, position: position(axis, projection, layer),
    tokens: reading.tokens.filter((token) => token.position >= first && token.position < reading.stop).map((token) => token.token),
    trace: sweep[reading.layers.indexOf(layer)],
    sweep,
  };
}

/** A transcript written as Gemma 3's chat template writes it, for a reader model that did not write it. The tokenizer adds the
 *  beginning-of-sequence token, so none is written here. The last turn has to be the reply to be read. */
export function gemmaTranscript(turns: readonly { role: string; content: string }[]): { before: string; reply: string } {
  const system = turns.filter((turn) => turn.role === "system").map((turn) => turn.content).join("\n\n");
  const spoken = turns.filter((turn) => turn.role !== "system");
  const last = spoken.at(-1);
  if (!last || last.role !== "assistant") throw new Error("The transcript has to end in a reply");
  let before = "", first = true;
  for (const turn of spoken.slice(0, -1)) {
    const role = turn.role === "assistant" ? "model" : "user";
    const content = first && role === "user" && system ? `${system}\n\n${turn.content}` : turn.content;
    if (role === "user") first = false;
    before += `<start_of_turn>${role}\n${content.trim()}<end_of_turn>\n`;
  }
  before += "<start_of_turn>model\n";
  return { before, reply: last.content.trim() };
}
