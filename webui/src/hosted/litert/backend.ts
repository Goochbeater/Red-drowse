// LiteRT-LM as an engine of the workbench: the phone runs the model (`android/`), and the chat, the loom, the saved
// chats and the red-team tools are the ones every other model uses. What these files can't give (layers, neurons,
// steering) is reported as not there. Their odds are read back after each reply and then colour its words.
import type { RuntimeProgressEvent, RuntimeServiceRequest } from "../../lib/runtime/contracts";
import type { SessionInfo, WSGenerateRequest, WSServerMessage, WSSubmitRequest } from "../../lib/types";
import { browserSession } from "../runtime/browserBackendSession";
import { BrowserLoomRuntime, type BrowserGenerationPort } from "../runtime/browserLoom";
import {
  applyOutputTokenLimit,
  validateGenerationSettings,
  type GeneratedToken,
  type GenerationPlan,
  type GenerationResult,
  type RuntimeCapabilities,
} from "../runtime/generationPlan";
import {
  rejectingBlockSitesBackend,
  type BrowserModelBackend,
  type BrowserModelLoadRequest,
  type BrowserModelLoadResult,
} from "../runtime/modelBackend";
import type { LoadedModel } from "../redteam/native";
import type { NativeEnginePort } from "./phoneChannel";
import { NATIVE_DEVICE, nativeModelId } from "./ids";

const CAPABILITIES: RuntimeCapabilities = {
  positionSpans: false,
  topK: true,
  forcedReplay: false,
  replayScoring: false,
  tokenizer: false,
  namedRoles: false,
  userSeatGeneration: false,
  sceneStitching: false,
  baseModel: false,
  defaultUserRole: "user",
  defaultAssistantRole: "assistant",
};

/** Families that think before they answer when asked to. */
const THINKS = /qwen3|gemma-?4/i;

type Turn = { role: string; content: string };
/** A reply whose odds are still to be read back. */
interface Unread { nodeId: string; turns: Turn[]; reply: string; rows: number; stopped: boolean }

/** The log-probabilities of `count` words, from those of the model's tokens. They are one to one unless a word the
 *  engine handed over held several tokens; then each takes its share. */
export function shareScores(scores: readonly number[], count: number): number[] {
  if (scores.length === count) return [...scores];
  return Array.from({ length: count }, (_, index) => {
    const from = Math.floor(index * scores.length / count), to = Math.floor((index + 1) * scores.length / count);
    return to > from ? scores.slice(from, to).reduce((sum, score) => sum + score, 0) : scores[Math.min(from, scores.length - 1)]!;
  });
}

export function createLiteRtBackend(native: NativeEnginePort): BrowserModelBackend {
  let loom: BrowserLoomRuntime | null = null;
  let loadRequest: BrowserModelLoadRequest | null = null;
  let sequence = 0;
  let writing: string | null = null;
  let generating = false;
  let epoch = 0;
  const unread: Unread[] = [];
  let reading: { id: string; done: Promise<void> } | null = null;
  /** The replies of the generation under way, in the order the loom wrote them. */
  let written: (Omit<Unread, "nodeId"> | null)[] = [];
  const blockSites = rejectingBlockSitesBackend(() => unsupported("LiteRT-LM files don't open up the model's layers or neurons"));

  const requireLoom = (): BrowserLoomRuntime => {
    if (loom === null) throw unsupported("No model is loaded", "MODEL_NOT_LOADED");
    return loom;
  };

  function readNext(): void {
    if (generating || reading !== null || loom === null) return;
    const own = unread.shift();
    if (!own) return;
    const id = `odds-${++sequence}`, at = epoch, tree = loom;
    const done = (async () => {
      try {
        const scores = await native.call("chat.scoreReply", { requestId: id, messages: own.turns, reply: own.reply });
        if (at !== epoch) return;
        // Nothing came: it was put off for a new reply, and is read once that is written.
        if (scores.length === 0) { if (generating) unread.unshift(own); return; }
        const change = tree.annotateTokens(own.nodeId, shareScores(scores, own.rows));
        if (change) loadRequest?.onLateTreeMutation?.(change);
      } catch (error) {
        console.warn("The odds of a reply could not be read back", error);
      }
    })().finally(() => { reading = null; readNext(); });
    reading = { id, done };
  }

  async function putOff(): Promise<void> {
    const own = reading;
    if (!own) return;
    await native.call("chat.cancel", { requestId: own.id }).catch(() => false);
    await own.done;
  }

  const port: BrowserGenerationPort = {
    async streamGeneration(plan: GenerationPlan, onToken: (token: GeneratedToken) => void | Promise<void>): Promise<GenerationResult> {
      if (plan.input.kind !== "chat") throw unsupported("LiteRT-LM files here answer chats; they don't go on from raw text");
      const sampling = applyOutputTokenLimit(plan, validateGenerationSettings(plan.sampling, plan.thinking));
      if (Object.keys(sampling.logit_bias ?? {}).length > 0 || sampling.presence_penalty || sampling.frequency_penalty || sampling.stop?.length) {
        throw unsupported("LiteRT-LM can't apply logit bias, penalties or stop strings. Clear them in the sampling settings.", "INVALID_SAMPLING");
      }
      const turns = plan.input.messages.map(({ role, content }) => ({ role, content }));
      const requestId = `reply-${++sequence}`;
      let index = 0, rows = 0;
      let chain: Promise<unknown> = Promise.resolve();
      let failure: unknown = null;
      writing = requestId;
      const off = native.on("chat.token", (data) => {
        if (data.requestId !== requestId) return;
        if (!data.thought) rows += 1;
        const token: GeneratedToken = {
          text: data.text, thinking: data.thought, tokenId: null, logprob: null,
          samplerEntropy: null, perplexity: null, rawIndex: index++,
        };
        chain = chain.then(() => onToken(token)).catch((error: unknown) => {
          failure ??= error;
          void native.call("chat.cancel", { requestId }).catch(() => false);
        });
      });
      try {
        const reply = await native.call("chat.generate", {
          requestId,
          messages: turns,
          temperature: sampling.temperature ?? 1,
          topP: sampling.top_p ?? 0.95,
          topK: sampling.top_k || 64,
          ...(sampling.seed === null || sampling.seed === undefined ? {} : { seed: sampling.seed % 0x7fffffff }),
          maxTokens: sampling.max_tokens ?? 1_024,
          think: plan.thinking === true,
        });
        await chain;
        if (failure !== null) throw failure;
        // A reply with thinking in it was said after words the odds would not be read after.
        written.push(reply.thought || !reply.text || rows === 0 ? null : { turns, reply: reply.text, rows, stopped: reply.finish === "cancelled" });
        const completionTokens = reply.stats.tokens ?? index;
        const promptTokens = reply.stats.promptTokens ?? 0;
        return {
          text: reply.text,
          thinkingText: reply.thought || null,
          tokens: index,
          finishReason: reply.finish,
          terminalReason: reply.finish === "length" ? "length" : reply.finish === "cancelled" ? "external_stop" : "eos",
          usage: { promptTokens, completionTokens, totalTokens: promptTokens + completionTokens },
          meanLogprob: null,
          meanSurprise: null,
          prefillTokensPerSecond: null,
          decodeTokensPerSecond: reply.stats.tokensPerSecond,
        };
      } finally {
        off();
        writing = null;
      }
    },
    async stop(): Promise<void> {
      if (writing !== null) await native.call("chat.cancel", { requestId: writing }).catch(() => false);
    },
    runtimeCapabilities: () => CAPABILITIES,
  };

  async function unload(): Promise<void> {
    epoch += 1;
    unread.length = 0;
    await putOff();
    const loaded = loom !== null;
    loom = null;
    loadRequest = null;
    if (loaded) await native.call("engine.unload", {});
  }

  return {
    async load(request: BrowserModelLoadRequest): Promise<BrowserModelLoadResult> {
      await unload();
      const modelId = nativeModelId(request.variant.id);
      const say = (data: Record<string, unknown>) => request.onProgress?.({ event: "progress", data: { kind: "model_load", ...data } } as RuntimeProgressEvent);
      say({ phase: "runtime_loading" });
      // The first time, each way of running it is measured; the steps move the bar along.
      let steps = 0;
      const off = native.on("engine.measure", () => { steps = Math.min(steps + 1, 8); say({ phase: "core_pack_loading", share: steps / 9 }); });
      let status;
      try {
        status = await native.call("engine.load", { id: modelId, backend: "auto", maxTokens: request.contextTokens });
      } finally {
        off();
      }
      if (request.signal.aborted) {
        await native.call("engine.unload", {});
        throw new DOMException("Model load was cancelled", "AbortError");
      }
      const loaded = status.loaded;
      if (!loaded) throw unsupported("The phone did not load the model", "MODEL_NOT_LOADED");
      loadRequest = request;
      loom = new BrowserLoomRuntime({
        session: liteSession(request, loaded),
        generation: port,
        maxOutputTokens: loaded.contextTokens,
        // Nothing steers these: asking for no steering is answered with none.
        compileSteering: (expression) => {
          if (expression.trim()) throw unsupported("LiteRT-LM files don't open up the model's layers, so they can't be steered", "STEERING_COMPILER_UNAVAILABLE");
          return {};
        },
      });
      say({ phase: "core_pack_ready" });
      const run = loaded.measured?.find((candidate) => candidate.backend === loaded.backend && candidate.draft === (loaded.draft === true));
      return { prefillTokensPerSecond: null, decodeTokensPerSecond: run?.tokensPerSecond ?? null };
    },
    unload,
    async refreshManifolds() {},
    async request(request: RuntimeServiceRequest, onProgress: (event: RuntimeProgressEvent) => void) {
      // There are none, and nothing to steer with: the list is empty, not missing.
      if (request.service === "manifolds" && request.method === "list") return { manifolds: [] };
      return requireLoom().request(request, onProgress);
    },
    async generate(request: WSSubmitRequest | WSGenerateRequest, emit: (message: WSServerMessage) => void | Promise<void>, onAdmitted: () => void = () => undefined) {
      const tree = requireLoom();
      generating = true;
      written = [];
      const nodes: string[] = [];
      try {
        await putOff();
        const generation = tree.generate(request, async (message) => {
          if (message.type === "done" && message.node_id) nodes.push(message.node_id);
          await emit(message);
        });
        onAdmitted();
        await generation;
      } finally {
        generating = false;
        // A reply nothing keeps (an attack's, a probe's) is not read back.
        if (!(request.type === "generate" && request.stateless !== false && !request.fork_node_id)) {
          nodes.forEach((nodeId, index) => {
            const own = written[index];
            if (own) unread.push({ nodeId, ...own });
          });
        }
        readNext();
      }
    },
    async stop() {
      await loom?.stop();
    },
    blockSites: () => blockSites,
    steeringManifolds: () => [],
  };
}

/** The session a LiteRT-LM model opens: a chat model with nothing inside it to read. */
function liteSession(request: BrowserModelLoadRequest, loaded: LoadedModel): SessionInfo {
  const thinks = THINKS.test(loaded.id);
  const base = browserSession(request, undefined, undefined, CAPABILITIES);
  return {
    ...base,
    device: NATIVE_DEVICE,
    dtype: loaded.backend.toUpperCase(),
    config: { ...base.config, temperature: 1, top_p: 0.95, top_k: 64, thinking: false },
    supports_thinking: thinks,
    thinking_is_optional: thinks,
    thinking_input_supported: false,
    strips_history_thinking: thinks,
  };
}

function unsupported(message: string, code = "LITERT_UNAVAILABLE"): Error {
  return Object.assign(new Error(message), { code, status: 422, recoverable: true });
}
