<script lang="ts">
  // Where the token's attention went (`instruments.tokenAttention`): the earlier tokens by what every head's look at them
  // did to its logit, signed; and for each the looks that did the most, taken apart. The weight and the push; what the match
  // was made of (where the two stand, what this one asks of any token, what that one tells any, and what they are to each
  // other); the query, key and output neurons that made it, each with how hard it fired, its part, and the weight without
  // it. Neurons that were fitted to a head without its own are gold.
  import { Icon, expand, tokenParts } from "@stdlogits/logprob";
  import type { AttentionLook, AttentionPart, TokenAttention } from "../../lib/attention";
  import { cachedTokenAttention } from "../../lib/runtime/tokenReadoutCache";
  import { describeError } from "../../lib/runtime/services";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import { select } from "../../lib/stores/selection.svelte";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { topicPage } from "../../lib/standardLogits";
  import { telling } from "../../lib/simple/looks";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import { formatContribution, unitShort } from "./anatomy";
  import { formatP } from "./layers";
  import type { UnitLabels } from "./labels.svelte";

  let { nodeId, rawIndex, steered, raw, labels = null }: { nodeId: string; rawIndex: number; steered: boolean; raw: boolean; labels?: UnitLabels | null } = $props();

  let read = $state.raw<TokenAttention | null>(null), error = $state<string | null>(null), loading = $state(true), opened = $state<number | null>(null), all = $state(false);
  $effect(() => {
    const of = { nodeId, rawIndex, steered, raw };
    if (genStatus.active) return;
    let gone = false;
    loading = true; error = null;
    // (It comes after the token's other readings, and not for one that is only passed on the way to another.)
    const timer = setTimeout(async () => {
      try { const own = await cachedTokenAttention(of.nodeId, of.rawIndex, { words: 12, looks: 4, steered: of.steered, raw: of.raw }, "background"); if (!gone) { read = own; opened = own.words[0]?.row ?? null; loading = false; } }
      catch (reason) { if (!gone) { error = describeError(reason); read = null; loading = false; } }
    }, 260);
    return () => { gone = true; clearTimeout(timer); };
  });
  $effect(() => { if (labels && read) labels.want(read.words.flatMap(({ looks }) => looks.flatMap(({ asked, found, brought }) => [...asked, ...found, ...brought].filter(({ fitted }) => !fitted).map(({ unit }) => ({ unit }))))); });

  const last = $derived(Math.max(1, (read?.layers ?? 2) - 1)), peak = $derived(Math.max(1e-9, ...(read?.words ?? []).map(({ push }) => Math.abs(push))));
  const words = $derived(read ? read.words.slice(0, all ? 12 : 6) : []);
  const tint = (part: AttentionPart) => (part.fitted ? depthTint2 : depthTint)(part.layer / last) ?? "var(--tint)";
  const signed = (v: number) => `${v < 0 ? "−" : "+"}${Math.abs(v).toFixed(1)}`, share = (v: number) => `${v < 0 ? "−" : ""}${Math.round(Math.abs(v) * 100)}%`;
  const MADE = [["place", "Where they stand"], ["asked", "What this one asks of any token"], ["found", "What that one tells any"], ["match", "What they are to each other"]] as const;
  const SIDES = [["asked", "Query"], ["found", "Key"], ["brought", "Output"]] as const;
  const shareOf = (look: AttentionLook, name: (typeof MADE)[number][0]) => look.made ? Math.max(0, look.made[name]) / Math.max(1e-6, MADE.reduce((sum, [one]) => sum + Math.max(0, look.made![one]), 0)) : 0;
</script>

{#snippet piece(text: string)}{@const parts = tokenParts(text)}<span class="tk"><i>{parts.lead ? "·" : ""}</i>{parts.empty ? "∅" : parts.text}</span>{/snippet}
{#snippet unit(part: AttentionPart, weight: number)}
  {@const told = part.facts ? telling(part.kind, part.facts) : null}
  {@const label = part.fitted ? null : labels?.label(part.unit, part.kind, part.pole) ?? null}
  <button type="button" class="part" style:--tint={tint(part)} onclick={() => select({ kind: "unit", id: part.unit })}>
    <UnitMark kind={part.kind} tint={tint(part)} fitted={part.fitted} unit={part.unit} size={11} />
    <span class="uid">{unitShort(part.unit)}<small>{part.pole === "+" ? "+" : "−"}</small></span>
    <span class="says">{#if told}{#each told.tokens.slice(0, 5) as token, i (i)}{@render piece(token)}{/each}{:else if label}{label.text}{/if}</span>
    <span class="num" data-tip={part.fitted ? "How hard it fired, in spreads over ordinary text" : "Its activation"}>{signed(part.value)}{part.fitted ? "σ" : ""}</span>
    <span class="num" data-tip="Its part of this">{share(part.share)}</span>
    <span class="num wide" data-tip={part.without === null ? undefined : `The weight without it (${formatP(weight)} with it)`}>{part.without === null ? "" : `w/o ${formatP(part.without)}`}</span>
  </button>
{/snippet}

<section class="dw-sec" aria-labelledby="attention-head">
  <div class="dw-sec-head">
    <h3 class="head" id="attention-head">Attention</h3>
    {#if read}<span class="meta" data-tip="The logit pushes of every head's look, summed by the token it looked at">{formatContribution(read.total)} in all · {formatContribution(read.start)} at the first token · {read.through === "lens" ? "through the R-lens" : "read at the last layer"}{read.read < read.layers ? ` · ${read.read} of ${read.layers} layers` : ""}</span>{/if}
  </div>
  {#if read}
    <div class="words" class:stale={loading}>
      {#each words as word (word.row)}
        {@const open = opened === word.row}
        <button type="button" class="word" aria-expanded={open} onclick={() => { opened = open ? null : word.row; }}>
          <span class="at">{word.row}</span>{@render piece(read.context[word.row] ?? "")}
          <span class="meter" class:neg={word.push < 0}><i style:width="{Math.max(1.5, (Math.abs(word.push) / peak) * 100)}%"></i></span>
          <span class="num">{formatContribution(word.push)}</span><Icon name={open ? "up" : "down"} size={13} />
        </button>
        {#if open}
          <div class="looks" transition:expand>
            {#each word.looks as look (`${look.layer}.${look.head}`)}
              <div class="look" style:--tint={(look.asked.concat(look.found).some(({ fitted }) => fitted) ? depthTint2 : depthTint)(look.layer / last)}>
                <div class="lhead">
                  <button type="button" class="uid" onclick={() => select({ kind: "unit", id: `L${look.layer}/${look.mixer === "deltanet" ? "V" : "Q"}${look.head}` })}>L{look.layer}{look.mixer === "deltanet" ? "V" : "Q"}{look.head}</button>
                  <span class="meta">weight <b>{formatP(look.weight)}</b> · push <b>{formatContribution(look.push)}</b>{Math.abs(look.common) > 0.005 ? ` · ${share(look.common)} the same for any token` : ""}</span>
                </div>
                {#if look.made}
                  <div class="made" role="img" aria-label={MADE.map(([name, says]) => `${says}: ${share(look.made![name])}`).join(", ")}>{#each MADE as [name, says], i (name)}<i class="m{i}" style:flex-grow={shareOf(look, name)} data-tip="{says}: {share(look.made[name])}"></i>{/each}</div>
                  <div class="mkeys meta">{#each MADE as [name, says], i (name)}<span data-tip={says}><i class="m{i}"></i>{name === "place" ? "place" : name === "asked" ? "asks" : name === "found" ? "tells" : "match"} {share(look.made[name])}</span>{/each}</div>
                {/if}
                {#each SIDES as [side, name] (side)}{#if look[side].length}<div class="side"><span class="meta">{name}</span><div>{#each look[side] as part (`${part.unit}${part.pole}`)}{@render unit(part, look.weight)}{/each}</div></div>{/if}{/each}
              </div>
            {/each}
            {#if word.more > 0}<span class="meta">{word.more} more looks pushed the same way</span>{/if}
          </div>
        {/if}
      {/each}
      {#if read.words.length > 6}<button type="button" class="dw-text" onclick={() => { all = !all; }}>{all ? "The strongest six" : `All ${read.words.length}`}</button>{/if}
    </div>
    {#if read.fitted && read.source}<p class="meta">Gold neurons are synthetic: independent components fitted to heads that have none of their own. They sum to exactly what the head computes. <a href={topicPage("privileged-basis")} target="_blank" rel="noopener">Why that is needed</a></p>{/if}
  {:else if error}<p class="meta" role="alert">{error}</p>
  {:else}<i class="ghost" aria-hidden="true"></i>{/if}
</section>

<style>
  h3 { margin: 0; }
  .words { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; margin: 0 calc(-1 * var(--s3)); transition: opacity var(--fast) var(--ease); }
  .stale { opacity: var(--dim); }
  .word { display: grid; grid-template-columns: 34px minmax(56px, 160px) minmax(40px, 1fr) 54px 14px; align-items: center; gap: var(--s3); min-height: 36px; padding: 4px var(--s3); border: 0; border-radius: var(--r-box); background: none; color: var(--ink); text-align: left; cursor: pointer; }
  .word > :global(svg) { color: var(--ink3); }
  @media (hover: hover) { .word:hover, .part:hover { background: var(--token-fill); } }
  .at, .num { color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; text-align: right; white-space: nowrap; }
  .num { color: var(--ink2); }
  .tk { justify-self: start; max-width: 100%; padding: 0 6px; overflow: hidden; border-radius: var(--r-chip); background: var(--token-fill); color: var(--ink); font: var(--type-small); line-height: 24px; white-space: pre; text-overflow: ellipsis; }
  .tk i { color: var(--ink3); font-style: normal; }
  .meter { height: 4px; border-radius: 2px; background: var(--wash2); overflow: hidden; }
  .meter i { display: block; height: 100%; border-radius: 2px; background: var(--tint); transition: width var(--glide) var(--ease); }
  .meter.neg i { background: var(--ink3); opacity: 0.6; }
  .looks { display: grid; gap: var(--s4); min-width: 0; padding: var(--s2) var(--s3) var(--s4); }
  .look { display: grid; gap: var(--s2); min-width: 0; }
  .lhead { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s3); }
  .lhead b { color: var(--ink); font-weight: 600; }
  .uid { padding: 0; border: 0; background: none; color: var(--ink); font: 600 14px/20px var(--display); letter-spacing: -0.01em; white-space: nowrap; }
  button.uid { cursor: pointer; }
  .uid small { margin-left: 2px; color: var(--ink3); font: var(--type-meta); }
  .made { display: flex; gap: 2px; height: 6px; }
  .made i { min-width: 0; border-radius: 2px; }
  .m0 { background: var(--ink3); }
  .m1 { background: color-mix(in oklab, var(--tint) 38%, var(--paper)); }
  .m2 { background: color-mix(in oklab, var(--tint) 66%, var(--paper)); }
  .m3 { background: var(--tint); }
  .mkeys { display: flex; flex-wrap: wrap; gap: 0 var(--s3); font-variant-numeric: tabular-nums; }
  .mkeys span { display: inline-flex; align-items: center; gap: 5px; }
  .mkeys i { width: 7px; height: 7px; border-radius: 2px; }
  .side { display: grid; grid-template-columns: 52px minmax(0, 1fr); align-items: start; }
  .side > .meta { line-height: 34px; }
  .part { display: grid; grid-template-columns: 16px 96px minmax(0, 1fr) 48px 38px 66px; align-items: center; justify-items: start; gap: 6px; width: 100%; min-height: 34px; padding: 4px 6px; border: 0; border-radius: var(--r-chip); background: none; color: var(--ink); text-align: left; cursor: pointer; }
  .part > :global(.mark) { justify-self: center; }
  .part .num { justify-self: end; }
  .says { display: flex; gap: 3px; width: 100%; min-width: 0; overflow: hidden; color: var(--ink2); font: var(--type-small); white-space: nowrap; -webkit-mask-image: linear-gradient(90deg, #000 calc(100% - 18px), transparent); mask-image: linear-gradient(90deg, #000 calc(100% - 18px), transparent); }
  .says .tk { flex: none; line-height: 22px; background: color-mix(in oklab, var(--tint) 15%, var(--paper)); }
  p { margin: var(--s2) 0 0; }
  a { color: var(--ink2); }
  .ghost { display: block; height: 160px; border-radius: var(--r-box); background: var(--wash); }
  @container (max-width: 460px) { .side { grid-template-columns: minmax(0, 1fr); } .part { grid-template-columns: 16px 92px minmax(0, 1fr) 44px; } .part .num:not(:nth-of-type(3)), .part .wide { display: none; } }
  /* (Under 300 px the numbers say what the line did.) */
  @container (max-width: 300px) { .word { grid-template-columns: 28px minmax(0, 1fr) auto 14px; gap: var(--s2); } .word .meter { display: none; } }
</style>
