<script lang="ts">
  // One exchange on a sheet of ruled letter paper: the visitor's line in red, then the verse that answers it, down the
  // columns and from right to left, and its writer's seal. A verse that has just been written is played: petals bring its
  // characters from the tree, and each soaks into the paper where it lands.
  import { onDestroy, untrack } from "svelte";
  import { theme } from "@stdlogits/drowse/webui/lib/theme";
  import { columns } from "./columns";
  import { director, still } from "./director.svelte";
  import { GLIDES, type Glide } from "./glide";
  import { DRY, sits } from "./hand";
  import Redo from "./Redo.svelte";
  import { pales } from "./gust";
  import { BLEED, FORMS, Ink, WRITES, type Drop } from "./ink";
  import { LETTERS, isMark, spelled } from "./mind/letters";
  import type { Stroke } from "./mind/writer";
  import { gloss, neurons } from "./neurons";
  import { paced, played } from "./pace";
  import type { Flight } from "./stage";
  import type { Start } from "./talk.svelte";
  import { seeded } from "./tree";
  import { view } from "./view.svelte";

  let { you, its, by, strokes, quick, gone, brings, cell, rows, most, snug, chosen, pointed, from, onwrote, onheard, onredo, onchoose, onpoint }: {
    /** The visitor's line and the verse, and the neuron that did most for each character of it. */
    you: readonly number[]; its: readonly number[]; by: readonly number[];
    /** What was seen as it was written, for a verse that is to be played; and whether it is only gone over again. */
    strokes: Stroke[] | null; quick: boolean;
    /** The wind has taken it from this character on. */
    gone: number | null;
    /** What was chosen to be written there first is on its way. */
    brings: Glide | null;
    /** The width of a column and how far down it each character stands, px; how many to a column, and how many columns there is room for. */
    cell: readonly [wide: number, high: number]; rows: number; most: number;
    /** The sheet is no longer than what is written on it. */
    snug: boolean;
    /** The character that is being read, and those of a sentence that is pointed at in English. */
    chosen: number | null; pointed: readonly [from: number, to: number] | null;
    /** Where on the screen the visitor's characters come from. */
    from: Start | null;
    onwrote: () => void; onheard: (upTo: number) => void; /** The visitor would say it another way. */ onredo: () => void; onchoose: (at: number) => void; onpoint: (letters: readonly number[] | null) => void;
  } = $props();

  const PAD = 14;
  const asked = $derived(columns(you, rows, Math.max(1, most - 2))), verse = $derived(columns(its, rows, Math.max(3, most - asked.count)));
  /** The seal stands under the last column, or, if that is long, in one of its own. */
  const sealed = $derived.by(() => { const { col = 0, row = -1 } = verse.cells.at(-1) ?? {}; return row > rows - 3 ? col + 1 : col; });
  /** It is no higher than two of its places. */
  const chop = $derived(Math.min(1, (2 * cell[1] - 3) / 54));
  const count = $derived(asked.count + Math.max(verse.count, its.length ? sealed + 1 : 1));
  const long = $derived.by(() => {
    if (!snug) return rows;
    const last = verse.cells.at(-1);
    return Math.min(rows, Math.max(5, ...asked.cells.map(({ row }) => row + 2), ...verse.cells.map(({ row }) => row + 1), last && sealed === last.col ? last.row + 3 : 0));
  });
  const [wide, high] = $derived(cell), width = $derived(count * wide), height = $derived(long * high + PAD * 2), font = $derived(Math.min(wide * 0.65, high * 0.74));
  const place = (col: number, row: number): [number, number] => [width - (col + 0.5) * wide, PAD + (row + 0.5) * high];

  /** The brush for the visitor's line lies at its end, or beside it where its column is full. */
  const pen = $derived.by((): [number, number] => { const { col = 0, row = 0 } = asked.cells.at(-1) ?? {}, [x, y] = place(col, row + 1); return row + 1 < long ? [x, y] : [width + 20, PAD + high / 2]; });

  // A character stands with the middle of its ink in the middle of its place, here and in ink.ts: so it is moved by what the browser
  // sets it off from there.
  let line = $state<HTMLElement>(), off = $state(0);
  $effect(() => {
    void font;
    const set = () => { if (!line) return; const own = line.parentElement!.getBoundingClientRect(); off = font * sits() - (line.getBoundingClientRect().bottom - (own.top + own.bottom) / 2); };
    set();
    void document.fonts.ready.then(set);
  });

  /** What has been played of the verse, or is being, and the first of its characters that is new, or is gone. */
  let begun = $state.raw<Stroke[] | null>(untrack(() => (strokes && played.has(strokes) ? strokes : null)));
  const fresh = $derived(strokes !== null && strokes !== begun && !view.loom), since = $derived(gone ?? (strokes ? its.length - strokes.length : 0));
  let sheet = $state<HTMLElement>(), canvas = $state<HTMLCanvasElement>();
  let stamped = $state(untrack(() => !fresh && gone === null && its.length > 0));
  const letters: HTMLElement[] = $state([]);
  /** How many of its characters are the page's own by now, and up to where its marks are, which nobody writes: they fade in. */
  let out = $state(untrack(() => (fresh ? since : gone ?? its.length))), marked = $state(untrack(() => out));
  let playing = false, carried = false;
  // (It may be taken away while it is still being written.)
  onDestroy(() => { if (playing) director.finish(); });
  /** Its line has only just been sent: there is nothing on it yet. */
  const comes = untrack(() => from !== null);

  // (Its seal is set again where it ends then.)
  $effect.pre(() => { if (fresh && gone === null) untrack(() => { const seal = sheet?.querySelector<HTMLElement>(".seal.stamped"); if (seal) pales(seal); }); });

  function drops(at: (i: number) => number): Drop[] {
    return verse.cells.map(({ i, col, row }): Drop => {
      const [x, y] = place(asked.count + col, row);
      return { x, y, kind: neurons[by[i]]?.kind ?? 5, at: at(i), letter: LETTERS[its[i]], plain: isMark(its[i]) };
    });
  }

  // Dry, with nothing to play; or played, once, when it has just been written.
  $effect(() => {
    void [verse, asked, cell, sheet, canvas, gone];
    const next = fresh ? strokes : null, night = theme.mode === "dark";
    untrack(() => {
      if (strokes && view.loom) { played.add(strokes); begun = strokes; brings?.lose(); }
      if (!canvas || !sheet || playing) return;
      if (next) { const start = since; played.add(next); begun = next; perform(next, start); return; }
      const there = gone ?? its.length;
      new Ink(canvas, width, height, font, drops((i) => (i < there ? -9 : 9))).draw(0, night);
      out = marked = there;
      stamped = gone === null && its.length > 0;
      onheard(there);
      if (from && !carried && !still()) carry(from);
    });
  });

  function perform(fresh: Stroke[], start: number) {
    // (What it writes from its first character on, or only the end of the verse.)
    const plain = still(), first = sheet!.querySelector<HTMLElement>(`.its .zi[data-i="${start}"]`);
    // (A line break has no place to be brought to: its petal falls.)
    if (!first) brings?.lose();
    const glide = brings && !brings.over && !plain ? brings : null, ids = fresh.map(({ id }) => id), times = glide ? [GLIDES, ...paced(ids.slice(1), GLIDES + 0.42)] : paced(ids, quick ? 1.02 : from ? 1.35 : 1.25, quick), lands = its.map((_, i) => (i < start ? -9 : times[i - start])), fires: { at: number; act: Float32Array; lead: number }[] = [], flights: Flight[] = [], random = seeded(its.length * 7919 + its[0]);
    const spots = new Map(verse.cells.map(({ i, col, row }) => [i, place(asked.count + col, row)]));
    fresh.forEach(({ id, neuron, near, p, act }, k) => {
      const i = start + k, spot = spots.get(i), takes = quick ? 0.66 + random() * 0.24 : 1.0 + random() * 0.32, leaves = lands[i] - takes;
      fires.push({ at: leaves - 0.04, act: Float32Array.from(act, (much, n) => much / neurons[n].max), lead: neuron });
      if (!spot || glide && !k) return;
      flights.push({ flower: neuron, token: LETTERS[id], x: spot[0], y: spot[1], leaves, lands: lands[i], size: font * 0.92 });
      // What it might have written goes by, and falls.
      if (!quick && near.length && p < 0.62 && i % 2 === 0) {
        const other = near[Math.floor(random() * near.length)], own = neurons.findIndex(({ token }) => token === LETTERS[other]);
        flights.push({ flower: own < 0 ? neuron : own, token: LETTERS[other], x: spot[0] - 90 - random() * 170, y: spot[1] + 40 + random() * 160, leaves: leaves - 0.1, lands: lands[i] + 0.35, size: font * 0.78, falls: true });
      }
    });
    const ink = new Ink(canvas!, width, height, font, drops((i) => lands[i]).map((drop, i) => (glide && i === start ? { ...drop, plain: true } : drop))), last = lands.at(-1)! + WRITES;
    if (glide && first) { first.dataset.flies = ""; glide.lead(null, first); }
    playing = true;
    out = marked = start;
    stamped = false;
    onheard(start);
    let box: DOMRect | null = null, heard = start;
    const own = {
      flights, fires, dark: quick, ends: last + DRY + (quick ? 0 : 0.2),
      where: () => { box = sheet!.getBoundingClientRect(); return [box.left, box.top] as const; },
      draw(pen: number) {
        let n = heard;
        if (glide && first) {
          glide.at(pen / GLIDES);
          const how = pen < GLIDES ? "" : pen < GLIDES + 0.4 ? "there" : "dries";
          if (first.dataset.flies !== how) { first.dataset.flies = how; if (how) glide.end(); }
        }
        while (n < lands.length && pen >= lands[n] + (glide && n === start ? 0 : FORMS)) n += 1;
        while (marked < lands.length && pen >= lands[marked] + 0.16) marked += 1;
        ink.draw(pen, theme.mode === "dark");
        if (n !== heard) { heard = out = n; onheard(n); }
        if (!stamped && pen >= last + 0.2) stamped = true;
      },
      done() {
        playing = false;
        glide?.end();
        if (glide && first) first.dataset.flies = "dries";
        out = marked = its.length;
        stamped = true;
        ink.draw(1e6, theme.mode === "dark");
        onheard(its.length);
        onwrote();
      },
    };
    if (from && !carried && !plain) carry(from);
    if (plain) { own.done(); return; }
    director.perform(own);
  }

  /** The visitor's characters go up from where they were written to their column. */
  function carry({ letters: starts, goes }: Start) {
    carried = true;
    letters.forEach((letter, i) => {
      const start = starts[Math.min(i, starts.length - 1)], box = letter.getBoundingClientRect(), dx = start.x - (box.left + box.width / 2), dy = start.y - (box.top + box.height / 2), scale = start.size / font;
      if (goes) { letter.animate([{ transform: `translate(${dx}px, ${dy}px) scale(${scale}) rotate(${start.tilt ?? 0}deg)` }, { transform: "none" }], { duration: goes, easing: "cubic-bezier(.3, .25, .2, 1)" }); return; }
      letter.animate([
        { transform: `translate(${dx}px, ${dy}px) scale(${scale})`, easing: "cubic-bezier(.45, 0, .5, .7)" },
        { transform: `translate(${dx * 0.42 - 26}px, ${dy * 0.36}px) scale(${(1 + scale) / 2}) rotate(${i % 2 ? 9 : -9}deg)`, offset: 0.55, easing: "cubic-bezier(.3, .4, .3, 1)" },
        { transform: "none" },
      ], { duration: 860, delay: i * 34, fill: "backwards" });
    });
  }

  // The characters are text, to be selected and copied like any other, and each can be pressed too. (So they are not buttons: Safari
  // selects nothing in one.) A drag that begins on the one that is being read takes that along instead.
  let scrubs = false;
  function press(i: number) { if (getSelection()?.isCollapsed !== false) onchoose(i); }
  function keys(event: KeyboardEvent) {
    const list = [...sheet!.querySelectorAll<HTMLElement>(".its .zi")], at = list.indexOf(event.target as HTMLElement);
    if (at < 0) return;
    if (event.key === "Enter" || event.key === " ") { event.preventDefault(); onchoose(Number(list[at].dataset.i)); return; }
    const by_ = { ArrowDown: 1, ArrowUp: -1, ArrowLeft: rows, ArrowRight: -rows }[event.key];
    if (!by_) return;
    event.preventDefault();
    list[Math.max(0, Math.min(list.length - 1, at + by_))]?.focus();
  }
  const label = (i: number) => { const entry = gloss(LETTERS[its[i]]); return entry ? `${LETTERS[its[i]]}, ${entry[1]}` : LETTERS[its[i]]; };
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="sheet" class:comes class:waits={!its.length} style:width="{width}px" style:height="{height}px" style:--font="{font}px" style:--wide="{wide}px" style:--high="{high}px" style:--off="{off}px" bind:this={sheet} onkeydown={keys} onpointerleave={() => onpoint(null)}>
  {#each { length: count + 1 } as _, i (i)}<i class="rule" style:left="{i * wide}px" style:--l={count - i}></i>{/each}
  <canvas bind:this={canvas} aria-hidden="true" style:left="{-BLEED}px" style:top="{-BLEED}px" style:width="{width + BLEED * 2}px" style:height="{height + BLEED * 2}px"></canvas>
  <span class="zi line" lang="zh-Hant" aria-hidden="true">我<i bind:this={line}></i></span>
  <p class="you" lang="zh-Hant" aria-label={spelled(you)}>
    {#each asked.cells as { i, col, row } (i)}{@const [x, y] = place(col, row)}<span class="zi" data-i={i} aria-hidden="true" style:left="{x}px" style:top="{y}px" bind:this={letters[i]}>{LETTERS[you[i]]}</span>{/each}
  </p>
  {#if you.length}<Redo onclick={onredo} at={pen} />{/if}
  <p class="its" lang="zh-Hant">
    {#each verse.cells as { i, col, row } (i)}{@const [x, y] = place(asked.count + col, row)}
      <!-- (The sheet hears the keys.) -->
      <!-- svelte-ignore a11y_click_events_have_key_events -->
      <span role="button" class="zi" data-i={i} data-kind={neurons[by[i]]?.kind ?? 5} class:wet={i >= (isMark(its[i]) ? marked : out)} class:dot={isMark(its[i])} class:chosen={chosen === i} class:pointed={pointed && i >= pointed[0] && i < pointed[1]} style:left="{x}px" style:top="{y}px" tabindex={(chosen ?? 0) === i ? 0 : -1} aria-label={label(i)} aria-pressed={chosen === i} onclick={() => press(i)} onmousedown={(event) => { scrubs = chosen === i; if (scrubs) event.preventDefault(); }} onpointerenter={(event) => { if (event.pointerType === "touch") return; onpoint([i]); if (scrubs && event.buttons & 1 && chosen !== i) onchoose(i); }}>{LETTERS[its[i]]}</span>
    {/each}
  </p>
  {#key its.length}{#if its.length}<span class="seal chop" class:stamped lang="zh-Hant" aria-hidden="true" style:left="{width - (asked.count + sealed + 0.5) * wide}px" style={chop < 1 ? `width: ${31 * chop}px; height: ${54 * chop}px; margin-left: ${-15.5 * chop}px; font-size: ${20 * chop}px` : undefined}>花兒</span>{/if}{/key}
</div>

<style>
  .sheet { position: relative; flex: none; isolation: isolate; }
  .rule { position: absolute; top: 0; bottom: 0; width: 1px; background: var(--rule); transform-origin: top; }
  .comes .rule { animation: daughter-falls .7s calc(var(--l) * 40ms) cubic-bezier(.4, 0, .2, 1) backwards; }
  /* (With no answer yet, only if that takes a while.) */
  .waits .rule { animation-delay: 1.4s; }
  canvas { position: absolute; z-index: -1; pointer-events: none; }
  p { margin: 0; }
  .zi { position: absolute; display: grid; place-items: center; place-content: center; width: var(--wide); height: var(--high); margin: calc(var(--high) / -2) 0 0 calc(var(--wide) / -2); padding: 0; border: 0; box-sizing: border-box; background: none; color: var(--ink); font: 400 var(--font)/var(--high) var(--chinese); cursor: inherit; -webkit-tap-highlight-color: transparent; transition: color .3s; }
  .you .zi, .its .zi { padding-block: max(0px, var(--off) * 2) max(0px, var(--off) * -2); }
  .you .zi { color: var(--red); will-change: transform; }
  .line { visibility: hidden; display: block; height: var(--font); line-height: 1; pointer-events: none; }
  .line i { display: inline-block; width: 0; height: 0; }
  .wet { opacity: 0; pointer-events: none; }
  .dot { transition: opacity .4s linear, color .3s; }
  /* One that was chosen is brought there in the red of whoever chose it, and dries. */
  .its .zi:global([data-flies=""]) { opacity: 0; transition: none; }
  .its .zi:global([data-flies="there"]) { opacity: 1; color: var(--red); transition: none; }
  .its .zi:global([data-flies="dries"]) { opacity: 1; transition: color 1.2s; }
  .its .zi::before { content: ""; position: absolute; z-index: -1; left: 50%; top: 50%; width: calc(var(--font) * 1.36); height: calc(var(--font) * 1.36); translate: -50% -50%; border-radius: 50% 46% 52% 48% / 48% 52% 46% 54%; background: var(--red); opacity: 0; scale: .7; transition: opacity .25s, scale .4s var(--soak), background-color 0s .25s, box-shadow 0s .25s; }
  .its .pointed::before { opacity: .1; scale: 1; }
  @media (hover: hover) { .its .zi:hover::before { opacity: .16; scale: 1; } }
  /* The one that is read is ringed in vermilion, as a reader marks a character. */
  .its .chosen::before { opacity: 1; scale: 1.06; rotate: -14deg; transition: opacity .25s, scale .4s var(--soak); background: color-mix(in srgb, var(--paper) 62%, transparent); box-shadow: inset 0 0 0 1.5px var(--wet), inset 2px -1px 0 1px var(--wet); }
  .zi:focus-visible { outline: 2px solid var(--red); outline-offset: -3px; border-radius: 10px; }
  .chop { position: absolute; bottom: 14px; width: 22px; height: 38px; margin-left: -11px; font-size: 14px; opacity: 0; scale: 1.7; rotate: -2deg; transition: opacity .3s, scale 0s .3s; }
  .chop.stamped { opacity: 1; scale: 1; transition: opacity .12s, scale .34s cubic-bezier(.3, 0, .1, 1.25); }
</style>
