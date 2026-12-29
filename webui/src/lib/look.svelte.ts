// How the pictures are drawn: in light, or in plain lines, which are easier to tell apart for someone who doesn't see well
// or wants less going on. Everything opens in light; Settings is where it is changed.
export type Look = "light" | "plain";
export const LOOK_STORAGE_KEY = "drowse.look";
/** How bright the light may be, from 0 to 1. */
export const LIGHT_STORAGE_KEY = "drowse.light", DIMMEST = 0.2;
export const LOOKS: { value: Look; label: string }[] = [{ value: "light", label: "Immersive" }, { value: "plain", label: "Minimal" }];

class Looks {
  now = $state<Look>("light");
  readonly plain = $derived(this.now === "plain");
  /** How bright light is drawn, of what it could be. (The pictures take it from the page's `--light`, and what they light from here.) */
  light = $state(1);
  #heard = new Set<(plain: boolean) => void>();
  #shone = new Set<() => void>();

  set(next: Look): void {
    this.now = next;
    try { localStorage.setItem(LOOK_STORAGE_KEY, next); } catch { /* (It is kept for this visit only.) */ }
    this.#show();
  }
  shine(next: number): void {
    this.light = Math.min(1, Math.max(DIMMEST, next));
    try { localStorage.setItem(LIGHT_STORAGE_KEY, String(this.light)); } catch { /* (As above.) */ }
    this.#show();
    for (const tell of this.#shone) tell();
  }
  /** The same for how bright it is. */
  shone(tell: () => void): () => void { this.#shone.add(tell); return () => { this.#shone.delete(tell); }; }
  /** Tell something outside of any component when it changes. */
  heard(tell: (plain: boolean) => void): () => void { this.#heard.add(tell); return () => { this.#heard.delete(tell); }; }
  #show(): void { document.documentElement.dataset.look = this.now; document.documentElement.style.setProperty("--light", String(this.plain ? 1 : this.light)); for (const tell of this.#heard) tell(this.plain); }

  start(): void {
    let kept: string | null = null;
    try { kept = localStorage.getItem(LOOK_STORAGE_KEY); } catch { /* (Nothing was kept.) */ }
    if (kept === "light" || kept === "plain") this.now = kept;
    let light = NaN;
    try { light = Number.parseFloat(localStorage.getItem(LIGHT_STORAGE_KEY) ?? ""); } catch { /* (As above.) */ }
    if (light >= DIMMEST && light <= 1) this.light = light;
    this.#show();
  }
}
export const look = new Looks();
