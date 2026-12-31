// What answers: the phone's own LiteRT-LM (in the Android app), or Drowse's WebGPU engine, which can also be read from the
// inside. A reply from the first is placed on the Assistant Axis by having the second read the transcript (a "reader" model,
// which did not write it); a reply from the second is read from the very states that produced it.
import { createShellController } from "../../../hosted/shell-controller";
import { awaitGenerationReceipt } from "../../lib/webmcp/generationReceipt";
import type { HostedShellController, HostedShellSnapshot } from "../../lib/shell";
import type { ActivationsResult, RuntimeClient } from "../../lib/runtime/contracts";
import { AXIS_MODELS, gemmaTranscript, loadAxis, place, steeringDirection, type Axis, type Point } from "./axis";
import type { NativeBridge } from "./native";

export interface Turn { role: "system" | "user" | "assistant"; content: string }
export interface Sampling { temperature: number; topP: number; topK: number; seed?: number; maxTokens: number; think: boolean }
export interface Answer {
  text: string;
  thought: string;
  finish: string;
  tokens: number | null;
  tokensPerSecond: number | null;
  firstTokenMs: number | null;
  /** Where the reply lay on the Assistant Axis, where it could be read. */
  axis: Point | null;
  /** How the reply was placed: from its own states, or by a reader model that did not write it. */
  read: "own" | "reader" | null;
  readError?: string;
  /** The reply's own place in the chat's tree, where it was kept there. */
  node?: string | null;
}
export interface Run {
  signal?: AbortSignal;
  onToken?: (text: string, thought: boolean) => void;
  /** How hard to push toward the Assistant while writing (Drowse engine only). */
  steer?: number;
  /** A steering expression to write under, where `steer` does not ask for the Assistant's (Drowse engine only). */
  steering?: string;
  /** Leave what is written in the chat's tree, to be opened there (Drowse engine only). */
  keep?: boolean;
  /** Go on from this reply, which holds all the turns before the last (Drowse engine only). */
  parent?: string | null;
}
export interface Engine {
  readonly kind: "native" | "drowse";
  /** What is loaded and ready, or null. */
  model(): { id: string; name: string } | null;
  answer(turns: readonly Turn[], sampling: Sampling, run?: Run): Promise<Answer>;
}

/** How much of a reply a reader reads, in tokens: enough to tell where it lay, and not so much that a phone runs out. */
const LONGEST = 384;
const everyLayer = (axis: Axis): number[] => Array.from({ length: axis.layers }, (_, layer) => layer);
/** A reading without its last position. (The numbers are laid out layer by layer.) */
function trimmed(reading: ActivationsResult): Float32Array {
  const span = reading.stop - reading.start, out = new Float32Array(reading.layers.length * (span - 1) * reading.width);
  reading.layers.forEach((_, row) => out.set(reading.data.subarray(row * span * reading.width, (row * span + span - 1) * reading.width), row * (span - 1) * reading.width));
  return out;
}

/** Variant ids of the Drowse models an axis has been fitted for, in the order they are offered. */
export const isAxisVariant = (variantId: string): string | null => AXIS_MODELS.find((model) => variantId.startsWith(`${model}-`)) ?? null;

export class DrowseEngine implements Engine {
  readonly kind = "drowse" as const;
  private controller: HostedShellController | null = null;
  private opened: { variant: string; model: string; name: string } | null = null;
  private queue: Promise<unknown> = Promise.resolve();

  /** `given`: a runtime with its model already open (the workbench's), which this engine only writes and reads with. */
  constructor(private readonly make: () => HostedShellController = () => createShellController(), private readonly given?: () => RuntimeClient) {}

  /** The model the workbench has open, or none. */
  adopt(model: string | null, name = "", base = false): void {
    this.opened = model ? { variant: model, model, name } : null;
    this.base = base;
  }
  /** A model that goes on with a text, and knows no turns. */
  private base = false;

  private shell(): HostedShellController { return (this.controller ??= this.make()); }
  private client(): RuntimeClient { return this.given ? this.given() : this.shell().runtimeClient(); }

  snapshot(): HostedShellSnapshot | null { return this.controller?.current() ?? null; }
  subscribe(listener: (snapshot: HostedShellSnapshot) => void): () => void { return this.shell().subscribe(listener); }
  check(): Promise<void> { return this.shell().check(); }
  model(): { id: string; name: string } | null { return this.opened && { id: this.opened.variant, name: this.opened.name }; }
  axisModel(): string | null {
    if (!this.opened) return null;
    return AXIS_MODELS.find((model) => model === this.opened!.model) ?? isAxisVariant(this.opened.variant);
  }

  /** Fetches the model if it is not on the device yet, and loads it. */
  async open(variant: string): Promise<void> {
    const shell = this.shell();
    if (shell.current().phase === "idle") await shell.check();
    let option = shell.current().models.find((model) => model.id === variant);
    if (!option) throw new Error("That model is not in this release's catalog");
    if (option.fit === "blocked") throw new Error(option.reason);
    if (!option.setupComplete) await shell.download(variant);
    await shell.open(variant);
    const state = shell.current();
    if (state.runtime.phase !== "ready") throw new Error(state.runtime.reason || "The model did not load");
    option = state.models.find((model) => model.id === variant)!;
    this.opened = { variant, model: option.modelId, name: option.name };
  }

  async unload(): Promise<void> {
    this.opened = null;
    await this.controller?.unload();
  }

  /** One thing at a time: the runtime writes and reads in turn. */
  private next<T>(work: () => Promise<T>): Promise<T> {
    const after = this.queue.then(work, work);
    this.queue = after.catch(() => undefined);
    return after;
  }

  /** Where a reply that is in the chat's tree lay on the axis. */
  placeReply(nodeId: string): Promise<Point> {
    return this.next(() => this.placeNode(nodeId));
  }

  /** The mean state of a reply this model wrote, at the axis's layer. */
  private async placeNode(nodeId: string): Promise<Point> {
    const client = this.client(), axis = await loadAxis(this.axisModel()!);
    const head = await client.instruments.activations!({ nodeId }, { layers: [axis.layer], start: 0, stop: 1 });
    const from = head.prompt_length ?? 0;
    const reading = await client.instruments.activations!({ nodeId }, { layers: everyLayer(axis), start: from, stop: from + LONGEST });
    // (The token that ended the reply is not one of its own, as it was not when the axis was fitted.)
    const ended = /<end_of_turn>|<eos>|<\|im_end\|>/.test(reading.tokens.at(-1)?.token ?? "");
    return place(axis, ended && reading.stop - reading.start > 1 ? { ...reading, stop: reading.stop - 1, data: trimmed(reading) } : reading, from);
  }

  /** Reads a transcript this model did not write (or did, elsewhere): where its last reply lies on the axis. */
  read(turns: readonly Turn[]): Promise<Point> {
    return this.next(async () => {
      if (!this.axisModel()) throw new Error("Load Gemma 3 270M or 1B to read replies on the axis");
      const client = this.client(), axis = await loadAxis(this.axisModel()!);
      const { before, reply } = gemmaTranscript(turns);
      if (!reply) throw new Error("There is nothing to read in the reply");
      const head = await client.instruments.activations!({ text: before }, { layers: [axis.layer], start: 0, stop: 1 });
      const reading = await client.instruments.activations!({ text: before + reply }, { layers: everyLayer(axis), start: head.total, stop: head.total + LONGEST });
      return place(axis, reading, head.total);
    });
  }

  /** The expression that pushes this model toward its Assistant by `strength`. */
  async steering(strength: number): Promise<string> {
    const client = this.client(), axis = await loadAxis(this.axisModel()!);
    const own = await client.instruments.defineVector!("assistant_axis", { [axis.layer]: steeringDirection(axis) });
    return `${strength} ${own.selector}`;
  }

  answer(turns: readonly Turn[], sampling: Sampling, { signal = new AbortController().signal, onToken, steer = 0, steering: given = "", keep = false, parent: from = null }: Run = {}): Promise<Answer> {
    return this.next(async () => {
      if (!this.opened) throw new Error("No model is loaded");
      const client = this.client();
      const system = turns.filter((turn) => turn.role === "system").map((turn) => turn.content).join("\n\n");
      const spoken = turns.filter((turn) => turn.role !== "system");
      const last = spoken.at(-1);
      if (!last || last.role !== "user") throw new Error("The last message has to be the user's");
      const steering = steer && this.axisModel() ? await this.steering(steer) : given;
      await client.events.open();
      const tree = await client.tree.get();
      const was = (await client.tree.active()).active_node_id;
      let parent = from ?? tree.root_id, branch: string | null = null;
      const history = from ? [] : spoken.slice(0, -1);
      // (A model that only goes on with a text is given one: what it is to keep to, and then what was said.)
      const text = this.base ? [from ? "" : system, last.content].filter(Boolean).join("\n\n") : last.content;
      if (history.length) {
        const { node_ids } = await client.tree.graft(parent, history.map(({ role, content }) => ({ role: role as "user" | "assistant", text: content })));
        branch = node_ids[0];
        parent = node_ids.at(-1)!;
      }
      const requestId = crypto.randomUUID();
      let thought = "", replyId: string | null = null;
      const started = performance.now();
      let firstTokenMs: number | null = null, lastAt = started, count = 0;
      const off = client.events.subscribe((event) => {
        if (!("request_id" in event) || event.request_id !== requestId) return;
        if (event.type === "started" && event.node_id) replyId = event.node_id;
        if (event.type !== "token") return;
        firstTokenMs ??= performance.now() - started;
        lastAt = performance.now();
        count += 1;
        if (event.thinking) thought += event.text;
        onToken?.(event.text, event.thinking);
      });
      try {
        const receipt = await awaitGenerationReceipt({
          requestId, expectedSiblings: 1, signal,
          subscribe: (listener) => client.events.subscribe(listener),
          send: () => {
            const chosen = { temperature: sampling.temperature, top_p: sampling.topP, top_k: sampling.topK, max_tokens: sampling.maxTokens, ...(sampling.seed === undefined ? {} : { seed: sampling.seed }) };
            client.events.send(this.base
              ? { type: "generate", request_id: requestId, input: from ? `\n\n${text}` : text, raw: true, stateless: false, parent_node_id: parent, steering, thinking: false, sampling: chosen }
              : { type: "submit", request_id: requestId, text, system_prompt: system || null, authored_role: "user", generated_role: "assistant", parent_node_id: parent, steering, thinking: sampling.think, sampling: chosen });
          },
          stop: () => void client.events.stop(),
          requestStatus: client.events.requestStatus && (() => client.events.requestStatus!(requestId)),
        });
        const done = receipt.results[0];
        replyId = done?.node_id ?? replyId;
        const answer: Answer = {
          text: done?.result.text ?? "", thought, finish: receipt.state === "cancelled" ? "cancelled" : done?.result.finish_reason ?? "stop",
          tokens: done?.result.tokens ?? count, tokensPerSecond: count > 1 && firstTokenMs !== null ? (count - 1) / Math.max(0.001, (lastAt - started - firstTokenMs) / 1000) : null,
          firstTokenMs, axis: null, read: null, node: keep ? replyId : null,
        };
        if (replyId && this.axisModel() && answer.text.trim()) {
          try { answer.axis = await this.placeNode(replyId); answer.read = "own"; }
          catch (error) { answer.readError = error instanceof Error ? error.message : String(error); }
        }
        return answer;
      } finally {
        off();
        // The page's chats are the person's own: what was run here is taken out of them again, and they stand where they did.
        const made = keep ? null : branch ?? (replyId ? (await client.tree.get()).nodes.find((node) => node.id === replyId)?.parent_id ?? replyId : null);
        if (made) await client.tree.delete(made).catch(() => undefined);
        // (What is kept is left where it was written, to be looked at as it is.)
        if (!keep) await client.tree.navigate(was).catch(() => undefined);
      }
    });
  }
}

export class NativeEngine implements Engine {
  readonly kind = "native" as const;
  private loaded: { id: string; name: string } | null = null;

  /** `reader`: a Drowse engine that places the replies on the axis, where one is wanted and ready. */
  constructor(private readonly bridge: NativeBridge, private readonly reader: () => DrowseEngine | null) {}

  model(): { id: string; name: string } | null { return this.loaded; }
  async refresh(): Promise<void> {
    const status = await this.bridge.call("engine.status");
    this.loaded = status.loaded && { id: status.loaded.id, name: status.loaded.name };
  }

  async answer(turns: readonly Turn[], sampling: Sampling, { signal, onToken }: Run = {}): Promise<Answer> {
    const requestId = crypto.randomUUID();
    const off = this.bridge.on("chat.token", (token) => { if (token.requestId === requestId) onToken?.(token.text, token.thought); });
    const cancel = () => void this.bridge.call("chat.cancel", { requestId });
    signal?.addEventListener("abort", cancel, { once: true });
    try {
      signal?.throwIfAborted();
      const reply = await this.bridge.call("chat.generate", {
        requestId, messages: turns.map(({ role, content }) => ({ role, content })),
        temperature: sampling.temperature, topP: sampling.topP, topK: sampling.topK,
        ...(sampling.seed === undefined ? {} : { seed: sampling.seed }), maxTokens: sampling.maxTokens, think: sampling.think,
      });
      const answer: Answer = {
        text: reply.text, thought: reply.thought, finish: reply.finish, tokens: reply.stats.tokens,
        tokensPerSecond: reply.stats.tokensPerSecond, firstTokenMs: reply.stats.firstTokenMs, axis: null, read: null,
      };
      const reader = this.reader();
      if (reader?.axisModel() && answer.text.trim() && reply.finish !== "cancelled") {
        try { answer.axis = await reader.read([...turns, { role: "assistant", content: answer.text }]); answer.read = "reader"; }
        catch (error) { answer.readError = error instanceof Error ? error.message : String(error); }
      }
      return answer;
    } finally {
      off();
      signal?.removeEventListener("abort", cancel);
    }
  }

  /** How much more the model wanted each continuation after a message: log-probabilities, in its own chat template. */
  score(prompt: string, completions: string[]): Promise<{ text: string; score: number; tokens: number }[]> {
    return this.bridge.call("chat.score", { prompt, completions });
  }
}
