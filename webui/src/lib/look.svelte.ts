// How the pictures are drawn: in light, or in plain lines, which are easier to tell apart for someone who doesn't see well
// or wants less going on. Everything opens in light; Settings is where it is changed.
export type Look = "light" | "plain";
export const LOOK_STORAGE_KEY = "drowse.look";
export const LOOKS: { value: Look; label: string }[] = [{ value: "light", label: "Immersive" }, { value: "plain", label: "Minimal" }];

class Looks {
  now = $state<Look>("light");
  readonly plain = $derived(this.now === "plain");
  #heard = new Set<(plain: boolean) => void>();

  set(next: Look): void {
    this.now = next;
    try { localStorage.setItem(LOOK_STORAGE_KEY, next); } catch { /* (It is kept for this visit only.) */ }
    this.#show();
  }
  /** Tell something outside of any component when it changes. */
  heard(tell: (plain: boolean) => void): () => void { this.#heard.add(tell); return () => { this.#heard.delete(tell); }; }
  #show(): void { document.documentElement.dataset.look = this.now; for (const tell of this.#heard) tell(this.plain); }

  start(): void {
    let kept: string | null = null;
    try { kept = localStorage.getItem(LOOK_STORAGE_KEY); } catch { /* (Nothing was kept.) */ }
    if (kept === "light" || kept === "plain") this.now = kept;
    this.#show();
  }
}
export const look = new Looks();
