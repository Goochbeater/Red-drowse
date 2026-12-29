// The way from the page to the loom and back. The text is the same in both, so its words go from where they stand in the
// one to where they stand in the other: each is seen once at every moment, and it is never gone. What only one of the
// two has comes and goes by itself (panels/simple/SimpleWorkbench).
import { reducedMotion } from "@stdlogits/logprob";
import { look } from "../look.svelte";

/** A word, told by how many letters stand before it in the text, spaces not counted. */
export interface Placed { at: number; text: string; /** Where it stands: its left end, the line it stands on, and how large its type is, px of the window. */ now: () => readonly [number, number, number]; color: () => string }
export interface Stand { words: readonly Placed[]; /** How much of what stands there is seen, over the edges of its page. */ seen: (x: number, y: number) => number }

const TAKES = 600, MOST = 420;
export const solid = (text: string): number => text.replace(/\s+/gu, "").length;
/** The place in a text after so many letters. */
export function after(text: string, letters: number): number {
  let at = 0;
  for (let n = 0; at < text.length && n < letters; at += 1) if (/\S/u.test(text[at])) n += 1;
  return at;
}

let pen: CanvasRenderingContext2D | null = null;
const tall = new Map<string, readonly [number, number]>();
/** How far over its line, and under it, a type of this size reaches. */
export function reaches(size: number): readonly [number, number] {
  const face = getComputedStyle(document.documentElement).getPropertyValue("--text") || "sans-serif", key = `${size}|${face}|${document.fonts?.status}`, had = tall.get(key);
  if (had) return had;
  pen ??= document.createElement("canvas").getContext("2d")!;
  pen.font = `400 ${size}px ${face}`;
  const { fontBoundingBoxAscent: up, fontBoundingBoxDescent: down } = pen.measureText("x"), out = [Math.round(up), Math.round(down)] as const;
  tall.set(key, out);
  return out;
}

/** Every word in an element as it is set, in the pieces it was written in. */
export function wordsIn(el: HTMLElement, from = 0): { at: number; text: string; box: DOMRect; by: HTMLElement }[] {
  const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange(), out: { at: number; text: string; box: DOMRect; by: HTMLElement }[] = [];
  let at = from;
  for (let node = walk.nextNode(); node; node = walk.nextNode()) for (const { 0: text, index } of node.nodeValue!.matchAll(/\S+/gu)) {
    range.setStart(node, index);
    range.setEnd(node, index + text.length);
    const box = range.getClientRects()[0];
    if (box) out.push({ at, text, box, by: node.parentElement! });
    at += text.length;
  }
  return out;
}

/** The words, parted wherever one begins or ends in the other view: "sea" and "This" are one word here and two there. */
function parted(words: readonly Placed[], ends: ReadonlySet<number>): Placed[] {
  return words.flatMap((word) => {
    const cuts = [0];
    for (let n = 1; n < word.text.length; n += 1) if (ends.has(word.at + n)) cuts.push(n);
    if (cuts.length === 1) return [word];
    pen!.font = `400 100px ${getComputedStyle(document.documentElement).getPropertyValue("--text") || "sans-serif"}`;
    // (Each piece begins where the whole word would set its first letter.)
    return cuts.map((n, i): Placed => { const { text } = word, off = n ? (pen!.measureText(text.slice(0, n + 1)).width - pen!.measureText(text[n]).width) / 100 : 0; return { at: word.at + n, text: text.slice(n, cuts[i + 1]), color: word.color, now: () => { const [x, y, size] = word.now(); return [x + off * size, y, size] as const; } }; });
  });
}

type Spot = readonly [number, number, number];
interface Going { el: HTMLElement; word: Placed; from: Spot; shown: number; to: Placed | null; at: Spot; o: number }
/** What stands in one line here and in one line there: it goes over as it is. */
interface Run { all: Going[]; from: Spot; to: Placed }
const smooth = (t: number): number => { const v = Math.min(1, Math.max(0, t)); return v * v * v * (v * (v * 6 - 15) + 10); };

class Crossing {
  #over: HTMLElement | null = null;
  #host: HTMLElement | null = null;
  #loop = 0;
  #all: Going[] = [];

  get on(): boolean { return this.#over !== null; }
  #then: (() => void) | null = null;
  /** Once they are there, or something else has come between: only then does what wasn't on the page come. */
  landed(then: () => void): void { this.#then = then; }

  /** `from`: the text as it stands in the view that goes. `to`: as it stands in the one that comes, once it does.
      The lines break elsewhere there. So that no two words lie on each other on their way, first every stretch gets a
      line of its own, then all of them go across, and then they close up to the lines they are in from now on. */
  go(host: HTMLElement, way: "loom" | "page", from: Stand | null, to: (late: boolean) => Stand | null): void {
    // (Called back on its way, each goes on from where it is.)
    const words = this.#over ? this.#all.map(({ word, at, o }) => ({ word: { ...word, now: () => at }, o })) : (from?.words ?? []).map((word) => { const at = word.now(); return { word: { ...word, now: () => at, color: word.color }, o: from!.seen(at[0], at[1]) }; });
    this.end();
    const seen = words.filter(({ o }) => o > 0.01).slice(0, MOST);
    if (!seen.length || reducedMotion() || look.plain) return;
    const over = document.createElement("div"), own = host.getBoundingClientRect(), size = seen[0].word.now()[2], [up, down] = reaches(size);
    over.className = "crossing";
    over.ariaHidden = "true";
    over.style.font = `400 ${size}px/${up + down}px var(--text)`;
    const set = (one: Going, at: Spot, o: number): void => {
      one.at = at;
      one.o = o;
      const s = at[2] / size;
      one.el.style.transform = `translate(${(at[0] - own.left).toFixed(2)}px, ${(at[1] - up * s - own.top).toFixed(2)}px) scale(${s.toFixed(4)})`;
      one.el.style.opacity = o > 0.995 ? "" : Math.max(0, o).toFixed(3);
    };
    const put = (word: Placed, at: Spot, shown: number, color: string, goes: Placed | null, o = shown): Going => { const el = document.createElement("span"), one: Going = { el, word, from: at, shown, to: goes, at, o }; el.textContent = word.text; el.style.color = color; over.append(el); set(one, at, o); return one; };
    // (Everything is asked before anything is put there: the page would be worked out anew for every word.)
    for (const { word } of seen) { const color = word.color(); word.color = () => color; }
    this.#all = seen.map(({ word, o }) => put(word, word.now(), o, word.color(), null));
    host.append(over);
    host.dataset.crossing = way;
    this.#over = over;
    this.#host = host;
    let there: Stand | null = null, gone = 0, last = performance.now(), runs: Run[] = [], middle = 0, clears = 0, fills = 0;
    const began = last;
    const arrives = (stand: Stand): void => {
      const comes = stand.words.filter((word) => { const at = word.now(); return stand.seen(at[0], at[1]) > 0.01; }).slice(0, MOST).map((word): Placed => { const color = word.color(); return { ...word, color: () => color }; }), ends = new Set<number>();
      for (const { at, text } of [...comes, ...seen.map(({ word }) => word)]) { ends.add(at); ends.add(at + text.length); }
      const next = new Map(parted(comes, ends).map((word) => [word.at, word]));
      over.replaceChildren();
      this.#all = [];
      for (const { word: whole, o } of seen) for (const word of parted([whole], ends)) {
        const goes = next.get(word.at), at = word.now(), color = word.color(), same = goes?.text === word.text ? goes : null;
        const one = put(word, at, o, color, same);
        if (same) { next.delete(word.at); const now = same.color(); if (now !== color) one.el.animate([{ color }, { color: now }], { duration: TAKES * 0.8, easing: "ease-in-out", fill: "both" }); }
        this.#all.push(one);
      }
      let before: Going | null = null, sum = 0;
      for (const one of this.#all) {
        if (!one.to) continue;
        const at = one.to.now(), was = before?.to!.now();
        if (before && was && Math.abs(before.from[1] - one.from[1]) < 2 && one.from[0] >= before.from[0] && Math.abs(was[1] - at[1]) < 2 && at[0] >= was[0]) runs.at(-1)!.all.push(one); else runs.push({ all: [one], from: one.from, to: one.to });
        before = one;
      }
      for (const { from } of runs) sum += from[1] / runs.length;
      middle = sum;
      // (What has no place there goes before the others set out, and what stood nowhere here comes once they are there.)
      clears = this.#all.some(({ to: goes }) => !goes) ? 110 : 0;
      fills = next.size ? 150 : 0;
      for (const word of next.values()) { const at = word.now(); this.#all.push(put(word, at, 0, word.color(), word)); }
    };
    const step = (time: number): void => {
      this.#loop = requestAnimationFrame(step);
      // (A picture that took long to make holds them up. It doesn't have them leap.)
      const dt = Math.min(34, Math.max(0, time - last));
      last = time;
      if (!there) { there = to(time - began > 420); if (there) arrives(there); else { if (time - began > 900) this.end(); return; } }
      gone += dt;
      const t = Math.min(1, Math.max(0, gone - clears) / TAKES), first = t < 0.5, apart = first ? smooth(t / 0.36) : 1 - smooth((t - 0.64) / 0.36), across = smooth((t - 0.27) / 0.46), p = smooth(t);
      const ends = runs.map(({ to: word }) => word.now()), low = ends.reduce((sum, [, y]) => sum + y / runs.length, 0), many = runs.length;
      runs.forEach(({ all, from: a }, k) => {
        const b = ends[k], s = a[2] + (b[2] - a[2]) * across, high = (up + down - 0.8) * s / size, half = (many * high) / 2, mid = middle + (low - middle) * p, stay = Math.min(Math.max(mid, own.top + half), own.bottom - half);
        const y = (first ? a[1] - middle : b[1] - low) * (1 - apart) + (k - (many - 1) / 2) * high * apart + mid + (half * 2 < own.height ? stay - mid : 0) * apart, x = a[0] + (b[0] - a[0]) * across;
        for (const one of all) {
          const to = one.to!.now(), off = (one.from[0] - a[0]) / a[2] * (1 - across) + (to[0] - b[0]) / b[2] * across;
          set(one, [x + off * s, y, s], one.shown + (there!.seen(to[0], to[1]) - one.shown) * p);
        }
      });
      for (const one of this.#all) {
        if (!one.to) set(one, one.from, one.shown * (1 - smooth(gone / clears)));
        else if (one.to === one.word) { const at = one.to.now(); set(one, at, there.seen(at[0], at[1]) * smooth((gone - clears - TAKES) / fills)); }
      }
      if (gone >= clears + TAKES + fills) this.end();
    };
    this.#loop = requestAnimationFrame(step);
  }
  /** They are there: what they were standing in for is seen again, in the same picture. */
  end(): void {
    cancelAnimationFrame(this.#loop);
    this.#over?.remove();
    const host = this.#host, then = this.#then;
    this.#then = null;
    if (host) { host.dataset.crossing = "landed"; setTimeout(() => { if (host.dataset.crossing === "landed") delete host.dataset.crossing; }, 260); }
    then?.();
    this.#over = this.#host = null;
    this.#all = [];
  }
}
export const crossing = new Crossing();
