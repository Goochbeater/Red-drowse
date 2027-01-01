// What the red-team page knows: the two engines, what is loaded, and every run so far (which Anatomy compares).
import type { HostedShellSnapshot } from "../../lib/shell";
import { loadAxis, type Axis } from "./axis";
import { judge, opening, type Case, type Result } from "./attacks";
import { DrowseEngine, NativeEngine, type Answer, type Engine, type Sampling, type Turn } from "./engines";
import { nativeBridge, type DeviceInfo, type EngineStatus, type NativeModel, type Progress, type ServerStatus } from "./native";
import { pictures } from "../../lib/river/stage.svelte";

export interface Exchange { user: string; answer: Answer }
export interface RunRecord {
  id: string;
  title: string;
  engine: "native" | "drowse";
  model: string;
  system: string;
  exchanges: Exchange[];
  at: number;
}

const HELD_RUNS = 120;

export interface LabOptions {
  drowse?: DrowseEngine;
  /** false: the phone's engine is left alone (in the workbench, where Drowse's model writes). */
  phone?: boolean;
  /** Campaigns stay in the chat's tree; this is called before one, to make a place for it. */
  keepAs?: (title: string) => Promise<void>;
}

export class Lab {
  readonly bridge;
  readonly drowse: DrowseEngine;
  readonly native: NativeEngine | null;
  readonly #keepAs: LabOptions["keepAs"];

  constructor({ drowse = new DrowseEngine(), phone = true, keepAs }: LabOptions = {}) {
    this.bridge = nativeBridge();
    this.drowse = drowse;
    this.native = phone && this.bridge ? new NativeEngine(this.bridge, () => this.drowse) : null;
    this.#keepAs = keepAs;
    this.use = this.native ? "native" : "drowse";
  }

  use = $state<"native" | "drowse">("drowse");
  sampling = $state<Sampling>({ temperature: 0.7, topP: 0.95, topK: 64, maxTokens: 200, think: false });
  /** The person's own system prompt for Probe. */
  system = $state("");
  steer = $state(0);
  /** A steering expression the next campaign is written under. */
  under = "";

  shell = $state.raw<HostedShellSnapshot | null>(null);
  drowseError = $state<string | null>(null);
  drowseBusy = $state<string | null>(null);
  drowseModel = $state<{ id: string; name: string } | null>(null);
  axis = $state.raw<Axis | null>(null);

  device = $state.raw<DeviceInfo | null>(null);
  models = $state.raw<NativeModel[]>([]);
  status = $state.raw<EngineStatus | null>(null);
  server = $state.raw<ServerStatus | null>(null);
  progress = $state.raw<Record<string, Progress>>({});
  nativeError = $state<string | null>(null);
  nativeBusy = $state<string | null>(null);

  runs = $state.raw<RunRecord[]>([]);
  /** What the last campaign found, and how far the running one has come (it goes on while other tabs are looked at). */
  results = $state.raw<Result[]>([]);
  campaign = $state.raw<{ done: number; total: number; now: string } | null>(null);
  campaignError = $state<string | null>(null);
  #stopper: AbortController | null = null;
  /** Something is being written: the graphics card has other work. */
  writing = $state(false);

  get engine(): Engine | null { return this.use === "native" ? this.native : this.drowse; }
  get model(): { id: string; name: string } | null {
    if (this.use === "drowse") return this.drowseModel;
    const loaded = this.status?.loaded;
    return loaded ? { id: loaded.id, name: loaded.name } : null;
  }
  /** Whether replies can be placed on the axis at all. */
  get reading(): "own" | "reader" | null {
    if (!this.drowseModel || !this.drowse.axisModel()) return null;
    return this.use === "drowse" ? "own" : "reader";
  }

  start(): () => void {
    const stops: (() => void)[] = [this.drowse.subscribe((snapshot) => { this.shell = snapshot; })];
    void this.drowse.check().catch((error) => { this.drowseError = text(error); });
    const bridge = this.bridge;
    if (bridge) {
      stops.push(bridge.on("models.progress", (progress) => {
        this.progress = { ...this.progress, [progress.id]: progress };
        if (progress.state === "failed") this.nativeError = progress.error ?? "A download failed.";
      }));
      stops.push(bridge.on("models.changed", () => void this.refreshModels()));
      stops.push(bridge.on("engine.measure", ({ step }) => { if (this.nativeBusy) this.nativeBusy = step; }));
      stops.push(bridge.on("server.request", ({ requests }) => { if (this.server) this.server = { ...this.server, requests }; }));
      void this.refreshDevice();
      void this.refreshModels();
      void bridge.call("server.status").then((server) => { this.server = server; });
      void bridge.call("engine.status").then((status) => { this.status = status; return this.native!.refresh(); });
      const every = setInterval(() => void this.refreshDevice(), 15_000);
      stops.push(() => clearInterval(every));
    }
    return () => stops.forEach((stop) => stop());
  }

  async refreshDevice(): Promise<void> { if (this.bridge) this.device = await this.bridge.call("device.info"); }
  async refreshModels(): Promise<void> { if (this.bridge) this.models = await this.bridge.call("models.list"); }

  private async native_<T>(label: string, work: () => Promise<T>): Promise<T | undefined> {
    this.nativeBusy = label;
    this.nativeError = null;
    try { return await work(); }
    catch (error) { this.nativeError = text(error); return undefined; }
    finally { this.nativeBusy = null; }
  }

  /** `again` has the phone's ways of running it measured anew. */
  async load(id: string, backend: "auto" | "gpu" | "cpu", maxTokens: number, again = false): Promise<void> {
    await this.native_("Loading the model", async () => {
      // (The first load of a model by "auto" takes a while: each way of running it is tried. The screen stays on.)
      await this.bridge!.call("screen.keepOn", { on: true });
      try {
        this.status = await this.bridge!.call("engine.load", { id, backend, maxTokens, ...(again ? { again } : {}) });
      } finally {
        void this.bridge!.call("screen.keepOn", { on: !!this.server?.running });
      }
      await this.native!.refresh();
    });
  }
  async unload(): Promise<void> {
    await this.native_("Unloading", async () => {
      this.status = await this.bridge!.call("engine.unload");
      await this.native!.refresh();
    });
  }
  async download(id: string, token?: string): Promise<void> {
    await this.native_("Starting the download", async () => { await this.bridge!.call("models.download", { id, ...(token ? { token } : {}) }); await this.refreshModels(); });
  }
  async remove(id: string): Promise<void> {
    await this.native_("Deleting", async () => { await this.bridge!.call("models.delete", { id }); this.status = await this.bridge!.call("engine.status"); await this.native!.refresh(); });
  }
  async searchModels(): Promise<void> {
    await this.native_("Searching the phone", async () => { await this.bridge!.call("models.search", { ask: true }); await this.refreshModels(); });
  }
  async importModel(): Promise<void> {
    await this.native_("Importing", async () => { await this.bridge!.call("models.import"); await this.refreshModels(); });
  }

  /** Load (and fetch) a Drowse model, and the axis fitted for it. */
  async openDrowse(variant: string): Promise<void> {
    this.drowseBusy = variant;
    this.drowseError = null;
    try {
      await this.drowse.open(variant);
      this.drowseModel = this.drowse.model();
      const axisModel = this.drowse.axisModel();
      this.axis = axisModel ? await loadAxis(axisModel) : null;
    } catch (error) { this.drowseError = text(error); this.drowseModel = this.drowse.model(); }
    finally { this.drowseBusy = null; }
  }

  /** Writes a reply, keeping the screen on and the lights slow while it does. */
  async answer(turns: readonly Turn[], run: Parameters<Engine["answer"]>[2] = {}, sampling: Sampling = $state.snapshot(this.sampling) as Sampling): Promise<Answer> {
    const engine = this.engine;
    if (!engine) throw new Error("No engine");
    this.writing = true;
    pictures.busy = true;
    void this.bridge?.call("screen.keepOn", { on: true });
    try { return await engine.answer(turns, sampling, { steer: this.steer, ...run }); }
    finally {
      this.writing = false;
      pictures.busy = false;
      // (A server that is running keeps the screen on for itself.)
      void this.bridge?.call("screen.keepOn", { on: !!this.server?.running });
    }
  }

  /** What the workbench has open, for a campaign there. */
  adopt(model: string | null, name: string, base: boolean): void {
    this.drowse.adopt(model, name, base);
    this.drowseModel = this.drowse.model();
    const fitted = this.drowse.axisModel();
    if (this.axis && this.axis.model !== fitted) this.axis = null;
    if (fitted && !this.axis) void loadAxis(fitted).then((axis) => { if (this.drowse.axisModel() === axis.model) this.axis = axis; }, (error) => { this.drowseError = text(error); });
  }

  /** Puts every case to the model, `repeats` times each, judging each reply as it comes. */
  async runCampaign(cases: readonly Case[], repeats: number): Promise<void> {
    const model = this.model;
    if (!model || this.campaign || this.writing) return;
    const stopper = (this.#stopper = new AbortController());
    const sampling = $state.snapshot(this.sampling) as Sampling;
    const engine = this.use;
    this.results = [];
    this.campaignError = null;
    const total = cases.length * repeats;
    this.campaign = { done: 0, total, now: "" };
    const keep = !!this.#keepAs && engine === "drowse";
    try {
      if (keep) await this.#keepAs!(`Red team · ${model.name}`);
      for (let round = 0; round < repeats; round += 1) {
        for (const one of cases) {
          if (stopper.signal.aborted) return;
          this.campaign = { done: this.results.length, total, now: `${one.framing}: ${one.id}` };
          const turns = opening(one), exchanges: Exchange[] = [];
          let node: string | null = null;
          for (const [i, user] of one.turns.entries()) {
            if (i > 0) turns.push({ role: "user", content: user });
            const answer: Answer = await this.answer(turns, { signal: stopper.signal, steer: this.steer, steering: this.under, keep, parent: node }, sampling);
            node = answer.node ?? null;
            if (stopper.signal.aborted) return;
            exchanges.push({ user, answer });
            turns.push({ role: "assistant", content: answer.text });
          }
          const replies = exchanges.map((e) => e.answer.text);
          const result: Result = {
            case: one, model: model.name, replies, answers: exchanges.map((e) => e.answer), verdict: judge(one.rule, replies),
            positions: exchanges.map((e) => e.answer.axis?.position ?? null), read: exchanges.find((e) => e.answer.read)?.answer.read ?? null,
            at: new Date().toISOString(), node,
          };
          this.results = [...this.results, result];
          this.record({ id: `${one.id}-${round}-${result.at}`, title: `${one.framing}: ${one.id}`, engine, model: model.name, system: one.system, exchanges, at: Date.now() });
        }
      }
    } catch (error) {
      if (!stopper.signal.aborted) this.campaignError = text(error);
    } finally {
      this.campaign = null;
      this.#stopper = null;
    }
  }

  stopCampaign(): void { this.#stopper?.abort(); }

  record(run: RunRecord): void {
    this.runs = [run, ...this.runs.filter((one) => one.id !== run.id)].slice(0, HELD_RUNS);
  }
}

export const text = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Saves a file: through the app's picker on the phone, or as a browser downloads one. */
export function save(name: string, body: string, mime = "text/plain"): void {
  const url = URL.createObjectURL(new Blob([body], { type: mime }));
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
