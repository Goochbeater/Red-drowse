<script lang="ts">
  // The chosen cell: one layer's state at one position. Its words with their numbers (press one to follow it through the
  // grid), where the followed word, or the one that came next, ranks from layer to layer there, and what can be done with it:
  // steer toward it, read it on as the model writes, look it up on Neuron Lens.
  import type { Snippet } from "svelte";
  import { Icon, Token } from "@stdlogits/logprob";
  import Ranks from "./Ranks.svelte";
  import { css, ramp } from "../../../lib/river/colour";
  import { night, onNight } from "../../../lib/night";
  import { cellTokens, place, short, strengthOf, type Shade } from "../../../lib/lensGrid";
  import { layerPage, tokenPage } from "../../../lib/neuronLens";
  import { lensGrid as grid } from "../../../lib/stores/lensGrid.svelte";
  import { attachProbe, detachProbe, probeRack } from "../../../lib/stores/probes.svelte";
  import { steerRack } from "../../../lib/stores/steering.svelte";
  import { pushToast } from "../../../lib/stores/toasts.svelte";
  import { unitsState } from "../../../lib/stores/units.svelte";
  import { userFacingError } from "../../../lib/runtime/userFacingError";
  import { pushLensToken } from "../../../lib/steerActions";

  let { at, shade, onlayer, onfollow, onopen, led }: {
    at: { layer: number; position: number }; shade: Shade; onlayer: (layer: number) => void;
    /** A word to shade the grid by. */
    onfollow: (id: number, text: string) => void;
    /** Read the token this state wrote in the workbench (null: it wrote none of the reply's). */
    onopen: (() => void) | null;
    /** What led to it, where that can be told. */
    led?: Snippet;
  } = $props();
  let dark = $state(night());
  $effect(() => onNight(() => { dark = night(); }));

  const held = $derived(grid.at(at.position)), read = $derived(held?.run.grid ?? null), layers = $derived(grid.shape?.layers ?? []);
  const l = $derived(Math.max(0, layers.findIndex(({ layer }) => layer === at.layer))), column = $derived(held?.column ?? 0), here = $derived(read?.columns[column] ?? null);
  const tokens = $derived(read ? cellTokens(read, l, column) : []);
  const says = $derived(read?.family !== "S");
  const target = $derived(here ? (says ? { id: here.next_id, text: here.next } : { id: here.token_id, text: here.token }) : null);
  const ranksOf = (values: readonly number[]) => layers.map((_, row) => values[row * (read?.columns.length ?? 0) + column]);
  /** The followed word first, then the one that came next, then the rest that are watched. */
  const tracks = $derived.by(() => {
    if (!read || !held || !target) return [];
    const own = { ...target, ranks: ranksOf(read.target.ranks) };
    const rest = grid.watched.flatMap(({ id, text }) => { const track = held.run.tracks.get(id); return track && id !== own.id ? [{ id, text, ranks: ranksOf(track.ranks) }] : []; });
    return [own, ...rest].sort((a, b) => Number(b.id === shade) - Number(a.id === shade)).slice(0, 5);
  });
  const lead = $derived(tracks[0] ?? null);
  const tint = $derived(css(ramp(layers.length > 1 ? l / (layers.length - 1) : 0, dark)));
  const slug = $derived(unitsState.catalog?.slug ?? null);
  const space = $derived(says ? "jlens" as const : "slens" as const), term = $derived(lead ? `${space}/#${lead.id}` : "");
  const steered = $derived(steerRack.entries.has(term)), live = $derived(lead ? probeRack.active.find((name) => { const info = probeRack.entries.get(name)?.info; return info?.family === "lens" && info.namespace === space && info.token_id === lead.id; }) ?? null : null);
  let busy = $state(false);
  async function listen(): Promise<void> {
    if (busy || !lead) return;
    busy = true;
    try { await (live ? detachProbe(live) : attachProbe(term)); }
    catch (error) { pushToast(userFacingError(error, "This word could not be read live."), { kind: "error" }); }
    finally { busy = false; }
  }
</script>

<section class="cellof" aria-label="The chosen cell" style:--own={tint}>
  <header>
    <h2><b>L{at.layer}</b> after {#if here}<Token token={here.token} />{/if}</h2>
    <p class="meta">Position {at.position + 1} of {grid.shape?.total ?? "…"}{#if layers[l] && layers[l].weight < 1}<span data-tip="How far the depth rule trusts this lens here">weight {layers[l].weight.toFixed(2)}</span>{/if}{#if layers[l]?.lens === "logit"}<span>logit lens</span>{/if}</p>
  </header>
  {#if read}
    <div class="words" role="group" aria-label={says ? "What it is disposed to say" : "What it has read"}>
      {#each tokens as { id, token, value, rank } (rank)}
        <button type="button" aria-pressed={shade === id} onclick={() => onfollow(id, token)} data-tip="Follow it through the grid"><span class="no">{rank + 1}</span><span class="w"><Token {token} flags={id === target?.id ? 1 : 0} /></span><i><b style:width="{(strengthOf(value, read.unit) * 100).toFixed(1)}%"></b></i><em>{short(value, read.unit)}</em></button>
      {/each}
    </div>
    {@render led?.()}
    {#if lead}
      <div class="line">
        <h3>{lead.id === shade ? "Rank of" : says ? "Rank of what came next," : "Rank of the token itself,"} <Token token={lead.text} /><span class="meta">{place(lead.ranks[l])}{lead.ranks[l] === 0 ? "st" : ""} at L{at.layer}</span></h3>
        <Ranks layers={layers.map(({ layer }) => layer)} {tracks} layer={at.layer} {onlayer} />
      </div>
      <div class="acts">
        <button type="button" class="dw-quiet" aria-pressed={steered} onclick={() => pushLensToken({ id: lead.id, text: lead.text }, space)}>{#if steered}<Icon name="check" />In the recipe{:else}Steer toward it{/if}</button>
        <button type="button" class="dw-quiet" aria-pressed={live !== null} disabled={busy} onclick={() => void listen()}>{#if live}<Icon name="check" />Read live{:else}Read it live{/if}</button>
        {#if onopen}<button type="button" class="dw-quiet" onclick={onopen}>Open token<Icon name="right" /></button>{/if}
      </div>
      {#if slug}<p class="out">Neuron Lens <a href={tokenPage(slug, lead.id)} target="_blank" rel="noopener"><Token token={lead.text} /><Icon name="external" /></a><a href={layerPage(slug, at.layer)} target="_blank" rel="noopener">L{at.layer}<Icon name="external" /></a></p>{/if}
    {/if}
  {:else}
    <div class="ghost" aria-hidden="true">{#each [0, 1, 2, 3, 4, 5] as i (i)}<i></i>{/each}</div>
  {/if}
</section>

<style>
  .cellof { display: grid; gap: var(--s4); align-content: start; min-width: 0; }
  header { display: grid; gap: 2px; }
  h2 { display: flex; align-items: center; gap: 8px; margin: 0; color: var(--ink2); font: 500 18px/28px var(--text); }
  h2 b { color: var(--ink); font: 600 24px/32px var(--display); letter-spacing: -0.02em; font-variant-numeric: tabular-nums; }
  .meta { display: flex; flex-wrap: wrap; gap: 0 12px; margin: 0; color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .words { display: grid; gap: 1px; margin: 0 -10px; }
  .words button { display: grid; grid-template-columns: 14px minmax(0, 1fr) 72px 40px; align-items: center; gap: 10px; height: 32px; padding: 0 10px; border: 0; border-radius: 10px; background: transparent; color: var(--ink); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .words button:hover { background: var(--wash); }
  .words button[aria-pressed="true"] { background: color-mix(in oklab, var(--own) var(--much), var(--wash)); }
  .no { color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; text-align: right; }
  .w { min-width: 0; overflow: hidden; white-space: nowrap; }
  .words i { height: 4px; border-radius: 2px; background: var(--wash2); overflow: hidden; }
  .words i b { display: block; height: 100%; border-radius: 2px; background: var(--own); transition: width var(--glide) var(--ease); }
  .words em { color: var(--ink2); font: var(--type-meta); font-style: normal; font-variant-numeric: tabular-nums; text-align: right; }
  .line { display: grid; gap: 10px; min-width: 0; }
  h3 { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 6px; margin: 0; color: var(--ink2); font: var(--type-control); }
  h3 .meta { margin-left: auto; }
  .acts { display: flex; flex-wrap: wrap; gap: 6px; }
  .out { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 14px; margin: 0; color: var(--ink3); font: var(--type-control); }
  .out a { display: inline-flex; align-items: center; gap: 5px; min-height: 32px; color: var(--ink2); text-decoration: none; transition: color var(--fast) var(--ease); }
  .out a:hover { color: var(--ink); }
  .ghost { display: grid; gap: 4px; }
  .ghost i { height: 28px; border-radius: 10px; background: var(--wash); }
  @media (max-width: 720px), (pointer: coarse) { .words button { height: 44px; } .out a { min-height: 44px; } }
</style>
