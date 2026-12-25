// Between Daughter's characters and English. Its commonest sentences are in a list (data/sayings.json), put right by hand. Any
// other goes to a translator: at first to the interpreter, which comes with the page, and once it has arrived to one that was
// Mozilla's and was trained further on its verses, when whatever is being shown is translated again. English goes to its
// characters the same way (mind/listen.ts), by a third that is sent for when someone is about to write.
import { SvelteMap } from "svelte/reactivity";
import InterpreterWorker from "./mind/interpreter.worker?worker";
import small from "./data/interpreter.mind?url";
import back from "./data/translator.mind?url";
import into from "./data/listener.mind?url";
import sayings from "./data/sayings.json";
import { careful } from "./careful.svelte";
import { BREAK, LETTERS, STOP, isMark } from "./mind/letters";
import { english, gloss } from "./neurons";
import type { Said } from "./mind/interpreter.worker";
import type { Heard } from "./mind/listen";
import type { Said as Translated } from "./mind/translator";

/** How good a translation is: a word for each character, the interpreter's, or the translator's. */
const WORDS = 0, PHRASES = 1, SENTENCES = 2;
/** How many sentences are translated at a time. */
const FEW = 6;
/** What a question begins with, in English. */
const ASKS = /^(Do|Does|Did|Are|Is|Am|Was|Were|Has|Will|Would|Can|Could|Shall|Who|Whose|Why|Where|What) /;
/** One that does, where the translator now and then has it do: "Do the moon have me?" */
const DOES = /^Do (?=(?:she|he|it|spring|summer|autumn|winter|(?:the|my|your|her|his) (?:moon|wind|spring|summer|autumn|winter|night|snow|rain|heart|dream|song|flower|lamp|year|child|daughter|mother|voice|name|sky|light)) )/;
/** "I forgot me": what it does to itself is said of myself. (Not "I let me", "am I still me", nor "I know you love me".) */
const SOON = "also|still|just|only|truly|really|even|once|always|often|never|don’t|didn’t|can’t|won’t", SELF = new RegExp(`\\bI((?: (?:${SOON}|will|would|can|could|have|had|do|did))* (?!(?:${SOON}|let|for|to|of|at|with|am|was|and|or|but|say|said)\\b)[a-z]+(?: (?:of|to|for|about|at|with))?) me(?![\\w’])(?! (?:to|a|the|your|you|that|what|who|and)\\b)`, "g");
const KEPT = "daughter.english", known = sayings as Record<string, string>;
/** A sentence in English, and for each of its words the characters it was made from: their places in the sentence, and how much each
 * had to do with it (0 to 1), the first the most. */
interface Sense { line: string; from: readonly (readonly (readonly [at: number, share: number])[])[] }
type Asked = Said extends infer One ? One extends { n: number } ? Omit<One, "n"> : never : never;

class Tongue {
  /** Whether the page shows English beside what it wrote: unless the visitor turned that off, or reads Chinese by their browser. */
  english = $state(true);
  /** Neither translator could be fetched, and there is only a word for each character. */
  lost = $state(false);
  /** The best there is just now. */
  private best = $state(WORDS);
  private said = new SvelteMap<string, Sense & { by: number }>();
  private asked = new Map<string, number>();
  /** What waits to be translated: what was asked for at one time together, in the order it is read in. */
  private queue: string[][] = [];
  private now: string[] | null = null;
  private worker: Worker | null = null;
  private waiting = new Map<number, { done: (answer: never) => void; failed: (error: Error) => void }>();
  private count = 0;
  private opening: Promise<void> | null = null;
  private sending: Promise<void> | null = null;
  private hearing: Promise<void> | null = null;
  /** Rises when it comes to hear English better, for a line that is being written to be heard again. */
  ears = $state(0);

  constructor() {
    let kept: string | null = null;
    try { kept = localStorage.getItem(KEPT); } catch { /* it isn't known, then */ }
    this.english = kept ? kept !== "off" : !/^zh\b/i.test(navigator.language);
  }
  show(on: boolean) { this.english = on; try { localStorage.setItem(KEPT, on ? "on" : "off"); } catch { /* until the page is left */ } }

  private ask<T>(message: Asked) {
    if (!this.worker) {
      const worker = (this.worker = new InterpreterWorker());
      worker.onmessage = ({ data }: MessageEvent<{ n: number; answer?: never; failed?: string }>) => { const one = this.waiting.get(data.n); this.waiting.delete(data.n); if (data.failed === undefined) one?.done(data.answer!); else one?.failed(new Error(data.failed)); };
      worker.onerror = () => { for (const one of this.waiting.values()) one.failed(new Error("The translators' thread stopped")); this.waiting.clear(); worker.terminate(); this.worker = null; this.opening = this.sending = this.hearing = null; this.best = WORDS; };
    }
    return new Promise<T>((done, failed) => { const n = ++this.count; this.waiting.set(n, { done: done as never, failed }); this.worker!.postMessage({ n, ...message }); });
  }
  private url(file: string) { return new URL(file, location.href).href; }
  /** Send for the interpreter. */
  open() {
    return (this.opening ??= (async () => {
      this.lost = false;
      try { await this.ask<null>({ small: this.url(small) }); this.best = Math.max(this.best, PHRASES); } catch (error) { this.opening = null; this.lost = this.best === WORDS; throw error; }
    })());
  }
  /** Have both sent for, once nothing else is waiting to arrive. */
  async prepare() {
    try { await this.open(); this.send(); } catch { /* it is tried again when there is something to say */ }
    if (careful.wanted) careful.look();
  }
  /** The others are eight times the size, and aren't sent for where a visitor has asked for less to be sent. */
  private get sparing() { return (navigator as { connection?: { saveData?: boolean } }).connection?.saveData || typeof DecompressionStream === "undefined"; }
  private send() {
    if (this.sending || this.sparing) return;
    this.sending = this.ask<null>({ back: this.url(back) }).then(() => { this.best = SENTENCES; this.lost = false; }, () => { setTimeout(() => { this.sending = null; }, 20_000); });
  }

  /** A sentence of its as it is known here: without what ends it, unless it asks something. */
  private key(ids: readonly number[]) { return ids.filter((id) => id !== BREAK).map((id) => LETTERS[id]).join("").replace(/^[。？！，\s]+/, "").replace(/[。！，\s]+$/, ""); }
  /** What the larger translator made of the sentences of verses it has read, and the verses it has been given. */
  private read = new SvelteMap<string, string>();
  private given = new Set<string>();
  /** A verse is being looked at: if the visitor chose that translator, and it is there, have it read the whole. */
  async verse(sentences: (readonly number[])[]) {
    const keys = sentences.map((ids) => this.key(ids)).filter((key) => /[^？，\s]/.test(key)), verse = keys.join("\n");
    if (!careful.ready || !verse || this.given.has(verse)) return;
    this.given.add(verse);
    const lines = await careful.verse(keys.map((key) => key + (key.endsWith("？") ? "" : LETTERS[STOP])));
    if (lines) keys.forEach((key, i) => this.read.set(key, this.set(lines[i]))); else this.given.delete(verse);
  }
  /** The same with where each of its words comes from. Where the translator didn't say (a phrase from the list), it is told by what the
   * characters mean, or by how far along each word stands. */
  sense(ids: readonly number[]): Sense {
    const line = this.say(ids), key = this.key(ids), had = this.said.get(key), lead = ids.findIndex((id) => !isMark(id)), words = line.split(" "), were = had?.line.split(" ") ?? [];
    // (One put right by hand often differs in a word or two only, and those stand where the others stood.)
    const alike = words.length === were.length && words.filter((word, k) => word === were[k]).length * 2 > words.length, known_ = `${line} ${key} ${lead} ${alike && had!.by}`, kept = this.senses.get(known_);
    if (kept) return kept;
    const from = alike ? had!.from : this.guess(line, key), made: Sense = { line, from: from.map((of) => of.map(([at, share]) => [at + lead, share] as const)) };
    this.senses.set(known_, made);
    return made;
  }
  private senses = new Map<string, Sense>();
  private guess(line: string, key: string): Sense["from"] {
    const letters = [...key], words = line.split(" "), real = letters.flatMap((letter, at) => (/[？！，\s]/.test(letter) ? [] : [at])), stem = (word: string) => word.toLowerCase().replace(/[^a-z]/g, "").slice(0, 4);
    const means = letters.map((letter) => (gloss(letter)?.[1] ?? "").split(/[ ,/]+/).map(stem).filter(Boolean));
    return words.map((word, k) => { const own = stem(word), found = own ? real.filter((at) => means[at].includes(own)) : []; return (found.length ? found : [real[Math.min(real.length - 1, Math.floor(((k + 0.5) / words.length) * real.length))]]).filter((at) => at !== undefined).map((at) => [at, 0.5] as const); });
  }
  /** What a neuron is labelled, in English alone where that is wanted. */
  label(text: string) { return this.english ? english(text) : text; }
  /** Until these sentences are in English, or for as long as it may take, in ms. */
  async ready(all: readonly (readonly number[])[], ms: number) { for (const until = performance.now() + ms; performance.now() < until && all.some((ids) => ids.some((id) => !isMark(id)) && !this.say(ids)); ) await new Promise((on) => setTimeout(on, 16)); }
  /** A sentence of its verse in English, as far as that has been worked out; empty until it has. */
  say(ids: readonly number[]): string {
    const { best } = this, key = this.key(ids), read = careful.wanted && this.read.get(key);
    if (!/[^？，\s]/.test(key)) return "";
    if (read) return read;
    // (One from the list is translated as well, for where each of its words comes from, by the one that can tell.)
    const listed = known[key], had = this.said.get(key);
    if ((!had || had.by < best) && (!listed || best === SENTENCES)) this.want(key, best);
    return listed ? this.set(listed) : had?.line ?? (this.lost ? this.set(this.words(key)) : "");
  }
  /** The same, without sending for a translator if none is here: for what isn't being read in English just now. */
  hint(ids: readonly number[]): string { return this.best > WORDS ? this.say(ids) : ""; }
  /** What a phrase comes to that breaks off: as the list has it, or as the interpreter does, for the other makes a whole sentence of
   * whatever it is given. (One that ends in 的 goes with what follows: "your", where the list has "yours".) */
  part(ids: readonly number[]): string {
    const key = this.key(ids), had = (key.endsWith("的") ? undefined : known[key]) ?? this.parts.get(key);
    if (had === undefined && this.best > WORDS && !this.begun.has(key)) {
      this.begun.add(key);
      queueMicrotask(() => void this.ask<string[]>({ phrases: [Array.from(key, (letter) => LETTERS.indexOf(letter))] }).then(([one]) => one, () => "").then((one) => { this.parts.set(key, one); }));
    }
    return this.set(had || (had === "" || this.lost ? this.words(key) : "")).replace(/[.?!,]+$/, "");
  }
  private parts = new SvelteMap<string, string>();
  private begun = new Set<string>();
  /** As a line of a page: a capital, one kind of apostrophe, no full stop, and a mark if it asks something (Daughter leaves that
   * out as often as not). */
  private set(line: string) {
    const text = line.replaceAll("'", "’").replace(/\bi\b/g, "I").replace(SELF, "I$1 myself").replace(/\s*[.。,]+$/, "").trim(), one = (text.charAt(0).toUpperCase() + text.slice(1)).replace(DOES, "Does ");
    return ASKS.test(one) && !/[?!…]$/.test(one) ? `${one}?` : one;
  }
  private want(key: string, by: number) {
    if ((this.asked.get(key) ?? -1) >= by) return;
    this.asked.set(key, by);
    if (!this.now) { this.queue.push((this.now = [])); queueMicrotask(() => { this.now = null; }); }
    this.now.push(key);
    if (!this.working) { this.working = true; queueMicrotask(() => void this.work()); }
  }
  /** A word for each character, where there is nothing better. */
  private words(key: string) { return Array.from(key, (letter) => (letter === "，" ? "," : gloss(letter)?.[1] ?? "")).filter((word) => word && !/^(stop|comma|[?!])$/.test(word)).join(" ").replaceAll(" ,", ","); }
  private phrases(key: string) { return key.split(/[，\s]+/).filter((phrase) => phrase && phrase !== "？"); }
  private working = false;
  /** The next few: of what was asked for last, since that is what is being looked at, from its beginning on. */
  private next() {
    const keys: string[] = [];
    while (keys.length < FEW && this.queue.length) { const last = this.queue.at(-1)!; keys.push(...last.splice(0, FEW - keys.length)); if (!last.length) { this.queue.pop(); if (last === this.now) this.now = null; } }
    return keys;
  }
  private async work() {
    while (this.queue.length) {
      const keys = this.next();
      try {
        await (this.best === SENTENCES ? null : this.open());
        this.send();
        const by = this.best;
        if (by === SENTENCES) (await this.ask<Translated[]>({ sentences: keys.map((key) => key + (key.endsWith("？") ? "" : LETTERS[STOP])) })).forEach(({ text, from }, i) => { const line = this.set(text || this.words(keys[i])); this.said.set(keys[i], { line, from: text && line.split(" ").length === from.length ? from : this.guess(line, keys[i]), by }); });
        else {
          const cut = keys.map((key) => this.phrases(key)), said = await this.ask<string[]>({ phrases: cut.flat().map((phrase) => Array.from(phrase, (letter) => LETTERS.indexOf(letter))) });
          let n = 0;
          keys.forEach((key, i) => { const line = cut[i].map((phrase) => { const one = said[n++]; return known[phrase] ?? (one || this.words(phrase)); }).join(", "), set = this.set(line); this.said.set(key, { line: set, from: this.guess(set, key), by }); });
        }
      } catch { for (const key of keys) this.asked.delete(key); if (this.lost) { for (const key of this.queue.splice(0).flat()) this.asked.delete(key); } }
    }
    this.working = false;
  }
  /** Someone is about to write: send for the one that puts English into its characters. */
  async listen() {
    try { await this.open(); } catch { return; }
    this.send();
    if (!this.sparing) this.hearing ??= this.ask<null>({ into: this.url(into) }).then(() => { this.ears += 1; }, () => { setTimeout(() => { this.hearing = null; }, 20_000); });
  }
  /** Until it hears as well as it will, or for as long as anyone would wait. */
  async attend() { if (this.hearing && !this.ears) await Promise.race([this.hearing, new Promise((done) => setTimeout(done, 3000))]); }
  /** What a visitor wrote in English, in its characters. */
  async chinese(text: string) { await this.open(); return this.ask<Heard>({ chinese: text }); }
}
export const tongue = new Tongue();
