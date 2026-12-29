<script lang="ts">
  // Every neuron of a layer, one under the other: the ones that fired hardest in the last answer first, or in the order of
  // their numbers. Only what is in sight is on the page, however many there are.
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { peakKey, unitAt, type Bounds, type Kinds, type Peaks } from "../../lib/simple/field";
  import type { UnitKind } from "../../lib/unitTerms";
  import { brief } from "../../lib/brief";
  import { textWidth } from "../../lib/ui/textWidth.svelte";
  import UnitMark from "../../lib/ui/UnitMark.svelte";

  let { layer, layers, kinds, peaks, bounds, order, selected, over = $bindable(null), scroller, say, told, want, onpick }: {
    layer: number;
    layers: number;
    kinds: readonly Kinds[];
    peaks: Peaks | null;
    bounds: ReadonlyMap<UnitKind, Bounds>;
    order: "loud" | "number";
    selected: string | null;
    over?: string | null;
    /** What it is scrolled in. */
    scroller: HTMLElement | null;
    say: (id: string, kind: UnitKind, pole: "+" | "-") => { text: string; sure: boolean; awaited: boolean };
    /** A value in words. */
    told: (value: number, kind: UnitKind) => string;
    /** The ones in sight: their names are needed. */
    want: (units: { unit: string; kind: UnitKind }[]) => void;
    onpick: (id: string, pole: "+" | "-" | null) => void;
  } = $props();

  /** (Two lines are what a row holds. The card on the map tells all of it.) */
  let across = $state(0);
  const shortly = (text: string): string => brief(text, (some) => textWidth(some, 15, { weight: 600, family: "--text" }) <= 1.8 * (across - 158)) ?? text;
  const HIGH = 54, depth = $derived(layer / Math.max(1, layers - 1));
  interface Row { kind: UnitKind; index: number; gold: boolean; value: number | null; share: number }
  const rows = $derived.by(() => {
    const out: Row[] = [];
    for (const { kind, n, gold } of kinds) {
      const values = peaks?.get(peakKey(layer, kind)), top = bounds.get(kind)?.loudest ?? 1;
      for (let index = 0; index < n; index += 1) { const value = values?.[index] ?? null; out.push({ kind, index, gold, value, share: value === null ? 0 : Math.abs(value) / top }); }
    }
    return order === "loud" ? out.sort((a, b) => b.share - a.share) : out;
  });
  const longest = $derived(rows.reduce((most, { share }) => Math.max(most, share), 1e-6));

  let list = $state<HTMLElement | null>(null), from = $state(0), seen = $state(24);
  $effect(() => {
    const box = scroller, own = list;
    if (!box || !own) return;
    const look = (): void => {
      const top = own.getBoundingClientRect().top - box.getBoundingClientRect().top;
      from = Math.max(0, Math.floor(-top / HIGH) - 6);
      seen = Math.ceil(box.clientHeight / HIGH) + 12;
    };
    look();
    box.addEventListener("scroll", look, { passive: true });
    const size = new ResizeObserver(look);
    size.observe(box);
    return () => { box.removeEventListener("scroll", look); size.disconnect(); };
  });
  const shown = $derived(rows.slice(from, from + seen).map((row, i) => ({ ...row, at: from + i, id: unitAt(layer, row.kind, row.index), pole: ((row.value ?? 0) < 0 ? "-" : "+") as "+" | "-" })));
  // (While it flies past, nobody reads a name.)
  let calm: ReturnType<typeof setTimeout> | undefined;
  $effect(() => { const now = shown.map(({ id, kind }) => ({ unit: id, kind })); clearTimeout(calm); calm = setTimeout(() => want(now), 90); return () => clearTimeout(calm); });
</script>

<div bind:this={list} bind:clientWidth={across} class="list" style:height="{rows.length * HIGH}px">
  {#each shown as { id, kind, index, gold, value, share, pole, at } (id)}
    {@const name = say(id, kind, pole)}{@const tint = (gold ? depthTint2 : depthTint)(depth) ?? "var(--tint)"}
    <button type="button" class:over={over === id} class:on={selected === id} style:top="{at * HIGH}px" style:--own={tint} data-unit={id}
      onpointerenter={(event) => { if (event.pointerType !== "touch") over = id; }} onpointerleave={() => { if (over === id) over = null; }} onclick={() => onpick(id, value ? pole : null)}>
      <UnitMark {kind} {tint} fitted={gold} late={(index % 7) * 0.7} unit={id} size={11} />
      <b class:quiet={!name.sure} class:awaited={name.awaited}>{shortly(name.text)}</b>
      <span>{kind === "mlp" ? "" : `${kind.toUpperCase()} `}{index}</span>
      {#if value !== null}<i role="img" aria-label={told(value, kind)}><em style:width="{Math.max(3, (share / longest) * 100)}%"></em></i>{/if}
    </button>
  {/each}
</div>

<style>
  .list { position: relative; margin: 0 -10px; }
  button { position: absolute; left: 0; right: 0; display: flex; align-items: center; gap: 10px; height: 52px; padding: 0 10px; border: 0; border-radius: var(--r-box); background: none; color: var(--ink); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .over { background: color-mix(in oklab, var(--own) 13%, transparent); }
  .on { background: color-mix(in oklab, var(--own) 20%, transparent); }
  b { flex: 1; min-width: 0; display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; overflow-wrap: anywhere; font: 600 15px/20px var(--text); transition: opacity var(--glide) var(--ease); }
  /* (Its name is on its way: it comes to light once it is here.) */
  .awaited { opacity: 0; transition: none; }
  .quiet { color: var(--ink2); font-weight: 500; }
  span { color: var(--ink3); font: 500 13px/18px var(--text); font-variant-numeric: tabular-nums; }
  i { flex: none; width: 52px; height: 6px; }
  em { display: block; height: 100%; border-radius: 3px; background: var(--own); }
</style>
