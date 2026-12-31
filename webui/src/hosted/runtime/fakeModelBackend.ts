import type {
  RuntimeProgressEvent,
  RuntimeServiceRequest,
} from "../../lib/runtime/contracts";
import type {
  SessionInfo,
  WSGenerateRequest,
  WSServerMessage,
  WSSubmitRequest,
} from "../../lib/types";
import { DeterministicFakeRuntime } from "./fakeRuntime";
import {
  rejectingBlockSitesBackend,
  UnsupportedBlockError,
  type BrowserBlockSitesBackend,
  type BrowserModelBackend,
  type BrowserModelLoadRequest,
  type BrowserModelLoadResult,
} from "./modelBackend";

/** The fixture model has no block description: every hook ABI v6 member answers as drowse 6.0
 *  answers a unit or anatomy call on such a model (`UnsupportedBlockError`, 422). */
export const FIXTURE_UNIT_REFUSAL =
  "the deterministic fixture model has no transformer blocks to describe";

export class DeterministicBrowserModelBackend implements BrowserModelBackend {
  private runtime: DeterministicFakeRuntime | null = null;
  private readonly fixtureBlockSites = rejectingBlockSitesBackend(
    () => new UnsupportedBlockError(FIXTURE_UNIT_REFUSAL),
  );

  constructor(
    private readonly tokenDelayMs = 0,
    private readonly sessionOverrides: Partial<SessionInfo> = {},
    /** How long it takes to load, in ms. It says how far it is, as the engine does. */
    private readonly loadMs = 0,
  ) {}

  async load(request: BrowserModelLoadRequest): Promise<BrowserModelLoadResult> {
    if (request.signal.aborted) throw new DOMException("Model load was cancelled", "AbortError");
    await this.unload();
    for (let step = 1; this.loadMs > 0 && step <= 20; step += 1) {
      await new Promise((next) => setTimeout(next, this.loadMs / 20));
      request.onProgress?.({ event: "progress", data: step <= 10
        ? { kind: "model_load", phase: "weights_streaming", progress: { loadedBytes: step, totalBytes: 10 } }
        : { kind: "model_load", phase: "core_pack_loading", share: (step - 10) / 10 } });
    }
    if (request.signal.aborted) throw new DOMException("Model load was cancelled", "AbortError");
    this.runtime = new DeterministicFakeRuntime({
      modelId: request.variant.id,
      sessionOverrides: this.sessionOverrides,
      tokenDelayMs: this.tokenDelayMs,
      instrumentPacks: request.optionalPacks.map(({ pack }) => pack),
      contextBindingSha256: request.variant.contextProfiles.find(
        (profile) => profile.contextTokens === request.contextTokens,
      )?.bindingSha256,
    });
    await this.runtime.events.open();
    return {
      prefillTokensPerSecond: 120,
      decodeTokensPerSecond: 48,
    };
  }

  async unload(): Promise<void> {
    const runtime = this.runtime;
    this.runtime = null;
    if (runtime) await runtime.dispose();
  }

  async refreshManifolds(): Promise<void> {}

  async request(
    request: RuntimeServiceRequest,
    _onProgress: (event: RuntimeProgressEvent) => void,
  ): Promise<unknown> {
    const runtime = this.requireRuntime();
    const service = runtime[request.service] as unknown as Record<
      string,
      (...args: unknown[]) => Promise<unknown>
    >;
    const method = service[request.method];
    if (typeof method !== "function") {
      throw new Error(`Fixture service ${request.service}.${request.method} is unavailable`);
    }
    return method(...request.args);
  }

  generate(
    request: WSSubmitRequest | WSGenerateRequest,
    emit: (message: WSServerMessage) => void | Promise<void>,
    onAdmitted: () => void = () => undefined,
  ): Promise<void> {
    const generation = this.requireRuntime().generate(request, emit);
    onAdmitted();
    return generation;
  }

  async stop(): Promise<void> {
    await this.runtime?.stopGeneration();
  }

  blockSites(): BrowserBlockSitesBackend {
    return this.fixtureBlockSites;
  }

  private requireRuntime(): DeterministicFakeRuntime {
    if (!this.runtime) throw new Error("The deterministic fixture model is not loaded");
    return this.runtime;
  }
}
