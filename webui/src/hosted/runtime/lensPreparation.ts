// A word's reading, made quick before anyone asks for one. An install leaves most of a model's lens layers for the
// first reading that needs them, and that reading goes through all of them: this fetches the missing files while
// nothing is being written, then puts their matrices on the GPU. `startPreparation("lens", { operation: "fetch" })`
// starts it, `preparationStatus("lens")` follows it and `cancelPreparation("lens")` ends it. A word read before the
// files are here waits for the same fetch (`fetched`).
import type { PreparationStatusJSON } from "../../lib/types";
import type { CatalogFile, CatalogInstrumentPack } from "../../lib/runtime/contracts";
import type { BrowserReadAhead } from "./modelBackend";

export interface LensFiles {
  readonly missing: readonly { readonly pack: CatalogInstrumentPack; readonly file: CatalogFile }[];
  readonly totalBytes: number;
}

export interface LensPreparationPorts {
  /** The layer files a word's reading and its units go through, the lenses' first, and those of them
   *  not on the device. */
  files(): Promise<LensFiles>;
  /** Fetch files of one pack into its install; aborted, it leaves what came for the next try. */
  fetch(
    pack: CatalogInstrumentPack,
    files: readonly CatalogFile[],
    signal: AbortSignal,
    onBytes: (received: number) => void,
  ): Promise<void>;
  readAhead(): BrowserReadAhead | null;
  /** Run `work` between two commands; aborted while it waits, it is not run. */
  turn(signal: AbortSignal, work: () => Promise<void>): Promise<void>;
  /** Whether a reply, a fit, a download or a request has the model. */
  busy(): boolean;
}

/** Files fetched at once: a reply that starts pauses no more than these. */
const FETCH_FILES = 4;
/** Matrices put on the device between two looks at whether it is wanted. */
const LOAD_MATRICES = 4;
const BUSY_POLL_MS = 200;

const IDLE: PreparationStatusJSON = Object.freeze({
  state: "idle",
  operation: null,
  progress: null,
  message: null,
  error: null,
  started_at: null,
  finished_at: null,
  cancellable: false,
});

interface Job {
  status: PreparationStatusJSON;
  readonly controller: AbortController;
  /** Settles when the files are on the device, or will not be. */
  readonly fetched: Promise<void>;
  /** The same, with the units' files. */
  readonly whole: Promise<void>;
  readonly settled: Promise<void>;
}

export class LensPreparation {
  private job: Job | null = null;
  private transfer: AbortController | null = null;
  private readonly followers = new Set<(status: PreparationStatusJSON) => void>();

  constructor(private readonly ports: LensPreparationPorts) {}

  status(): PreparationStatusJSON {
    return this.job?.status ?? IDLE;
  }

  start(): PreparationStatusJSON {
    if (this.status().state !== "running") this.run();
    return this.status();
  }

  cancel(): PreparationStatusJSON {
    if (this.status().state !== "running") {
      return { ...IDLE, message: "No preparation is running. Pause an active download from Model settings" };
    }
    this.job!.controller.abort();
    this.transfer?.abort();
    return this.status();
  }

  /** Stop the transfer that is running; it goes on once `busy` is over. */
  pause(): void {
    this.transfer?.abort();
  }

  /** End the job and wait until it has let go of the model. */
  async stop(): Promise<void> {
    const { job } = this;
    if (job === null) return;
    job.controller.abort();
    this.transfer?.abort();
    await job.settled;
    this.job = null;
  }

  /** Resolves once every file a word's reading needs is on the device; `whole`, once the units' are too. */
  async fetched(follow: (status: PreparationStatusJSON) => void, whole = false): Promise<void> {
    this.start();
    this.followers.add(follow);
    follow(this.status());
    try {
      await (whole ? this.job!.whole : this.job!.fetched);
    } finally {
      this.followers.delete(follow);
    }
  }

  private run(): void {
    const controller = new AbortController();
    const { signal } = controller;
    let files!: { resolve(): void; reject(error: unknown): void };
    const fetched = new Promise<void>((resolve, reject) => { files = { resolve, reject }; });
    fetched.catch(() => undefined);
    let all!: { resolve(): void; reject(error: unknown): void };
    const whole = new Promise<void>((resolve, reject) => { all = { resolve, reject }; });
    whole.catch(() => undefined);
    const report = (change: Partial<PreparationStatusJSON>) => {
      job.status = { ...job.status, ...change };
      for (const follow of this.followers) follow(job.status);
    };
    const free = async () => {
      signal.throwIfAborted();
      while (this.ports.busy()) {
        await new Promise((resolve) => setTimeout(resolve, BUSY_POLL_MS));
        signal.throwIfAborted();
      }
    };
    const work = async () => {
      for (;;) {
        await free();
        const { missing, totalBytes } = await this.ports.files();
        if (!missing.some(({ pack }) => pack.kind !== "units")) files.resolve();
        if (missing.length === 0) { all.resolve(); break; }
        if (this.ports.busy()) continue;
        const ready = totalBytes - missing.reduce((sum, { file }) => sum + file.bytes, 0);
        const { pack } = missing[0];
        const batch = missing.filter((entry) => entry.pack === pack).slice(0, FETCH_FILES).map((entry) => entry.file);
        const progress = (received: number) => report({
          progress: { current: Math.min(totalBytes, ready + received), total: totalBytes, unit: "bytes" },
          message: "Downloading the lenses",
        });
        progress(0);
        const transfer = this.transfer = new AbortController();
        try {
          await this.ports.fetch(pack, batch, transfer.signal, progress);
        } catch (error) {
          signal.throwIfAborted();
          if (!transfer.signal.aborted) throw error;
          report({ message: "Waiting for the model to be free" });
        } finally {
          this.transfer = null;
        }
      }
      for (;;) {
        await free();
        const step = await this.ports.readAhead()?.prepare(LOAD_MATRICES);
        if (step === undefined || step.total === 0) return;
        report({ progress: { current: step.loaded, total: step.total, unit: "matrices" }, message: "Loading the lenses" });
        if (step.loaded === step.total) break;
      }
      await free();
      await this.ports.turn(signal, async () => this.ports.readAhead()?.warm());
    };
    const settled = Promise.resolve().then(work).then(
      () => report({ state: "done", message: "The lenses are ready", finished_at: Date.now() / 1000, cancellable: false }),
      (error: unknown) => {
        const cancelled = signal.aborted;
        const why = cancelled
          ? Object.assign(new Error("The lens download was cancelled"), { code: "LENS_PREPARATION_CANCELLED", status: 409, recoverable: true })
          : error;
        files.reject(why);
        all.reject(why);
        report({
          state: cancelled ? "done" : "error",
          message: cancelled ? "cancelled" : "The lenses could not be prepared",
          error: cancelled ? null : error instanceof Error ? error.message : String(error),
          finished_at: Date.now() / 1000,
          cancellable: false,
        });
      },
    );
    const job: Job = {
      status: {
        ...IDLE,
        state: "running",
        operation: "fetch",
        message: "Preparing the lenses",
        started_at: Date.now() / 1000,
        cancellable: true,
      },
      controller,
      fetched,
      whole,
      settled,
    };
    this.job = job;
  }
}
