import { tick } from "svelte";

// What was being written, on its way to where it is gone on with: from the page that lets someone into the app, or from one
// view to the other. `typing`: the caret goes with it.
class Handover {
  given = $state(false);
  private own = { text: "", typing: false };
  private writer: (() => string) | null = null;
  give(text: string, typing = true): void { this.own = { text, typing }; this.given = true; }
  take(): { text: string; typing: boolean } { const { own } = this; this.own = { text: "", typing: false }; this.given = false; return own; }
  /** A field says what stands in it, for as long as it is on the page. */
  writes(own: () => string): () => void { this.writer = own; return () => { if (this.writer === own) this.writer = null; }; }
  /** The view changes: what is being written goes along, once the other one stands. */
  along(): void { const text = this.writer?.() ?? ""; if (text.trim()) void tick().then(() => this.give(text, false)); }
}
export const handover = new Handover();
