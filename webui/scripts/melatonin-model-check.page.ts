// The page half of melatonin-model-check.mjs: runs drowse.ai's melatonin runtime and host loop on
// a real checkpoint in Chromium's WebGPU, against what Transformers and core compute on the same
// weights (reference), and times prefill, decode (perf) and prefix reuse (reuse).

import { HttpRangeWeightSource } from "@stdlogits/melatonin";
import { loadDrowseCore, type DrowseCore } from "../src/hosted/runtime/drowseCore";
import type { Program } from "@stdlogits/drowse-core";
import type { PreparedCaptureRow } from "../src/hosted/runtime/generationPlan";
import {
  streamMelatoninGeneration,
  type CompiledMelatoninSteering,
  type MelatoninGenerationEngine,
  type MelatoninGenerationPlan,
} from "../src/hosted/runtime/melatonin/melatoninGeneration";
import { MelatoninRuntime } from "../src/hosted/runtime/melatonin/melatoninRuntime";
import { PreparedSteering, type SteeringModelPort } from "../src/hosted/runtime/melatonin/steering";
import { scoreSequences } from "../src/hosted/runtime/melatonin/sequenceScoring";
import { readouts } from "./melatonin-readouts-check.page";

/** What browser-runtime/browser_reference.py writes (`reference.json`; its arrays are fp32 files
 *  beside it: `logits.bin` `[forwards, vocab]`, `hidden.bin` `[forwards, layers, d]`,
 *  `capture.bin` `[capture, layers, d]`, `atoms.bin` `[s.probes, layers, d]`). */
export interface BrowserReference {
  model: string;
  prompt: string;
  /** The prompt is a user turn through the chat template, not raw text. */
  chat: boolean;
  prompt_ids: number[];
  tokens: number[];
  forwards: number;
  layers: number;
  hidden_size: number;
  vocab: number;
  capture: PreparedCaptureRow[];
  /** The R lens's live readout and `jlens/` probes, per forward. */
  r: {
    layers: number[];
    probes: { word: string; token_id: number }[];
    forwards: {
      layers: { layer: number; ids: number[]; probs: number[] }[];
      aggregate: { id: number; strength: number; center: number; spread: number }[];
      probes: { strength: number; center: number; spread: number; per_layer: number[] }[];
    }[];
  } | null;
  /** The `slens/` probes' z, `[forward][layer][probe]`. */
  s: { probes: { word: string; token_id: number }[]; z: number[][][] } | null;
  sae: {
    layer: number;
    activation: "relu" | "jump_relu";
    apply_b_dec_to_input: boolean;
    /** The two features read as probes. */
    features: number[];
    forwards: { ids: number[]; activations: number[]; probes: number[] }[];
  } | null;
  /** Each token's own text. */
  text: Record<string, string>;
}

export async function fetchBytes(url: string): Promise<ArrayBuffer> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url}: ${response.status}`);
  return response.arrayBuffer();
}

export async function fetchF32(url: string): Promise<Float32Array> {
  return new Float32Array(await fetchBytes(url));
}

/** The largest difference of `a` from the reference `b`, over `b`'s largest value. */
export const rel = (a: ArrayLike<number>, b: ArrayLike<number>, n = b.length) => {
  let diff = 0;
  let scale = 0;
  for (let i = 0; i < n; i += 1) {
    diff = Math.max(diff, Math.abs(a[i] - b[i]));
    scale = Math.max(scale, Math.abs(b[i]));
  }
  return diff / Math.max(scale, 1e-12);
};

/** The reference's log-probability of `token` in `row`: under drowse's sampler at temperature 1, whose
 *  softmax is renormalized over the `pool` likeliest tokens (-Infinity outside them), or with no
 *  pool under the plain softmax. */
function logprob(row: Float32Array, token: number, pool?: number): number {
  const top = row.reduce((max, value) => Math.max(max, value), -Infinity);
  let values: ArrayLike<number> = row;
  if (pool !== undefined) {
    const order = Array.from(row.keys()).sort((a, b) => row[b] - row[a] || a - b).slice(0, pool);
    if (!order.includes(token)) return Number.NEGATIVE_INFINITY;
    values = order.map((id) => row[id]);
  }
  let mass = 0;
  for (let i = 0; i < values.length; i += 1) mass += Math.exp(values[i] - top);
  return row[token] - top - Math.log(mass);
}

/** An engine over `runtime` that captures each forward's last-position logits and prepares
 *  steering with recording on. */
function recordingEngine(runtime: MelatoninRuntime, overrides: Partial<MelatoninGenerationEngine> = {}) {
  const logits: Float32Array[] = [];
  let prepared: PreparedSteering | null = null;
  const engine: MelatoninGenerationEngine = Object.create(runtime, {
    forward: {
      value: async (...args: Parameters<MelatoninRuntime["forward"]>) => {
        const out = await runtime.forward(...args);
        if (out.logits !== null) logits.push(out.logits.slice());
        return out;
      },
    },
    prepareSteering: {
      value: async (compiled: CompiledMelatoninSteering) => {
        if (compiled.program === null) return null;
        prepared?.free();
        prepared = await PreparedSteering.prepare(
          runtime.model as unknown as SteeringModelPort,
          compiled.program,
          compiled.gates,
          { record: true },
        );
        return prepared;
      },
    },
    ...Object.fromEntries(Object.entries(overrides).map(([key, value]) => [key, { value }])),
  });
  return {
    engine,
    logits,
    get prepared() { return prepared; },
  };
}

/**
 * The unsteered engine against the reference: the prompt's ids, a greedy reply and every forward's
 * logits; the same reply forced token by token at temperature 1 and scored teacher-forced in one
 * chunked pass, each token's log-probability against the reference's logits (errors over the row's
 * logit scale); the residuals fitting captures; then the live readouts.
 */
export async function reference(base: string, options: { prefillChunk: number; contextTokens: number }) {
  const expected = JSON.parse(new TextDecoder().decode(await fetchBytes(`${base}/reference.json`))) as BrowserReference;
  const runtime = await MelatoninRuntime.load(new HttpRangeWeightSource(base), {
    maxSequence: options.contextTokens,
    prefillChunkSize: options.prefillChunk,
  });
  try {
    const input: MelatoninGenerationPlan["input"] = expected.chat
      ? { kind: "chat", messages: [{ role: "user", content: expected.prompt }] }
      : { kind: "raw", prompt: expected.prompt };
    // The chat template leaves thinking on for a family that has it: the turn stays open, and the
    // reply starts thinking.
    const thinkingProfile = expected.chat ? runtime.thinkingProfile() : null;
    const prompt = { input, thinkingProfile, thinking: thinkingProfile !== null };
    const promptIds = runtime.renderPrompt(prompt).ids;
    const logits = await fetchF32(`${base}/logits.bin`);
    const logitRow = (forward: number) => logits.subarray(forward * expected.vocab, (forward + 1) * expected.vocab);

    const run = recordingEngine(runtime);
    const tokens: number[] = [];
    await streamMelatoninGeneration(run.engine, {
      ...prompt,
      sampling: { temperature: 0, max_tokens: expected.tokens.length },
      onRawToken: (row) => { if (row.tokenId !== null) tokens.push(row.tokenId); },
    }, () => {});
    const firstDivergence = expected.tokens.findIndex((token, index) => tokens[index] !== token);
    // The forwards that read the same text: up to the one whose token parts the replies.
    const same = firstDivergence === -1 ? expected.forwards : firstDivergence + 1;
    const logitErr = Math.max(...run.logits.slice(0, same).map((row, index) => rel(row, logitRow(index), Math.min(expected.vocab, row.length))));

    const forced = expected.tokens.filter((token) => !runtime.stopTokenIds.has(token));
    const rows: { tokenId: number | null; logprob?: number | null }[] = [];
    await streamMelatoninGeneration(runtime, {
      ...prompt,
      sampling: { temperature: 1, top_p: 1, top_k: 0, max_tokens: forced.length, presence_penalty: 0, frequency_penalty: 0 },
      replay: { forcedPrefixTokenIds: forced, scoreTokenIds: [...new Set(forced)].sort((a, b) => a - b) },
      onRawToken: (row) => { rows.push(row); },
    }, () => {});
    const [scored] = await scoreSequences(runtime, { sequences: [[...promptIds, ...forced]], cuts: [promptIds.length], hookProgram: null });
    const errorOf = (values: readonly (number | null | undefined)[], pool?: number) => values.length !== forced.length
      ? Number.POSITIVE_INFINITY
      : Math.max(...values.map((value, index) => {
        const row = logitRow(index);
        const scale = row.reduce((max, logit) => Math.max(max, Math.abs(logit)), 1);
        const error = Math.abs((value ?? Number.NaN) - logprob(row, forced[index], pool)) / scale;
        return Number.isNaN(error) ? Number.POSITIVE_INFINITY : error;
      }));

    const pooled = await fetchF32(`${base}/capture.bin`);
    const size = expected.layers * expected.hidden_size;
    let captureErr = 0;
    for (const [index, row] of expected.capture.entries()) {
      const { values } = await runtime.capturePreparedRow(row);
      for (let start = 0; start < size; start += expected.hidden_size) {
        const end = start + expected.hidden_size;
        captureErr = Math.max(captureErr, rel(values.subarray(start, end), pooled.subarray(index * size + start, index * size + end)));
      }
    }
    return {
      model: expected.model,
      adapter: runtime.context.adapterName,
      promptIdsMatch: JSON.stringify(promptIds) === JSON.stringify(expected.prompt_ids),
      tokens: expected.tokens.length,
      tokensMatch: firstDivergence === -1 && tokens.length === expected.tokens.length,
      firstDivergence,
      logitErr,
      forced: {
        tokensMatch: rows.length === forced.length && rows.every((row, index) => row.tokenId === forced[index]),
        // drowse's sampler keeps the 1024 likeliest tokens.
        logprobErr: errorOf(rows.map((row) => row.logprob), 1024),
      },
      teacherForcedErr: errorOf(scored),
      capture: { rows: expected.capture.length, err: captureErr },
      readouts: await readouts(runtime, expected, base, prompt),
    };
  } finally {
    runtime.free();
  }
}

/** A steering program of an `alpha` push along one random unit direction and a half ablation of
 *  another, on every layer (the same work a real vector and ablation do; synthetic geometry). */
function syntheticSteering(core: DrowseCore, layers: number, width: number): CompiledMelatoninSteering & { program: Program } {
  let seed = 12345;
  const random = () => {
    seed = (seed * 48271) % 2147483647;
    return seed / 2147483647 - 0.5;
  };
  const unit = () => {
    const v = Float32Array.from({ length: width }, random);
    const norm = Math.hypot(...v);
    return v.map((x) => x / norm);
  };
  const factors = new core.WhitenerFactors();
  const rank = 16;
  const identity = new Float64Array(rank * width);
  for (let i = 0; i < rank; i += 1) identity[i * width + i] = 1;
  const means: Record<number, Float32Array> = {};
  const a: Record<number, Float32Array> = {};
  const b: Record<number, Float32Array> = {};
  for (let layer = 0; layer < layers; layer += 1) {
    means[layer] = new Float32Array(width);
    factors.addLayer(layer, means[layer], identity, new Float64Array(rank).fill(1), 1e-3);
    a[layer] = unit();
    b[layer] = unit();
  }
  const composer = new core.Composer(layers, means, factors.finish());
  composer.addVector("a", a, 4, {});
  composer.addAblation("b", b, 0.5, {});
  return { program: composer.finish(), gates: {} };
}

export async function perf(base: string, options: {
  prefillChunk: number;
  contextTokens: number;
  decodeTokens: number;
  prefillTokens: number;
  repeats: number;
}) {
  const core = await loadDrowseCore();
  const loadStart = performance.now();
  const runtime = await MelatoninRuntime.load(new HttpRangeWeightSource(base), {
    maxSequence: options.contextTokens,
    prefillChunkSize: options.prefillChunk,
  });
  const loadMs = performance.now() - loadStart;
  try {
    const info = runtime.model.info;
    const steered = syntheticSteering(core, info.num_layers, info.hidden_size);
    const text = "The history of the city begins with a small settlement on the river, where traders met to exchange grain, salt and cloth. ";
    let ids = runtime.tokenize(text);
    while (ids.length < options.prefillTokens) ids = ids.concat(ids);
    const longPrompt = ids.slice(0, options.prefillTokens);
    const shortPrompt = runtime.tokenize("Once upon a time,");
    const noStop = Object.fromEntries([...runtime.stopTokenIds].map((id) => [id, -100]));
    const median = (values: number[]) => [...values].sort((x, y) => x - y)[Math.floor(values.length / 2)];
    const measure = async (hookProgram: CompiledMelatoninSteering | null) => {
      const decode: number[] = [];
      const prefill: number[] = [];
      runtime.resetPoolPeak();
      for (let repeat = 0; repeat < options.repeats + 1; repeat += 1) {
        const longRun = recordingEngine(runtime, { renderPrompt: () => ({ ids: longPrompt, thinking: false }) });
        const pre = await streamMelatoninGeneration(longRun.engine, {
          input: { kind: "raw", prompt: "" },
          sampling: { temperature: 0, max_tokens: 1 },
          hookProgram,
        }, () => {});
        const shortRun = recordingEngine(runtime, { renderPrompt: () => ({ ids: shortPrompt, thinking: false }) });
        const dec = await streamMelatoninGeneration(shortRun.engine, {
          input: { kind: "raw", prompt: "" },
          sampling: { temperature: 0, max_tokens: options.decodeTokens, logit_bias: noStop },
          hookProgram,
        }, () => {});
        longRun.prepared?.free();
        shortRun.prepared?.free();
        if (repeat === 0) continue; // warm-up: pipelines compile on first use
        prefill.push(pre.prefillTokensPerSecond ?? 0);
        decode.push(dec.decodeTokensPerSecond ?? 0);
        if (dec.tokens !== options.decodeTokens) throw new Error(`decode ran ${dec.tokens} tokens`);
      }
      const memory = runtime.memoryStats();
      return {
        prefillTokPerS: median(prefill),
        decodeTokPerS: median(decode),
        prefillSamples: prefill,
        decodeSamples: decode,
        peakGpuMiB: memory.total_peak_gpu_bytes / 2 ** 20,
        weightsMiB: memory.weight_bytes / 2 ** 20,
        sessionCacheMiB: memory.session_cache_bytes / 2 ** 20,
        poolPeakMiB: memory.pool_peak_allocated_bytes / 2 ** 20,
      };
    };
    const unsteered = await measure(null);
    const steeredResult = await measure(steered);
    steered.program.free();
    return {
      model: info.model_type,
      layers: info.num_layers,
      hidden: info.hidden_size,
      adapter: runtime.context.adapterName,
      loadMs,
      unsteered,
      steered: steeredResult,
    };
  } finally {
    runtime.free();
  }
}

/**
 * Prefix reuse: a three-turn conversation, each turn rendering the last one's prompt, its reply and
 * a new question, at each prefill chunk size given. Turns 2 and 3 run with the session's prefix
 * kept from the turn before (`sessionPrefix.ts`; turn 3 reuses positions turn 2's resumed prefill
 * wrote) and fresh (reset), and turn 2 once more under the naive rule, as a finding only: truncate
 * to the longest prefix the session holds, turn 1's decode positions included, and prefill from
 * there. Every forward's logits are compared with the fresh run's, bit for bit and by their largest
 * relative difference.
 */
export async function reuse(base: string, options: { chunks: number[]; contextTokens: number; maxTokens: number }) {
  const core = await loadDrowseCore();
  const runtime = await MelatoninRuntime.load(new HttpRangeWeightSource(base), {
    maxSequence: options.contextTokens,
    prefillChunkSize: Math.max(...options.chunks),
  });
  try {
    const chat = !runtime.baseModel;
    const thinkingProfile = chat ? runtime.thinkingProfile() : null;
    const questions = [
      "Tell me about the history of the old river town, where traders met to exchange grain, salt and cloth.",
      "What did the traders do in winter, when the river froze and the boats could not move?",
      "And how did the town change once the railway reached it?",
    ];
    const inputFor = (turn: number, replies: string[]): MelatoninGenerationPlan["input"] => chat
      ? {
        kind: "chat",
        messages: questions.slice(0, turn + 1).flatMap((content, index) => index < turn
          ? [{ role: "user" as const, content }, { role: "assistant" as const, content: replies[index] }]
          : [{ role: "user" as const, content }]),
      }
      : { kind: "raw", prompt: questions.slice(0, turn + 1).map((question, index) => index < turn ? `${question}${replies[index]}` : question).join("\n\n") };
    const plan = (input: MelatoninGenerationPlan["input"], hookProgram: CompiledMelatoninSteering | null): MelatoninGenerationPlan => ({
      input,
      thinking: false,
      thinkingProfile,
      sampling: { temperature: 0, max_tokens: options.maxTokens },
      hookProgram,
    });
    const generate = async (run: ReturnType<typeof recordingEngine>, input: MelatoninGenerationPlan["input"], hookProgram: CompiledMelatoninSteering | null) => {
      const tokens: number[] = [];
      const result = await streamMelatoninGeneration(run.engine, {
        ...plan(input, hookProgram),
        onRawToken: (row) => { if (row.tokenId !== null) tokens.push(row.tokenId); },
      }, () => {});
      run.prepared?.free();
      return { tokens, text: result.text, logits: run.logits };
    };
    const compare = (left: Float32Array[], right: Float32Array[]) => {
      let bitwise = left.length === right.length;
      let maxRel = left.length === right.length ? 0 : Number.POSITIVE_INFINITY;
      for (let index = 0; index < Math.min(left.length, right.length); index += 1) {
        const a = new Uint32Array(left[index].buffer, left[index].byteOffset, left[index].length);
        const b = new Uint32Array(right[index].buffer, right[index].byteOffset, right[index].length);
        if (a.length !== b.length || a.some((value, i) => value !== b[i])) bitwise = false;
        maxRel = Math.max(maxRel, rel(left[index], right[index]));
      }
      return { bitwise, maxRel };
    };
    const sharedLength = (a: readonly number[], b: readonly number[]) => {
      let shared = 0;
      while (shared < Math.min(a.length, b.length) && a[shared] === b[shared]) shared += 1;
      return shared;
    };
    const prefix = runtime.sessionPrefix;
    const info = runtime.model.info;
    const steered = syntheticSteering(core, info.num_layers, info.hidden_size);
    const variants = [];
    for (const chunk of options.chunks) {
      const engine = (overrides: Partial<MelatoninGenerationEngine> = {}) =>
        recordingEngine(runtime, { prefillChunkSize: chunk, ...overrides });
      for (const [label, hookProgram] of [["unsteered", null], ["steered", steered]] as const) {
        // The kept chain: turn 1 fresh, then each turn on the prefix the one before left.
        runtime.resetSession();
        const replies: string[] = [];
        const prompts: number[][] = [];
        const kept = [];
        for (let turn = 0; turn < questions.length; turn += 1) {
          const input = inputFor(turn, replies);
          prompts.push(runtime.renderPrompt(plan(input, hookProgram)).ids);
          let held = 0;
          let reuseStart = 0;
          const run = engine({
            sessionPrefix: {
              begin: (ids: readonly number[], identity: string | null, size: number) => {
                held = prefix.held;
                return (reuseStart = prefix.begin(ids, identity, size));
              },
              prefilled: (ids: readonly number[], start: number, end: number) => prefix.prefilled(ids, start, end),
            },
          });
          const output = await generate(run, input, hookProgram);
          kept.push({ ...output, held, reuseStart });
          replies.push(output.text);
        }
        // The same turns fresh.
        const turns = [];
        for (let turn = 1; turn < questions.length; turn += 1) {
          runtime.resetSession();
          const fresh = await generate(engine(), inputFor(turn, replies), hookProgram);
          const logits = compare(kept[turn].logits, fresh.logits);
          turns.push({
            turn: turn + 1,
            prompt: prompts[turn].length,
            sharedWithLast: sharedLength(prompts[turn - 1], prompts[turn]),
            held: kept[turn].held,
            reuseStart: kept[turn].reuseStart,
            tokensMatch: JSON.stringify(kept[turn].tokens) === JSON.stringify(fresh.tokens),
            tokens: fresh.tokens.length,
            logitsBitwise: logits.bitwise,
            maxLogitRel: logits.maxRel,
            fresh,
          });
        }
        // The naive rule on turn 2, as a finding: the session holds turn 1's prompt and every token
        // its decode fed.
        runtime.resetSession();
        const fed: number[] = [];
        await generate(engine({
          forward: async (ids: readonly number[], hooks: Parameters<MelatoninRuntime["forward"]>[1], logits: "none" | "last") => {
            fed.push(...ids);
            return runtime.forward(ids, hooks, logits);
          },
        }), inputFor(0, replies), hookProgram);
        let naiveStart = 0;
        const naive = await generate(engine({
          sessionPrefix: {
            begin: (ids: readonly number[]) => {
              const limit = Math.min(fed.length, ids.length - 1);
              while (naiveStart < limit && fed[naiveStart] === ids[naiveStart]) naiveStart += 1;
              if (naiveStart > 0) runtime.session.truncate(naiveStart);
              else runtime.session.reset();
              return naiveStart;
            },
            prefilled: () => undefined,
          },
        }), inputFor(1, replies), hookProgram);
        runtime.resetSession();
        const naiveLogits = compare(naive.logits, turns[0].fresh.logits);
        variants.push({
          label,
          chunk,
          turn1: { prompt: prompts[0].length, tokens: kept[0].tokens.length },
          turns: turns.map(({ fresh: _, ...rest }) => rest),
          naive: {
            reuseStart: naiveStart,
            decodePositions: Math.max(0, naiveStart - prompts[0].length),
            tokensMatch: JSON.stringify(naive.tokens) === JSON.stringify(turns[0].fresh.tokens),
            firstDivergence: turns[0].fresh.tokens.findIndex((token, index) => naive.tokens[index] !== token),
            logitsBitwise: naiveLogits.bitwise,
            maxLogitRel: naiveLogits.maxRel,
          },
        });
      }
    }
    steered.program.free();
    return { model: info.model_type, adapter: runtime.context.adapterName, variants };
  } finally {
    runtime.free();
  }
}
