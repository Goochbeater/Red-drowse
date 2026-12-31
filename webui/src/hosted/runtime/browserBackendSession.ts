// What a browser model backend tells the loom about its session, and the small helpers every
// backend's load and request paths share.

import type { InstrumentFamilyBlock, ModelArchitectureJSON, SessionInfo } from "../../lib/types";
import { defaultOutputTokenCount, outputTokenLimitForRuntime } from "../../lib/runtime/outputTokenPolicy";
import type { BlockSitesCapabilities, BrowserModelLoadRequest } from "./modelBackend";
import type { BrowserInstrumentRuntime } from "./browserInstrumentRuntime";
import { layerSpec, matchWidth } from "./units/blockSpec";
import {
  type RuntimeCapabilities,
  type ThinkingProfile,
} from "./generationPlan";

/** The session a loaded model answers `GET /session` with. */
export function browserSession(
  request: BrowserModelLoadRequest,
  created?: number,
  instruments?: BrowserInstrumentRuntime,
  runtimeCapabilities?: RuntimeCapabilities,
  thinkingProfile: ThinkingProfile | null = null,
  architecture: ModelArchitectureJSON | null = null,
): SessionInfo {
  const supportsThinking = thinkingProfile !== null;
  return {
    id: "default",
    model_id: request.model.id,
    device: "WebGPU",
    dtype: request.variant.runtimeIdentity.model.weightFormat,
    created: created ?? Date.now() / 1_000,
    config: {
      temperature: 1,
      top_p: 0.9,
      top_k: null,
      max_tokens: Math.min(
        defaultOutputTokenCount(request.runtimeClass, request.contextTokens),
        outputTokenLimitForRuntime(request.runtimeClass, request.contextTokens),
      ),
      system_prompt: null,
      thinking: null,
    },
    profiles: instruments?.profileNames() ?? [],
    probes: [],
    history_length: 0,
    supports_thinking: supportsThinking,
    thinking_is_optional: supportsThinking,
    is_base_model: runtimeCapabilities?.baseModel ?? false,
    jlens_fitted: instruments?.jlensFitted() ?? false,
    instruments: instruments?.blocks() ?? [
      instrument("geometry"),
      instrument("lens"),
      instrument("sae"),
    ],
    default_steering: null,
    role_substitution_supported:
      runtimeCapabilities?.baseModel === true ? false : runtimeCapabilities?.namedRoles ?? false,
    user_role_supported:
      runtimeCapabilities?.baseModel === true ? false : runtimeCapabilities?.userSeatGeneration ?? false,
    default_assistant_role:
      runtimeCapabilities?.baseModel === true
        ? null
        : runtimeCapabilities?.defaultAssistantRole ?? "assistant",
    default_user_role:
      runtimeCapabilities?.baseModel === true
        ? null
        : runtimeCapabilities?.defaultUserRole ?? "user",
    scene_mode:
      runtimeCapabilities?.baseModel === true ? false : runtimeCapabilities?.sceneStitching === true,
    thinking_input_supported: supportsThinking,
    strips_history_thinking: supportsThinking,
    ...(architecture === null ? {} : { architecture }),
  };
}

/** The loaded model's shape, as native `model_architecture` tells it: read from the blocks where
 *  the engine describes them, else its layers and width alone. */
export function browserArchitecture(
  info: { model_type: string; num_layers: number; hidden_size: number },
  capabilities: BlockSitesCapabilities | null,
): ModelArchitectureJSON {
  const spec = capabilities?.blockSpec ?? null;
  const layers = Array.from({ length: info.num_layers }, (_, layer) => (spec === null ? null : layerSpec(spec, layer)));
  const widest = (of: (layer: NonNullable<(typeof layers)[number]>) => number) =>
    spec === null ? null : Math.max(...layers.map((layer) => of(layer!)));
  const attention = layers.map((layer) => (layer?.mixerGated ? layer.nHeads * layer.headDim : 0));
  const matched = (kind: "q" | "k") => layers.map((layer) => (layer?.mapped ? matchWidth(layer, kind) : 0));
  // (All of them, the model's own and those that can only be fitted to it: how many a layer has room for.)
  const channels = layers.map((layer) => layer === null ? null : ({
    ov: layer.nHeads * layer.headDim,
    ...(layer.deltanet && !layer.mapped ? { qk: matchWidth(layer, "qk") } : { q: matchWidth(layer, "q"), k: matchWidth(layer, "k") }),
  }));
  return {
    model_type: info.model_type,
    layers: info.num_layers,
    hidden_size: info.hidden_size,
    neurons_per_layer: widest((layer) => layer.dFF),
    heads_per_layer: widest((layer) => layer.nHeads),
    ...(attention.some((count) => count > 0) ? { attention_neurons: attention } : {}),
    ...(layers.some((layer) => layer?.mapped) ? { query_neurons: matched("q"), key_neurons: matched("k") } : {}),
    ...(channels.every((own) => own !== null) ? { attention_channels: channels as NonNullable<ModelArchitectureJSON["attention_channels"]> } : {}),
  };
}

function instrument(family: "geometry" | "lens" | "sae"): InstrumentFamilyBlock {
  const live = family === "geometry"
    ? { enabled: false }
    : family === "lens"
      ? { enabled: false, layers: [] }
      : { enabled: false, layer: null, source: null };
  return {
    family,
    live,
    source: null,
    probes: [],
    capabilities: {
      sources: false,
      preparations: [],
      token_readout: false,
      source_switch: false,
    },
  } as InstrumentFamilyBlock;
}

export function throwIfAborted(signal: AbortSignal): void {
  if (!signal.aborted) return;
  throw signal.reason ?? new DOMException("Browser model request was cancelled", "AbortError");
}

export function backendError(code: string, message: string): Error & {
  code: string;
  status: number;
  recoverable: boolean;
} {
  return Object.assign(new Error(message), { code, status: 409, recoverable: true });
}

export function backendCleanupError(loadError: unknown, cleanupError: unknown): Error & {
  code: string;
  status: number;
  recoverable: boolean;
  cause: unknown;
} {
  const message = `Browser model setup failed (${errorMessage(loadError)}) and runtime cleanup failed (${errorMessage(cleanupError)})`;
  return Object.assign(new Error(message), {
    code: "RUNTIME_CLEANUP_FAILED",
    status: 500,
    recoverable: false,
    cause: cleanupError,
  });
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function reportLoadProgress(
  request: BrowserModelLoadRequest,
  phase: string,
  message: string,
  /** How much of this phase is done, from 0 to 1. */
  share?: number,
): void {
  request.onProgress?.({
    event: "progress",
    data: { kind: "model_load", phase, message, ...(share === undefined ? {} : { share }) },
  });
}
