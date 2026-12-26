<script lang="ts">
  // A recorded token the Technical way: its place and numbers, and every candidate with its odds. A candidate whose
  // continuation was recorded can be pressed.
  import { tokenParts } from "@stdlogits/logprob";
  import type { TokenScore } from "@stdlogits/drowse/webui/lib/types";
  let { token, at, total, settled, still, can, onpick }: { token: TokenScore; at: number; total: number; settled: number | null; still: boolean; can: (id: number, text: string) => boolean; onpick: (id: number, text: string) => void } = $props();
  const parts = $derived(tokenParts(token.text)), rows = $derived((token.odds ?? []).map(({ id, text, logprob }) => ({ id: id!, text, parts: tokenParts(text), p: Math.exp(logprob), chosen: id === token.tokenId }))), top = $derived(Math.max(1e-9, ...rows.map(({ p }) => p)));
  const p = $derived(rows.find(({ chosen }) => chosen)?.p ?? 0), rank = $derived(rows.findIndex(({ chosen }) => chosen) + 1);
  const short = (v: number) => (v >= 0.0995 ? v.toFixed(2) : v >= 0.001 ? v.toFixed(3) : v > 0 ? "<.001" : "0");
</script>

<h3>{parts.lead ? "·" : ""}{parts.text}</h3>
<dl><div><dt>token</dt><dd>{at + 1} of {total}</dd></div><div><dt>p</dt><dd>{short(p)}</dd></div><div><dt>surprise</dt><dd>{(-Math.log2(Math.max(1e-4, p))).toFixed(2)} bits</dd></div>{#if rank}<div><dt>rank</dt><dd>{rank}</dd></div>{/if}{#if settled !== null && !still}<div><dt>settled at layer</dt><dd>{settled}</dd></div>{/if}</dl>
<div class="rows" role="list" aria-label="Candidates for this token">
  {#each rows as row (row.id)}
    <div role="listitem"><button type="button" class:chosen={row.chosen} disabled={row.chosen || !can(row.id, row.text)} onclick={() => onpick(row.id, row.text)}><span class="tok">{row.parts.lead ? "·" : ""}{row.parts.text || "∅"}</span><i class="bar"><i style:width="{(100 * row.p) / top}%"></i></i><span class="p">{short(row.p)}</span><span class="go">{!row.chosen && can(row.id, row.text) ? "Branch" : row.chosen ? "Written" : ""}</span></button></div>
  {/each}
</div>

<style>
  h3 { margin: 0; color: var(--ink); font: 600 32px/40px var(--display); letter-spacing: -0.015em; }
  dl { display: flex; flex-wrap: wrap; gap: 2px 18px; margin: 4px 0 14px; font: var(--type-meta); font-variant-numeric: tabular-nums; }
  dl div { display: flex; gap: 6px; }
  dt { color: var(--ink3); }
  dd { margin: 0; color: var(--ink); font-weight: 600; }
  .rows { display: grid; }
  button { display: grid; grid-template-columns: minmax(96px, 26%) minmax(0, 1fr) 46px 54px; align-items: center; gap: 12px; width: 100%; height: 34px; padding: 0; border: 0; border-radius: var(--r-chip); background: none; color: var(--ink); font: var(--type-small); text-align: start; cursor: pointer; }
  button:disabled { cursor: default; }
  .tok { justify-self: start; max-width: 100%; padding: 3px 8px; overflow: hidden; border-radius: var(--r-chip); background: var(--wash); white-space: nowrap; text-overflow: ellipsis; }
  .chosen .tok { background: color-mix(in oklab, var(--tint) 24%, var(--paper)); }
  .bar { height: 4px; border-radius: 2px; background: var(--wash2); }
  .bar i { display: block; height: 4px; border-radius: 2px; background: var(--tint); transition: width var(--glide) var(--ease); }
  .p { font-variant-numeric: tabular-nums; text-align: end; }
  .go { color: var(--ink3); font: var(--type-meta); text-align: end; }
  @media (hover: hover) { button:not(:disabled):hover .tok { background: var(--wash2); } button:not(:disabled):hover .go { color: var(--ink); } }
  @media (pointer: coarse) { button { height: 44px; } }
</style>
