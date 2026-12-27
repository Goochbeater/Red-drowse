<script lang="ts">
  // The token's alternatives at this position, the chosen one marked: the model's own odds (before temperature, penalties
  // and the top-k and top-p cuts), and beside them what the sampler made of each (a dash where it cut it), or the sampler's
  // alone on a row kept without the model's. Any other row branches: the node's decode replays with that token swapped in
  // and the rest resampled as a sibling.
  import { Meter, tokenParts } from "@stdlogits/logprob";
  import { instrumentFamily, samplingState } from "../../lib/stores.svelte";
  import type { TokenScore } from "../../lib/types";
  import { getRuntimeClient } from "../../lib/runtime/registry";
  import { tokenAlternativeDefault, tokenAlternativeLimit } from "../../lib/runtime/samplingCapabilities";
  import { formatP } from "./layers";

  let { token, canBranch, busy, onbranch }: {
    token: TokenScore;
    /** The token has a replay boundary and nothing is generating. */
    canBranch: boolean;
    /** A branch from this view is starting. */
    busy: boolean;
    onbranch: (altId: number) => void;
  } = $props();

  const runtimeMode = getRuntimeClient().mode;
  const retainedAlternativeCount = tokenAlternativeDefault(runtimeMode);
  const alternativesAvailable = tokenAlternativeLimit(runtimeMode) > 0;
  const forkAvailable = $derived(
    runtimeMode === "http" ||
      (runtimeMode === "browser" && instrumentFamily("geometry")?.capabilities.token_readout === true),
  );

  /** Both lists come in descending order, so the index is the rank. */
  const model = $derived((token.odds?.length ?? 0) > 0);
  const rows = $derived.by(() => {
    const drawn = new Map((token.topAlts ?? []).map((alt) => [alt.id, Math.exp(alt.logprob)])), list = model ? token.odds! : token.topAlts ?? [];
    return list.map((alt, i) => ({
      id: alt.id,
      parts: tokenParts(alt.text),
      p: Math.exp(alt.logprob),
      drawn: model && drawn.size > 0 ? drawn.get(alt.id) ?? 0 : null,
      chosen: token.tokenId != null && alt.id === token.tokenId,
      tip: `rank ${i + 1} · id ${alt.id} · log p ${alt.logprob.toFixed(3)}${i > 0 ? ` · ${(alt.logprob - list[0].logprob).toFixed(3)} from the top` : ""}`,
    }));
  });
  const compared = $derived(rows.some((row) => row.drawn !== null));
  const top = $derived(Math.max(1e-9, ...rows.map(row => row.p)));
  /** One row left with all the mass: certain after the sampler, which says nothing about truth. */
  const nearCertain = $derived(rows.length === 1 && rows[0].chosen && rows[0].p >= 0.9995);

  function recordAlternatives(): void {
    if (alternativesAvailable && (samplingState.return_top_k ?? 0) === 0) {
      samplingState.return_top_k = retainedAlternativeCount;
    }
  }
</script>

{#if rows.length > 0}
  <div class="alts" class:compared role="list" aria-label="Alternatives at this position">
    {#if compared}<div class="alt names" aria-hidden="true"><span></span><span></span><span data-tip="The model's own probability, before the sampler">model</span><span data-tip="After temperature, penalties, top-k and top-p; a dash was cut">sampler</span></div>{/if}
    {#each rows as row, i (row.id)}
      <div class="alt rise" class:chosen={row.chosen} role="listitem" style:--i={i}>
        <span class="tok" data-tip={nearCertain ? `${row.tip} · after the sampler. A likely word can still be wrong.` : row.tip}><span class="ws">{row.parts.lead ? "·" : ""}</span>{row.parts.empty ? "∅" : row.parts.text}</span>
        <Meter value={row.p / top} label={`p ${formatP(row.p)}`} width={96} />
        <span class="p">{formatP(row.p)}</span>
        {#if compared}<span class="p drawn">{row.drawn ? formatP(row.drawn) : "–"}</span>{/if}
        {#if !row.chosen && forkAvailable}
          <button type="button" class="dw-text branch" disabled={!canBranch || busy}
            aria-label={`Branch with ${row.parts.text || "this token"}`} onclick={() => onbranch(row.id)}>Branch</button>
        {:else if !compared}
          <span></span>
        {/if}
      </div>
    {/each}
  </div>
{:else if alternativesAvailable}
  <div class="dw-row">
    <button type="button" class="dw-quiet" disabled={samplingState.return_top_k > 0} onclick={recordAlternatives}>
      {samplingState.return_top_k > 0 ? "Recorded from the next run" : "Record alternatives"}
    </button>
  </div>
{/if}

<style>
  .alts { display: grid; gap: 2px; }
  .alt {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 96px 48px 56px;
    gap: var(--s3);
    align-items: center;
    min-height: 36px;
    padding: 2px var(--s3);
    border-radius: var(--r-box);
    transition: background-color var(--fast) var(--ease);
    /* The sampler reads the last layer. */
    --tint: var(--late);
  }
  @media (hover: hover) { .alt:hover { background: var(--wash); } }
  .tok {
    justify-self: start;
    max-width: 100%;
    overflow: hidden;
    padding: 2px var(--s2);
    border-radius: var(--r-chip);
    background: var(--wash);
    color: var(--ink);
    font: var(--type-small);
    white-space: pre;
    text-overflow: ellipsis;
    cursor: help;
  }
  .chosen .tok { background: color-mix(in oklch, var(--tint) 22%, var(--paper)); }
  .ws { color: var(--ink3); }
  .ws:empty { display: none; }
  .compared .alt { grid-template-columns: minmax(0, 1fr) minmax(40px, 80px) 44px 52px; }
  .alt.names { min-height: 20px; color: var(--ink3); font: var(--type-meta); text-align: right; }
  .alt.names:hover { background: transparent; }
  .drawn { color: var(--ink3); }
  .chosen .p { color: var(--ink); }
  .p { color: var(--ink2); font: var(--type-meta); font-variant-numeric: tabular-nums; text-align: right; }
  /* The meter takes its column's width (the piece sets a fixed one inline). */
  .alt > :global(.meter) { width: 100% !important; }
  .branch { justify-self: end; font: var(--type-meta); }
  /* With a pointer, a row's branch shows on the row it is about (over the numbers, where both stand). */
  .compared .branch { grid-column: 1 / -1; }
  @media (hover: hover) {
    .compared .alt { position: relative; }
    .compared .branch { position: absolute; right: var(--s2); top: 50%; translate: 0 -50%; padding: 6px 10px; border-radius: var(--r-pill); background: var(--wash2); }
    .branch { opacity: 0; transition: opacity var(--fast) var(--ease), color var(--fast) var(--ease); }
    .alt:hover .branch, .branch:focus-visible { opacity: 1; }
  }
  /* A narrow view (the Inspector beside a mid-width page, or the phone's sheet) keeps the token's
   * room: the meter and the gaps narrow before the token gives way. */
  @container token (max-width: 350px) {
    .alt { grid-template-columns: minmax(0, 1fr) 48px 40px 48px; gap: var(--s2); }
    .compared .alt { grid-template-columns: minmax(0, 1fr) 36px 40px 48px; }
  }
  /* Narrower still (a Duo on its side), the number alone says how likely it was. */
  @container token (max-width: 260px) {
    .alt, .compared .alt { grid-template-columns: minmax(0, 1fr) 36px 44px; gap: 6px; }
    .alt > :global(.meter), .alt.names > :nth-child(2) { display: none; }
  }
  @media (max-width: 720px) {
    .alt { min-height: 44px; }
    .branch { min-width: 44px; min-height: 44px; }
  }
</style>
