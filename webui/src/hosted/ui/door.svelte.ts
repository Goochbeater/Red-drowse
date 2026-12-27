// What the way in knows and can do: which model is chosen, what has come of it, what was written to it meanwhile, and how
// the app is to look. The shell (HostedShellController) does the work; this says where it stands.
import { userFacingError } from "@stdlogits/drowse/webui/lib/runtime/userFacingError";
import type { HostedModelOption, HostedShellController, HostedShellSnapshot } from "@stdlogits/drowse/webui/lib/shell";
import type { BrowserRuntimeClass } from "@stdlogits/drowse/webui/lib/runtime/contracts";
import { APP_MODES, keepMode, keptMode, type AppMode } from "@stdlogits/drowse/webui/lib/appMode";
import { storageShortfallBytes } from "../../lib/runtime/recommendation";
import { formatBytes } from "../../lib/format/bytes";
import { defaultModelSelection } from "./modelSelection";

const DRAFT = "drowse.pendingPrompt.v1";
const read = (key: string): string => { try { return sessionStorage.getItem(key) ?? ""; } catch { return ""; } };
/** A first message for the app to send as soon as it is open; none, to have nothing sent. */
export function keepMessage(text: string | null): void { try { if (text) sessionStorage.setItem(DRAFT, text); else sessionStorage.removeItem(DRAFT); } catch { /* (It is only not kept over a reload.) */ } }
export { APP_MODES };

/** The app's view, chosen at the door: it opens in it. */
class View { mode = $state<AppMode>(keptMode() ?? "simple"); set = (next: AppMode): void => { this.mode = next; keepMode(next); }; }
export const view = new View();

/** Where the chosen model stands. */
export type Step = "checking" | "unable" | "none" | "blocked" | "get" | "kept" | "asking" | "coming" | "stopping" | "paused" | "failed" | "here" | "opening" | "stuck";
const MOVING: readonly Step[] = ["asking", "coming", "stopping", "opening"];

export class Door {
  snapshot = $state.raw<HostedShellSnapshot>({ phase: "idle", headline: "", detail: "", checks: [], models: [], download: { available: false, phase: "locked", reason: "" }, runtime: { available: false, phase: "locked", reason: "" } });
  /** The model that is looked at. */
  chosen = $state<string | null>(null);
  /** The first message, written before there is anyone to read it. */
  message = $state(read(DRAFT));
  /** It has been sent, and waits. */
  queued = $state(read(DRAFT).trim() !== "");
  /** Someone is asked whether they are sure: to load a model this device may not hold, or to remove something. */
  asking = $state<{ what: "risk" | "remove" | "discard"; id: string } | null>(null);
  error = $state<string | null>(null);
  told = $state<string | null>(null);
  busy = $state(false);
  runtimeClass = $state<BrowserRuntimeClass | null>(null);
  apple = $state(false);
  /** Whether asking the browser to protect the storage has been refused. */
  refused = $state(false);

  readonly models = $derived(this.snapshot.models);
  readonly model = $derived(this.models.find(({ id }) => id === this.chosen) ?? null);
  readonly own = $derived(this.snapshot.download.modelVariantId === this.chosen && this.chosen !== null);
  readonly progress = $derived(this.own ? this.snapshot.download.progress : undefined);
  readonly able = $derived(this.snapshot.phase === "supported" && this.models.some(({ fit }) => fit !== "blocked"));
  readonly step = $derived.by((): Step => {
    const { phase, download, runtime } = this.snapshot, model = this.model;
    if (phase === "idle" || phase === "checking") return "checking";
    if (phase !== "supported" || (this.snapshot.catalogError !== undefined && !this.models.some(({ installed }) => installed))) return "unable";
    if (!model) return "none";
    if (runtime.phase === "loading" && (runtime.modelVariantId ?? model.id) === model.id) return "opening";
    if (runtime.phase === "failed" && (runtime.modelVariantId ?? model.id) === model.id) return "stuck";
    if (this.own && download.phase === "requesting_persistence") return "asking";
    if (this.own && download.phase === "downloading") return "coming";
    if (this.own && download.phase === "cancelling") return "stopping";
    if (this.own && download.phase === "failed") return "failed";
    if (this.own && download.phase === "paused") return "paused";
    if (model.setupComplete && model.remainingDownloadBytes === 0) return "here";
    if (model.fit === "blocked") return "blocked";
    return model.partialBytes ? "kept" : "get";
  });
  readonly moving = $derived(MOVING.includes(this.step));
  /** Files come now, for whichever model: another can't be fetched or opened meanwhile. */
  readonly loading = $derived(["requesting_persistence", "downloading", "cancelling"].includes(this.snapshot.download.phase) || this.snapshot.runtime.phase === "loading" || this.busy);
  /** How much of what was to come is here, from 0 to 1. */
  readonly share = $derived.by(() => {
    if (this.step === "here" || this.step === "opening" || this.step === "stuck") return 1;
    if (this.progress && this.progress.bytesTotal > 0 && this.step !== "get") return Math.min(1, this.progress.bytesReceived / this.progress.bytesTotal);
    const { model } = this;
    return model?.partialBytes ? Math.min(1, model.partialBytes / Math.max(1, model.remainingDownloadBytes)) : 0;
  });
  readonly left = $derived.by(() => {
    const { progress } = this;
    if (!progress) return "Starting";
    if (progress.bytesTotal > 0 && progress.bytesReceived >= progress.bytesTotal) return "Checking the files";
    if (progress.offline) return "Waiting for a connection";
    if (progress.stalled) return "Waiting for data";
    return this.wait ? `About ${this.wait} left` : "Working out how long";
  });
  /** About how long it still takes, in words, once that can be told. */
  readonly wait = $derived.by(() => { const { progress } = this; return progress?.etaSeconds && !progress.calculatingEta && !progress.offline && !progress.stalled && progress.bytesReceived < progress.bytesTotal ? spoken((progress.etaSeconds[0] + progress.etaSeconds[1]) / 2) : null; });
  readonly loose = $derived((this.snapshot.storage !== undefined && this.snapshot.storage.persisted !== true) || this.snapshot.download.persistenceDenied === true);

  private picked = false;
  constructor(readonly controller: HostedShellController, private readonly how: { first: boolean; wanted: string | null; reopen: boolean; onopen: () => void }) {}

  /** Follow the shell. */
  start(): () => void {
    return this.controller.subscribe((next) => {
      const signals = this.controller.capabilities()?.signals;
      this.apple = signals?.appleMobile === true;
      this.runtimeClass = signals?.runtimeClass ?? null;
      this.snapshot = next;
      if (this.chosen && next.models.some(({ id }) => id === this.chosen)) return void this.reopen(next);
      const wanted = this.how.wanted ?? (next.download.phase === "idle" || next.download.phase === "locked" ? undefined : next.download.modelVariantId);
      this.chosen = next.models.find(({ id }) => id === wanted)?.id ?? null;
      if (this.chosen === null && this.how.first && !this.picked && next.phase === "supported" && next.models.length) {
        this.picked = true;
        this.chosen = defaultModelSelection(next.models.filter(({ fit }) => fit !== "blocked"), null);
      }
      void this.reopen(next);
    });
  }
  private reopened = false;
  private async reopen(next: HostedShellSnapshot): Promise<void> {
    if (!this.how.reopen || this.reopened || next.phase !== "supported" || !next.runtime.available || next.runtime.phase !== "unloaded") return;
    const model = next.models.find(({ id }) => id === next.selectedModelVariantId) ?? next.models.find(({ setupComplete }) => setupComplete);
    if (!model?.setupComplete || model.fit === "blocked" || model.requiresOomRetry) return;
    this.reopened = true;
    this.chosen = model.id;
    await this.open();
  }

  choose(id: string): void { if (this.loading && id !== this.chosen) return; this.chosen = id; this.asking = null; this.error = null; }

  // ---- what is written meanwhile

  write(text: string): void { this.message = text; this.queued = false; keepMessage(null); }
  send(): void { const text = this.message.trim(); if (!text) return; this.message = text; this.queued = true; keepMessage(text); }
  take(): void { this.queued = false; keepMessage(null); }

  // ---- what can be done

  /** Whether this device may not hold it, and nobody has said to try. */
  risky(model: HostedModelOption): boolean { return model.fit === "uncertain" || model.requiresOomRetry === true; }
  /** (The model itself has to fit. Its neurons come afterwards, as far as there is room.) */
  short(model: HostedModelOption): number { return model.setupComplete || model.catalogAvailable === false ? 0 : storageShortfallBytes(model.remainingDownloadBytes, this.snapshot.storage?.availableBytes); }

  /** Fetch the chosen model, and open it when it is here. */
  async get(sure = false): Promise<void> {
    const { model } = this;
    if (!model || this.loading) return;
    if (this.risky(model) && !sure) { this.asking = { what: "risk", id: model.id }; return; }
    this.asking = null; this.error = null; this.told = null;
    try {
      await this.controller.download(model.id, { explicitUnsafeOverride: sure });
      const next = this.controller.current(), now = next.models.find(({ id }) => id === model.id);
      if (now?.installed && next.download.phase === "installed" && next.runtime.available && next.runtime.phase !== "ready") await this.open({ sure });
    } catch { /* (The shell's own state says what went wrong.) */ }
  }
  pause(): void { void this.controller.cancelDownload(); }
  /** Open the chosen model where it was left, or with a new chat. (Every chat is in the library, so a new one loses nothing.) */
  async open({ fresh = this.queued, sure = false, id = this.chosen }: { fresh?: boolean; sure?: boolean; id?: string | null } = {}): Promise<void> {
    if (!id || this.snapshot.runtime.phase === "loading") return;
    const model = this.models.find((one) => one.id === id);
    if (model && this.risky(model) && !sure) { this.chosen = id; this.asking = { what: "risk", id }; return; }
    this.chosen = id; this.asking = null; this.error = null;
    try { await this.controller.open(id, { resetSession: fresh }); this.how.onopen(); } catch { /* (As above.) */ }
  }
  async remove(id: string): Promise<void> {
    if (this.loading) return;
    const name = this.models.find((one) => one.id === id)?.name ?? "The model";
    await this.working(async () => { await this.controller.deleteModel(id); this.told = `${name} is off this device. Its chats are kept.`; }, "The model could not be removed. Close other Drowse tabs and try again.");
  }
  async discard(id: string): Promise<void> {
    if (this.loading || !this.controller.discardPartialDownload) return;
    await this.working(() => this.controller.discardPartialDownload!(id), "The kept files could not be removed. Close other Drowse tabs and try again.");
  }
  pack(id: string, pack: string, selected: boolean): void {
    try { this.controller.setOptionalPackSelected(id, pack, selected); this.error = null; } catch (error) { this.error = userFacingError(error, "That could not be changed. Try again."); }
  }
  async protect(): Promise<void> {
    if (this.busy) return;
    await this.working(async () => { const kept = await this.controller.retryPersistence(); this.refused = !kept; }, "The browser did not answer. Try again.");
  }
  private async working(run: () => Promise<void>, failed: string): Promise<void> {
    this.busy = true; this.error = null;
    try { await run(); this.asking = null; } catch (error) { this.error = userFacingError(error, failed); } finally { this.busy = false; }
  }
}

function spoken(seconds: number): string {
  if (seconds < 55) return `${Math.max(10, Math.round(seconds / 10) * 10)} seconds`;
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return minutes === 1 ? "a minute" : `${minutes} minutes`;
  const hours = Math.round(seconds / 1800) / 2;
  return hours === 1 ? "an hour" : `${hours} hours`;
}

/** The neurons that come with it and aren't here yet. */
export const neuronsToCome = (model: HostedModelOption): number => model.reading?.wanted ? Math.max(0, model.reading.total - model.reading.held) : 0;
/** The size that is still to come, its neurons with it, or what it takes up once it is here. */
export const sizeOf = (model: HostedModelOption): string => formatBytes(model.setupComplete || model.remainingDownloadBytes === 0 ? model.firstRunBytes + (model.reading?.held ?? 0) : model.remainingDownloadBytes + neuronsToCome(model));
