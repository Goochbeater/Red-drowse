<script lang="ts">
  // An attention neuron that is told by the words it was seen with on ordinary text, arranged as Neuron Lens shows its key
  // and query neurons: one that was fitted to a head without any of its own, or one of the model's own queries and keys.
  // Nothing in the weights says what it is about. Each of its sides has the words it fires on hardest and the words at the
  // other end of those looks, with how surely it is there at all, and what it does in this conversation.
  import { Icon, Swap, Token, formatValue, tokenParts } from "@stdlogits/logprob";
  import UnitTrace from "./UnitTrace.svelte";
  import Shaded from "./Shaded.svelte";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import { glides } from "../../lib/ui/glides";
  import type { FittedPoleJSON } from "../../lib/attention";
  import { UnitLabels } from "../../drawers/token/labels.svelte";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { formatUnitTerm } from "../../lib/expression";
  import { topicPage } from "../../lib/standardLogits";
  import { pushUnit, silenceUnit } from "../../lib/steerActions";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { steerRack } from "../../lib/stores/steering.svelte";
  import { cursorAtIndex, moveCursor, tokenCursor } from "../../lib/stores/tokenCursor.svelte";
  import { latestReply, nodeActivity, requestNodeActivity, requestUnitRead, retryUnits, unitActivityAvailable, unitRead, unitTerm } from "../../lib/stores/units.svelte";
  import { firesOn, isFitted, isFittedRead, lensText, mergedTokens, orderedHalves, parseUnit, peakPole, unitTitle } from "../../lib/units";
  import { UNIT_NOUNS, canPush, type UnitTerm } from "../../lib/unitTerms";

  let { id, lean = null }: { id: string; lean?: "+" | "-" | null } = $props();

  const ref = $derived(parseUnit(id)!), layers = $derived(sessionState.info?.architecture?.layers ?? null);
  $effect(() => { if (!genStatus.active) requestUnitRead(id, true); });
  const loaded = $derived(unitRead(id, true)), read = $derived(loaded?.value && isFittedRead(loaded.value) ? loaded.value : null);
  /** It was fitted, and isn't one of the model's own. */
  const made = $derived(isFitted(ref, sessionState.info?.architecture)), labels = new UnitLabels();
  $effect(() => { if (!made) labels.want([{ unit: id }]); });
  const told = $derived(made ? null : { "+": labels.rawRow(id, ref.kind, "+"), "-": labels.rawRow(id, ref.kind, "-") }), link = $derived(told?.["+"]?.url ?? told?.["-"]?.url ?? null);
  const tint = $derived((made ? depthTint2 : depthTint)(read?.depth ?? (layers && layers > 1 ? ref.layer / (layers - 1) : 0.5)) ?? "var(--tint)");
  let chosen = $state.raw<{ id: string; pole: "+" | "-" } | null>(null);
  const pole = $derived.by((): "+" | "-" => (chosen?.id === id ? chosen.pole : term === "plus" ? "+" : term === "minus" ? "-" : trace ? peakPole(trace) : lean ?? "+")), sign = $derived<1 | -1>(pole === "-" ? -1 : 1);
  const own = $derived(read?.poles.find((one) => one.pole === pole) ?? null);
  /** What its two lists are, by its kind. */
  const COLUMNS = { q: ["Looks from", "Looks for"], qk: ["Looks from", "Looks for"], k: ["Fires on", "Found by"], ov: ["Carries to", "Carries from"] } as const;
  const [fires, ends] = $derived(COLUMNS[ref.kind as "q" | "k" | "ov" | "qk"]);
  const share = (v: number) => `${Math.round(v * 100)}%`, factText = (v: number) => (v < 0 ? `−${formatValue(-v)}` : formatValue(v)), rare = (v: number) => `${v > 0 && v < 0.0005 ? "<0.05" : (v * 100).toFixed(v < 0.1 ? 1 : 0)}%`;

  // ---------- on this conversation
  const reply = $derived(unitActivityAvailable() ? (tokenCursor.reply?.nodeId ? { nodeId: tokenCursor.reply.nodeId, turnIdx: tokenCursor.reply.turnIdx as number | null } : latestReply() ? { nodeId: latestReply()!.nodeId, turnIdx: null } : null) : null);
  $effect(() => { if (reply && !genStatus.active) requestNodeActivity(reply.nodeId, { units: [id], top: 1 }); });
  const activity = $derived(reply ? nodeActivity(reply.nodeId, { units: [id], top: 1 }) : null), trace = $derived(activity?.value?.traces[id] ?? null), tokens = $derived(activity?.value?.tokens ?? []);
  const fired = $derived(trace ? firesOn(trace.map((v) => (v === null ? null : Math.max(0, v * sign)))) : 0);
  const here = $derived(tokenCursor.token && tokenCursor.token.at.turnIdx === reply?.turnIdx ? tokenCursor.token.index : null), at = $derived(here === null ? -1 : tokens.findIndex((t) => t.raw_index === here));
  const peakAt = $derived.by(() => { let best = -1; trace?.forEach((v, i) => { if (v !== null && (best < 0 || v * sign > trace[best]! * sign)) best = i; }); return best; });
  const shown = (token: string) => token.trim() || JSON.stringify(token).slice(1, -1);
  function toRaw(raw: number | null | undefined): void { if (raw !== null && raw !== undefined && reply && reply.turnIdx !== null) moveCursor(cursorAtIndex(reply.turnIdx, raw)); }

  // ---------- the recipe
  const term = $derived(unitTerm(id)), entry = $derived(steerRack.entries.get(id)), expression = $derived(entry?.mode === "unit" && term ? formatUnitTerm(id, entry) : null);
  const actions = $derived<{ term: UnitTerm; label: string }[]>([...(canPush(ref.kind) ? [{ term: "plus", label: "Push +" }, { term: "minus", label: "Push −" }] as const : []), { term: "silence", label: "Silence" }]);
  function act(term: UnitTerm): void { if (term === "silence") silenceUnit(id); else pushUnit(id, term === "minus" ? "-" : "+"); }
</script>

{#snippet toks(list: readonly { token: string }[])}<span class="toks">{#each list as { token }, i (i)}{@const parts = tokenParts(token)}<span class="tk"><i>{parts.lead ? "·" : ""}</i>{parts.empty ? "∅" : parts.text}</span>{/each}</span>{/snippet}
{#snippet row(one: FittedPoleJSON)}
  <button type="button" class="lrow" aria-pressed={pole === one.pole} aria-label="The {one.pole === '+' ? 'plus' : 'minus'} side" onclick={() => { chosen = { id, pole: one.pole }; }}>
    <b class="sign">{one.pole === "+" ? "+" : "−"}</b>
    <span class="cell">{@render toks(one.fires)}<small data-tip="How much of its strongest firing on ordinary text those hold">{share(one.focus)}</small></span>
    <span class="cell">{@render toks(one.ends)}<small data-tip="How much of what it did there went by those">{share(one.aim)}</small></span>
    <span class="num" data-tip={made ? "Its strongest firings, in spreads" : "Its strongest firings, over what each channel of its head would have if all were alike"}>{one.top.toFixed(1)}</span>
    {#if one.often !== null}<span class="num" data-tip="Tokens on which it fires past 3 spreads">{rare(one.often)}</span>{/if}
  </button>
{/snippet}

{#snippet room(wide: number[])}{#each wide as w, i (i)}<span class="tk" style:width="{w}px">&nbsp;</span>{/each}{/snippet}
{#snippet blank(sign: string)}
  <div class="lrow blank" aria-hidden="true"><b class="sign">{sign}</b>{#each [[44, 60, 38], [66, 52, 58]] as wide, i (i)}<span class="cell"><span class="toks">{@render room(wide)}</span><small>&nbsp;</small></span>{/each}</div>
{/snippet}

<div class="unit" style:--tint={tint} use:glides>
  <header>
    <div class="top"><h2 class="dw-title"><UnitMark kind={ref.kind} {tint} fitted={made} size={16} />{unitTitle(id)}</h2>{#if made}<a class="out" href={topicPage("privileged-basis")} target="_blank" rel="noopener">Why it is synthetic<Icon name="external" /></a>{:else if link}<a class="out" href={link} target="_blank" rel="noopener">Open in Neuron Lens<Icon name="external" /></a>{/if}</div>
    <div class="dw-facts">
      <span>layer <b>{ref.layer}</b>{layers ? ` of ${layers}` : ""}</span><span>{made ? "synthetic " : ""}{UNIT_NOUNS[ref.kind]}</span>
      {#if read}
        <span data-tip={read.heads.length > 1 ? "These heads read the same keys" : undefined}>{read.heads.length > 1 ? "heads" : "head"} <b>{read.heads.length > 1 ? `${read.heads[0]}–${read.heads.at(-1)}` : read.heads[0]}</b></span>
        {#if read.scalars.steady !== null}<span data-tip="How closely a fit on either half of the text finds the same direction (cosine)">stability <b>{read.scalars.steady.toFixed(2)}</b></span>{/if}
        {#if read.scalars.tails !== null}<span data-tip="Excess kurtosis of its firing: 0 for a bell curve, more for rare, strong firing">heavy tails <b>{factText(read.scalars.tails)}</b></span>{/if}
        {#if read.scalars.w_norm !== null}<span>write norm <b>{factText(read.scalars.w_norm)}</b></span>{/if}
      {/if}
    </div>
    <div class="acts">
      {#each actions as a (a.term)}<button type="button" class="dw-quiet act" aria-pressed={term === a.term} onclick={() => act(a.term)}>{#if term === a.term}<Icon name="check" />{/if}{a.label}</button>{/each}
      {#if expression}<span class="meta expr">{expression}</span>{/if}
    </div>
  </header>

  {#if !read && loaded?.status === "error"}
    <div class="dw-row"><span class="meta">{loaded.error}</span>{#if !loaded.never}<button type="button" class="dw-text" onclick={retryUnits}>Try again</button>{/if}</div>
  {:else}
    <section class="labels" aria-label="On ordinary text" aria-busy={!read}>
      <div class="lrow heads"><span></span><span class="head">{fires}</span><span class="head">{ends}</span><span class="head num">Top</span>{#if made}<span class="head num">Often</span>{/if}</div>
      {#if read}{#each read.poles as one (one.pole)}{@render row(one)}{/each}{:else}{#each ["+", "−"] as sign (sign)}{@render blank(sign)}{/each}{/if}
      {#if made}<span class="meta credit">Independent components of {ref.kind === "ov" ? "the head's output" : ref.kind === "q" ? "the head's queries" : "the head's keys"} on ordinary text. Added back together they are exactly what it computes.</span>
      {:else}{#each ["+", "-"] as const as side (side)}{@const own = told?.[side]}{#if own?.key || own?.query}<span class="meta credit">{side === "+" ? "+" : "−"} side on Neuron Lens: {[own.key && `keys on ${own.key}`, own.query && `queries for ${own.query}`].filter(Boolean).join(" · ")}{typeof own.confidence === "number" ? ` (${own.confidence}% sure)` : ""}</span>{/if}{/each}{/if}
    </section>
    {#if own?.writes}
      {@const { primary, other } = orderedHalves(own.writes)}
      <section class="dw-sec" aria-labelledby="fit-writes">
        <div class="dw-sec-head"><h3 class="head" id="fit-writes">Writes</h3><span class="meta">{lensText(primary)}</span></div>
        <Swap key="{id}|{pole}">{#if primary.absent}<span class="meta">No lens reads this layer here.</span>{:else}<div class="toks wide">{#each mergedTokens(primary.tokens) as t, i (`${i}:${t.token}`)}<Token token={t.token} count={t.count} {i} />{/each}</div>{#if !other.absent && other.tokens.length}<div class="other"><span class="meta">{lensText(other)}</span><div class="toks wide">{#each mergedTokens(other.tokens).slice(0, 6) as t, i (`${i}:${t.token}`)}<Token token={t.token} count={t.count} {i} />{/each}</div></div>{/if}{/if}</Swap>
      </section>
    {:else if !read && ref.kind === "ov"}
      <section class="dw-sec" aria-hidden="true"><div class="dw-sec-head"><h3 class="head">Writes</h3></div><div class="toks wide">{@render room([72, 56, 84, 64, 48, 76])}</div></section>
    {/if}
  {/if}

  {#if reply && (trace || activity?.status === "loading" || activity?.status === "error")}
    <section class="dw-sec" aria-labelledby="fit-here">
      <div class="dw-sec-head">
        <h3 class="head" id="fit-here">On this conversation</h3>
        {#if trace}<span class="meta here">{#if peakAt >= 0}<span>peak <b>{factText(trace[peakAt]!)}</b> at <button type="button" class="tok" onclick={() => toRaw(tokens[peakAt]?.raw_index)}>{shown(tokens[peakAt].token)}</button></span>{/if}{#if at >= 0 && trace[at] !== null}<span>at “{shown(tokens[at].token)}” <b>{factText(trace[at]!)}</b></span>{/if}<span>fires on {fired} of {trace.length} tokens</span></span>{/if}
      </div>
      {#if trace}
        <UnitTrace values={trace} tokens={tokens.map((t) => t.token)} {sign} {at} onpick={(i) => toRaw(tokens[i]?.raw_index)} label={`${unitTitle(id)} on each of the ${trace.length} tokens of the reply`} />
        <Shaded tokens={tokens.map((t) => t.token)} values={trace.map((v) => (v === null ? null : v * sign))} {at} named={(v) => formatValue(v)} onpick={(i) => toRaw(tokens[i]?.raw_index)} label="The reply, shaded by how strongly {unitTitle(id)} fires" />
      {:else if activity?.status === "error"}<div class="dw-row"><span class="meta">{activity.error}</span>{#if !activity.never}<button type="button" class="dw-text" onclick={retryUnits}>Try again</button>{/if}</div>
      {:else}<i class="ghost" aria-hidden="true"></i>{/if}
    </section>
  {/if}
</div>

<style>
  .unit { container: unit / inline-size; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s6); min-width: 0; }
  header { display: grid; gap: var(--s3); min-width: 0; }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 var(--s4); }
  h2 { display: flex; align-items: center; gap: 12px; }
  h3 { margin: 0; }
  .out { display: inline-flex; align-items: center; gap: 6px; height: 36px; color: var(--ink2); font: var(--type-control); text-decoration: none; }
  .out:hover { color: var(--ink); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .act { background: color-mix(in oklab, var(--tint) 14%, var(--paper)); }
  .act[aria-pressed="true"] { background: color-mix(in oklab, var(--tint) 34%, var(--paper)); }
  .expr { overflow-wrap: anywhere; }
  .labels { display: grid; min-width: 0; margin: 0 calc(-1 * var(--s3)); }
  .lrow { display: grid; grid-template-columns: 16px repeat(2, minmax(0, 1fr)) 44px 52px; gap: var(--s4); align-items: start; padding: var(--s4) var(--s3); border: 0; border-radius: var(--r-row); background: transparent; color: var(--ink); font: var(--type-label); text-align: left; }
  .lrow.heads { padding-top: 0; padding-bottom: 6px; }
  button.lrow { cursor: pointer; transition: background-color var(--fast) var(--ease); }
  button.lrow:hover { background: var(--wash); }
  .lrow[aria-pressed="true"] { background: color-mix(in oklab, var(--tint) 13%, var(--paper)); }
  .sign { font: 600 16px/24px var(--display); }
  .cell { display: grid; gap: 4px; min-width: 0; }
  .cell small { color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .num { color: var(--ink2); font: var(--type-meta); line-height: 24px; font-variant-numeric: tabular-nums; text-align: right; }
  .head.num { line-height: 16px; }
  .toks { display: flex; flex-wrap: wrap; gap: 4px; min-width: 0; }
  .tk { max-width: 100%; padding: 0 7px; overflow-wrap: anywhere; border-radius: var(--r-chip); background: color-mix(in oklab, var(--tint) 15%, var(--paper)); color: var(--ink); font: var(--type-small); line-height: 24px; white-space: pre-wrap; }
  .lrow[aria-pressed="true"] .tk { background: color-mix(in oklab, var(--tint) 24%, var(--paper)); }
  .tk i { color: var(--ink3); font-style: normal; }
  .credit { max-width: 60em; padding: 8px var(--s3) 0; }
  .other { display: grid; gap: var(--s1); margin-top: var(--s3); --ink: var(--ink3); --ink2: var(--ink3); }
  .here { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s4); font-variant-numeric: tabular-nums; }
  .here b { color: var(--ink); font-weight: 600; }
  .here .tok { padding: 2px 6px; border: 0; border-radius: var(--r-chip); background: var(--wash); color: var(--ink); font: inherit; cursor: pointer; }
  .dw-sec-head { align-items: center; min-height: 28px; flex-wrap: wrap; }
  .blank .tk, .wide > .tk { background: color-mix(in oklab, var(--tint) 8%, var(--paper)); }
  .ghost { display: block; height: 112px; border-radius: var(--r-box); background: var(--wash); }
  @container unit (max-width: 520px) {
    .lrow { grid-template-columns: 16px minmax(0, 1fr) minmax(0, 1fr); gap: var(--s3); }
    .num { display: none; }
  }
</style>
