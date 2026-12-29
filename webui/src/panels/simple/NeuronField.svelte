<script lang="ts">
  // Every neuron of the model where one can take hold of it: a column for each layer and a light for each neuron, as bright
  // as it fired in the last answer, or one layer that lies open. The hardest ones carry their names. Under the pointer is a
  // glass where the lights are small, and what it is over is said beside it; a neuron that was chosen stays lit and keeps
  // its name.
  import type { Snippet } from "svelte";
  import { fadeIn, fadeOut, Icon, IconButton } from "@stdlogits/logprob";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import River from "../../lib/river/River.svelte";
  import { clamp } from "../../lib/river/courses";
  import type { Field as Cells } from "../../lib/river/engine";
  import type { Scene, Spot } from "../../lib/river/stage.svelte";
  import { MARK } from "../../lib/simple/explore";
  import { beside, blockOf, brightness, cellAt, cellOf, layerField, loud, peakKey, unasked, unitAt, wholeField, type Block, type Bounds, type Peaks, type Side } from "../../lib/simple/field";
  import { brief } from "../../lib/brief";
  import { textWidth } from "../../lib/ui/textWidth.svelte";
  import type { ModelArchitectureJSON } from "../../lib/types";
  import type { UnitKind } from "../../lib/unitTerms";
  import { parseUnit } from "../../lib/units";

  let { w, h, spare, rim, narrow, shape, side, layer, selected, face, over = $bindable(null), peaks, bounds, unit: per, picked, say, want, onpick, onlayer, onleave, children }: {
    w: number;
    h: number;
    /** The room to its right, into which its light may run: none on a phone, whose page must not be wider than its window. */
    spare: number;
    /** How far the field keeps from the edges at its sides. */
    rim: number;
    narrow: boolean;
    shape: ModelArchitectureJSON;
    side: Side;
    /** The layer that lies open, or all of them. */
    layer: number | null;
    /** The neuron that was chosen. */
    selected: string | null;
    /** The side of it that is read beside the map. */
    face: "+" | "-" | null;
    /** The one that is pointed at, here or in the list. */
    over?: string | null;
    /** How hard each fired in the last answer, once that is known. */
    peaks: Peaks | null;
    /** What counts as quiet and what as loud, of each kind. */
    bounds: ReadonlyMap<UnitKind, Bounds>;
    /** What a value is told in: `(value) => "12 times its usual"`. */
    unit: (value: number, kind: UnitKind) => string;
    /** The ones that are to stand out instead of the loudest: what was looked for, or was turned. */
    picked: readonly string[] | null;
    say: (id: string, kind: UnitKind, pole: "+" | "-") => { text: string; sure: boolean; /** Its name is on its way. */ awaited: boolean };
    want: (units: readonly { unit: string }[]) => void;
    onpick: (id: string, pole: "+" | "-" | null) => void;
    onlayer: (layer: number | null) => void;
    /** One step back: out of the neuron, or out of the layer. */
    onleave: () => void;
    /** What stands over it at the left. */
    children?: Snippet;
  } = $props();

  const layers = $derived(shape.layers), depth = (at: number) => at / Math.max(1, layers - 1);
  const tintOf = (block: Pick<Block, "layer" | "gold">) => (block.gold ? depthTint2 : depthTint)(depth(block.layer)) ?? "var(--tint)";
  const nameOf = ({ layer, kind }: Pick<Block, "layer" | "kind">, index: number) => unitAt(layer, kind, index), bright = (value: number, kind: UnitKind) => brightness(value, bounds.get(kind));

  // ---- where everything lies -------------------------------------------------------------------------------------

  const bar = 52, foot = $derived(narrow ? 40 : 48), caption = 28;
  /** The room between two bands: above a caption the light of the band over it goes out, and under it lies a line's breath. */
  const between = $derived(caption + (narrow ? 8 : 14));
  const box = $derived({ left: rim, right: Math.max(rim + 40, w - rim), top: bar + (side === "attention" ? caption : 6), bottom: Math.max(bar + 60, h - foot - 8) });
  const step = $derived((box.right - box.left) / layers);
  const blocks = $derived<Block[]>(layer === null ? wholeField(shape, side, box, between) : layerField(shape, side, layer, box, 18 + caption));
  const cell = $derived(Math.min(...blocks.map(({ cw, ch }) => Math.min(cw, ch)), 99));
  /** The lights are too small to be pressed one by one: a glass goes over them. */
  const fine = $derived(cell < 7.5);
  const r = $derived(clamp(Math.min(w, h) * 0.12, 38, 64)), strength = $derived(clamp(15 / Math.max(0.5, cell) - 1, 0.9, 7));
  const acts = $derived.by(() => {
    if (!peaks) return null;
    const out = new Map<string, Float32Array>();
    for (const { layer, kind } of blocks) { const values = peaks.get(peakKey(layer, kind)); if (values) out.set(peakKey(layer, kind), values.map((v) => bright(v, kind))); }
    return out;
  });
  const field = $derived<Cells>({ step: cell, cells: blocks.map(({ layer, kind, n, x, y, cols, cw, ch, gold }) => ({ layer, n, x, y, cols, cw, ch, gold, act: acts?.get(peakKey(layer, kind)) ?? null })) });

  let scene = $state<Scene | null>(null), map: HTMLElement | null = $state(null);
  // (What each came to is told later than where it lies, a kind at a time: then only their light changes.)
  let laid: { scene: Scene; key: string } | null = null;
  $effect(() => {
    if (!scene) return;
    const key = `${side} ${layer} ${w} ${h} ${rim} ${layers}`, courses = [{ key: "field", units: true, lights: 0, sway: layer === null ? 1 : clamp(cell * 0.2, 0.6, 2), field, at: across }];
    if (laid?.scene === scene && laid.key === key) scene.shift(courses); else scene.lay(courses, { seconds: 1, swerve: 0.35 });
    laid = { scene, key };
  });
  /** (Where a course runs is told to whatever wants to know how long it is: from the first layer to the last.) */
  const across = $derived(Float32Array.from({ length: 44 * 4 }, (_, i) => [box.left + ((box.right - box.left) * Math.floor(i / 4)) / 43, (box.top + box.bottom) / 2, (box.bottom - box.top) / 2, 1][i % 4]));

  // ---- the ones that stand out -------------------------------------------------------------------------------------

  interface Known { id: string; kind: UnitKind; layer: number; index: number; pole: "+" | "-"; value: number | null; x: number; y: number; block: Block }
  function known(id: string | null, pole: "+" | "-" | null = null): Known | null {
    const ref = id ? parseUnit(id) : null, block = ref && blockOf(blocks, ref.layer, ref.kind);
    if (!ref || !block || ref.index >= block.n) return null;
    const value = peaks?.get(peakKey(ref.layer, ref.kind))?.[ref.index] ?? null;
    return { id: ref.id, kind: ref.kind, layer: ref.layer, index: ref.index, pole: pole ?? ((value ?? 0) < 0 ? "-" : "+"), value, block, ...cellOf(block, ref.index) };
  }
  const loudest = $derived(picked ? picked.map((id) => known(id)).filter((one): one is Known => one !== null) : peaks ? loud(peaks, blocks, bounds, narrow ? 14 : layer === null ? 26 : 20, layer === null ? 2 : Infinity).map(({ unit }) => known(unit)!) : []);
  $effect(() => { if (loudest.length) want(loudest.map(({ id }) => ({ unit: id }))); });
  /** Chosen on the side it fired on, once that is known. */
  function pick(id: string): void { const own = known(id); onpick(id, own?.value ? own.pole : null); }
  const chosen = $derived(known(selected, face)), pointed = $derived(known(over, over === selected ? face : null)), at = $derived(pointed ?? chosen);
  $effect(() => { if (at) want([{ unit: at.id }]); });
  const spots = $derived.by(() => {
    const out = new Map<string, Spot>(), put = (one: Known, size: number, light: number) => out.set(one.id, { key: one.id, x: one.x, y: one.y, size, kind: MARK[one.kind], depth: depth(one.layer), second: one.block.gold, light, set: true });
    const big = fine ? 3.4 : clamp(cell * 0.36, 3.4, 6);
    for (const one of loudest) put(one, big * (0.8 + 0.35 * (one.value === null ? 0.6 : bright(one.value, one.kind))), 1.7);
    if (chosen) put(chosen, big * 1.5, 2.6);
    if (pointed && pointed !== chosen) put(pointed, big * 1.35, 2.3);
    return [...out.values()];
  });
  $effect(() => { scene?.mark(spots); });
  /** All of them together are a quiet ground for the ones that fired. (The smaller the cells the more light there is in the same room.) */
  const quiet = $derived(clamp(0.66 - cell * 0.1, 0.12, 0.5));
  $effect(() => { scene?.glass(at && fine ? { x: at.x, y: at.y, r, strength, gold: at.block.gold } : null, picked ? 0.5 : quiet + (at && fine ? 0.14 : 0)); });

  const CAPTIONS: Partial<Record<UnitKind, [string, string]>> = { ov: ["OV", "what is carried to a word"], q: ["Q", "what a word looks for"], k: ["K", "what a word is found by"], qk: ["QK", "what a word looks for and finds"] };
  /** Each band says once what its neurons are for. */
  const captions = $derived(side === "mlp" ? [] : [...new Map(blocks.toSorted((a, b) => a.y - b.y || a.x - b.x).map((one) => [one.kind, one])).values()].map(({ kind, y }) => ({ kind, y, told: CAPTIONS[kind]! })));

  /** Names beside the loudest, as many as there is room for: none lies on another, on one of the lights that stand out, or under the card. */
  const SMALL = 13.5;
  const names = $derived.by(() => {
    const out: { id: string; text: string; x: number; y: number; wide: number; tint: string }[] = [], room = narrow ? (layer === null ? 5 : 6) : 15, widest = narrow ? 150 : 240;
    const taken: [number, number, number, number][] = card ? [[card.left, card.top, card.left + card.wide, card.top + high]] : [];
    for (const { y, kind } of captions) taken.push([box.left, y - caption, box.left + Math.ceil(textWidth(CAPTIONS[kind]!.join("  "), 13.5, { weight: 600, family: "--text" })) + 8, y - 4]);
    if (at) taken.push([at.x - (fine ? r : 12), at.y - (fine ? r : 12), at.x + (fine ? r : 12), at.y + (fine ? r : 12)]);
    for (const one of loudest) {
      if (out.length >= room) break;
      if (one.id === at?.id) continue;
      const told = say(one.id, one.kind, one.pole);
      if (!told.sure || unasked(told.text)) continue;
      // (Only a name that comes to an end where there is room for it: the whole of it is on the card.)
      const measure = (text: string) => Math.ceil(textWidth(text, SMALL, { weight: 500, family: "--text" })) + 17, text = brief(told.text, (some) => measure(some) <= widest);
      if (text === null) continue;
      const wide = measure(text), off = (fine ? 5 : cell * 0.5) + 4;
      for (const [x, y] of [0, -8, 8].flatMap((by) => [[one.x + off, one.y + by], [one.x - off - wide, one.y + by]])) {
        const own: [number, number, number, number] = [x, y - 11, x + wide, y + 11];
        if (own[0] < 4 || own[2] > w - 4 || own[1] < bar - 6 || own[3] > h - foot + 4 || taken.some(([a, b, c, d]) => own[0] < c + 4 && own[2] > a - 4 && own[1] < d + 3 && own[3] > b - 3)) continue;
        if (loudest.some((other) => other !== one && other.x > own[0] - 6 && other.x < own[2] + 6 && other.y > own[1] - 5 && other.y < own[3] + 5)) continue;
        taken.push(own);
        out.push({ id: one.id, text, x, y, wide, tint: tintOf(one.block) });
        break;
      }
    }
    return out;
  });

  /** What is said of the one that is pointed at, or else of the one that was chosen: beside the glass where there is room. */
  let high = $state(66), last: { id: string; pole: "+" | "-" } | null = null;
  /** (It stays with the one before until the next one's name is here, which takes a moment: so it moves once and is never gone.) */
  const told_ = $derived.by(() => {
    if (!at) { last = null; return null; }
    const own = say(at.id, at.kind, at.pole);
    if (!own.awaited) { last = { id: at.id, pole: at.pole }; return { at, about: own }; }
    const before = last && known(last.id, last.pole);
    return before && { at: before, about: say(before.id, before.kind, before.pole) };
  });
  const card = $derived.by(() => {
    if (!told_) return null;
    const { at } = told_;
    const far = (fine ? r : 13) + 12, top = bar - 4, end = h - foot + 6, room = Math.max(at.x, w - at.x) - far - 10;
    const over = at.y - far - high > top, under = at.y + far + high < end;
    // (In a low window there is no height over or under it, so what's beside it is used. A card never lies on the layers' numbers.)
    const beside = !over && !under && room >= 190, wide = Math.min(336, beside ? room : w - 24), right = at.x + far + wide <= w - 10, left = at.x - far - wide >= 10;
    if ((beside || w >= 560) && (right || left)) return { left: right ? at.x + far : at.x - far - wide, top: clamp(at.y - 33, bar, Math.max(bar, h - foot - high - 6)), wide, side: right ? "right" : "left" };
    // (Where it fits nowhere it covers a little of the glass.)
    const above = over || (!under && at.y > (bar + h - foot) / 2);
    return { left: clamp(at.x - wide / 2, 12, w - wide - 12), top: above ? Math.max(top, at.y - far - high) : Math.min(at.y + far, end - high), wide, side: above ? "above" : "below" };
  });
  const NOUN: Record<UnitKind, string> = { mlp: "neuron", ov: "OV neuron", qk: "QK neuron", q: "query neuron", k: "key neuron", head: "head", expert: "expert" };

  // ---- taking hold of it ---------------------------------------------------------------------------------------------

  const point = (event: PointerEvent) => { const own = map!.getBoundingClientRect(); return { x: event.clientX - own.left, y: event.clientY - own.top }; };
  /** The neuron at a place: one that stands out, if it is as near as that, or the one whose cell it is. */
  function find(x: number, y: number): string | null {
    let best: Known | null = null, near = fine ? 8 : 0;
    for (const one of loudest) { const far = Math.hypot(one.x - x, one.y - y); if (far < near) { best = one; near = far; } }
    if (best) return best.id;
    const name = names.find((one) => x >= one.x && x <= one.x + one.wide && Math.abs(y - one.y) < 11);
    if (name) return name.id;
    const found = cellAt(blocks, x, y, layer === null ? Math.max(6, step * 0.2) : 10);
    return found ? nameOf(found.block, found.index) : null;
  }
  let press: { id: number; x: number; y: number; at: number; touch: boolean; moved: boolean; timer: ReturnType<typeof setTimeout> | null } | null = null;
  /** (Under a finger nobody sees anything: there the glass stands over it.) */
  const lift = $derived(fine ? r * 0.95 : 0);
  function down(event: PointerEvent): void {
    if ((event.target as Element).closest("button, [role='slider']")) return;
    const { x, y } = point(event), touch = event.pointerType !== "mouse";
    press = { id: event.pointerId, x, y, at: event.timeStamp, touch, moved: false, timer: null };
    map?.setPointerCapture(event.pointerId);
    if (!touch) over = find(x, y);
    else press.timer = setTimeout(() => { if (press) { press.moved = true; over = find(x, y - lift); navigator.vibrate?.(8); } }, 210);
  }
  function move(event: PointerEvent): void {
    const { x, y } = point(event);
    if (!press) { if (event.pointerType === "mouse") over = (event.target as Element).closest("button, [role='slider']") ? null : find(x, y); return; }
    if (event.pointerId !== press.id) return;
    if (!press.moved && Math.hypot(x - press.x, y - press.y) > 7) { press.moved = true; if (press.timer) clearTimeout(press.timer); }
    if (press.moved || !press.touch) over = find(x, y - (press.touch ? lift : 0)) ?? over;
  }
  function up(event: PointerEvent): void {
    if (!press || event.pointerId !== press.id) return;
    const { x, y } = point(event), { touch, moved, timer } = press;
    press = null;
    if (timer) clearTimeout(timer);
    // (A short tap on a small picture is too coarse for one neuron: it opens the layer that was tapped.)
    if (touch && !moved && layer === null) {
      const near = loudest.find((one) => Math.hypot(one.x - x, one.y - y) < 14);
      if (near) onpick(near.id, near.pole); else { const own = Math.floor((x - box.left) / step); if (own >= 0 && own < layers && y > box.top - 20 && y < box.bottom + 20) onlayer(own); }
      return;
    }
    const id = moved && touch ? over : find(x, y);
    if (touch) over = null;
    if (id) pick(id);
  }
  function cancel(): void { if (press?.timer) clearTimeout(press.timer); press = null; over = null; }

  function keys(event: KeyboardEvent): void {
    if (event.key === "Escape") { if (selected || layer !== null) { event.preventDefault(); event.stopPropagation(); onleave(); } return; }
    if (event.key === "Enter" && layer === null && chosen) { event.preventDefault(); onlayer(chosen.layer); return; }
    const way = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as const)[event.key as "ArrowLeft"], leap = event.key === "PageUp" ? 1 : event.key === "PageDown" ? -1 : 0;
    if (!way && !leap) return;
    event.preventDefault();
    const from = chosen ?? loudest[0] ?? null;
    if (!from) { if (blocks[0]) pick(nameOf(blocks[0], 0)); return; }
    const to = leap || (layer === null && (way === "left" || way === "right")) ? from.layer + (leap || (way === "left" ? -1 : 1)) : null;
    if (to !== null) {
      if (to < 0 || to >= layers) return;
      const kind = wholeField(shape, side, box, between).find((one) => one.layer === to && one.kind === from.kind);
      if (kind) pick(nameOf(kind, Math.min(kind.n - 1, from.index))); else onlayer(to);
      return;
    }
    const next = beside(from.block, from.index, way!);
    if (next !== null) pick(nameOf(from.block, next));
  }

  // ---- the layers at its foot --------------------------------------------------------------------------------------------

  let hovered = $state<number | null>(null);
  const every = $derived([1, 2, 4, 5, 10, 20].find((n) => n * step >= 26) ?? 20), shown = $derived(hovered ?? layer ?? at?.layer ?? null), middle = (own: number) => box.left + (own + 0.5) * step;
  const layerAt = (event: PointerEvent) => clamp(Math.floor((event.clientX - map!.getBoundingClientRect().left - box.left) / step), 0, layers - 1);
</script>

<!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
<div bind:this={map} class="map" class:narrow style:width="{w}px" style:height="{h}px" role="application" tabindex="0"
  aria-label={layer === null ? "All neurons, layer by layer. Left and right go from layer to layer, up and down from neuron to neuron. Enter opens the layer." : `The neurons of layer ${layer}. The arrow keys go from neuron to neuron, Page Up and Page Down from layer to layer. Escape goes back.`}
  onkeydown={keys} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={cancel} onpointerleave={() => { if (!press) over = null; }} oncontextmenu={(event) => { if (press?.touch) event.preventDefault(); }}>
  <River bind:scene edge={{ left: 0, top: narrow ? 30 : 12, right: Math.min(20, spare), bottom: narrow ? 44 : 0 }} />

  {#if layer === null && hovered !== null}<div class="column" style:left="{box.left + hovered * step}px" style:width="{step}px" style:top="{bar - 4}px" style:bottom="{foot - 4}px" style:--own={depthTint(depth(hovered))} transition:fadeIn={{ duration: 120 }}></div>{/if}
  {#each captions as { kind, y, told } (kind)}<p class="caption" class:under={card !== null && card.top < y && card.top + high > y - caption && card.left < box.left + 200} style:left="{box.left}px" style:top="{y - caption}px"><b>{told[0]}</b> {told[1]}</p>{/each}
  {#each names as one (one.id)}<span class="name" data-catch class:dim={at !== null} style:left="{one.x}px" style:top="{one.y}px" style:width="{one.wide}px" style:--own={one.tint} in:fadeIn={{ duration: 240, delay: 260 }}>{one.text}</span>{/each}
  {#if chosen && !fine}<i class="ring" style:left="{chosen.x}px" style:top="{chosen.y}px" style:--size="{Math.max(20, cell * 1.9)}px" in:fadeIn></i>{/if}
  {#if told_ && card}
    {@const { at, about } = told_}
    <div class="card {card.side}" style:translate="{card.left}px {card.top}px" style:width="{card.wide}px" style:--own={tintOf(at.block)} aria-hidden="true" in:fadeIn={{ duration: 140 }} out:fadeOut={{ duration: 120 }}>
      <span bind:offsetHeight={high}><b class:quiet={!about.sure}>{about.text}</b><small>Layer {at.layer}{about.text.endsWith(` ${at.index}`) ? "" : `, ${NOUN[at.kind]} ${at.index}`}{at.value && (at.value < 0) === (at.pole === "-") ? ` · ${per(at.value, at.kind)}` : ""}</small></span>
    </div>
  {/if}

  <div class="bar" style:left="{box.left}px" style:right="{w - box.right}px">
    {@render children?.()}
    {#if layer !== null}
      <div class="turn" in:fadeIn>
        {#if !narrow}<IconButton icon="left" label="The layer before (Page Down)" disabled={layer === 0} onclick={() => onlayer(layer - 1)} /><b>Layer {layer}</b><IconButton icon="right" label="The layer after (Page Up)" disabled={layer === layers - 1} onclick={() => onlayer(layer + 1)} />{/if}
        <button type="button" class="back" aria-label={narrow ? `Close layer ${layer}` : undefined} onclick={() => onlayer(null)}>{narrow ? (w < 330 ? `L${layer}` : `Layer ${layer}`) : "All layers"}{#if narrow}<Icon name="close" size={14} />{/if}</button>
      </div>
    {/if}
  </div>

  <div class="layers" role="slider" tabindex="0" aria-label="Layer" aria-valuemin={0} aria-valuemax={layers - 1} aria-valuenow={layer ?? 0} aria-valuetext={layer === null ? "All layers" : `Layer ${layer}`} style:left="{box.left}px" style:width="{box.right - box.left}px" style:height="{foot}px"
    onpointermove={(event) => { event.stopPropagation(); over = null; hovered = layerAt(event); }} onpointerleave={() => { hovered = null; }}
    onpointerdown={(event) => { event.stopPropagation(); (event.currentTarget as Element).setPointerCapture(event.pointerId); hovered = layerAt(event); }}
    onpointerup={(event) => { event.stopPropagation(); onlayer(layerAt(event)); if (event.pointerType !== "mouse") hovered = null; }} onpointercancel={() => { hovered = null; }}
    onkeydown={(event) => { const by = event.key === "ArrowRight" || event.key === "ArrowUp" ? 1 : event.key === "ArrowLeft" || event.key === "ArrowDown" ? -1 : 0; if (by) { event.preventDefault(); event.stopPropagation(); onlayer(clamp((layer ?? (by > 0 ? -1 : layers)) + by, 0, layers - 1)); } }}>
    {#each { length: layers } as _, own (own)}
      {@const near = shown !== null && own !== shown && Math.abs(own - shown) * step < 24}
      <i class:on={own === shown} style:left="{middle(own) - box.left}px" style:--own={depthTint(depth(own))}></i>
      {#if (own % every === 0 && !near) || own === shown}<span class:on={own === shown} style:left="{middle(own) - box.left}px">{own}</span>{/if}
    {/each}
  </div>
</div>

<style>
  .map { position: absolute; left: 0; top: 0; outline: 0; cursor: crosshair; touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .map:focus-visible::after { content: ""; position: absolute; inset: 4px; border-radius: var(--r-row); box-shadow: 0 0 0 2px var(--tint); pointer-events: none; }
  .column { position: absolute; border-radius: 10px; background: color-mix(in oklab, var(--own) 12%, transparent); pointer-events: none; }
  .caption { position: absolute; margin: 0 0 0 -7px; padding: 0 7px; border-radius: 9px; background: color-mix(in oklab, var(--paper) 90%, transparent); color: var(--ink2); font: 500 13.5px/18px var(--text); white-space: nowrap; pointer-events: none; }
  /* (The card of the one that is pointed at lies over it.) */
  .caption.under { opacity: 0; }
  .caption b { margin-right: 4px; color: var(--ink); font-weight: 600; }
  .name::after { opacity: var(--in-picture, 0.55); }
  .name { position: absolute; box-sizing: border-box; translate: 0 -50%; padding: 0 8px; border-radius: 9px; background: color-mix(in oklab, var(--own) 9%, color-mix(in oklab, var(--paper) 91%, transparent)); color: var(--ink); font: 500 13.5px/21px var(--text); white-space: nowrap; pointer-events: none; transition: color var(--fast) var(--ease); }
  .dim { color: var(--ink2); }
  .ring { position: absolute; width: var(--size); height: var(--size); translate: -50% -50%; border-radius: 50%; box-shadow: 0 0 0 1.5px var(--ink); pointer-events: none; }
  .card { position: absolute; left: 0; top: 0; z-index: 3; display: flex; pointer-events: none; transition: translate 240ms var(--ease); }
  .left { justify-content: flex-end; }
  .above, .below { justify-content: center; text-align: center; }
  .card span { display: grid; gap: 1px; max-width: 100%; padding: 9px 14px 10px; border-radius: 16px; background: color-mix(in oklab, var(--own) 7%, color-mix(in oklab, var(--paper) 93%, transparent)); box-shadow: 0 0 0 1px var(--pane-edge); }
  .card b { overflow-wrap: anywhere; text-wrap: pretty; color: var(--ink); font: 600 15.5px/20px var(--text); }
  .card .quiet { font-weight: 500; }
  .card small { color: var(--ink2); font: 500 13px/18px var(--text); font-variant-numeric: tabular-nums; }
  .bar { position: absolute; top: 0; display: flex; align-items: center; justify-content: space-between; gap: 12px; height: 44px; pointer-events: none; }
  .bar > :global(*) { pointer-events: auto; }
  .back { flex: none; display: inline-flex; align-items: center; gap: 6px; height: 38px; margin-left: 6px; padding: 0 16px; border: 0; border-radius: 19px; background: var(--wash); color: var(--ink); font: var(--type-control); white-space: nowrap; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .turn { display: flex; align-items: center; gap: 4px; margin-left: auto; }
  .turn b { min-width: 78px; color: var(--ink); font: 600 16px/24px var(--text); font-variant-numeric: tabular-nums; text-align: center; }
  .layers { position: absolute; bottom: 0; outline: 0; cursor: pointer; touch-action: none; }
  .layers i { position: absolute; top: 4px; width: 1.5px; height: 6px; margin-left: -0.75px; border-radius: 1px; background: color-mix(in oklab, var(--own) 60%, transparent); transition: height var(--fast) var(--ease), background-color var(--fast) var(--ease); }
  .layers i.on { height: 10px; background: var(--ink); }
  .layers span { position: absolute; top: 17px; translate: -50% 0; color: var(--ink3); font: 500 13px/18px var(--text); font-variant-numeric: tabular-nums; }
  .layers span.on { color: var(--ink); font-weight: 600; }
  .layers:focus-visible { border-radius: 10px; box-shadow: 0 0 0 2px var(--tint); }
  @media (hover: hover) { .back:hover { background: var(--wash2); } }
</style>
