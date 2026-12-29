import type { BrowserRuntimeClass, RuntimeCapabilities } from "./contracts";

export const MAX_OUTPUT_TOKEN_COUNT = Number.MAX_SAFE_INTEGER;

type RuntimeSignals = Pick<
  RuntimeCapabilities["signals"],
  "appleMobile" | "runtimeClass"
>;

export function outputTokenLimitForRuntime(
  runtimeClass?: BrowserRuntimeClass,
  contextTokens?: number,
): number {
  void runtimeClass;
  return contextTokens ?? MAX_OUTPUT_TOKEN_COUNT;
}

/** How much a model writes in one go, unless told otherwise: never more than a quarter of what it can hold, or a base model that writes on and on (GPT-2 holds 1,024 tokens) leaves no room to go on from there. */
export function defaultOutputTokenCount(runtimeClass?: BrowserRuntimeClass, contextTokens = Infinity): number {
  return Math.min(runtimeClass === "apple-mobile-webkit" ? 256 : 1024, Math.max(1, Math.floor(contextTokens / 4)));
}

export function outputTokenLimitForSignals(
  signals?: Partial<RuntimeSignals> | null,
  contextTokens?: number,
): number {
  return outputTokenLimitForRuntime(signals?.runtimeClass, contextTokens);
}

export function clampOutputTokenCount(value: number, limit: number): number {
  return Math.min(value, limit);
}
