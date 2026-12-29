<script lang="ts" module>
  export interface AtlasField {
    /** Every unit's value per layer: at one token, or at its peak over a reply. */
    layers: Float32Array[];
    /** What a unit is called, by its column and its number. */
    name: (column: number, index: number) => string;
    /** Nine cut points: how strong a cell is among all of them (`strongCuts`). */
    cuts: readonly number[];
  }
</script>

<script lang="ts">
  // The atlas (the Units canvas): every layer a column in its own depth colour, its units as short
  // bars shaded by rank (ten shades, the faintest a tenth). Strongest draws each layer's strongest
  // units, sorted; All draws every neuron of each layer as a cell of a canvas, in neuron order,
  // fading in over the bars. A search lights its matches (their shade kept in the top three) and
  // sinks the rest (the bottom four); the selected unit is an ink bar. A bar is its unit's button
  // (All: the cell under the pointer is), and choosing one chooses the unit and its layer; the rest
  // of a column chooses just the layer, and a wash thumb glides under it. The atlas is one keyboard
  // stop: the arrows move along a column and across the layers (lib/units.ts::atlasStep), All from cell to cell. One layer can stand here by itself
  // (`first`, one column): then its cells are large enough to be pressed one by one.
  import { tick, untrack } from "svelte";
  import { hideTip, showTip } from "@stdlogits/logprob";
  import { night } from "../../lib/night";
  import { bright, dim, glows } from "../../lib/river/shed";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import {
    SHADES,
    atlasStep,
    fieldCell,
    fieldCellAt,
    fieldGeometry,
    fieldLayout,
    shadeOf,
    signedValue,
    unitTitle,
    type AtlasBar,
  } from "../../lib/units";

  let {
    from = 0,
    first = 0,
    of = null,
    columns,
    rows,
    lit,
    selected,
    layer,
    onlayer,
    onunit,
    field = null,
    hits = [],
    pin = null,
    gold = null,
    label,
  }: {
    /** How wide its place is, so that it is as high as it stays from the first frame. */
    from?: number;
    /** The layer of the first column, and how many layers the model has, where these are not all. */
    first?: number;
    of?: number | null;
    columns: AtlasBar[][];
    /** Bars a column holds at most (the plot's height). */
    rows: number;
    /** Units a search matched (null: not searching). */
    lit: ReadonlySet<string> | null;
    selected: string | null;
    layer: number;
    onlayer: (layer: number) => void;
    /** A unit chosen in the atlas: a bar, or (All) the cell under the pointer. */
    onunit: (id: string, layer: number) => void;
    field?: AtlasField | null;
    /** All mode: the cells a search matched, as (column, neuron). */
    hits?: readonly { layer: number; index: number }[];
    /** All mode: the selected neuron, pinned by an ink bar. */
    pin?: { layer: number; index: number } | null;
    /** Whether a layer's units were fitted to the model. */
    gold?: ((layer: number) => boolean) | null;
    label: string;
  } = $props();

  const count = $derived(columns.length);
  const depth = (L: number) => (gold?.(first + L) ? depthTint2 : depthTint)((of ?? count) > 1 ? (first + L) / ((of ?? count) - 1) : 0) ?? "var(--tint)";

  let plot: HTMLDivElement | null = $state(null);
  let canvas: HTMLCanvasElement | null = $state(null);
  let width = $state(untrack(() => from));
  let scheme = $state(0);
  const narrow = $derived(width > 0 && count > 0 && width / count < 14);
  const bar = $derived(narrow ? 2 : 3);
  const plotH = $derived(16 + Math.max(1, rows) * (bar + 2) - 2);
  const all = $derived(field !== null && field.layers.length === count);

  function opacity(shade: number, id: string): number {
    if (lit === null) return SHADES[shade];
    return lit.has(id) ? SHADES[7 + Math.round((shade * 2) / 9)] : SHADES[Math.round((shade * 3) / 9)];
  }

  $effect(() => {
    if (!plot) return;
    const ro = new ResizeObserver(() => { width = plot?.clientWidth ?? 0; });
    ro.observe(plot);
    width = plot.clientWidth;
    // A theme change repaints the field in the new colours.
    const mo = new MutationObserver(() => { scheme += 1; });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class", "style"] });
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const onMedia = () => { scheme += 1; };
    media.addEventListener("change", onMedia);
    return () => { ro.disconnect(); mo.disconnect(); media.removeEventListener("change", onMedia); };
  });

  /** A CSS colour as bytes, read through the page (so a depth mix resolves in the current theme). */
  function bytes(ctx: CanvasRenderingContext2D, css: string): [number, number, number] {
    const el = canvas!;
    el.style.color = css;
    const resolved = getComputedStyle(el).color;
    el.style.color = "";
    ctx.clearRect(0, 0, 1, 1);
    ctx.fillStyle = resolved;
    ctx.fillRect(0, 0, 1, 1);
    const d = ctx.getImageData(0, 0, 1, 1).data;
    return [d[0], d[1], d[2]];
  }

  // Paint the field: each cell its layer's colour at its decile's shade, matches as small full
  // squares. Strongest leaves the last field in place, so it fades out under the bars.
  $effect(() => {
    const cv = canvas;
    const f = field;
    void scheme;
    if (!cv || !f || !all || width <= 0) return;
    const h = plotH;
    const dpr = window.devicePixelRatio || 1;
    const W = Math.round(width * dpr);
    const H = Math.round(h * dpr);
    cv.width = W;
    cv.height = H;
    const ctx = cv.getContext("2d", { willReadFrequently: true });
    if (!ctx) return;
    const tones = Array.from({ length: count }, (_, L) => bytes(ctx, depth(L)));
    ctx.clearRect(0, 0, W, H);
    const { colW, share, top, fh } = fieldLayout(width, h, count, narrow);
    const img = ctx.createImageData(W, H);
    const px = img.data;
    const searching = hits.length > 0;
    const fill = (x0: number, y0: number, x1: number, y1: number, rgb: readonly number[], a: number) => {
      for (let y = Math.max(0, y0); y < y1 && y < H; y++) {
        for (let x = Math.max(0, x0); x < x1 && x < W; x++) {
          const at = (y * W + x) * 4;
          if (px[at + 3] >= a) continue;
          px[at] = rgb[0];
          px[at + 1] = rgb[1];
          px[at + 2] = rgb[2];
          px[at + 3] = a;
        }
      }
    };
    const geom = f.layers.map(values => fieldGeometry(colW * share, fh, values.length));
    for (let L = 0; L < count; L++) {
      const values = f.layers[L];
      const { g, cw, ch } = geom[L];
      const x0 = (L + (1 - share) / 2) * colW;
      for (let i = 0; i < values.length; i++) {
        const sh = shadeOf(values[i], f.cuts);
        const a = Math.round(255 * (searching ? SHADES[Math.round((sh * 3) / 9)] : SHADES[sh]));
        const cx = i % g;
        const cy = (i - cx) / g;
        // (Where there is room for it, they stand a little apart.)
        const gap = Math.min(cw, ch) > 3 ? Math.max(1, Math.round(Math.min(cw, ch) * 0.16 * dpr)) : 0;
        const xa = Math.floor((x0 + cx * cw) * dpr);
        const xb = Math.max(xa + 1, Math.floor((x0 + (cx + 1) * cw) * dpr) - gap);
        const ya = Math.floor((top + cy * ch) * dpr);
        const yb = Math.max(ya + 1, Math.floor((top + (cy + 1) * ch) * dpr) - gap);
        fill(xa, ya, xb, yb, tones[L], a);
      }
    }
    for (const hit of hits) {
      const values = f.layers[hit.layer];
      if (!values) continue;
      const { g, cw, ch } = geom[hit.layer];
      const x = (hit.layer + (1 - share) / 2) * colW + ((hit.index % g) + 0.5) * cw;
      const y = top + (Math.floor(hit.index / g) + 0.5) * ch;
      const s = Math.round(1.5 * dpr);
      const cx = Math.round(x * dpr);
      const cy = Math.round(y * dpr);
      for (let yy = cy - s; yy < cy + s; yy++) for (let xx = cx - s; xx < cx + s; xx++) {
        if (yy < 0 || yy >= H || xx < 0 || xx >= W) continue;
        const at = (yy * W + xx) * 4;
        px[at] = tones[hit.layer][0];
        px[at + 1] = tones[hit.layer][1];
        px[at + 2] = tones[hit.layer][2];
        px[at + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    // What stands about it is lit by it: of each column so much, by height, as its cells are bright there.
    const places: Parameters<typeof bright>[0][number][] = [];
    for (let L = 0; L < count; L++) {
      const values = f.layers[L], { g, ch } = geom[L], bins = Math.max(1, Math.round(fh / 40)), sums = new Float32Array(bins), all_ = new Float32Array(bins);
      for (let i = 0; i < values.length; i += 1) { const at = Math.min(bins - 1, Math.floor((((i - (i % g)) / g) * ch * bins) / fh)); sums[at] += SHADES[shadeOf(values[i], f.cuts)]; all_[at] += 1; }
      const color = tones[L].map((v) => v / 255) as [number, number, number];
      for (let i = 0; i < bins; i += 1) if (all_[i]) places.push({ x: (L + 0.5) * colW, y: top + ((i + 0.5) * fh) / bins, size: (colW * share * fh) / bins, color, much: (0.3 * sums[i]) / all_[i] });
    }
    glows(own, cv, bright(places, 16, night()), 16);
  });
  const own = {};
  $effect(() => () => dim(own));

  const layout = $derived(fieldLayout(width, plotH, count, narrow));
  const totals = $derived(field?.layers.map(values => values.length) ?? []);

  const pinBox = $derived.by(() => {
    if (!all || !pin || !field || width <= 0) return null;
    const total = totals[pin.layer];
    if (!total) return null;
    const cell = fieldCell(layout, pin.layer, pin.index, total);
    // (A cell that can be seen is ringed itself; else a bar across the column says where it is.)
    if (Math.min(cell.w, cell.h) > 3) return { x: cell.x - 2, y: cell.y - 2, w: cell.w + 3, h: cell.h + 3, ring: true };
    const wide = narrow ? 1 : 0.86;
    return { x: (pin.layer + (1 - wide) / 2) * layout.colW, y: cell.y + cell.h / 2 - bar / 2, w: layout.colW * wide, h: bar, ring: false };
  });

  // ---------- the one keyboard stop: a column's button (row -1) or one of its bars
  let cursor = $state<{ layer: number; row: number } | null>(null);
  const lengths = $derived(columns.map(col => col.length));
  /** The tab stop: the last place focused, else the selected unit's bar, else the layer's button. */
  const stop = $derived.by((): { layer: number; row: number } => {
    if (cursor && cursor.layer < count && cursor.row < (lengths[cursor.layer] ?? 0)) return cursor;
    for (let L = 0; L < count; L++) {
      const row = columns[L].findIndex(b => b.id === selected);
      if (row >= 0) return { layer: L, row };
    }
    return { layer: Math.max(0, Math.min(count - 1, layer - first)), row: -1 };
  });
  const isStop = (L: number, row: number) => stop.layer === L && stop.row === row;

  function onKey(event: KeyboardEvent, L: number, row: number): void {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    if (all && cellStep(event, L)) return;
    const next = atlasStep(lengths, { layer: L, row }, event.key);
    if (!next) return;
    event.preventDefault();
    if (next.layer !== L || !all) cursor = next;
    void tick().then(() => plot?.querySelector<HTMLElement>(`[data-at="${next.layer}:${next.row}"]`)?.focus());
  }

  /** All: up and down go from cell to cell; where a layer stands by itself, left and right do too. */
  function cellStep(event: KeyboardEvent, L: number): boolean {
    const alone = count === 1, by = { ArrowUp: "up", ArrowDown: "down", ...(alone ? { ArrowLeft: "left", ArrowRight: "right" } : {}) }[event.key], total = totals[L];
    if (!by || !field || !total) return false;
    event.preventDefault();
    const { g } = fieldGeometry(layout.colW * layout.share, layout.fh, total), now = pin?.layer === L ? pin.index : null;
    const next = now === null ? 0 : Math.max(0, Math.min(total - 1, now + (by === "up" ? -g : by === "down" ? g : by === "left" ? -1 : 1)));
    if (next !== now) onunit(field.name(L, next), first + L);
    return true;
  }

  /** All: the neuron under a point of the page, from where it is in the plot. */
  function cellAt(x: number, y: number): { layer: number; index: number } | null {
    if (!all || !plot) return null;
    const box = plot.getBoundingClientRect();
    return fieldCellAt(layout, x - box.left, y - box.top, totals);
  }
  /** Where the pointer went down. A click reports whole pixels and a pointer event fractions of
   *  one, and a cell can be narrower than a pixel: the click takes the press's point, so it chooses
   *  the cell the hover named. */
  let pressAt: { x: number; y: number } | null = null;
  function pointField(event: PointerEvent): void {
    const hit = cellAt(event.clientX, event.clientY);
    if (!hit || !field || !plot) { hideTip(); return; }
    const cell = fieldCell(layout, hit.layer, hit.index, totals[hit.layer]);
    const box = plot.getBoundingClientRect();
    // The first waits for the pointer to rest, as every tip does; once one shows, the rest follow the pointer at once.
    showTip(new DOMRect(box.left + cell.x, box.top + cell.y, Math.max(1, cell.w), Math.max(1, cell.h)),
      { body: unitTitle(field.name(hit.layer, hit.index)), sub: signedValue(field.layers[hit.layer][hit.index] ?? 0) },
      { wait: true });
  }
  /** A column's own button: its layer, or (All, by pointer) the neuron in the cell under it. */
  function chooseColumn(event: MouseEvent, L: number): void {
    const at = pressAt ?? { x: event.clientX, y: event.clientY };
    pressAt = null;
    const hit = event.detail > 0 ? cellAt(at.x, at.y) : null;
    if (hit && field) onunit(field.name(hit.layer, hit.index), first + hit.layer);
    else onlayer(first + L);
  }

  // Every layer's number where a column has room for it, else every second, fourth or eighth; the chosen one's always, the
  // ones it would touch then left out.
  const ends = $derived.by(() => {
    const each = width / Math.max(1, count), every = [1, 2, 4, 8].find((n) => each * n >= 20) ?? 16, at = layer - first, clear = Math.ceil(26 / Math.max(1, each));
    return Array.from({ length: count }, (_, L) => { const on = L === at; return { on, text: on || (L % every === 0 && Math.abs(L - at) >= Math.min(clear, every === 1 ? 1 : clear)) ? `${on && every > 1 ? "L" : ""}${first + L}` : "" }; });
  });
</script>

<div class="atlas" style:--count={count} role="group" aria-label={label}>
  <div class="plot" class:all class:narrow bind:this={plot} style:height="{plotH}px" style:--bar="{bar}px">
    <span class="thumb" aria-hidden="true" style:transform="translateX({(layer - first) * 100}%)"></span>
    {#each columns as col, L (L)}
      <div class="col" style:--c={depth(L)} style:--L={L}>
        <button type="button" class="lay" aria-label={`Layer ${first + L}`} aria-pressed={first + L === layer} data-at="{L}:-1" tabindex={isStop(L, -1) ? 0 : -1}
          onclick={(e) => chooseColumn(e, L)} onkeydown={(e) => onKey(e, L, -1)} onfocus={() => { cursor = { layer: L, row: -1 }; }}
          onpointerdown={(e) => (pressAt = { x: e.clientX, y: e.clientY })}
          onpointermove={all ? pointField : undefined} onpointerleave={all ? hideTip : undefined}></button>
        {#each col as b, row (b.id)}
          <button type="button" class="u" class:sel={b.id === selected} style:--o={opacity(b.shade, b.id)}
            aria-label={`${unitTitle(b.id)}, ${signedValue(b.value)}`} aria-pressed={b.id === selected} data-at="{L}:{row}" tabindex={isStop(L, row) ? 0 : -1}
            data-tip={unitTitle(b.id)} data-tip-sub={signedValue(b.value)}
            onclick={() => onunit(b.id, first + L)} onkeydown={(e) => onKey(e, L, row)} onfocus={() => { cursor = { layer: L, row }; }}><i></i></button>
        {/each}
      </div>
    {/each}
    <canvas class="field" bind:this={canvas} style:height="{plotH}px" aria-hidden="true"></canvas>
    {#if pinBox}<span class="pin" class:ring={pinBox.ring} aria-hidden="true" style:width="{pinBox.w}px" style:height="{pinBox.h}px" style:transform="translate({pinBox.x}px, {pinBox.y}px)"></span>{/if}
  </div>
  {#if count > 1}
    <div class="scale" class:narrow aria-hidden="true">
      {#each ends as t, L (L)}<span class:on={t.on}><b>{t.text}</b></span>{/each}
    </div>
  {/if}
</div>

<style>
  .atlas { display: grid; gap: var(--s1); min-width: 0; user-select: none; -webkit-user-select: none; }
  .plot { position: relative; isolation: isolate; display: grid; grid-template-columns: repeat(var(--count), minmax(0, 1fr)); overflow: clip; transition: height var(--glide) var(--ease); }
  .thumb { position: absolute; left: 0; top: 0; bottom: 0; z-index: -1; width: calc(100% / var(--count)); border-radius: var(--r-col); background: var(--wash); pointer-events: none; transition: transform var(--glide) var(--ease); }
  .col { position: relative; display: grid; align-content: start; min-width: 0; padding: var(--s2) 0; }
  /* The column's own button lies under its bars: the space around them chooses the layer. */
  .lay { position: absolute; inset: 0; padding: 0; border: 0; border-radius: var(--r-col); background: transparent; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  @media (hover: hover) { .col:hover > .lay:not([aria-pressed="true"]) { background: var(--wash); } }
  /* A bar's button is its row of the column: the bar and the gap under it, edge to edge. */
  .u { position: relative; display: flex; width: 100%; justify-content: center; align-items: flex-start; height: calc(var(--bar) + 2px); padding: 0; border: 0; border-radius: 2px; background: transparent; cursor: pointer; }
  .u > i { display: block; width: 62%; height: var(--bar); border-radius: 2px; background: var(--c); opacity: var(--o); transition: width var(--glide) var(--ease), background-color var(--glide) var(--ease), opacity var(--glide) var(--ease); animation: arrive var(--in) var(--ease) backwards; animation-delay: calc(var(--L) * 16ms); transform-origin: left center; }
  @media (hover: hover) { .u:hover > i { width: 86%; opacity: 1; } }
  .u.sel > i { width: 86%; background: var(--ink); opacity: 1; }
  .narrow .u > i { width: 70%; border-radius: 1px; }
  .narrow .u.sel > i, .narrow .u:hover > i { width: 100%; }
  @keyframes arrive { from { opacity: 0; transform: scaleX(0.2); } }
  .field { position: absolute; left: 0; top: 0; display: block; width: 100%; opacity: 0; pointer-events: none; transition: opacity var(--glide) var(--ease); }
  .all .field { opacity: 1; }
  .pin { position: absolute; left: 0; top: 0; border-radius: 2px; background: var(--ink); pointer-events: none; transition: transform var(--glide) var(--ease), width var(--glide) var(--ease); }
  .ring { border-radius: 3px; background: none; box-shadow: 0 0 0 2px var(--ink); }
  .scale { display: grid; grid-template-columns: repeat(var(--count), minmax(0, 1fr)); height: 16px; }
  .scale > span { position: relative; }
  .scale b { position: absolute; left: 50%; top: 0; translate: -50% 0; color: var(--ink3); font: var(--type-meta); font-weight: 400; white-space: nowrap; transition: color var(--glide) var(--ease); }
  .scale .on b { color: var(--ink); font-weight: 600; }
  /* (Where a column is narrower than its number the first and the last end with the chart.) */
  .scale.narrow > span:first-child b { left: 0; translate: 0; }
  .scale.narrow > span:last-child b { left: auto; right: 0; translate: 0; }
  @media (prefers-reduced-motion: reduce) { .u > i { animation: none; } }
  @media (forced-colors: active) { .u > i { background: CanvasText; } .u.sel > i { background: Highlight; } }
</style>
