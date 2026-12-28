// The lens at every layer of a reply's positions, read in runs as they come into view and kept until the setting changes.
// One run at a time: the engine does one thing at once, and what is looked at is never behind what is not.
import { SvelteMap } from "svelte/reactivity";
import { RUN, nextRun, runOf, type Density, type Shade } from "../lensGrid";
import type { LensFamily, LensSite } from "../lensRoom";
import type { LensGridJSON, LensGridTrack } from "../runtime/contracts";
import { apiInstruments } from "../runtime/services";
import { readingError } from "../runtime/userFacingError";
import { genStatus } from "./chat.svelte";

export interface GridSetting { nodeId: string; /** How many tokens it has (a reply continued is read again). */ tokens: number; family: LensFamily; site: LensSite; steered: boolean; raw: boolean }
export interface Shape { total: number; prompt: number; layers: LensGridJSON["layers"]; unit: string; source: string | null; steering: string | null }
export interface Run { grid: LensGridJSON; /** Watched tokens read so far, by id. */ tracks: ReadonlyMap<number, LensGridTrack> }

/** Tokens read a cell. */
const DEEP = 6;
/** Once a run takes longer than this, only what is in view is read. */
const QUICK = 1200;

class LensGridStore {
  shape = $state.raw<Shape | null>(null);
  readonly runs = new SvelteMap<number, Run>();
  error = $state<string | null>(null);
  /** Watched tokens, in the order they were asked for. */
  watched = $state.raw<readonly { id: number; text: string }[]>([]);
  busy = $state(false);
  #setting: GridSetting | null = null;
  #key = "";
  #view: readonly [number, number] = [0, RUN - 1];
  #took = 0;
  #rests = true;

  /** Read `setting`; what was read of another is dropped. */
  open(setting: GridSetting | null): void {
    this.#rests = false;
    const key = setting ? JSON.stringify(setting) : "";
    if (key !== this.#key) {
      this.#key = key;
      this.#setting = setting;
      this.runs.clear();
      this.shape = null;
      this.error = null;
    }
    this.#next();
  }

  /** Nobody is looking. */
  rest(): void { this.#rests = true; }

  /** The positions in view. */
  see(from: number, to: number): void {
    if (from === this.#view[0] && to === this.#view[1]) return;
    this.#view = [from, to];
    this.#next();
  }

  watch(id: number, text: string): void {
    if (this.watched.some((one) => one.id === id)) return;
    this.watched = [...this.watched, { id, text }].slice(-8);
    this.#next();
  }
  unwatch(id: number): void { this.watched = this.watched.filter((one) => one.id !== id); }

  again(): void { this.error = null; this.#next(); }

  at(position: number): { run: Run; column: number } | null {
    const run = this.runs.get(runOf(position)), column = position - (run?.grid.columns[0]?.position ?? 0);
    return run && column >= 0 && column < run.grid.columns.length ? { run, column } : null;
  }

  #has = (run: number): boolean => { const held = this.runs.get(run); return held !== undefined && this.watched.every(({ id }) => held.tracks.has(id)); };

  #next(): void {
    const setting = this.#setting;
    if (this.busy || this.#rests || !setting || this.error !== null || genStatus.active) return;
    const run = this.shape === null ? runOf(Math.max(0, this.#view[0])) : nextRun(this.#has, this.shape.total, this.#view, this.#took > QUICK ? 0 : Math.ceil(this.shape.total / RUN));
    if (run !== null) void this.#read(this.shape === null ? 0 : run, setting, this.#key);
  }

  async #read(run: number, { nodeId, tokens: _, ...options }: GridSetting, key: string): Promise<void> {
    const held = this.runs.get(run), missing = this.watched.filter(({ id }) => !held?.tracks.has(id)).map(({ id }) => id), from = performance.now();
    this.busy = true;
    try {
      const start = run * RUN, grid = await apiInstruments.lensGrid!(nodeId, { ...options, start, stop: Math.min(start + RUN, this.shape?.total ?? start + RUN), k: held ? 1 : DEEP, ...(missing.length ? { watch: missing } : {}) });
      if (this.#key !== key) return;
      this.#took = performance.now() - from;
      this.shape ??= { total: grid.total, prompt: grid.prompt_length, layers: grid.layers, unit: grid.unit, source: grid.source, steering: grid.steering };
      const tracks = new Map(held?.tracks);
      for (const track of grid.watch) tracks.set(track.token_id, track);
      this.runs.set(run, { grid: held?.grid ?? grid, tracks });
    } catch (error) {
      if (this.#key === key) this.error = readingError(error, "The lens could not be read here.");
    } finally {
      this.busy = false;
      this.#next();
    }
  }
}

export const lensGrid = new LensGridStore();
/** How the room is set, kept from one visit to the next. */
export const lensView = $state<{ family: LensFamily; site: LensSite; density: Density; shade: Shade; words: boolean; steered: boolean; both: boolean; /** How many steps back what led to a box is followed. */ steps: number }>({ family: "R", site: "out", density: "words", shade: "top", words: true, steered: true, both: false, steps: 3 });
