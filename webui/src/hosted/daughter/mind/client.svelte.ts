// The page's side of Daughter's thread: what it is asked, and how much of it has arrived.
import MindWorker from "./mind.worker?worker";
import attention from "../data/attention.mind?url";
import weights from "../data/daughter.mind?url";
import type { Asked, Reading, Ribbon, Verse, Way, Written } from "./writer";
import type { Question } from "./mind.worker";

type Waiting = { done: (answer: never) => void; failed: (error: Error) => void };

class Client {
  /** How much of its weights are here, 0 to 1. */
  arrived = $state(0);
  /** It is awake. */
  ready = $state(false);
  /** It couldn't be fetched. */
  lost = $state(false);
  private worker: Worker | null = null;
  private waiting = new Map<number, Waiting>();
  private asked = 0;
  private opening: Promise<void> | null = null;
  /** Its leaves, the neurons of its attention, come once it is awake; it does without them if they don't. */
  private leafing: Promise<void> | null = null;

  /** Fetch it, once; after a failure, again. */
  open() {
    return (this.opening ??= (async () => {
      this.lost = false;
      this.worker ??= this.start();
      try {
        await this.ask<void>({ kind: "open", url: new URL(weights, location.href).href });
        this.arrived = 1;
        this.ready = true;
        void this.leaf();
      } catch (error) {
        this.opening = null;
        this.arrived = 0;
        this.lost = true;
        throw error;
      }
    })());
  }
  private leaf() { return (this.leafing ??= this.ask<void>({ kind: "leaf", url: new URL(attention, location.href).href }).catch(() => { this.leafing = null; })); }
  private start() {
    const worker = new MindWorker();
    worker.onmessage = ({ data }: MessageEvent<{ arrived?: number; n: number; answer?: never; failed?: string }>) => {
      if (data.arrived !== undefined) { this.arrived = Math.max(this.arrived, data.arrived); return; }
      const one = this.waiting.get(data.n);
      this.waiting.delete(data.n);
      if (data.failed === undefined) one?.done(data.answer!); else one?.failed(new Error(data.failed));
    };
    // (A thread that couldn't start answers nothing: whatever waits on it is told.)
    worker.onerror = () => { for (const one of this.waiting.values()) one.failed(new Error("Daughter's thread stopped")); this.waiting.clear(); this.worker = null; };
    return worker;
  }
  private ask<T>(question: Question) {
    return new Promise<T>((done, failed) => {
      const n = ++this.asked;
      this.waiting.set(n, { done: done as Waiting["done"], failed });
      this.worker!.postMessage({ n, question });
    });
  }
  /** (What needs its leaves waits for them.) */
  private async once<T>(question: Question, leaves = false) {
    await this.open();
    if (leaves || "ribbons" in question && question.ribbons?.some(({ n }) => n >= 256)) await this.leaf();
    return this.ask<T>(question);
  }

  reply(asked: Asked) { return this.once<Verse[]>({ kind: "reply", ...asked }); }
  traced(after: number[], said: number[], ribbons?: Ribbon[]) { return this.once<Written>({ kind: "traced", after, said, ribbons }); }
  read(ids: number[], at: number, ribbons?: Ribbon[]) { return this.once<Reading>({ kind: "read", ids, at, ribbons }, true); }
  ways(from: Pick<Asked, "ids" | "wind" | "seed" | "ribbons">, count: number, own: number) { return this.once<Way[]>({ kind: "ways", ...from, count, own }); }
}
export const daughter = new Client();
