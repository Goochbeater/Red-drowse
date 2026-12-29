<script lang="ts">
  // The text, and the place it is typed into, as one. What is seen are its words, each an element of its own: yours in ink,
  // the model's in its light. The field lies over them see-through and has the caret, the selection and the keys, so that
  // it is written in as any text is. A word of the model's opens when it is pressed.
  import { reaches, wordsIn, type Placed } from "../../lib/writing/crossing";
  import { onMount, untrack } from "svelte";
  import { fadeIn, fadeOut, reducedMotion } from "@stdlogits/logprob";
  import { sheet, type Taken } from "../../lib/ink/change";
  import { shine } from "../../lib/river/panes";
  import type { TokenScore } from "../../lib/types";
  import { textOf, type Span } from "../../lib/writing/spans";
  import { forget, kern, kerns } from "../../lib/writing/kern";
  import Glows, { type Glow } from "../simple/Glows.svelte";

  export interface Word { turn: number; token: number }
  let { spans, writing = false, touch = false, turned = true, other = null, pressed = null, parts = null, placeholder = "Start writing", glows = [], depth = 0.5, ontype, onread, onkey, oncaret, onhold }: {
    spans: readonly Span[];
    /** The model is writing: its words set as they come. */
    writing?: boolean;
    /** A finger presses it: the field takes the keys only once it is written in. */
    touch?: boolean;
    /** Another text is one that is turned into. (Not one that was only typed.) */
    turned?: boolean;
    /** Another word stands in the place of one, to be looked at. */
    other?: (Word & { text: string }) | null;
    pressed?: Word | null;
    /** The word at which it leaves the text it is held against. */
    parts?: Word | null;
    placeholder?: string;
    glows?: readonly Glow[];
    depth?: number;
    /** What it says now, and what of it was just typed. (While the model writes, only that is new.) */
    ontype?: (text: string, typed: string) => void;
    onread?: (word: Word, twice: boolean) => void;
    onkey?: (event: KeyboardEvent) => void;
    /** Where the caret is, or what is selected; null, when it isn't written in. */
    oncaret?: (caret: { from: number; to: number } | null) => void;
    onhold?: (typing: boolean) => void;
  } = $props();

  let host: HTMLElement, words: HTMLElement, field: HTMLTextAreaElement;
  let typing = $state(false), faced = $state(0);

  // ---- its words ------------------------------------------------------------------------------------------------

  interface Piece { lead: string; word: string; trail: string; token: number | null; kern: number; doubt: number; sure: number }
  /** How strongly a word is lit: more than the others once the model gave it less than an even chance. */
  function doubted(token: TokenScore): number {
    const own = token.odds?.find(({ id }) => id === token.tokenId)?.logprob ?? (token.odds ? null : token.logprob);
    return own == null || !/[\p{L}\p{N}]/u.test(token.text) ? 0 : Math.max(0, Math.min(1, (0.55 - Math.exp(own)) / 0.5));
  }
  const made = new WeakMap<TokenScore, { before: string; faced: number; piece: Piece }>();
  function piece(text: string, before: string, token: TokenScore | null, at: number | null): Piece {
    const had = token && made.get(token);
    if (had && had.before === before && had.faced === faced && had.piece.token === at) return had.piece;
    const [, lead, word, trail] = /^(\s*)([\s\S]*?)(\s*)$/u.exec(text)!;
    const out: Piece = { lead, word, trail, token: at, kern: lead || !word ? 0 : kern(before, [...word][0]), doubt: token ? doubted(token) : 0, sure: token?.logprob == null ? 1 : Math.exp(token.logprob) };
    if (token) made.set(token, { before, faced, piece: out });
    return out;
  }
  const last = (text: string): string => /[\uDC00-\uDFFF]$/.test(text) ? text.slice(-2) : text.slice(-1);
  const kept = new WeakMap<Span, { before: string; faced: number; other: typeof other; pieces: Piece[] }>();
  function set(span: Span, before: string): Piece[] {
    const mine = other && span.turn === other.turn ? other : null, had = kept.get(span);
    if (had && had.before === before && had.faced === faced && had.other === mine) return had.pieces;
    let at = before;
    const pieces = span.tokens
      ? span.tokens.map((token, i) => { const text = mine?.token === i ? mine.text : token.text, out = piece(text, at, mine?.token === i ? null : token, i); at = last(text) || at; return out; })
      : (span.text.match(/\s*\S+\s*/gu) ?? [span.text]).map((text) => { const out = piece(text, at, null, null); at = last(text) || at; return out; });
    kept.set(span, { before, faced, other: mine, pieces });
    return pieces;
  }
  const text = $derived(textOf(spans));
  /** Which way it runs, by its first letter. (Left to `dir="auto"`, WebKit looks for that letter again at every one of a thousand words that comes or goes.) */
  const dir = $derived(/^\P{L}*[\p{Script=Hebrew}\p{Script=Arabic}\p{Script=Syriac}\p{Script=Thaana}\p{Script=Nko}\p{Script=Adlam}]/u.test(text) ? "rtl" : "ltr");
  const stretches = $derived.by(() => { let before = ""; return spans.map((span) => { const pieces = set(span, before); before = last(span.text) || before; return { span, pieces }; }); });
  /** Whether the last line is an empty one, which only a field shows by itself. */
  const open = $derived(!text || text.endsWith("\n"));

  // A word sets as its token arrives, the longer the less sure the model was of it.
  let newest = -1;
  const count = $derived(spans.reduce((sum, { tokens }) => sum + (tokens?.length ?? 0), 0));
  $effect.pre(() => { const now = count; if (!writing || now <= newest) newest = Math.min(newest, now - 1); if (!writing) newest = now - 1; });
  function arrive(el: HTMLElement, [span, { token, sure }]: readonly [number, Piece]): void {
    if (!writing || token === null) return;
    let at = token;
    for (let i = 0; i < span; i += 1) at += spans[i].tokens?.length ?? 0;
    if (at <= newest) return;
    newest = at;
    sheet.set(el, { host: words, sure });
    if (sheet.lively) { const box = el.getBoundingClientRect(); shine(box.right, box.bottom); }
  }

  // Another text than a moment ago, and nobody typed it: what both say stays, and only the rest changes.
  let was = "", from: Taken | null = null, pace = 0.7;
  const seen = $derived(other ? `${text}\u0000${other.turn}:${other.token}:${other.text}` : text);
  $effect.pre(() => { const now = seen; untrack(() => { if (now !== was && words && turned && was && !(writing && now.startsWith(was))) { from = sheet.take(words); pace = /\u0000/.test(now + was) ? 0.2 : 0.7; } was = now; }); });
  $effect(() => { void seen; if (from) { const before = from; from = null; untrack(() => sheet.become(before, words, { pace })); } });

  // ---- the field --------------------------------------------------------------------------------------------------

  /** What it says is what stands there. (It isn't told each word while the model writes: that would only be work.) The caret goes to the end of what somebody else wrote. */
  function same(): void {
    if (!field || field.value === text) return;
    field.value = held = text;
    if (document.activeElement === field) { field.setSelectionRange(text.length, text.length); selected(); } else oncaret?.(null);
  }
  $effect(() => { void text; if (!writing) untrack(same); });

  /** A word is read: the arrows go from one to the next (panels/reading/WordReading), until something is typed. */
  let steps = $state(false);
  $effect.pre(() => { steps = pressed !== null; });
  /** What stood in the field before the last key. */
  let held = "";
  function input(): void {
    const now = field.value, was = held;
    steps = false;
    held = now;
    let from = 0, to = 0;
    while (from < was.length && was[from] === now[from]) from += 1;
    while (to < was.length - from && was[was.length - 1 - to] === now[now.length - 1 - to]) to += 1;
    ontype?.(now, now.slice(from, Math.max(from, now.length - to)));
    selected();
  }
  function selected(): void { if (document.activeElement === field && !writing) oncaret?.({ from: field.selectionStart, to: field.selectionEnd }); }
  onMount(() => {
    // (Its letters are set anew once their font is here, and wherever a line gets another width.)
    const faces = () => { forget(); kerns(words); faced += 1; }, watch = new ResizeObserver(() => { wide = words.clientWidth; });
    faces();
    watch.observe(words);
    document.addEventListener("selectionchange", selected);
    document.fonts?.addEventListener("loadingdone", faces);
    return () => { watch.disconnect(); document.removeEventListener("selectionchange", selected); document.fonts?.removeEventListener("loadingdone", faces); };
  });

  /** The word of the model's at a place of the window. */
  function under(x: number, y: number): Word | null {
    for (const el of document.elementsFromPoint(x, y)) if (el instanceof HTMLElement && el.dataset.r !== undefined && words.contains(el)) { const [turn, token] = el.dataset.w!.split(":").map(Number); return { turn, token }; }
    return null;
  }
  let hover = $state.raw<Word | null>(null);
  const moved = (event: PointerEvent) => { const at = event.pointerType === "mouse" && !event.buttons && !writing ? under(event.clientX, event.clientY) : null; if (at?.turn !== hover?.turn || at?.token !== hover?.token) hover = at; };

  /** The place in the text that is nearest to one of the window. */
  function offset(x: number, y: number): number {
    const at = (document as Document & { caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null }).caretPositionFromPoint?.(x, y), range = at ? null : (document as Document & { caretRangeFromPoint?: (x: number, y: number) => Range | null }).caretRangeFromPoint?.(x, y);
    const node = at?.offsetNode ?? range?.startContainer, own = at?.offset ?? range?.startOffset ?? 0;
    if (!node || !words.contains(node)) return text.length;
    const before = document.createRange();
    before.setStart(words, 0);
    before.setEnd(node, own);
    return Math.min(text.length, before.toString().length);
  }
  function click(event: MouseEvent): void {
    const byField = event.target === field;
    if (byField && field.selectionStart !== field.selectionEnd || !byField && !getSelection()?.isCollapsed) return;
    // (While it is written in with a finger, a tap puts the caret.)
    const word = touch && typing ? null : under(event.clientX, event.clientY);
    if (word) { onread?.(word, event.detail > 1); return; }
    if (byField) return;
    write(offset(event.clientX, event.clientY));
  }
  /** Write here, or at the end. */
  export function write(at = text.length): void {
    same();
    typing = true;
    field.focus({ preventScroll: true });
    field.setSelectionRange(at, at);
    selected();
  }
  export function leave(): void { field.blur(); }
  export function holds(): boolean { return document.activeElement === field; }
  function focused(): void { typing = true; onhold?.(true); }
  function blurred(): void { typing = false; if (touch) oncaret?.(null); onhold?.(false); }

  // ---- where things stand ------------------------------------------------------------------------------------------

  /** A stretch of the text as it is set. */
  function range(start: number, end: number): Range | null {
    const walk = document.createTreeWalker(words, NodeFilter.SHOW_TEXT), out = document.createRange();
    let sum = 0, begun = false;
    for (let node = walk.nextNode(); node; node = walk.nextNode()) {
      const long = node.nodeValue!.length;
      if (!begun && start <= sum + long) { out.setStart(node, start - sum); begun = true; }
      if (end <= sum + long) { out.setEnd(node, end - sum); return out; }
      sum += long;
    }
    return null;
  }
  /** Where some letters stand, px of the window. */
  export function letters(start: number, end: number): DOMRect | null { const all = range(start, end)?.getClientRects(); return all?.length ? all[0] : null; }
  /** The line the caret is on. */
  export function line(at: number): { top: number; bottom: number } | null {
    const open = at >= text.length ? end() : null;
    if (open) return open;
    const box = text[at] === "\n" || at > 0 && text[at] === undefined ? letters(Math.max(0, at - 1), at) : letters(at, at + 1);
    return box ? { top: box.top, bottom: box.bottom } : null;
  }
  let tail: HTMLElement;
  /** Where the last letter stands. */
  export function end(): DOMRect { return tail.getBoundingClientRect(); }
  export function element({ turn, token }: Word): HTMLElement | null { return words?.querySelector<HTMLElement>(`[data-w="${turn}:${token}"]`) ?? null; }
  /** It comes in where something else stood a moment ago. */
  export function fades(): void { words.animate([{ opacity: 0 }, { opacity: 1 }], { duration: reducedMotion() ? 1 : 220, delay: 50, fill: "backwards", easing: "ease-out" }); }
  /** Its words as they stand, for the way to the loom and back (lib/writing/crossing). */
  export function placed(): Placed[] {
    const own = words.getBoundingClientRect(), size = parseFloat(getComputedStyle(words).fontSize), [up] = reaches(size);
    let time = -1, dx = 0, dy = 0;
    // (Asked once in every picture, where all of it is.)
    const moved = () => { const now = document.timeline.currentTime as number; if (now === time) return; time = now; const box = words.getBoundingClientRect(); dx = box.left - own.left; dy = box.top - own.top; };
    return wordsIn(words).map(({ at, text, box, by }) => ({ at, text, now: () => { moved(); return [box.left + dx, box.top + dy + up, size] as const; }, color: () => getComputedStyle(by).color }));
  }
  export function box(): DOMRect { return host.getBoundingClientRect(); }
  export function selects(): boolean { return field.selectionStart !== field.selectionEnd; }
  /** The word of the model's that the caret stands in or after. */
  export function at(place: number): Word | null {
    let sum = 0;
    for (const { text: own, tokens, turn } of spans) {
      if (tokens && turn !== null && place <= sum + own.length) { let token = 0, ends = sum; while (token < tokens.length && (ends += tokens[token].text.length) < place) token += 1; return tokens[token]?.text.trim() ? { turn, token } : null; }
      sum += own.length;
      if (place < sum) return null;
    }
    return null;
  }

  // What marks the pressed word goes from one to the next along the line.
  let chip = $state.raw<{ x: number; y: number; w: number; h: number } | null>(null), goes = $state(false), leap = $state(0), wide = $state(0), measure = 0;
  $effect(() => {
    void stretches;
    const anew = wide !== measure, to = pressed ? element(pressed)?.getClientRects()[0] : null, own = words.getBoundingClientRect();
    measure = wide;
    untrack(() => {
      const next = to ? { x: to.left - own.left, y: to.top - own.top, w: to.width, h: to.height } : null;
      goes = Boolean(chip && next && !anew && Math.abs(next.y - chip.y) < 4 && Math.min(Math.abs(next.x - chip.x - chip.w), Math.abs(chip.x - next.x - next.w)) < 40);
      if (chip && next && !goes && !anew && (Math.abs(next.y - chip.y) > 4 || Math.abs(next.x - chip.x) > 4)) leap += 1;
      chip = next;
    });
  });
  const is = (one: Word | null, turn: number | null, token: number | null) => one !== null && token !== null && one.turn === turn && one.token === token;
</script>

<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
<div bind:this={host} class="text" class:touch class:typing class:writing onclick={click} onpointermove={moved} onpointerleave={() => { hover = null; }}>
  <Glows list={glows} {depth} />
  {#if chip}{#key leap}<i class="chip" class:goes style:left="{chip.x - 2}px" style:top="{chip.y - 1}px" style:width="{chip.w + 4}px" style:height="{chip.h + 2}px" in:fadeIn out:fadeOut></i>{/key}{/if}
  <div bind:this={words} class="words" {dir} aria-hidden="true">{#each stretches as { span, pieces }, s (s)}{#each pieces as one, i (i)}{one.lead}{#if one.word}<span class:m={span.by === "model"} class:r={one.token !== null} class:on={is(pressed, span.turn, one.token)} class:at={is(hover, span.turn, one.token)} class:parts={is(parts, span.turn, one.token)} class:later={other !== null && (span.turn ?? 1e9) >= other.turn && !(span.turn === other.turn && i <= other.token)} style:--u={one.doubt > 0.02 ? one.doubt.toFixed(2) : undefined} style:margin-inline-start={one.kern ? `${one.kern}em` : undefined} data-w={one.token !== null ? `${span.turn}:${one.token}` : undefined} data-r={one.token !== null ? "" : undefined} data-t={one.token === null ? "" : undefined} use:arrive={[s, one]}>{one.word}</span>{/if}{one.trail}{/each}{/each}{#if open}{"\u200b"}{/if}<i bind:this={tail} class="tail"></i></div>
  <textarea bind:this={field} rows="1" {dir} {placeholder} aria-label="Text" data-steps={steps ? "" : undefined} aria-busy={writing} spellcheck="false" autocomplete="off"
    oninput={input} onfocus={focused} onblur={blurred} onpointerdown={same} onkeydown={(event) => { if (!event.isComposing) onkey?.(event); }} onscroll={() => { field.scrollTop = 0; }}></textarea>
</div>

<style>
  .text { position: relative; min-width: 0; cursor: text; -webkit-tap-highlight-color: transparent; }
  .words, textarea { box-sizing: border-box; margin: 0; padding: 0; border: 0; font: 400 var(--size, 20px) / var(--line, 34px) var(--text); letter-spacing: 0; white-space: pre-wrap; overflow-wrap: break-word; word-break: normal; text-wrap: wrap; tab-size: 4; }
  .words { position: relative; color: var(--ink); min-height: var(--line, 34px); }
  textarea { position: absolute; inset: 0; display: block; width: 100%; height: 100%; overflow: hidden; outline: 0; border-radius: 0; background: none; color: var(--ink); -webkit-text-fill-color: transparent; caret-color: var(--ink); resize: none; scrollbar-width: none; cursor: text; -webkit-tap-highlight-color: transparent; }
  textarea::placeholder { color: var(--ink3); -webkit-text-fill-color: var(--ink3); opacity: 1; }
  textarea::selection { background: color-mix(in oklab, var(--tint) 30%, transparent); -webkit-text-fill-color: transparent; }
  .words::selection, .words ::selection { background: color-mix(in oklab, var(--tint) 30%, transparent); }
  .writing textarea { caret-color: transparent; }
  /* (Under a finger its words are pressed and selected as on any page. The field takes over once it is written in.) */
  .touch:not(.typing) textarea { pointer-events: none; }

  /* (Not by a line under it: words in color with a line under them are links.) */
  .m { color: color-mix(in oklab, var(--tint) calc(52% + var(--u, 0) * 48%), var(--ink)); }
  .r { position: relative; border-radius: 5px; transition: background-color var(--fast) var(--ease), box-shadow var(--fast) var(--ease), color var(--fast) var(--ease); }
  .at { background-color: color-mix(in oklab, var(--tint) 15%, transparent); box-shadow: 0 0 0 2px color-mix(in oklab, var(--tint) 15%, transparent); }
  /* (Its color waits for the mark that comes under it, and the word beside it keeps its room.) */
  .r.on { background: none; box-shadow: none; color: var(--paper); transition: color var(--fast) var(--ease) 80ms; }
  .parts { background-color: color-mix(in oklab, var(--tint) 24%, transparent); box-shadow: 0 0 0 2px color-mix(in oklab, var(--tint) 24%, transparent); }
  .later { color: var(--ink3); }
  .chip { position: absolute; border-radius: 6px; background: var(--tint); pointer-events: none; }
  .chip.goes { transition: left var(--settle) var(--ease), top var(--settle) var(--ease), width var(--settle) var(--ease), height var(--settle) var(--ease); }
</style>
