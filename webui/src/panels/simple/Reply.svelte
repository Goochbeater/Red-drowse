<script lang="ts">
  // What the model wrote, as it reads: every word of it can be pressed. Where the model was in two minds a faint line
  // runs under the word, stronger the less likely the word was. For a keyboard the whole reply is one stop: arrows walk
  // its words and Enter reads one.
  import { onMount, tick, untrack } from "svelte";
  import { fadeIn, fadeOut } from "@stdlogits/logprob";
  import type { TokenScore } from "../../lib/types";
  import { sheet, type Taken } from "../../lib/ink/change";
  import { shine } from "../../lib/river/panes";
  import { runs, split, typeset, type Piece } from "../../lib/simple/typeset";

  let { tokens = null, text = "", node = null, writing = false, pressed = null, parts = null, quiet = false, onpress }: {
    tokens?: readonly TokenScore[] | null;
    text?: string;
    /** Which reply of the tree it is. */
    node?: string | null;
    writing?: boolean;
    pressed?: number | null;
    /** The word at which it leaves the answer it is held against. */
    parts?: number | null;
    /** Nothing under the words: a reply that is only quoted. */
    quiet?: boolean;
    onpress?: (token: number) => void;
  } = $props();

  type Row = Pick<TokenScore, "text"> & Partial<TokenScore>;
  let host: HTMLElement;
  let at = $state<number | null>(null);
  /** Another word stands in the place of one of them: only looked at, or chosen, and then nothing after it stands any more. */
  let other = $state.raw<{ of: string | null; token: number; rows: readonly Row[]; cut: boolean } | null>(null);
  const shown = $derived<readonly Row[] | null>(other?.rows ?? tokens);
  const known = $derived(Boolean(shown?.length));
  const blocks = $derived(typeset(known ? shown! : [{ text }], writing || other?.cut));
  const words = $derived(blocks.flatMap(({ pieces }) => pieces.filter((piece) => piece.text.trim()).map(({ token }) => token)).filter((token, i, all) => token !== all[i - 1]));

  // What was chosen stands until the reply that was asked for has come as far as that.
  $effect.pre(() => {
    if (!other?.cut || node === other.of || !tokens) return;
    const own = other.rows, long = (rows: readonly Row[]) => rows.reduce((sum, row) => sum + row.text.length, 0);
    if (tokens.length >= own.length && long(tokens) >= long(own)) untrack(() => { newest = tokens!.length - 1; other = null; });
  });

  /** How strong the line under a word is: nothing until the model gave the word less than an even chance. */
  function doubt(token: number): number {
    const row = shown?.[token], own = row?.odds?.find(({ id }) => id === row.tokenId)?.logprob ?? (row?.odds ? null : row?.logprob);
    if (quiet || own == null || other?.token === token) return 0;
    return Math.max(0, Math.min(1, (0.55 - Math.exp(own)) / 0.5));
  }

  // A word sets as its token arrives, the longer the less sure the model was of it. Only the words that come while the model
  // writes: a reply opened later is simply there, and so is a word that is only set anew.
  let newest = -1;
  $effect.pre(() => { const long = shown?.length ?? 0; if (long <= newest) newest = long - 1; });
  function arrive(el: HTMLElement, token: number): void {
    if (!writing || token <= newest) return;
    newest = token;
    const own = shown?.[token]?.logprob;
    sheet.set(el, { host, sure: own == null ? 1 : Math.exp(own) });
    if (sheet.lively) { const box = el.getBoundingClientRect(); shine(box.right, box.bottom); }
  }

  // It turns by itself whenever this is another reply than a moment ago: what both say stays, and only the rest changes.
  let was: string | null | undefined, from: Taken | null = null;
  $effect.pre(() => { const now = node; untrack(() => { if (was !== undefined && now !== was && host) from = sheet.take(host); was = now; }); });
  $effect(() => { void node; if (from) { const before = from; from = null; untrack(() => sheet.become(before, host)); } });

  let chip = $state.raw<{ x: number; y: number; w: number; h: number } | null>(null), goes = $state(false), leap = $state(0), wide = $state(0);
  onMount(() => {
    // (Its words also move when the font they are set in has come.)
    const watch = new ResizeObserver(() => { wide = host.clientWidth; }), set = () => { wide += 1e-3; };
    watch.observe(host);
    document.fonts?.addEventListener("loadingdone", set);
    return () => { watch.disconnect(); document.fonts?.removeEventListener("loadingdone", set); };
  });
  let measure = 0;
  $effect(() => {
    void blocks;
    // (Its lines have broken anew: the mark is with its word at once.)
    const anew = wide !== measure;
    measure = wide;
    const box = pressed === null ? null : element(pressed)?.getClientRects()[0], own = host.getBoundingClientRect();
    untrack(() => {
      const to = box ? { x: box.left - own.left, y: box.top - own.top, w: box.width, h: box.height } : null;
      // (To a word beside it the mark glides. To one farther off it would cross the page: there it goes, and is where it should be.)
      goes = Boolean(chip && to && !anew && Math.abs(to.y - chip.y) < 4 && Math.min(Math.abs(to.x - chip.x - chip.w), Math.abs(chip.x - to.x - to.w)) < 40);
      if (chip && to && !goes && !anew && (Math.abs(to.y - chip.y) > 4 || Math.abs(to.x - chip.x) > 4)) leap += 1;
      chip = to;
    });
  });

  function press(event: MouseEvent): void {
    const token = (event.target as Element).closest<HTMLElement>("[data-w]")?.dataset.w;
    if (token === undefined || !onpress || !getSelection()?.isCollapsed) return;
    onpress(Number(token));
  }
  function key(event: KeyboardEvent): void {
    if (!onpress || !words.length) return;
    const here = words.indexOf(at ?? pressed ?? words[0]), to = event.key === "ArrowRight" ? here + 1 : event.key === "ArrowLeft" ? here - 1 : event.key === "Home" ? 0 : event.key === "End" ? words.length - 1 : null;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onpress(words[Math.max(0, here)]); return; }
    if (to === null || pressed !== null) return;
    event.preventDefault();
    event.stopPropagation();
    at = words[Math.max(0, Math.min(words.length - 1, to))];
    host.querySelector(`[data-w="${at}"]`)?.scrollIntoView({ block: "nearest" });
  }

  /** Show another word in the place of one: `cut` when it was chosen and all that came after it goes. Null: as it was. */
  export function swap(token: number, word: string | null, cut = false): void {
    const own = tokens;
    if (!own || word === null && !other) return;
    const before = sheet.take(host);
    other = word === null ? null : { of: node, token, cut, rows: [...own.slice(0, token), { text: word }, ...(cut ? [] : own.slice(token + 1))] };
    void tick().then(() => sheet.become(before, host, { pace: cut ? 0.6 : 0.2 }));
  }
  /** Where the last word stands. */
  export function last(): DOMRect | null { const all = host?.querySelectorAll<HTMLElement>("[data-w]"); return all?.length ? all[all.length - 1].getBoundingClientRect() : null; }
  export function element(token: number): HTMLElement | null { return host?.querySelector<HTMLElement>(`[data-w="${token}"]`) ?? null; }
</script>

<!-- (A run of code is one: its words share a ground, or every token would stand apart from the next.) -->
{#snippet set(pieces: readonly Piece[])}{#each runs(pieces) as { at: from, code, own } (from)}{#if code}<code>{@render each(own, from)}</code>{:else}{@render each(own, from)}{/if}{/each}{/snippet}
{#snippet each(pieces: readonly Piece[], from: number)}{#each pieces as piece, i (`${piece.token}:${from + i}`)}{@const [lead, word] = split(piece.text)}{lead}{#if known && onpress && word.trim()}{@const u = /[\p{L}\p{N}]/u.test(word) ? doubt(piece.token) : 0}<span class="w" class:on={pressed === piece.token} class:parts={parts === piece.token} class:at={at === piece.token} class:b={piece.strong} class:i={piece.em} class:doubt={u > 0.02} class:later={other && !other.cut && piece.token > other.token} style:--u={u > 0.02 ? u.toFixed(2) : undefined} data-w={piece.token} use:arrive={piece.token}>{word}</span>{:else}<span class:b={piece.strong} class:i={piece.em} data-t={word.trim() ? "" : undefined}>{word}</span>{/if}{/each}{/snippet}

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div bind:this={host} class="reply" class:reads={known && onpress} role="group" aria-label={known && onpress ? "Reply. Arrow keys move between its words, Enter reads one." : "Reply"} tabindex={known && onpress ? 0 : undefined} onclick={press} onkeydown={key} onblur={() => { at = null; }}>
  {#if chip}{#key leap}<i class="chip" class:goes style:left="{chip.x - 2}px" style:top="{chip.y - 1}px" style:width="{chip.w + 4}px" style:height="{chip.h + 2}px" in:fadeIn out:fadeOut></i>{/key}{/if}
  {#each blocks as block (block.at)}
    {#if block.kind === "h"}<h3 class="h{Math.min(4, block.level)}">{@render set(block.pieces)}</h3>
    {:else if block.kind === "li"}<div class="li" style:--level={block.level}><span class="mark" class:num={block.mark !== "•"} data-t>{block.mark === "•" ? "" : block.mark}</span><div>{@render set(block.pieces)}</div></div>
    {:else if block.kind === "pre"}<pre>{@render set(block.pieces)}</pre>
    {:else if block.kind === "quote"}<blockquote>{@render set(block.pieces)}</blockquote>
    {:else if block.kind === "rule"}<hr />
    {:else if block.rows}<table class:many={block.rows[0].length > 4}><colgroup>{#each block.wide! as wide, c (c)}<col style:width="{wide.toFixed(2)}%" />{/each}</colgroup><thead><tr>{#each block.rows[0] as cell, c (c)}<th scope="col">{@render set(cell)}</th>{/each}</tr></thead><tbody>{#each block.rows.slice(1) as row, r (r)}<tr>{#each row as cell, c (c)}<td>{@render set(cell)}</td>{/each}</tr>{/each}</tbody></table>
    {:else}<p>{@render set(block.pieces)}</p>{/if}
  {/each}
</div>

<style>
  /* (Lines are filled one after the other: balanced, they would be broken anew with every word that is written.) */
  .reply { position: relative; display: grid; gap: 12px; color: var(--ink); font: 400 17px/28px var(--text); overflow-wrap: anywhere; white-space: pre-wrap; text-wrap: wrap; border-radius: var(--r-box); outline-offset: 10px; }
  .reply:focus-visible:has(:global(.on)) { outline: none; }
  .reply > *, .li > div { min-width: 0; margin: 0; text-wrap: inherit; }
  h3 { font: 600 19px/27px var(--display); letter-spacing: -0.005em; padding-top: 6px; }
  .h1 { font-size: 24px; line-height: 32px; }
  .h2 { font-size: 21px; line-height: 29px; }
  .li { display: grid; grid-template-columns: 26px minmax(0, 1fr); padding-left: calc(var(--level) * 24px); }
  .li + .li { margin-top: -6px; }
  .mark { position: relative; color: var(--ink3); font-variant-numeric: tabular-nums; }
  .mark:not(.num)::before { content: ""; position: absolute; left: 3px; top: 12px; width: 5px; height: 5px; border-radius: 50%; background: color-mix(in oklch, var(--deep), var(--late)); }
  /* (Code breaks its lines as the rest does: in a box that is scrolled by itself the mark of a pressed word would stay behind.) */
  pre { padding: var(--s3) var(--s4); border-radius: var(--r-box); background: color-mix(in oklab, var(--wash) 88%, transparent); font: 400 14.5px/23px var(--text); white-space: pre-wrap; tab-size: 2; font-variant-numeric: tabular-nums; }
  blockquote { padding-left: var(--s4); border-left: 3px solid var(--wash2); color: var(--ink2); }
  table { width: 100%; table-layout: fixed; border-collapse: collapse; font-size: 0.9em; line-height: 1.5; font-variant-numeric: tabular-nums; }
  th, td { padding: 9px 14px 9px 0; border-bottom: 1px solid var(--wash2); text-align: left; vertical-align: top; }
  th { color: var(--ink2); font-weight: 600; vertical-align: bottom; }
  tr > :last-child { padding-right: 0; }
  tbody tr:last-child > td { border-bottom: 0; }
  hr { width: 72px; height: 2px; border: 0; border-radius: 2px; background: var(--wash2); }
  .b { font-weight: 650; }
  .i { font-style: italic; }
  code { padding: 0.08em 0.28em; border-radius: var(--r-chip); background: var(--wash); font: inherit; font-size: 0.93em; -webkit-box-decoration-break: clone; box-decoration-break: clone; }

  .w { position: relative; border-radius: 5px; cursor: pointer; transition: background-color var(--fast) var(--ease), box-shadow var(--fast) var(--ease), color var(--fast) var(--ease); }
  .doubt { background-image: linear-gradient(color-mix(in oklab, var(--tint) calc(var(--u) * 72%), transparent), color-mix(in oklab, var(--tint) calc(var(--u) * 72%), transparent)); background-repeat: no-repeat; background-position: 0 94%; background-size: 100% 2px; }
  .w:global([data-ink]) { background-image: none; }
  @media (hover: hover) { .w:hover { background-color: color-mix(in oklab, var(--tint) 15%, transparent); box-shadow: 0 0 0 2px color-mix(in oklab, var(--tint) 15%, transparent); } }
  .at { background-color: color-mix(in oklab, var(--tint) 15%, transparent); box-shadow: 0 0 0 2px color-mix(in oklab, var(--tint) 15%, transparent); }
  /* (Its color waits for the mark that comes under it, and the word beside it keeps its room.) */
  .w.on { background: none; box-shadow: none; color: var(--paper); transition: color var(--fast) var(--ease) 80ms; }
  .parts { background-color: color-mix(in oklab, var(--tint) 24%, transparent); box-shadow: 0 0 0 2px color-mix(in oklab, var(--tint) 24%, transparent); }
  .later { color: var(--ink3); }
  /* What marks the pressed word goes from one to the next along the line. */
  .chip { position: absolute; border-radius: 6px; background: var(--tint); pointer-events: none; }
  .chip.goes { transition: left var(--settle) var(--ease), top var(--settle) var(--ease), width var(--settle) var(--ease), height var(--settle) var(--ease); }
  @media (max-width: 720px) { .reply { font-size: 16.5px; line-height: 27px; } th, td { padding-right: 10px; } .many { font-size: 0.8em; } .many :is(th, td):not(:last-child) { padding-right: 8px; } }
</style>
