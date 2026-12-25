// The larger translator, as the page has it: whether it can be run here, how much of it has arrived, and whether it is wanted.
import CloserWorker from "./mind/closer.worker?worker";
import type { Asked, State, Told, Why } from "./mind/closer.worker";
import { isAppleMobileBrowser } from "../runtime/capabilities";

const KEPT = "daughter.careful";

class Careful {
  state = $state<State>("none");
  got = $state(0);
  all = $state(1_079_997_408);
  why = $state<Why | null>(null);
  /** It is a gigabyte and a half in the graphics card's memory: more than a phone's browser will hold. */
  able = $state(typeof navigator !== "undefined" && !!navigator.gpu && !isAppleMobileBrowser() && !/Android|Mobile/i.test(navigator.userAgent));
  /** The visitor chose it. That is kept from one visit to the next. */
  wanted = $state(false);
  private worker: Worker | null = null;
  private waiting = new Map<number, (lines: string[] | null) => void>();
  private count = 0;

  constructor() { try { this.wanted = localStorage.getItem(KEPT) === "on"; } catch { /* it isn't known, then */ } }
  get ready() { return this.wanted && this.state === "ready"; }

  private ask(message: Asked) {
    if (!this.worker) {
      const worker = (this.worker = new CloserWorker());
      worker.onmessage = ({ data }: MessageEvent<Told>) => {
        if ("n" in data) { this.waiting.get(data.n)?.(data.lines); this.waiting.delete(data.n); return; }
        this.state = data.state; this.got = data.got; this.all = data.all; this.why = data.why; this.able &&= data.able;
        // (Also where it was put away and is wanted again since.)
        if (data.state === "here" && this.wanted && !data.why) this.ask({ do: "open" });
      };
      worker.onerror = () => { worker.terminate(); this.worker = null; this.state = "none"; this.why = "graphics"; for (const done of this.waiting.values()) done(null); this.waiting.clear(); };
    }
    this.worker.postMessage(message);
  }
  private keep(on: boolean) { this.wanted = on; try { localStorage.setItem(KEPT, on ? "on" : "off"); } catch { /* until the page is left */ } }

  /** See what of it is here already. */
  look() { if (this.able && !this.worker) this.ask({ do: "look" }); }
  choose(on: boolean) {
    this.keep(on);
    if (!on) { if (this.state === "ready" || this.state === "opening") this.ask({ do: "close" }); }
    else if (this.state === "here") this.ask({ do: "open" });
  }
  fetch() { this.why = null; this.keep(true); this.ask({ do: "fetch" }); }
  stop() { this.ask({ do: "stop" }); }
  forget() { this.keep(false); this.ask({ do: "forget" }); }
  /** A whole verse, a line for each of its sentences; or null, if it can't just now or won't keep to them. */
  verse(lines: string[]) {
    return new Promise<string[] | null>((done) => { const n = ++this.count; this.waiting.set(n, (said) => done(said?.length === lines.length ? said : null)); this.ask({ do: "verse", n, lines }); });
  }
}
export const careful = new Careful();
