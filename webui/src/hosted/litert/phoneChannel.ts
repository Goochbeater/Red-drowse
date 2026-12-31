// The phone's engine is reached from the page only (`window.drowseNative`), and the runtime lives in a worker. This is
// the line between them: the page serves the bridge's calls and events, and the worker asks.
import { nativeBridge, type Events, type Methods, type NativeBridge } from "../redteam/native";

export const NATIVE_CHANNEL = "red-drowse-native";

type Wire =
  | { to: "page"; id: number; method: keyof Methods; params: unknown }
  | { to: "worker"; id: number; result?: unknown; error?: string }
  | { to: "worker"; event: keyof Events; data: unknown };

export interface ChannelLike {
  postMessage(message: unknown): void;
  onmessage: ((event: MessageEvent) => void) | null;
  close(): void;
}

const EVENTS: (keyof Events)[] = ["chat.token", "engine.measure"];

/** The page's side: every call asked for on the channel goes to the bridge, and what happens comes back. */
export function serveNativeEngine(bridge: Pick<NativeBridge, "call" | "on">, channel: ChannelLike = new BroadcastChannel(NATIVE_CHANNEL)): () => void {
  const off = EVENTS.map((event) => bridge.on(event, (data) => channel.postMessage({ to: "worker", event, data } satisfies Wire)));
  channel.onmessage = ({ data }) => {
    const message = data as Wire;
    if (message?.to !== "page") return;
    bridge.call(message.method, message.params as never).then(
      (result) => channel.postMessage({ to: "worker", id: message.id, result } satisfies Wire),
      (error: unknown) => channel.postMessage({ to: "worker", id: message.id, error: error instanceof Error ? error.message : String(error) } satisfies Wire),
    );
  };
  return () => { for (const stop of off) stop(); channel.close(); };
}

/** The running app's own, served to its worker. */
export function serveAppEngine(): void {
  const bridge = nativeBridge();
  if (bridge) serveNativeEngine(bridge);
}

/** The worker's side: the bridge, as far as the runtime uses it. */
export interface NativeEnginePort {
  call<M extends keyof Methods>(method: M, params: Methods[M][0]): Promise<Methods[M][1]>;
  on<K extends keyof Events>(event: K, listener: (data: Events[K]) => void): () => void;
}

/** How long a call may go unanswered before the page is taken to have no phone behind it. Loading and writing take
 *  as long as they take; only the first, cheap question is timed. */
const PING_MS = 4_000;

export function nativeEnginePort(open: () => ChannelLike = () => new BroadcastChannel(NATIVE_CHANNEL)): NativeEnginePort {
  let channel: ChannelLike | null = null;
  let next = 1;
  const waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  const heard = new Map<string, Set<(data: never) => void>>();
  const line = (): ChannelLike => {
    if (channel !== null) return channel;
    channel = open();
    channel.onmessage = ({ data }) => {
      const message = data as Wire;
      if (message?.to !== "worker") return;
      if ("event" in message) {
        for (const tell of heard.get(message.event) ?? []) tell(message.data as never);
        return;
      }
      const own = waiting.get(message.id);
      if (!own) return;
      waiting.delete(message.id);
      if (message.error !== undefined) own.reject(new Error(message.error));
      else own.resolve(message.result as never);
    };
    return channel;
  };
  return {
    call(method, params) {
      const id = next++;
      return new Promise((resolve, reject) => {
        const timer = method === "models.list"
          ? setTimeout(() => { waiting.delete(id); reject(new Error("The phone's engine did not answer. LiteRT-LM models run in the Android app.")); }, PING_MS)
          : null;
        waiting.set(id, {
          resolve: ((value: never) => { if (timer) clearTimeout(timer); resolve(value); }) as (value: never) => void,
          reject: (error) => { if (timer) clearTimeout(timer); reject(error); },
        });
        line().postMessage({ to: "page", id, method, params } satisfies Wire);
      });
    },
    on(event, listener) {
      line();
      let own = heard.get(event);
      if (!own) heard.set(event, (own = new Set()));
      own.add(listener as (data: never) => void);
      return () => own.delete(listener as (data: never) => void);
    },
  };
}
