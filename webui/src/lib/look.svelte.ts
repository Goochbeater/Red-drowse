// How the pictures are drawn: in light, or in plain lines, which are easier to tell apart for someone who doesn't see well
// or wants less going on. Whoever has asked their system for more contrast starts with plain lines.
export type Look = "light" | "plain";
export const LOOK_STORAGE_KEY = "drowse.look";
export const LOOKS: { value: Look; label: string }[] = [{ value: "light", label: "Immersive" }, { value: "plain", label: "Minimal" }];

class Looks {
  chosen = $state<Look | null>(null);
  asked = $state(false);
  readonly now = $derived<Look>(this.chosen ?? (this.asked ? "plain" : "light"));
  readonly plain = $derived(this.now === "plain");
  #heard = new Set<(plain: boolean) => void>();

  set(next: Look): void {
    this.chosen = next;
    try { localStorage.setItem(LOOK_STORAGE_KEY, next); } catch { /* (It is kept for this visit only.) */ }
    this.#show();
  }
  /** Tell something outside of any component when it changes. */
  heard(tell: (plain: boolean) => void): () => void { this.#heard.add(tell); return () => { this.#heard.delete(tell); }; }
  #show(): void { document.documentElement.dataset.look = this.now; for (const tell of this.#heard) tell(this.plain); }

  start(): void {
    let kept: string | null = null;
    try { kept = localStorage.getItem(LOOK_STORAGE_KEY); } catch { /* (Nothing was kept.) */ }
    const more = matchMedia("(prefers-contrast: more), (forced-colors: active)");
    if (kept === "light" || kept === "plain") this.chosen = kept;
    this.asked = more.matches;
    more.addEventListener("change", () => { this.asked = more.matches; this.#show(); });
    this.#show();
  }
}
export const look = new Looks();
