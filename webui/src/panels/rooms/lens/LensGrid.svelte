<script lang="ts">
  // The lens at every layer (rows, the last on top) and every position (columns) of the conversation: what each state is
  // disposed to say, or has read. Over the columns stands what was said next, under them what was read. A cell is shaded
  // in its layer's color by how likely its word is, or by the place a watched word has there. Only the columns in view
  // exist; under it lies the whole conversation, small, to move over.
  import { untrack } from "svelte";
  import { tokenParts } from "@stdlogits/logprob";
  import { css, ramp } from "../../../lib/river/colour";
  import { night, onNight } from "../../../lib/night";
  import { bright, dim, glows } from "../../../lib/river/shed";
  import { cellOf, cellTokens, place, rankStrength, short, strengthOf, type Density, type Shade } from "../../../lib/lensGrid";
  import { lensGrid as grid, lensView } from "../../../lib/stores/lensGrid.svelte";
  import type { Circuit } from "../../../lib/circuit";
  import { cellKey, roomOver, traceOver, type Frame } from "../../../lib/lensTraces";
  import Traces from "./Traces.svelte";

  let { density, shade, words, chosen, high, from = null, onchoose, onword, trace = null, unit = null, onunit, onpick }: {
    density: Density; shade: Shade; words: boolean;
    chosen: { layer: number; position: number } | null;
    /** The height there is for it. */
    high: number;
    /** The position to stand at first. */
    from?: number | null;
    onchoose: (at: { layer: number; position: number }) => void;
    /** A word over or under the grid pressed. */
    onword: (position: number, row: "said" | "read") => void;
    /** What led to the chosen cell, drawn over the grid; the unit of it that is pointed at. */
    trace?: Circuit | null; unit?: string | null; onunit?: (key: string | null) => void; onpick?: (key: string) => void;
  } = $props();

  const WIDE: Record<Density, number> = { shades: 14, words: 84, numbers: 112 };
  const HEAD = 30, FOOT = 30, MAP = 2;
  let scroller: HTMLElement, map = $state<HTMLCanvasElement>(), width = $state(0), left = $state(0), dark = $state(night());
  $effect(() => onNight(() => { dark = night(); }));

  const shape = $derived(grid.shape), layers = $derived(shape?.layers ?? []), n = $derived(layers.length), total = $derived(shape?.total ?? 0);
  const col = $derived(WIDE[density]), axis = $derived(width < 560 ? 34 : 46);
  const row = $derived(Math.max(18, Math.min(30, Math.floor((high - HEAD - FOOT - n * MAP - 34) / Math.max(1, n)))));
  const type = $derived(row < 21 ? 11.5 : row < 25 ? 12.5 : 13);
  const tints = $derived(layers.map(({ layer }) => ramp(layers.at(-1)!.layer > 0 ? layer / layers.at(-1)!.layer : 0, dark)));
  const seen = $derived.by((): [number, number] => [Math.max(0, Math.floor(left / col) - 2), Math.min(total - 1, Math.ceil((left + width - axis) / col) + 1)]);
  const columns = $derived(Array.from({ length: Math.max(0, seen[1] - seen[0] + 1) }, (_, i) => seen[0] + i));
  $effect(() => { const [a, b] = seen; if (b >= a) untrack(() => grid.see(a, b)); });

  // It opens where the reply begins, with a little of what came before.
  let stood = "";
  $effect(() => {
    if (!shape || !width) return;
    const key = `${shape.total}:${shape.prompt}`;
    if (stood === key) return;
    stood = key;
    const at = from ?? shape.prompt - 1;
    untrack(() => { scroller.scrollLeft = Math.max(0, (at - Math.min(4, Math.floor((width - axis) / col / 3))) * col); left = scroller.scrollLeft; });
  });
  // Another width of column leaves the chosen one where it stands; out of sight, what stands in the middle.
  let last = 0;
  $effect(() => {
    const now = col;
    untrack(() => {
      if (last && last !== now && scroller) { const room = width - axis, own = (chosen?.position ?? -1) + 0.5, at = own * last > left && own * last < left + room ? own : (left + room / 2) / last; scroller.scrollLeft = at * now - (at * last - left); left = scroller.scrollLeft; }
      last = now;
    });
  });
  /** Bring a position into view, no further than needed. */
  export function show(position: number, smooth = true): void {
    const x = position * col, room = width - axis;
    if (x >= left + col * 0.5 && x + col <= left + room - col * 0.5) return;
    scroller.scrollTo({ left: x - room / 2 + col / 2, behavior: smooth && !matchMedia("(prefers-reduced-motion: reduce)").matches ? "smooth" : "instant" });
  }

  const lay = $derived(Math.round(row * 0.5 + 0.5));
  const cap = $derived(density === "shades" ? 1 : dark ? 0.52 : 0.46);
  /** A cell's shade: [strength, what it says]. */
  function look(l: number, position: number): { a: number; text: string; lead: boolean; more: string; same: boolean; rank: number } | null {
    const at = grid.at(position);
    if (!at) return null;
    const { run: { grid: g, tracks }, column } = at, cell = cellOf(g, l, column, words), i = l * g.columns.length + column;
    const track = shade === "target" ? g.target : shade === "top" ? null : tracks.get(shade) ?? null, waits = shade !== "top" && !track;
    const a = waits ? 0 : track ? rankStrength(track.ranks[i]) : cell ? strengthOf(cell.value, g.unit) : 0;
    const said = g.family === "R" ? g.columns[column].next_id : g.columns[column].token_id, parts = tokenParts(cell?.token ?? "");
    return { a, text: cell ? parts.text || "∅" : "", lead: parts.lead, more: track ? place(track.ranks[i]) : cell ? short(cell.value, g.unit) : "", same: cell?.id === said, rank: cell && words ? cell.rank : 0 };
  }
  /** Rows the lens can't speak for stand back. */
  const faint = (weight: number) => (weight >= 1 ? 1 : 0.42 + 0.58 * weight);
  // A long word is set smaller rather than cut.
  const pen = document.createElement("canvas").getContext("2d")!, wide = new Map<string, number>();
  function fit(text: string, room: number): number {
    const key = `${text}`;
    let w = wide.get(key);
    if (w === undefined) { pen.font = `500 100px "Wix Madefor Text", system-ui, sans-serif`; w = pen.measureText(text).width / 100; wide.set(key, w); }
    return Math.max(8.5, Math.min(type, room / w));
  }
  // What led to the chosen cell stands in the cells it comes from, whose words and numbers make room for it. (A column that
  // had something in it lets go of its room as softly.)
  const rowOf = (layer: number): number => { const at = layers.findIndex((own) => own.layer >= layer); return n - 1 - (at < 0 ? n - 1 : at); };
  const small = $derived(density === "shades"), frame = $derived<Frame>({ col, row, rowOf, mark: small ? 8 : 10, full: small ? 5 : 8 }), traced = $derived(trace && trace.box.position < total ? trace : null);
  const rooms = $derived(traced && !small ? roomOver(traceOver(traced, frame), frame) : new Map<string, number>());
  let before: string[] = [];
  const gives = $derived.by(() => { const now = [...rooms.keys()].map((key) => key.split("|")[0]), all = new Set([...now, ...before]); before = now; return all; });
  const flat = (token: string) => { const { text } = tokenParts(token); return text || "∅"; };

  const id = $props.id();

  // ---------- what stands about it is lit by the cells that can be seen
  const own = {};
  $effect(() => {
    if (!scroller || !n || !total || width <= 0) return;
    const places: Parameters<typeof bright>[0][number][] = [];
    for (let position = seen[0]; position <= seen[1]; position += 1) for (let l = 0; l < n; l += 1) {
      const c = look(l, position), x = axis + (position + 0.5) * col - left;
      if (c && c.a > 0.05 && x > axis && x < width) places.push({ x, y: HEAD + (n - 0.5 - l) * row, size: col * row, color: tints[l], much: 0.3 * c.a * cap * faint(layers[l].weight) });
    }
    glows(own, scroller, bright(places, 16, dark), 16);
  });
  $effect(() => () => dim(own));

  // ---------- pointing
  let over = $state.raw<{ l: number; position: number } | null>(null), tip = $state.raw<{ x: number; y: number; up: boolean } | null>(null);
  /** The cell that was pressed last: its words are told beside the grid, and what led to it is drawn here, so nothing lies over that. */
  let hushed: { l: number; position: number } | null = null;
  function under(event: PointerEvent | MouseEvent): { l: number; position: number } | null {
    const box = scroller.getBoundingClientRect(), x = event.clientX - box.left - axis + scroller.scrollLeft, y = event.clientY - box.top - HEAD;
    const l = n - 1 - Math.floor(y / row), position = Math.floor(x / col);
    return event.clientX - box.left > axis && l >= 0 && l < n && position >= 0 && position < total ? { l, position } : null;
  }
  function move(event: PointerEvent): void {
    if (event.pointerType === "touch") return;
    over = under(event);
    if (hushed && (hushed.l !== over?.l || hushed.position !== over.position)) hushed = null;
    if (!over || hushed) { tip = null; return; }
    const box = scroller.getBoundingClientRect(), x = axis + over.position * col - scroller.scrollLeft + col / 2, y = HEAD + (n - 1 - over.l) * row;
    tip = { x: Math.max(118, Math.min(box.width - 118, x)), y, up: y > 190 };
    if (event.shiftKey) onchoose({ layer: layers[over.l].layer, position: over.position });
  }
  const told = $derived.by(() => { if (!over) return null; const at = grid.at(over.position); return at ? { layer: layers[over.l].layer, read: at.run.grid.columns[at.column].token, unit: at.run.grid.unit, tokens: cellTokens(at.run.grid, over.l, at.column) } : null; });
  function press(event: MouseEvent): void { const at = under(event); if (!at) return; hushed = at; tip = null; onchoose({ layer: layers[at.l].layer, position: at.position }); }
  function keys(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey || !n) return;
    const now = chosen ?? { layer: layers[Math.round(n * 0.7)].layer, position: seen[0] + 3 }, l = layers.findIndex(({ layer }) => layer === now.layer);
    const to = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [1, 0], ArrowDown: [-1, 0], PageUp: [0, -10], PageDown: [0, 10], Home: [0, -total], End: [0, total] }[event.key];
    if (!to) return;
    event.preventDefault(); event.stopPropagation();
    const next = { layer: layers[Math.max(0, Math.min(n - 1, l + to[0]))].layer, position: Math.max(0, Math.min(total - 1, now.position + to[1])) };
    onchoose(next); show(next.position, Math.abs(to[1]) < 3);
  }

  // ---------- the whole conversation, small
  const mapped = $derived(total > 0 && width > 0);
  $effect(() => {
    const cv = map, W = Math.max(1, width - axis), H = n * MAP;
    if (!cv || !mapped) return;
    void dark; void shade; void grid.runs.size; const paint = [...grid.runs.values()], tracked = shade;
    const dpr = devicePixelRatio || 1, wide = Math.round(W * dpr), tall = Math.round(H * dpr);
    if (cv.width !== wide || cv.height !== tall) { cv.width = wide; cv.height = tall; }
    const ctx = cv.getContext("2d")!; ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, wide, tall);
    const step = wide / total, h = tall / n;
    for (const { grid: g, tracks } of paint) for (let c = 0; c < g.columns.length; c += 1) {
      const x0 = Math.floor(g.columns[c].position * step), x1 = Math.max(x0 + 1, Math.floor((g.columns[c].position + 1) * step));
      for (let l = 0; l < n; l += 1) {
        const i = l * g.columns.length + c, track = tracked === "target" ? g.target : tracked === "top" ? null : tracks.get(tracked);
        const a = track ? rankStrength(track.ranks[i]) : tracked === "top" ? strengthOf(g.values[i * g.k], g.unit) : 0;
        if (a < 0.03) continue;
        ctx.fillStyle = css(tints[l], Math.min(1, a) * faint(layers[l].weight)); ctx.fillRect(x0, Math.floor((n - 1 - l) * h), x1 - x0, Math.ceil(h));
      }
    }
  });
  function drag(event: PointerEvent): void {
    if (event.type === "pointerdown") (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
    else if (!(event.buttons & 1)) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect(), at = ((event.clientX - box.left) / box.width) * total * col;
    scroller.scrollLeft = at - (width - axis) / 2;
  }
  const window_ = $derived.by(() => { const all = Math.max(1, total * col), room = width - axis; return { from: left / all, size: Math.min(1, room / all) }; });
</script>

<div class="lensgrid" class:shades={density === "shades"} class:numbers={density === "numbers"} class:reads={lensView.family === "S"} style:--row="{row}px" style:--col="{col}px" style:--axis="{axis}px" style:--type="{type}px" style:--lay="{lay}px" bind:clientWidth={width}>
  <!-- (To a reader of the page a token is a row and a layer a column, as they are in the page.) -->
  <!-- svelte-ignore a11y_no_noninteractive_tabindex -->
  <div class="scroll" bind:this={scroller} role="grid" tabindex="0" aria-label="The lens at every layer and position" aria-rowcount={total} aria-colcount={n + 2} aria-activedescendant={chosen && grid.at(chosen.position) ? `${id}-${chosen.layer}-${chosen.position}` : undefined}
    onscroll={(event) => { left = event.currentTarget.scrollLeft; tip = null; }} onpointermove={move} onpointerleave={() => { over = null; tip = null; }} onclick={press} onkeydown={keys} style:height="{HEAD + n * row + FOOT}px">
    <div class="sheet" style:width="{axis + total * col}px">
      <div class="axis" aria-hidden="true">
        <span class="end">next</span>
        {#each layers as _, i (i)}{@const l = n - 1 - i}<span class="layer" class:on={chosen?.layer === layers[l].layer || over?.l === l} style:--own={css(tints[l], faint(layers[l].weight))}><i></i>{layers[l].layer}</span>{/each}
        <span class="end">token</span>
      </div>
      {#each columns as position (position)}
        {@const at = grid.at(position)}
        <div class="column" class:prompt={shape !== null && position < shape.prompt - 1} class:first={shape !== null && position === shape.prompt - 1} class:on={chosen?.position === position} class:over={over?.position === position} class:gives={gives.has(String(position))} style:left="{axis + position * col}px" role="row" aria-rowindex={position + 1}>
          {#if at}
            {@const here = at.run.grid.columns[at.column]}
            <button type="button" role="gridcell" class="said" tabindex="-1" aria-label="Next: {here.next}" onclick={(event) => { event.stopPropagation(); onword(position, "said"); }}>{#if density !== "shades"}<span style:font-size="{fit(flat(here.next), col - 8)}px">{flat(here.next)}</span>{/if}</button>
            {#each layers as { layer, weight }, i (i)}
              {@const l = n - 1 - i}
              {@const c = look(l, position)}
              {@const room = rooms.get(cellKey(position, i)) ?? 0}
              <span class="cell" class:same={c?.same} class:strong={c !== null && c.a > 0.3} class:on={chosen?.position === position && chosen.layer === layers[l].layer} role="gridcell" id="{id}-{layers[l].layer}-{position}" aria-selected={chosen?.position === position && chosen.layer === layers[l].layer} aria-label="{flat(here.token)}, L{layers[l].layer}: {c?.text}"
                style:background={c && c.a > 0.02 ? css(tints[l], +(c.a * cap * faint(layers[l].weight)).toFixed(3)) : undefined} style:padding-right={room ? `${room + 4}px` : undefined}>
                {#if c && !small}<b style:font-size="{fit((c.lead ? "·" : "") + c.text, (col - (density === "numbers" ? 44 : 8) - (c.rank ? 10 : 0) - room) / (c.same ? 1.06 : 1))}px">{#if c.lead}<i>·</i>{/if}{c.text}</b>{#if c.rank}<sup>{c.rank + 1}</sup>{/if}{#if density === "numbers"}<em>{c.more}</em>{/if}{/if}
              </span>
            {/each}
            <button type="button" role="gridcell" class="read" tabindex="-1" aria-label="Token: {here.token}" onclick={(event) => { event.stopPropagation(); onword(position, "read"); }}>{#if density !== "shades"}<span style:font-size="{fit(flat(here.token), col - 8)}px">{flat(here.token)}</span>{/if}</button>
          {:else}
            <span class="wait" aria-hidden="true"></span>
          {/if}
        </div>
      {/each}
      {#if traced}{#key traced}<Traces trace={traced} {frame} lines={n} left={axis} top={HEAD} {dark} over={unit} onover={(key) => { over = null; tip = null; onunit?.(key); }} onpick={(key) => onpick?.(key)} />{/key}{/if}
    </div>
  </div>
  {#if tip && told}
    <div class="peek" class:up={tip.up} style:left="{tip.x}px" style:top="{tip.up ? tip.y - 8 : tip.y + row + 8}px" role="presentation">
      <p>L{told.layer} after <b>{flat(told.read)}</b></p>
      {#each told.tokens as { token, value, rank } (rank)}<p class="one"><span>{#if tokenParts(token).lead}<i>·</i>{/if}{flat(token)}</span><em>{short(value, told.unit)}</em></p>{/each}
    </div>
  {/if}
  {#if mapped}
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="map" style:height="{n * MAP}px" onpointerdown={drag} onpointermove={drag}>
      <canvas bind:this={map}></canvas>
      <i class="part" style:width="{((shape!.prompt - 0.5) / total) * 100}%"></i>
      <b style:left="{window_.from * 100}%" style:width="{window_.size * 100}%"></b>
    </div>
  {/if}
</div>

<style>
  .lensgrid { position: relative; display: grid; gap: 10px; min-width: 0; }
  .scroll { position: relative; overflow: auto hidden; overscroll-behavior-x: contain; border-radius: var(--r-box); outline: 0; scrollbar-width: none; -webkit-user-select: none; user-select: none; }
  .scroll::-webkit-scrollbar { display: none; }
  .scroll:focus-visible { box-shadow: inset 0 0 0 2px var(--tint); }
  .sheet { position: relative; height: 100%; }
  .axis { position: sticky; left: 0; z-index: 3; float: left; width: var(--axis); height: 100%; background: var(--paper); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .axis span { display: flex; align-items: center; gap: 7px; height: var(--row); color: var(--ink3); transition: color var(--fast) var(--ease); }
  .axis .end { height: 30px; }
  .axis .layer { font-size: 12px; }
  .axis .layer i { flex: none; width: 3px; height: calc(var(--row) - 4px); border-radius: 2px; background: var(--own); }
  .axis .layer.on { color: var(--ink); }
  .column { position: absolute; top: 0; bottom: 0; width: var(--col); padding-right: 1px; }
  .said, .read { display: grid; place-items: center; width: 100%; height: 30px; padding: 0 3px; overflow: hidden; border: 0; border-radius: 6px; background: transparent; color: var(--ink); font: 500 var(--type)/18px var(--text); white-space: pre; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .read { color: var(--ink2); }
  /* (The words the lens is held against stand out: what was read for the one that tells what is read.) */
  .reads .said { color: var(--ink2); }
  .reads .read { color: var(--ink); }
  .prompt .said, .prompt .read { color: var(--ink3); }
  .column.over .said, .column.over .read, .column.on .said, .column.on .read { background: var(--wash); }
  .column.on .said, .column.on .read { color: var(--ink); }
  .shades .said, .shades .read { padding: 0; }
  .cell { position: relative; display: flex; align-items: center; height: calc(var(--row) - 1px); margin-bottom: 1px; padding: 0 4px; overflow: hidden; border-radius: 4px; color: var(--ink3); font: 500 var(--type)/1 var(--text); white-space: pre; cursor: pointer; animation: come 180ms var(--ease) both; }
  .shades .cell { padding: 0; border-radius: 1px; }
  .cell b { min-width: 0; overflow-x: clip; font-weight: inherit; line-height: 1.2; }
  .gives .cell { transition: padding var(--fast) var(--ease); }
  .gives .cell b { transition: font-size var(--fast) var(--ease); }
  .cell i { color: var(--ink3); font-style: normal; }
  .cell.strong { color: var(--ink); }
  .cell.same { color: var(--ink); font-weight: 650; }
  .cell sup { margin-left: 2px; color: var(--ink3); font: 600 10.5px/1 var(--text); translate: 0 -4px; }
  .cell em { margin-left: auto; padding-left: 6px; color: var(--ink2); font: 500 11px/1 var(--text); font-variant-numeric: tabular-nums; }
  .strong :is(i, sup, em) { color: inherit; }
  .cell.on { box-shadow: inset 0 0 0 2px var(--ink); }
  .wait { position: absolute; inset: 31px 1px 31px 0; border-radius: 6px; background: var(--wash); opacity: 0.6; }
  .first::before { content: ""; position: absolute; left: -2px; top: 4px; bottom: 4px; width: 2px; border-radius: 1px; background: var(--ink3); opacity: 0.5; }
  @keyframes come { from { opacity: 0; } }

  .peek { position: absolute; z-index: 5; width: 208px; translate: -50% 0; padding: 10px 14px 11px; border-radius: 16px; background: var(--pane-bg); box-shadow: 0 0 0 1px var(--pane-edge), var(--float); -webkit-backdrop-filter: blur(var(--pane-blur)) saturate(var(--pane-sat)); backdrop-filter: blur(var(--pane-blur)) saturate(var(--pane-sat)); color: var(--ink2); font: var(--type-meta); pointer-events: none; }
  .peek.up { translate: -50% -100%; }
  .peek p { margin: 0; }
  .peek p:first-child { margin-bottom: 5px; color: var(--ink3); }
  .peek b { color: var(--ink); font-weight: 600; }
  .peek .one { display: flex; justify-content: space-between; gap: 12px; color: var(--ink); font: 500 13px/20px var(--text); }
  .peek .one span { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; }
  .peek .one i { color: var(--ink3); font-style: normal; }
  .peek .one em { color: var(--ink2); font-style: normal; font-variant-numeric: tabular-nums; }

  .map { position: relative; margin-left: var(--axis); border-radius: 6px; background: var(--wash); cursor: grab; touch-action: none; }
  .map:active { cursor: grabbing; }
  .map canvas { display: block; width: 100%; height: 100%; border-radius: inherit; }
  .map b { position: absolute; top: -4px; bottom: -4px; min-width: 14px; border-radius: 7px; background: color-mix(in oklab, var(--ink) 9%, transparent); box-shadow: inset 0 0 0 1.5px color-mix(in oklab, var(--ink) 46%, transparent); }
  .map .part { position: absolute; left: 0; top: 0; bottom: 0; border-right: 1.5px solid color-mix(in oklab, var(--ink) 34%, transparent); }
  @media (prefers-reduced-motion: reduce) { .cell { animation: none; } }
</style>
