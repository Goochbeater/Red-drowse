// A graphics card that takes its context away once has had a bad moment. One that does it again and again is out of
// memory or has a driver that can't cope, and asking it for another canvas each time only ends with the page being killed.
// So the losses are written down, and a device that keeps losing draws in plain lines for a while.

/** How long a loss is remembered, in ms. */
export const REMEMBERED = 10 * 60_000;
/** This many losses within that time and no more light is asked for. */
export const LIMIT = 2;
/** Losses closer together than this are one and the same: a card that resets takes every canvas on the page with it. */
export const TOGETHER = 3_000;
export const LOSSES_STORAGE_KEY = "drowse.graphics.losses";

export interface Store { getItem(key: string): string | null; setItem(key: string, value: string): void; removeItem(key: string): void }

const kept = (): Store | null => { try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; } };

export class Guard {
  /** (Where nothing can be written down they are held for this visit.) */
  #held: number[] = [];
  #heard = new Set<() => void>();
  constructor(private readonly store: () => Store | null = kept, private readonly now: () => number = () => Date.now()) {}

  /** The losses that are still remembered, oldest first. */
  losses(): number[] {
    let written = this.#held;
    try {
      const raw = this.store()?.getItem(LOSSES_STORAGE_KEY);
      if (raw) written = JSON.parse(raw) as number[];
    } catch { /* (What was held is as good.) */ }
    const since = this.now() - REMEMBERED;
    return Array.isArray(written) ? written.filter((at) => Number.isFinite(at) && at > since) : [];
  }

  #write(losses: number[]): void {
    this.#held = losses;
    try { if (losses.length) this.store()?.setItem(LOSSES_STORAGE_KEY, JSON.stringify(losses)); else this.store()?.removeItem(LOSSES_STORAGE_KEY); } catch { /* (Held for this visit only.) */ }
  }

  /** The graphics card was taken away. Whether it is now to be left alone. */
  lost(): boolean {
    const losses = this.losses(), last = losses.at(-1), now = this.now();
    if (last !== undefined && now - last < TOGETHER) return this.safe;
    this.#write([...losses, now].slice(-8));
    for (const tell of this.#heard) tell();
    return this.safe;
  }

  /** Light is not to be drawn, for the time being. */
  get safe(): boolean { return this.losses().length >= LIMIT; }

  /** Try light again, at the person's asking. */
  forget(): void { this.#write([]); for (const tell of this.#heard) tell(); }

  /** Told when a loss is written down or forgotten. */
  heard(tell: () => void): () => void { this.#heard.add(tell); return () => { this.#heard.delete(tell); }; }
}

export const guard = new Guard();
