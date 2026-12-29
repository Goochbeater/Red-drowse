<script lang="ts">
  // The reply on the page, whole (the inspector with nothing chosen): how it was written, how expected each of its tokens
  // was, and the least expected ones, which are the ones to read first. A bar or a token opens that token.
  import { Icon, tokenParts } from "@stdlogits/logprob";
  import UnitTrace from "./UnitTrace.svelte";
  import { chatOr, genStatus } from "../../lib/stores/chat.svelte";
  import { loomTree } from "../../lib/stores/loom.svelte";
  import { goto } from "../../lib/stores/rooms.svelte";
  import { moveCursor, tokenCursor } from "../../lib/stores/tokenCursor.svelte";
  import { unitActivityAvailable } from "../../lib/stores/units.svelte";
  import { runtimeClient } from "../../lib/runtime/client";
  import { formatP } from "../../drawers/token/layers";

  const reply = $derived(tokenCursor.reply);
  const node = $derived(reply?.nodeId ? loomTree.nodes.get(reply.nodeId) ?? null : null);
  /** A reply that never got past its thinking is read by that. */
  const seg = $derived(reply?.turn.tokens?.length ? "response" as const : "thinking" as const);
  const tokens = $derived((seg === "response" ? reply?.turn.tokens : reply?.turn.thinkingTokens) ?? []);
  /** Bits: how much each token surprised the sampler that chose it (none where it was not kept). */
  const bits = $derived(tokens.map((t) => (typeof t.logprob === "number" && Number.isFinite(t.logprob) ? -t.logprob / Math.LN2 : null)));
  const known = $derived(bits.some((v) => v !== null));
  const mean = $derived.by(() => { const own = bits.filter((v): v is number => v !== null); return own.length ? own.reduce((a, b) => a + b, 0) / own.length : null; });
  const least = $derived(bits.map((v, i) => ({ v, i })).filter((row): row is { v: number; i: number } => row.v !== null && row.v > 0.5 && tokens[row.i].text.trim() !== "").sort((a, b) => b.v - a.v).slice(0, 8));
  const sampling = $derived(node?.recipe?.sampling ?? null);
  const seed = $derived(node?.recipe?.seed ?? sampling?.seed ?? null);
  const ENDS: Record<string, string> = { stop: "ended by itself", length: "reached its limit", cancelled: "stopped" };
  const steering = $derived(reply?.turn.appliedSteering ?? null);
  const open = (i: number) => { if (reply) moveCursor({ turnIdx: reply.turnIdx, seg, tokenIdx: i }); };
</script>

{#if reply && tokens.length > 0}
  <section class="dw-sec reply" aria-labelledby="reply-head">
    <h2 class="dw-title" id="reply-head">{seg === "response" ? chatOr("This reply", "This passage") : "Its thinking"}</h2>
    <div class="dw-facts">
      <span><b>{tokens.length.toLocaleString("en-US")}</b> {tokens.length === 1 ? "token" : "tokens"}</span>
      {#if mean !== null}<span data-tip="The mean surprise of its tokens; perplexity {(2 ** mean).toFixed(2)}"><b>{mean.toFixed(2)}</b> bits a token</span>{/if}
      {#if sampling}<span>temperature <b>{sampling.temperature ?? 1}</b></span><span>top-p <b>{sampling.top_p ?? 1}</b></span>{/if}
      {#if seed !== null}<span>seed <b>{seed}</b></span>{/if}
      {#if reply.turn.finishReason && ENDS[reply.turn.finishReason] && !genStatus.active}<span>{ENDS[reply.turn.finishReason]}</span>{/if}
      {#if steering}<span class="expr">{steering}</span>{/if}
    </div>
    {#if known}
      <div class="how">
        <div class="dw-sec-head"><h3 class="head">Surprise</h3><span class="meta">bits, by token</span></div>
        <UnitTrace values={bits} tokens={tokens.map((t) => t.text)} onpick={open} label="How much each token surprised the sampler, in bits" />
      </div>
      {#if least.length > 0}
        <div class="how">
          <h3 class="head">Least expected</h3>
          <div class="least">
            {#each least as { v, i } (i)}
              {@const parts = tokenParts(tokens[i].text)}
              <button type="button" onclick={() => open(i)} data-tip="Token {i + 1}, {v.toFixed(1)} bits"><span><span class="dw-ws">{parts.lead ? "·" : ""}</span>{parts.text}</span><small>{formatP(2 ** -v)}</small></button>
            {/each}
          </div>
        </div>
      {/if}
    {/if}
    <div class="dw-row">
      {#if typeof runtimeClient.instruments.lensGrid === "function"}<button type="button" class="dw-quiet" onclick={() => goto("lens")}>Lens grid<Icon name="right" /></button>{/if}
      {#if unitActivityAvailable()}<button type="button" class="dw-quiet" onclick={() => goto("units")}>Units<Icon name="right" /></button>{/if}
    </div>
  </section>
{/if}

<style>
  .reply { gap: var(--s5); }
  .how { display: grid; gap: var(--s2); min-width: 0; }
  h2, h3 { margin: 0; }
  .expr { overflow-wrap: anywhere; color: var(--ink); }
  .least { display: flex; flex-wrap: wrap; gap: var(--s1); }
  .least button { display: inline-flex; align-items: baseline; gap: 7px; max-width: 100%; min-height: 32px; padding: 6px 10px; border: 0; border-radius: var(--r-col); background: color-mix(in oklab, var(--tint) var(--much), var(--wash)); color: var(--ink); font: 500 14px/20px var(--text); cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .least button > span { min-width: 0; white-space: pre-wrap; overflow-wrap: anywhere; text-align: start; }
  .least small { color: var(--ink2); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  @media (hover: hover) { .least button:hover { background: color-mix(in oklab, var(--tint) 18%, var(--wash)); } }
  @media (max-width: 720px), (pointer: coarse) { .least button { min-height: 40px; padding: 10px 12px; } }
</style>
