// `instruments.activations` (contracts.ts): the residual stream itself, at any layers and positions of a node or of any text.
import type { BrowserBlockSitesBackend, LensSite } from "../modelBackend";
import { driveReplay, type NodeReplayForward } from "./nodeReplay";
import type { ReplayProgram } from "./replayProgram";
import { resolveModelLayers, type LayerSelector } from "../steeringExpression";
import { UnitRequestError } from "./unitReader";

/** Numbers one call may answer with: 64 MB of them. */
export const ACTIVATION_NUMBERS = 16 * 1024 * 1024;
/** Positions of every layer one replay reads back at once, as the lens grid does. */
const POSITIONS_AT_ONCE = 64;

export interface ActivationsKnobs {
  readonly layers: LayerSelector;
  readonly site: LensSite;
  readonly start: number | null;
  readonly stop: number | null;
}

const badRequest = (message: string): UnitRequestError => new UnitRequestError("RequestError", message);

export async function readActivations(
  backend: BrowserBlockSitesBackend,
  forward: NodeReplayForward,
  program: ReplayProgram | null,
  knobs: ActivationsKnobs,
  canThink: boolean,
): Promise<{ layers: number[]; start: number; stop: number; width: number; data: Float32Array }> {
  const { hiddenSize: width, layerCount } = backend.capabilities()!;
  if (knobs.site !== "out" && knobs.site !== "mid") throw badRequest(`site must be one of out, mid, got '${String(knobs.site)}'`);
  const layers = resolveModelLayers(knobs.layers ?? "all", layerCount);
  if (layers.length === 0) throw badRequest("layers names no layer of this model");
  const total = forward.ids.length;
  const start = knobs.start ?? 0, stop = Math.min(knobs.stop ?? total, total);
  if (!(start >= 0 && start < stop)) throw badRequest(`start must be at least 0 and below stop; there are ${total} positions`);
  const count = stop - start;
  if (layers.length * count * width > ACTIVATION_NUMBERS) {
    throw badRequest(`${layers.length} layers at ${count} positions are ${Math.ceil(layers.length * count * width * 4 / 1e6)} MB of numbers; ask for fewer layers or positions (67 MB a call)`);
  }
  const data = new Float32Array(layers.length * count * width);
  const atOnce = Math.max(1, Math.floor(POSITIONS_AT_ONCE * layerCount / layers.length));
  for (let first = start; first < stop; first += atOnce) {
    const last = Math.min(stop, first + atOnce);
    const read = await driveReplay(
      backend,
      { program, anatomyPosition: null, activity: null, patternLayers: null, residuals: { site: knobs.site, layers, start: first, stop: last } },
      { ...forward, ids: forward.ids.subarray(0, last) },
      { canThink },
    );
    const own = read.residuals!.data, run = (last - first) * width;
    layers.forEach((_layer, i) => data.set(own.subarray(i * run, (i + 1) * run), (i * count + first - start) * width));
  }
  return { layers, start, stop, width, data };
}
