// The page's side of the Android app's bridge (android/app/src/main/java/.../Bridge.kt): a request `{id, method, params}`
// is answered `{id, result}` or `{id, error}`, and `{event, data}` comes when something happens of itself.
export interface Port { postMessage(message: string): void; onmessage: ((event: { data: string }) => void) | null }

export interface DeviceInfo { manufacturer: string; model: string; soc: string; android: string; sdk: number; ram: number; ramFree: number; cores: number; thermal: string; storageFree: number; app: string }
export interface NativeModel {
  id: string; name: string; file: string; size: number; installed: boolean;
  repo?: string; gated?: boolean; license?: string; about?: string; imported?: boolean;
  /** The folder of a file a search came across, which the app runs where it lies. */
  found?: string | null;
  downloading?: { state: "downloading" | "waiting" | "verifying"; received: number; total: number } | null;
}
/** One way of running a model that was measured on this phone, or why it could not be. */
export interface SpeedRun { backend: "gpu" | "cpu"; draft: boolean; tokensPerSecond: number | null; firstTokenMs: number | null; error: string | null }
export interface LoadedModel { id: string; name: string; backend: "gpu" | "cpu"; draft?: boolean; contextTokens: number; loadMs: number; measured?: SpeedRun[] | null }
export interface EngineStatus { busy: boolean; loaded: LoadedModel | null }
export interface NativeStats { promptTokens: number | null; tokens: number | null; firstTokenMs: number | null; tokensPerSecond: number | null; contextUsed: number | null }
export interface NativeReply { text: string; thought: string; finish: "stop" | "length" | "cancelled"; seed: number; stats: NativeStats }
export interface ServerStatus { running: boolean; url: string | null; key: string | null; lan: boolean; requests: number }
export interface Progress { id: string; state: "downloading" | "verifying" | "importing" | "done" | "failed"; received: number; total: number; error?: string | null }

export interface Events {
  "chat.token": { requestId: string; text: string; thought: boolean };
  "models.progress": Progress;
  "models.changed": Record<string, never>;
  "engine.measure": { step: string };
  "server.request": { requests: number };
}

export interface Methods {
  "device.info": [Record<string, never>, DeviceInfo];
  "models.list": [Record<string, never>, NativeModel[]];
  "models.download": [{ id: string; token?: string }, boolean];
  "models.cancel": [{ id: string }, boolean];
  "models.delete": [{ id: string }, boolean];
  "models.import": [Record<string, never>, { id: string } | null];
  /** Looks through the phone's folders for `.litertlm` files; `ask` asks for the access first where there is none. */
  "models.search": [{ ask?: boolean }, { access: boolean; found: number }];
  "engine.status": [Record<string, never>, EngineStatus];
  "engine.load": [{ id: string; backend: "auto" | "gpu" | "cpu"; maxTokens: number; again?: boolean }, EngineStatus];
  "engine.unload": [Record<string, never>, EngineStatus];
  "chat.generate": [{ requestId: string; messages: { role: string; content: string }[]; temperature: number; topP: number; topK: number; seed?: number; maxTokens: number; think: boolean }, NativeReply];
  "chat.cancel": [{ requestId: string }, boolean];
  /** The log-probability of each token of `reply`, said after `messages`; empty where `requestId` was cancelled. */
  "chat.scoreReply": [{ requestId: string; messages: { role: string; content: string }[]; reply: string }, number[]];
  "chat.score": [{ prompt: string; completions: string[] }, { text: string; score: number; tokens: number }[]];
  "server.start": [{ port: number; lan: boolean }, ServerStatus];
  "server.stop": [Record<string, never>, ServerStatus];
  "server.status": [Record<string, never>, ServerStatus];
  "export.save": [{ name: string; mime: string; text: string }, boolean];
  "screen.keepOn": [{ on: boolean }, boolean];
}

type Listener<K extends keyof Events> = (data: Events[K]) => void;

export class NativeBridge {
  #next = 1;
  #waiting = new Map<number, { resolve: (value: never) => void; reject: (error: Error) => void }>();
  #heard = new Map<string, Set<(data: never) => void>>();

  constructor(private readonly port: Port) {
    port.onmessage = ({ data }) => this.#receive(data);
  }

  call<M extends keyof Methods>(method: M, params: Methods[M][0] = {} as Methods[M][0]): Promise<Methods[M][1]> {
    const id = this.#next++;
    return new Promise((resolve, reject) => {
      this.#waiting.set(id, { resolve: resolve as (value: never) => void, reject });
      this.port.postMessage(JSON.stringify({ id, method, params }));
    });
  }

  on<K extends keyof Events>(name: K, listener: Listener<K>): () => void {
    let own = this.#heard.get(name);
    if (!own) this.#heard.set(name, (own = new Set()));
    own.add(listener as (data: never) => void);
    return () => own.delete(listener as (data: never) => void);
  }

  #receive(raw: string): void {
    let message: { id?: number; result?: unknown; error?: string; event?: string; data?: unknown };
    try { message = JSON.parse(raw); } catch { return; }
    if (message.event) {
      for (const tell of this.#heard.get(message.event) ?? []) tell(message.data as never);
      return;
    }
    const waiting = message.id === undefined ? undefined : this.#waiting.get(message.id);
    if (!waiting) return;
    this.#waiting.delete(message.id!);
    if (message.error !== undefined) waiting.reject(new Error(message.error));
    else waiting.resolve(message.result as never);
  }
}

/** The app's bridge, or null in a browser. */
/** One bridge to a port: a second would take the first one's answers. */
const bridges = new WeakMap<Port, NativeBridge>();
export function nativeBridge(scope: { drowseNative?: Port } = globalThis as { drowseNative?: Port }): NativeBridge | null {
  const port = scope.drowseNative;
  if (!port) return null;
  let bridge = bridges.get(port);
  if (!bridge) bridges.set(port, (bridge = new NativeBridge(port)));
  return bridge;
}
