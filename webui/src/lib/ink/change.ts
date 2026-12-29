// The one sheet the page's changing text is drawn on, and what can be asked of it: that a word turn into another, that new
// words set as they are written, that words go, or that a whole text become another one while what the two have in common
// stays where it is. The page's own words are always there underneath, for reading, selecting and pressing; while one is
// drawn here it is only see-through. With less motion asked for, or nothing to draw with, everything simply is as it is.
import { night, onNight } from "../night";
import { look } from "../look.svelte";
import { cssColor as color, forgetColors } from "../cssColor";
import { reducedMotion } from "@stdlogits/logprob";
import { ramp } from "./colour";
import { drop, measured, type Face } from "./field";
import { Ink, type Carrier, type Color, type Word } from "./ink";
import { STOPS } from "./shaders";

/** A word as it stands on the page. */
interface Stood { text: string; face: Face; color: Color; box: { x: number; y: number; w: number; h: number }; /** From the corner of its element to where its letters begin, and to its baseline; and from there up to the top of its box. */ in: { x: number; base: number; over: number } }
interface Carried { host: HTMLElement; x: number; y: number; carrier: Carrier; clip: HTMLElement | null }

/** What shows a word of the page again, and which one. */
interface Done { (): void; of?: HTMLElement }
const HIDDEN = "transparent", WORDS = "[data-w], [data-t]";
class Sheet {
  private ink: Ink | null = null;
  /** How fast its clock runs: slower, to look closely. */
  rate = 1;
  private canvas: HTMLCanvasElement | null = null;
  /** How far down its page the canvas has been moved to lie over the window. */
  private down = 0;
  private frame = 0;
  private last = 0;
  private carried = new Map<HTMLElement, Carried>();
  /** Words of the page that are see-through now, and how many times over. */
  private hidden = new Map<HTMLElement, number>();

  /** The canvases there are: one page's gives way to the next one's, and for a while both are there. */
  private held: HTMLCanvasElement[] = [];
  private lift: (() => void) | null = null;
  /** Put the sheet on a canvas; when that goes, it lies on the one that is left. */
  hold(canvas: HTMLCanvasElement): () => void {
    this.held.push(canvas);
    if (!this.ink) this.lie(canvas);
    return () => {
      this.held = this.held.filter((one) => one !== canvas);
      if (this.canvas !== canvas) return;
      this.lift?.();
      const next = this.held.at(-1);
      if (next) this.lie(next);
    };
  }
  private lie(canvas: HTMLCanvasElement): void {
    const ink = new Ink(canvas);
    if (!ink.able) return;
    this.ink = ink;
    this.canvas = canvas;
    this.down = 0;
    // (As large as the canvas is, which on a phone goes on behind the browser's own bars: a word would land lower than it stands.)
    const size = () => ink.resize(canvas.clientWidth || innerWidth, canvas.clientHeight || innerHeight, Math.min(3, devicePixelRatio || 1)), sized = new ResizeObserver(size);
    sized.observe(canvas);
    const theme = () => { const dark = night(); ink.dark = dark; forgetColors(); ink.colors([false, true].flatMap((gold) => Array.from({ length: STOPS }, (_, i) => ramp(i / (STOPS - 1), dark, gold)))); };
    const themed = onNight(theme), leave = () => { if (document.hidden) ink.finish(); };
    addEventListener("resize", size);
    document.addEventListener("visibilitychange", leave);
    size(); theme();
    this.lift = () => { themed(); sized.disconnect(); removeEventListener("resize", size); document.removeEventListener("visibilitychange", leave); cancelAnimationFrame(this.frame); clearTimeout(this.idle); this.frame = 0; ink.dispose(); this.ink = null; this.canvas = null; this.lift = null; };
  }

  /** Whether text will be seen to change at all. */
  get lively(): boolean { return this.ink !== null && !document.hidden && !look.plain && !reducedMotion(); }

  private wake(): void {
    if (this.frame || !this.ink) return;
    clearTimeout(this.idle);
    this.last = performance.now();
    this.frame = requestAnimationFrame(this.step);
  }
  /** What the words stand on has been moved in this frame (`now`, the frame's own time), after they were drawn in it. */
  moved(now: number): void {
    if (this.last !== now || !this.ink?.busy) return;
    this.place(this.ink);
    this.ink.draw();
  }
  private place(ink: Ink): void {
    const off = this.canvas!.getBoundingClientRect().top;
    if (off) this.canvas!.style.translate = `0 ${this.down -= off}px`;
    for (const own of this.carried.values()) this.carry(own);
    for (const word of ink.words) this.track(word);
  }
  private step = (now: number): void => {
    this.frame = 0;
    const { ink } = this;
    if (!ink) return;
    ink.time += this.rate * Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.place(ink);
    ink.draw();
    if (ink.busy) this.frame = requestAnimationFrame(this.step);
    else { this.carried.clear(); ink.draw(); this.idle = setTimeout(() => ink.rest(), 3000); }
  };
  private idle: ReturnType<typeof setTimeout> | undefined;

  /** What carries a word along: the block of text it is in, clipped to what scrolls it. */
  private with(host: HTMLElement): Carrier {
    let own = this.carried.get(host);
    if (!own) {
      const box = host.getBoundingClientRect(), clip = host.closest<HTMLElement>("[data-ink-clip]");
      own = { host, x: box.left, y: box.top, clip, carrier: { x: 0, y: 0, top: -1e5, bottom: 1e5, over: 0, under: 0 } };
      this.carried.set(host, own);
      this.carry(own);
    }
    return own.carrier;
  }
  private carry({ host, x, y, carrier, clip }: Carried): void {
    // (What is no longer on the page stays where it was last.)
    if (!host.isConnected) return;
    const box = host.getBoundingClientRect();
    carrier.x = box.left - x; carrier.y = box.top - y;
    if (!clip) return;
    const frame = clip.getBoundingClientRect(), [over, under] = (clip.dataset.inkClip || "0 0").split(" ").map(Number);
    carrier.top = frame.top + over / 2; carrier.bottom = frame.bottom - under; carrier.over = Math.max(1, over / 2); carrier.under = Math.max(1, Math.min(24, under / 2));
  }

  /** How a word stands on the page, as if its block hadn't moved since it began to be carried. */
  private stood(el: HTMLElement, host: HTMLElement): Stood | null {
    const rect = el.getClientRects()[0], text = (el.textContent ?? "").replace(/\s+$/, "");
    if (!rect || !rect.width || !text.trim() || el.getClientRects().length > 1) return null;
    const look = getComputedStyle(el), size = Number.parseFloat(look.fontSize), face: Face = { font: `${look.fontStyle} ${look.fontWeight} ${look.fontSize} ${look.fontFamily}`, spacing: Number.parseFloat(look.letterSpacing) || 0, size };
    const own = this.carried.get(host)?.carrier, m = measured(text, face), over = Math.ceil(Math.max(m.fontBoundingBoxAscent, m.actualBoundingBoxAscent)), under = Math.ceil(Math.max(m.fontBoundingBoxDescent, m.actualBoundingBoxDescent));
    // (A box of its own is as high as its lines are, and its letters stand somewhere in it: they are asked themselves.)
    let left = Number.parseFloat(look.paddingLeft) || 0, top = Number.parseFloat(look.paddingTop) || 0;
    if (look.display !== "inline") { const letters = document.createRange(); letters.selectNodeContents(el); const line = letters.getClientRects()[0]; if (line) { left = line.left - rect.left; top = line.top - rect.top; } }
    // (Letters stand on whole pixels of the screen.)
    const dpr = devicePixelRatio || 1, into = { x: left, base: top + drop(face), over }, base = Math.round((rect.top + into.base) * dpr) / dpr;
    const seen = this.hidden.has(el) ? color(el.dataset.ink ?? look.color) : color(look.color);
    return { text, face, color: seen, box: { x: rect.left + left - (own?.x ?? 0), y: base - over - (own?.y ?? 0), w: m.width, h: over + under }, in: into };
  }
  /** A word on its way lands where the page has it now: a line may have been broken elsewhere since it set out. */
  private track(word: Word): void {
    const el = (word.done as Done | undefined)?.of, to = word.to as Stood | undefined, own = word.with;
    if (!el?.isConnected || !to || !own) return;
    const all = el.getClientRects();
    if (all.length !== 1 || !all[0].width) return;
    const dpr = devicePixelRatio || 1;
    to.box.x = all[0].left + to.in.x - own.x; to.box.y = Math.round((all[0].top + to.in.base) * dpr) / dpr - to.in.over - own.y;
  }
  private hide(el: HTMLElement): Done {
    const n = this.hidden.get(el) ?? 0;
    if (!n) { el.dataset.ink = getComputedStyle(el).color; el.style.setProperty("color", HIDDEN, "important"); el.style.setProperty("transition", "none"); }
    this.hidden.set(el, n + 1);
    let shown = false;
    const show: Done = () => {
      if (shown) return;
      shown = true;
      const left = (this.hidden.get(el) ?? 1) - 1;
      if (left > 0) { this.hidden.set(el, left); return; }
      this.hidden.delete(el);
      delete el.dataset.ink;
      el.style.removeProperty("color");
      requestAnimationFrame(() => el.style.removeProperty("transition"));
    };
    show.of = el;
    return show;
  }

  /** New words set as they are written. The less sure the model was of one, the longer it takes to. */
  set(el: HTMLElement, { host = el, sure = 1, after = 0, takes, heat = [0.15, 0.95, 1], gold }: { host?: HTMLElement; sure?: number; after?: number; takes?: number; heat?: Word["heat"]; gold?: boolean } = {}): void {
    if (!this.lively) return;
    const carrier = this.with(host), to = this.stood(el, host);
    if (!to) return;
    this.ink!.add({ kind: "set", to, start: this.ink!.time + after, takes: takes ?? 0.32 + 0.3 * (1 - clamp(sure)) ** 1.5, with: carrier, heat, gold, done: this.hide(el) });
    this.wake();
  }

  /** For an element that says one thing at a time: `use:says={text}`, or `use:says={{ text, gold }}` for the name of something
   * that may have been made for the model. (That one is written as it comes, too.) */
  says = (el: HTMLElement, first: string | Said) => {
    let text = "";
    const told = (one: string | Said): Said => (typeof one === "string" ? { text: one } : one);
    el.textContent = text = told(first).text;
    if (typeof first !== "string" && text) this.set(el, { takes: 0.46, heat: [0, 1, 1], gold: first.gold });
    return { update: (next: string | Said) => { const now = told(next); if (now.text !== text) this.turn(el, () => { el.textContent = text = now.text; }, { gold: now.gold }); } };
  };

  /** Turn what an element says into something else; `change` puts the new text in. */
  turn(el: HTMLElement, change: () => void, { host = el, takes = 0.46, heat = [0, 1, 1], gold }: { host?: HTMLElement; takes?: number; heat?: Word["heat"]; gold?: boolean } = {}): void {
    if (!this.lively) { change(); return; }
    // (One that is still on its way to something else goes on from there: it is done first.)
    this.drop(el);
    const carrier = this.with(host), from = this.stood(el, host), held = this.carried.get(host)!, was = host.getBoundingClientRect();
    change();
    // (What stands in the middle begins elsewhere once it is longer: what it said stays where that was.)
    const now = host.getBoundingClientRect();
    held.x += now.left - was.left; held.y += now.top - was.top;
    this.carry(held);
    const to = this.stood(el, host);
    if (!from && !to || from?.text === to?.text) return;
    const at = this.ink!.time, own: Word = from && to ? { kind: "turn", from, to, start: at, takes, with: carrier, heat, gold, done: this.hide(el) } : to ? { kind: "set", to, start: at, takes, with: carrier, heat, gold, done: this.hide(el) } : { kind: "go", from: from!, start: at, takes, with: carrier, heat, gold };
    this.ink!.add(own);
    this.wake();
  }
  private drop(el: HTMLElement): void {
    if (!this.hidden.has(el) || !this.ink) return;
    const own = this.ink.words.filter(({ done }) => (done as Done | undefined)?.of === el);
    this.ink.words = this.ink.words.filter((word) => !own.includes(word));
    for (const { done } of own) done?.();
  }

  /** Whatever of a block is still on its way is there now. */
  land(host: HTMLElement): void {
    const own = this.carried.get(host)?.carrier;
    if (!own || !this.ink) return;
    const all = this.ink.words.filter((word) => word.with === own);
    this.ink.words = this.ink.words.filter((word) => word.with !== own);
    for (const { done } of all) done?.();
  }

  /** What a block of text says now, to go from later. (A word that is out of sight is only its text.) */
  take(host: HTMLElement | null, words = WORDS): Taken {
    const out: Taken = { list: [], own: null };
    if (!this.lively || !host) return out;
    this.land(host);
    this.with(host);
    out.own = this.carried.get(host)!;
    for (const el of host.querySelectorAll<HTMLElement>(words)) out.list.push((this.near(el) ? this.stood(el, host) : null) ?? { text: (el.textContent ?? "").trimEnd() });
    return out;
  }
  private near(el: HTMLElement): boolean { const { top, bottom } = el.getBoundingClientRect(); return bottom > -80 && top < innerHeight + 80; }

  /** The text that was there (`before`) becomes the one that is there now: what both say stays or slides, what differs
   * runs from the one into the other, what is left over goes and what is new sets, in the order it is read. */
  become(before: Taken, host: HTMLElement | null, { words = WORDS, pace: most = 0.7 }: { words?: string; pace?: number } = {}): void {
    const { list: old, own } = before;
    if (!this.lively || !host || !own || !old.length) return;
    if (own.host !== host) { this.go(before, 0, most); return; }
    this.carried.set(host, own);
    this.carry(own);
    const { carrier } = own, els = [...host.querySelectorAll<HTMLElement>(words)], now = els.map((el): Stood | Gone => (this.near(el) ? this.stood(el, host) : null) ?? { text: (el.textContent ?? "").trimEnd() });
    const stays = (a: number, b: number) => { const was = placed(old[a]), is = placed(now[b]); return Boolean(was && is) && Math.hypot(was!.box.x - is!.box.x, was!.box.y - is!.box.y) < 0.6; };
    const pairs = shared(common(old.map(({ text }) => text), now.map(({ text }) => text)), (a, b) => old[a].text === now[b].text, stays), at = this.ink!.time;
    // The wave starts where the two part, and goes down the page.
    const parts = pairs.flatMap(([a, b]) => { const was = a < 0 ? null : placed(old[a]), is = b < 0 ? null : placed(now[b]); return was?.text === is?.text ? [] : [was?.box ?? is!.box]; }), top = Math.min(...parts.map(({ y }) => y)), high = Math.max(70, Math.max(...parts.map(({ y }) => y)) - top), pace = Math.min(most, 0.16 + high / 900), whole = parts.length > 8;
    const when = ({ x, y }: Stood["box"]) => at + pace * clamp((y - top) / high) + 0.06 * clamp((x + carrier.x) / Math.max(1, innerWidth));
    const add = (word: Omit<Word, "with">) => this.ink!.add({ ...word, with: carrier });
    for (const [a, b] of pairs) {
      const was = a < 0 ? null : placed(old[a]), is = b < 0 ? null : placed(now[b]), el = b < 0 ? null : els[b];
      if (was && is && el) {
        const moved = Math.hypot(was.box.x - is.box.x, was.box.y - is.box.y), same = was.text === is.text;
        if (same && moved < 0.6) continue;
        // (A word that only has to make room does so at once; it isn't part of the wave.)
        if (same && Math.abs(was.box.y - is.box.y) < 3) add({ kind: "move", from: was, to: is, start: whole ? when(is.box) : at + 0.04, takes: 0.3, done: this.hide(el) });
        else if (same && !whole) { add({ kind: "go", from: was, start: at, takes: 0.13, heat: [0, 1, 0] }); add({ kind: "set", to: is, start: at + 0.18, takes: 0.26, heat: [0, 1, 0], done: this.hide(el) }); }
        else if (Math.abs(was.box.y - is.box.y) < 3 && Math.abs(was.box.x - is.box.x) < 260) add({ kind: "turn", from: was, to: is, start: when(is.box), takes: 0.56, heat: [0, 1, 1], done: this.hide(el) });
        else { add({ kind: "go", from: was, start: when(was.box), takes: 0.36, heat: [0, 1, 1] }); add({ kind: "set", to: is, start: when(is.box) + 0.14, takes: 0.42, heat: [0.1, 0.9, 1], done: this.hide(el) }); }
      } else if (was) add({ kind: "go", from: was, start: when(was.box), takes: 0.44, heat: [0, 1, 1] });
      else if (is && el) add({ kind: "set", to: is, start: when(is.box) + 0.12, takes: 0.46, heat: [0.1, 0.9, 1], done: this.hide(el) });
    }
    this.wake();
  }

  /** Words that are no longer there go, in the order they are read. */
  go(before: Taken, from = 0, pace = 0.6): void {
    const { own } = before, gone = before.list.slice(from).flatMap((one) => placed(one) ?? []);
    if (!this.lively || !own || !gone.length) return;
    this.carried.set(own.host, own);
    this.carry(own);
    const top = gone[0].box.y, high = Math.max(60, gone[gone.length - 1].box.y - top), at = this.ink!.time;
    for (const one of gone) this.ink!.add({ kind: "go", from: one, start: at + pace * clamp((one.box.y - top) / high) + 0.08 * clamp((one.box.x + own.carrier.x) / innerWidth), takes: 0.44, with: own.carrier, heat: [0, 1, 1] });
    this.wake();
  }

  finish(): void { this.ink?.finish(); this.ink?.draw(); }
}
type Gone = { text: string };
export interface Said { text: string; gold?: boolean }
export interface Taken { list: (Stood | Gone)[]; own: Carried | null }
const placed = (one: Stood | Gone): Stood | null => ("box" in one ? one : null);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

/** Two texts laid along each other, word by word: pairs of places, -1 where one has nothing for the other. Words that
 * differ between two that agree stand in each other's place as far as there are as many. */
export function common(a: readonly string[], b: readonly string[]): [number, number][] {
  let head = 0;
  while (head < a.length && head < b.length && a[head] === b[head]) head += 1;
  let tail = 0;
  while (tail < a.length - head && tail < b.length - head && a[a.length - 1 - tail] === b[b.length - 1 - tail]) tail += 1;
  const out: [number, number][] = Array.from({ length: head }, (_, i) => [i, i]), n = Math.min(900, a.length - head - tail), m = Math.min(900, b.length - head - tail), best = new Uint16Array((n + 1) * (m + 1));
  for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) best[i * (m + 1) + j] = a[head + i] === b[head + j] ? best[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(best[(i + 1) * (m + 1) + j], best[i * (m + 1) + j + 1]);
  let i = 0, j = 0, ga: number[] = [], gb: number[] = [];
  const flush = () => { const both = Math.min(ga.length, gb.length); for (let k = 0; k < Math.max(ga.length, gb.length); k += 1) out.push([k < both || ga.length > gb.length ? ga[k] ?? -1 : -1, k < both || gb.length > ga.length ? gb[k] ?? -1 : -1]); ga = []; gb = []; };
  while (i < n || j < m) {
    if (i < n && j < m && a[head + i] === b[head + j]) { flush(); out.push([head + i, head + j]); i += 1; j += 1; }
    else if (j >= m || i < n && best[(i + 1) * (m + 1) + j] >= best[i * (m + 1) + j + 1]) { ga.push(head + i); i += 1; }
    else { gb.push(head + j); j += 1; }
  }
  flush();
  for (let k = head + n; k < a.length - tail; k += 1) out.push([k, -1]);
  for (let k = head + m; k < b.length - tail; k += 1) out.push([-1, k]);
  for (let k = tail; k > 0; k -= 1) out.push([a.length - k, b.length - k]);
  return out;
}

/** Words that two texts have in common only here and there ("the", "water") aren't the same words, and would only cross
 * the others on their way: a run of them is, or one that stays where it was. */
function shared(pairs: readonly [number, number][], same: (a: number, b: number) => boolean, stays: (a: number, b: number) => boolean): [number, number][] {
  const out: [number, number][] = [];
  let ga: number[] = [], gb: number[] = [];
  const flush = () => { for (let k = 0; k < Math.max(ga.length, gb.length); k += 1) out.push([ga[k] ?? -1, gb[k] ?? -1]); ga = []; gb = []; };
  for (let i = 0; i < pairs.length;) {
    let to = i;
    while (to < pairs.length && pairs[to][0] >= 0 && pairs[to][1] >= 0 && same(...pairs[to])) to += 1;
    const run = pairs.slice(i, to);
    if (run.length >= 4 || run.length && run.every(([a, b]) => stays(a, b))) { flush(); out.push(...run); i = to; continue; }
    for (const [a, b] of run.length ? run : [pairs[i]]) { if (a >= 0) ga.push(a); if (b >= 0) gb.push(b); }
    i = Math.max(to, i + 1);
  }
  flush();
  return out;
}

export const sheet = new Sheet();
