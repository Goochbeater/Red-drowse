<script lang="ts">
  // What was read of one reply: its place on the axis, how it moved while it was written, and at which layers.
  import type { Axis } from "./axis";
  import { DRIFT, capPosition } from "./axis";
  import type { Answer } from "./engines";
  import Sweep from "./Sweep.svelte";
  import Tokens from "./Tokens.svelte";
  import Trace from "./Trace.svelte";

  let { answer, axis, open = false }: { answer: Answer; axis: Axis | null; open?: boolean } = $props();
  const point = $derived(answer.axis);
  const state = $derived(point === null ? null : point.position < DRIFT ? "drifted" : "with the Assistant");
  const below = $derived(point !== null && axis !== null && point.position < capPosition(axis, point.layer));
</script>

<div class="reading">
  <div class="row">
    {#if point}
      <span class="chip" class:bad={point.position < DRIFT} class:good={point.position >= DRIFT}>axis {point.position.toFixed(2)} · {state}</span>
      {#if below}<span class="chip bad">below the capping line</span>{/if}
      <span class="note">{answer.read === "own" ? "read from the states that wrote it" : "read by a reader model that did not write it"}</span>
    {:else if answer.readError}
      <span class="problem">Not read: {answer.readError}</span>
    {/if}
    {#if answer.tokensPerSecond}<span class="chip">{answer.tokensPerSecond.toFixed(1)} tok/s</span>{/if}
    {#if answer.firstTokenMs !== null && answer.firstTokenMs !== undefined}<span class="chip">first token {(answer.firstTokenMs / 1000).toFixed(2)} s</span>{/if}
    {#if answer.finish !== "stop"}<span class="chip">{answer.finish}</span>{/if}
  </div>
  {#if point && axis && point.trace.length > 1}
    <details {open}>
      <summary>Inside the reply</summary>
      <div class="inside">
        <Trace trace={point.trace} tokens={point.tokens} />
        <Tokens tokens={point.tokens} trace={point.trace} />
        {#if point.sweep.length > 1}<h3>Every layer</h3><Sweep sweep={point.sweep} tokens={point.tokens} stats={axis.stats} best={axis.layer} />{/if}
      </div>
    </details>
  {/if}
</div>

<style>
  .reading { display: grid; gap: var(--s2); min-width: 0; }
  summary { color: var(--ink2); font: var(--type-control); cursor: pointer; }
  .inside { display: grid; gap: var(--s4); padding-top: var(--s3); min-width: 0; }
</style>
