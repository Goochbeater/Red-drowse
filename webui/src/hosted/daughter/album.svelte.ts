// What is put on the picture of a poem, which the visitor chooses once.
const KEPT = "daughter.picture";
class Album {
  /** Its English, unless the page has none either. */
  english = $state<boolean | null>(null);
  /** Where it is from. */
  address = $state(true);
  constructor() {
    try { const kept = JSON.parse(localStorage.getItem(KEPT) ?? "{}") as { english?: boolean | null; address?: boolean } | null; this.english = kept?.english ?? null; this.address = kept?.address ?? true; } catch { /* as it comes */ }
  }
  set(how: Partial<Pick<Album, "english" | "address">>) { Object.assign(this, how); try { localStorage.setItem(KEPT, JSON.stringify({ english: this.english, address: this.address })); } catch { /* until the page is left */ } }
}
export const album = new Album();
