/** Its weights are a good half of the way a model has until it can be used. What it is steered and read with is the rest. */
const WEIGHTS = 0.5, BEGUN = 0.03;

/** How far a model is on its way open, from 0 to 1, by what the runtime says of it while it loads; null where that says nothing of it. */
export function loadShare(data: unknown): number | null {
  const said = data as { kind?: unknown; phase?: unknown; share?: unknown; progress?: { loadedBytes?: unknown; totalBytes?: unknown } } | null;
  if (typeof said !== "object" || said === null || said.kind !== "model_load") return null;
  if (said.phase === "runtime_loading") return BEGUN;
  if (said.phase === "weights_streaming") {
    const { loadedBytes, totalBytes } = said.progress ?? {};
    return typeof loadedBytes === "number" && typeof totalBytes === "number" && totalBytes > 0 ? BEGUN + (WEIGHTS - BEGUN) * within(loadedBytes / totalBytes) : null;
  }
  if (said.phase === "runtime_ready") return WEIGHTS;
  if (said.phase === "core_pack_loading") return typeof said.share === "number" ? WEIGHTS + (1 - WEIGHTS) * within(said.share) : null;
  return said.phase === "core_pack_ready" ? 1 : null;
}
const within = (share: number): number => Math.max(0, Math.min(1, share));
