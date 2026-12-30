<script lang="ts">
  // A unit (an MLP neuron, an attention head, an OV neuron, a QK neuron or an expert), arranged as its Neuron Lens page is:
  // its ID with the way there, its facts, and what can be done to it (pushed along its write either way, silenced, probed; a
  // head and an expert are only silenced, a QK neuron only read: its activation lives in its DeltaNet's recurrence). Then its
  // labels as a table, a neuron's two poles a row each (press one to read it; it opens on the pole that is pushed, else on the one that fired here), a head's
  // one row; under the table's columns what the weights say, each read through the lens its depth calls for with the other
  // lens's faded beneath; and the unit on this conversation: its activation token by token, as bars and as the text itself,
  // and for a head where it looks (HeadPattern). "Hide hub tokens" ranks every read by the layer-contrastive z, so the
  // tokens every unit of the layer reads drop out. It is the inspector's view of a unit and the Units room's.
  import { bytesText } from "../../lib/bytes";
  import { glides } from "../../lib/ui/glides";
  import { held } from "../../lib/ui/held.svelte";
  import { Icon, MorphText, Segmented, Switch, Swap, Token, formatValue } from "@stdlogits/logprob";
  import UnitTrace from "./UnitTrace.svelte";
  import Shaded from "./Shaded.svelte";
  import HeadPattern from "./HeadPattern.svelte";
  import LensAbsent from "./LensAbsent.svelte";
  import FittedView from "./FittedView.svelte";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import { depthTint } from "../../lib/charts/depth";
  import { genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { cursorAtIndex, moveCursor, tokenCursor } from "../../lib/stores/tokenCursor.svelte";
  import {
    fetchCatalog,
    fitsAttention,
    headPattern,
    headPatternAvailable,
    latestReply,
    loadCatalog,
    nodeActivity,
    requestHeadPattern,
    requestUnitEntry,
    requestNodeActivity,
    requestUnitRead,
    retryUnits,
    toggleUnitProbe,
    unitActivityAvailable,
    unitEntry,
    unitProbeBusy,
    unitProbed,
    unitRead,
    unitTerm,
    unitsState,
  } from "../../lib/stores/units.svelte";
  import { steerRack } from "../../lib/stores/steering.svelte";
  import { pushUnit, silenceUnit } from "../../lib/steerActions";
  import { formatUnitTerm } from "../../lib/expression";
  import { unitPage } from "../../lib/neuronLens";
  import { absentUnit, firesOn, isFitted, isFittedRead, lensText, orderedHalves, parseUnit, peakPole, poleOf, readLabel, unitFacts, unitTitle, withAgreement } from "../../lib/units";
  import { UNIT_NOUNS, canPush, isPoled, isTapped, type UnitTerm } from "../../lib/unitTerms";
  import type { UnitLabelJSON, UnitPlaceJSON, UnitReadJSON } from "../../lib/types";

  let { id: pressed, lean: leaning = null }: {
    id: string;
    /** The side to open on while its firing here is still being read (a list that knows which side fired says so). */
    lean?: "+" | "-" | null;
  } = $props();

  // It stays with the unit before until this one has been read, so that the page doesn't fall in and fill again at every press.
  const next = $derived({ id: pressed, lean: leaning }), nextRef = $derived(parseUnit(pressed)), nextNone = $derived(nextRef ? absentUnit(nextRef, sessionState.info?.architecture, fitsAttention()) : null), nextMade = $derived(nextRef !== null && !nextNone && madeOf(nextRef));
  const nextReply = $derived(unitActivityAvailable() && nextRef && (nextMade || nextRef.kind === "mlp" || nextRef.kind === "head") ? tokenCursor.reply?.nodeId ?? latestReply()?.nodeId ?? null : null);
  $effect(() => { if (genStatus.active || nextNone) return; requestUnitRead(pressed, nextMade || hideHubs); if (nextReply) requestNodeActivity(nextReply, { units: [pressed], top: 1 }); });
  const here_ = (own: { status: string } | null): boolean => own !== null && own.status !== "loading";
  const shown_: { readonly now: { id: string; lean: "+" | "-" | null } } = held(() => next, (): boolean => nextNone !== null || (here_(unitRead(pressed, nextMade || hideHubs)) && (!nextReply || here_(nodeActivity(nextReply, { units: [pressed], top: 1 })))));
  const id = $derived(shown_.now.id), lean = $derived(shown_.now.lean);
  const ref = $derived(parseUnit(id));
  const poled = $derived(ref ? isPoled(ref.kind) : true);
  const isHead = $derived(ref?.kind === "head");
  /** The side the person chose for this unit; until then the view reads the side that fired here. */
  let chosen = $state.raw<{ id: string; pole: "+" | "-" } | null>(null);
  const pole = $derived.by((): "+" | "-" => (!poled ? "+" : chosen?.id === id ? chosen.pole : term === "plus" ? "+" : term === "minus" ? "-" : trace ? peakPole(trace) : lean ?? "+"));
  let hideHubs = $state(true), tall = $state(0);

  $effect(() => { if (!unitsState.catalogRead) void loadCatalog(); });
  const none = $derived(ref ? absentUnit(ref, sessionState.info?.architecture, fitsAttention()) : null);
  /** One told by the words it was seen with has a view of its own: one that was fitted to a head without any, or one of the model's own queries and keys. */
  function madeOf(own: NonNullable<ReturnType<typeof parseUnit>>): boolean { return fitsAttention() && (own.kind === "qk" || own.kind === "q" || own.kind === "k" || isFitted(own, sessionState.info?.architecture)); }
  const made = $derived(ref !== null && !none && madeOf(ref));
  $effect(() => { if (!genStatus.active && !none && !made) requestUnitRead(id, hideHubs); });
  const loaded = $derived(unitRead(id, hideHubs));
  /** The read in the other hub mode stands in while this one loads, so the switch never blanks. */
  const read = $derived.by((): UnitReadJSON | null => { const own = loaded?.value ?? unitRead(id, !hideHubs)?.value ?? null; return own && !isFittedRead(own) ? own : null; });
  const layers = $derived(sessionState.info?.architecture?.layers ?? null);
  const depth = $derived(read?.depth ?? (layers && layers > 1 && ref ? ref.layer / (layers - 1) : null));
  const tint = $derived(depthTint(depth));

  // ---------- the labels, a row a pole, and what the weights say under each column
  interface Group { title: string; place: UnitPlaceJSON }
  interface Column { title: string; label: (label: UnitLabelJSON) => [string | null | undefined, number | null | undefined]; groups: Group[] }
  const poles = $derived<readonly ("+" | "-")[]>(poled ? ["+", "-"] : ["+"]);
  /** The unit's whole entry in the catalog, where there is one: both sides' labels, its firing in real text, examples. */
  $effect(() => { if (!none && !made) requestUnitEntry(id); });
  const entered = $derived(unitEntry(id));
  const entryOf = (side: "+" | "-") => entered?.poles.find((own) => own.pole === (poled ? side : null)) ?? null;
  const labelOf = (side: "+" | "-") => entryOf(side)?.label ?? (read ? readLabel(read, side) : null);
  const real = $derived(entryOf(pole));
  const label = $derived(labelOf(pole));
  const catalog = $derived(read?.catalog?.bound ? read.catalog : null);
  const slug = $derived(catalog?.slug ?? unitsState.catalog?.slug ?? null);
  const link = $derived(label?.url ?? catalog?.url ?? (slug && ref ? unitPage(slug, ref.id) : null));
  const credit = $derived(label?.credit ?? catalog?.credit ?? (unitsState.catalog?.bound ? unitsState.catalog.credit : null));
  const canFetch = $derived(unitsState.catalog?.available === true && !unitsState.catalog.bound);
  const fires: Column["label"] = (l) => [l.fires, l.fires_conf], writes: Column["label"] = (l) => [l.writes, l.writes_conf];
  const columns = $derived.by((): Column[] => {
    if (!read) return [];
    switch (read.kind) {
      case "head":
        return [
          { title: "Fires on", label: fires, groups: [{ title: "Query", place: read.inputs.query }] },
          { title: "Attends to", label: (l) => [l.attends, l.attends_conf], groups: [{ title: "Key", place: read.inputs.key }, { title: "Value", place: read.inputs.value }] },
          { title: "Writes", label: writes, groups: [{ title: "Copies", place: read.copies }, { title: "Suppresses", place: read.suppresses }] },
        ];
      case "mlp": {
        const p = poleOf(read, pole);
        return p ? [{ title: "Fires on", label: fires, groups: [{ title: "Fires on", place: p.fires_on }] }, { title: "Writes", label: writes, groups: [{ title: "Writes", place: p.writes }] }] : [];
      }
      case "ov": {
        const p = poleOf(read, pole);
        return p ? [{ title: "Fires on", label: fires, groups: [{ title: "Opens on", place: read.gate }, { title: "Carries", place: p.value }] }, { title: "Writes", label: writes, groups: [{ title: "Writes", place: p.writes }] }] : [];
      }
      case "qk": {
        const p = poleOf(read, pole);
        return p ? [{ title: "Keys on", label: (l) => [l.key, l.key_conf], groups: [{ title: "Keys on", place: p.key }] }, { title: "Queries for", label: (l) => [l.query, l.query_conf], groups: [{ title: "Queries for", place: p.query }] }] : [];
      }
      case "expert":
        return [];
    }
  });
  const labelled = $derived(poles.some((side) => { const own = labelOf(side); return own !== null && columns.some((column) => column.label(own)[0]); }));
  /** Each column's groups with their halves in depth order; a token two columns name is marked. */
  const reads = $derived.by(() => {
    const flat = columns.flatMap((column, c) => column.groups.map((group) => ({ c, title: group.title, ...orderedHalves(group.place) })));
    const primary = withAgreement(flat.map((g) => (g.primary.absent ? [] : g.primary.tokens))), other = withAgreement(flat.map((g) => (g.other.absent ? [] : g.other.tokens)));
    return columns.map((_, c) => flat.flatMap((g, i) => (g.c === c ? [{ ...g, primaryTokens: primary[i], otherTokens: other[i] }] : [])));
  });
  const facts = $derived(read ? unitFacts(read, pole) : null);
  /** An expert's facts: the neurons it holds, as the layer numbers them. */
  const expertSpan = $derived(read?.kind === "expert" && read.width > 0 ? `n${read.first_neuron}–n${read.first_neuron + read.width - 1}` : null);

  // ---------- on this conversation: neurons and heads (the replay's two populations), on the reply the cursor is in
  const reply = $derived(unitActivityAvailable() && (ref?.kind === "mlp" || isHead) ? (tokenCursor.reply?.nodeId ? { nodeId: tokenCursor.reply.nodeId, turnIdx: tokenCursor.reply.turnIdx as number | null } : latestReply() ? { nodeId: latestReply()!.nodeId, turnIdx: null } : null) : null);
  $effect(() => { if (reply && !genStatus.active) requestNodeActivity(reply.nodeId, { units: [id], top: 1 }); });
  const activity = $derived(reply ? nodeActivity(reply.nodeId, { units: [id], top: 1 }) : null);
  const trace = $derived(activity?.value?.traces[id] ?? null);
  const tokens = $derived(activity?.value?.tokens ?? []);
  const sign = $derived<1 | -1>(poled && pole === "-" ? -1 : 1);
  const fired = $derived(trace ? firesOn(trace.map((v) => (v === null ? null : Math.max(0, v * sign)))) : 0);
  const own = $derived(tokenCursor.token && tokenCursor.token.at.turnIdx === reply?.turnIdx ? tokenCursor.token.index : null), at = $derived(own === null ? -1 : tokens.findIndex((t) => t.raw_index === own));
  function toRaw(raw: number | null | undefined): void { if (raw !== null && raw !== undefined && reply && reply.turnIdx !== null) moveCursor(cursorAtIndex(reply.turnIdx, raw)); }

  /** Where it peaks: on the side shown, and on either for a unit without sides. */
  const peakAt = $derived.by(() => { let best = -1; trace?.forEach((v, i) => { if (v !== null && (best < 0 || (poled ? v * sign : Math.abs(v)) > (poled ? trace[best]! * sign : Math.abs(trace[best]!)))) best = i; }); return best; });
  const shown = (token: string) => token.trim() || JSON.stringify(token).slice(1, -1);

  const looks = $derived(isHead && /\/Q\d+$/.test(id) && headPatternAvailable() && reply !== null);
  $effect(() => { if (looks && reply && !genStatus.active) requestHeadPattern(reply.nodeId, id); });
  const pattern = $derived(looks && reply ? headPattern(reply.nodeId, id) : null);

  // ---------- the recipe
  const term = $derived(unitTerm(id));
  const entry = $derived(steerRack.entries.get(id));
  const expression = $derived(entry?.mode === "unit" && term ? formatUnitTerm(id, entry) : null);
  const probed = $derived(unitProbed(id));
  const actions = $derived<{ term: UnitTerm; label: string }[]>(!ref || !isTapped(ref.kind)
    ? []
    : canPush(ref.kind)
      ? [{ term: "plus", label: "Push +" }, { term: "minus", label: "Push −" }, { term: "silence", label: "Silence" }]
      : [{ term: "silence", label: "Silence" }]);
  const tapped = $derived(ref ? isTapped(ref.kind) : true);
  /** Into the recipe's strip, its chip opened (taken out only there). */
  function act(term: UnitTerm): void {
    if (term === "silence") silenceUnit(id);
    else pushUnit(id, term === "minus" ? "-" : "+");
  }
  function side(to: "+" | "-"): void { chosen = { id, pole: to }; }

  /** An example's pieces: the token that fired, the one a head looked at, the text around. */
  const pieces = (line: string) => line.split(/(⟦[^⟧]*⟧|⟪[^⟫]*⟫)/).filter(Boolean).map((text) => ({ text: text.replace(/[⟦⟧⟪⟫]/g, ""), hit: text.startsWith("⟦"), from: text.startsWith("⟪") }));
  /** Its examples, those cut inside a character (a token can hold part of one) only where there are no others. */
  const examples = $derived([...(real?.contexts ?? [])].map((line) => line.trimStart()).sort((a, b) => Number(a.includes("\uFFFD")) - Number(b.includes("\uFFFD"))).slice(0, 5));
  const KINDS: Record<string, string> = { web: "web", chinese: "Chinese", code: "code", chat: "chat" };
  const tiny = (r: number) => `${(r * 100).toFixed(r >= 0.1 ? 0 : r >= 0.01 ? 1 : r >= 0.001 ? 2 : 3)}%`;
  const factText = (v: number) => (v < 0 ? `−${formatValue(-v)}` : formatValue(v));
  function rateText(r: number): string {
    const p = r * 100;
    return `${p !== 0 && p < 0.1 ? "<0.1" : p.toFixed(p >= 10 ? 0 : 1)}%`;
  }
</script>

{#snippet toks(list: { token: string; count: number; agree: boolean }[])}
  <div class="toks">
    {#each list as t, i (`${i}:${t.token}`)}
      <Token token={t.token} count={t.count} flags={t.agree ? 1 : 0} {i} />
    {/each}
  </div>
{/snippet}

{#snippet cells(side: "+" | "-")}
  {@const own = labelOf(side)}
  {#each columns as column (column.title)}
    {@const [text, sure] = own ? column.label(own) : [null, null]}
    <span class="cell" class:weak={typeof sure === "number" && sure < 30}>{#if text}{text}{#if typeof sure === "number"}<small data-tip="How sure the label is">{sure}%</small>{/if}{:else}<span class="none">No label</span>{/if}</span>
  {/each}
{/snippet}

{#if made}<FittedView {id} {lean} />{:else}
<div class="unit" style:--tint={tint ?? undefined} use:glides>
  {#if none}<header><div class="top"><h2 class="dw-title">{unitTitle(id)}</h2></div><p class="meta">{none}</p></header>{:else}
  <header>
    <div class="top">
      <h2 class="dw-title">{#if ref}<UnitMark kind={ref.kind} tint={tint ?? "var(--tint)"} size={16} />{/if}{unitTitle(id)}</h2>
      {#if link}<a class="out" href={link} target="_blank" rel="noopener">Open in Neuron Lens<Icon name="external" /></a>{/if}
    </div>
    <div class="dw-facts">
      {#if ref}<span>layer <b>{ref.layer}</b>{layers ? ` of ${layers}` : ""}</span>{/if}
      {#if ref && ref.kind !== "mlp" && ref.kind !== "head"}<span>{UNIT_NOUNS[ref.kind]}{read?.kind === "ov" || read?.kind === "qk" ? `, head ${read.head}, channel ${read.channel}` : ""}</span>{/if}
      {#if facts}
        {#if facts.typical !== null}<span data-tip={facts.scale ? `Readings divide by this: act_top ${factText(facts.scale.top)} under the soft floor (${facts.scale.detail})` : undefined}>typical {isHead ? "write" : ref?.kind === "expert" ? "output" : "firing"} <b>{factText(facts.typical)}</b></span>{/if}
        {#if facts.rate !== null}<span>fires on <b>{rateText(facts.rate)}</b> of tokens</span>{/if}
        {#if facts.writeNorm !== null}<span>write norm <b>{factText(facts.writeNorm)}</b></span>{/if}
        {#if facts.copy !== null}<span>copy score <b>{factText(facts.copy)}</b></span>{/if}
        {#if read?.kind === "ov"}<span data-tip="The gate row's cosine with its head's shared gate direction (what every channel of the head opens on), which the Opens on read leaves out">shared gate <b>{factText(read.scalars.gate_shared)}</b></span>{/if}
        {#if expertSpan}<span>neurons <b>{expertSpan}</b></span>{/if}
      {/if}
    </div>
    <div class="acts">
      {#each actions as a (a.term)}
        <button type="button" class="dw-quiet act" aria-pressed={term === a.term} onclick={() => act(a.term)}>{#if term === a.term}<Icon name="check" />{/if}{a.label}</button>
      {/each}
      {#if tapped}
        <button type="button" class="dw-quiet act" aria-pressed={probed} disabled={unitProbeBusy(id)} onclick={() => void toggleUnitProbe(id)}>{#if probed}<Icon name="check" />{/if}{probed ? "Probing" : "Probe it"}</button>
      {:else if !loaded?.never}<span class="meta">Read from its weights: its activation lives inside its DeltaNet's recurrence</span>{/if}
      {#if expression}<span class="meta expr">{expression}</span>{/if}
    </div>
  </header>

  {#if labelled}
    <section class="labels" class:three={columns.length === 3} aria-label="Labels">
      <div class="lrow heads" class:bare={!poled}><span></span>{#each columns as column (column.title)}<span class="head">{column.title}</span>{/each}</div>
      {#each poles as p (p)}
        {#if poled}<button type="button" class="lrow" aria-pressed={pole === p} aria-label="The {p === '+' ? 'plus' : 'minus'} side" onclick={() => side(p)}><b class="sign">{p === "+" ? "+" : "−"}</b>{@render cells(p)}</button>
        {:else}<div class="lrow on bare">{@render cells(p)}</div>{/if}
      {/each}
      {#if credit}<span class="meta credit">{credit}</span>{/if}
    </section>
  {:else if canFetch}
    <button type="button" class="dw-quiet fetch" disabled={unitsState.fetching} onclick={() => void fetchCatalog()}><MorphText text={unitsState.fetching ? "Fetching labels…" : "Fetch labels"} /></button>
  {/if}

  <section class="reads" aria-label="From its weights">
    <div class="dw-sec-head">
      <h3 class="head">From its weights</h3>
      <div class="dw-row">
        {#if poled && !labelled && !loaded?.never}<Segmented label="Side" value={pole} onchange={side} options={[{ value: "+", label: "+ side" }, { value: "-", label: "− side" }]} />{/if}
        {#if ref?.kind !== "expert" && !loaded?.never}<span class="hubs"><Switch checked={hideHubs} onchange={(on) => (hideHubs = on)} label="Hide hub tokens" hint="Leave out the tokens every unit of the layer reads" /></span>{/if}
      </div>
    </div>
    <!-- (While the next one is read there is as much room as the one before took.) -->
    <div bind:clientHeight={tall} style:min-height={!read && tall && loaded?.status !== "error" ? `${tall}px` : undefined}>
    {#if read && columns.length === 0}
      <span class="meta">An expert is read by its firing; its neurons each have their own view.</span>
    {:else if read}
      <Swap key={`${id}|${pole}|${read === loaded?.value ? "now" : "stale"}`}>
        <div class="grid" class:three={columns.length === 3} class:stale={read !== loaded?.value}>
          {#each reads as groups, c (c)}
            <div class="col">
              {#each groups as g (g.title)}
                <div class="group">
                  <div class="gh"><h4 class="head">{g.title}</h4><span class="meta">{lensText(g.primary)}</span></div>
                  {#if g.primary.absent}<LensAbsent family={g.primary.family} reason={g.primary.absent} />
                  {:else}{@render toks(g.primaryTokens)}{/if}
                  {#if !g.other.absent && g.otherTokens.length > 0}<div class="other"><span class="meta">{lensText(g.other)}</span>{@render toks(g.otherTokens.slice(0, 6))}</div>{/if}
                </div>
              {/each}
            </div>
          {/each}
        </div>
      </Swap>
    {:else if loaded?.status === "error"}
      <div class="dw-row"><span class="meta">{loaded.error}</span>{#if !loaded.never}<button type="button" class="dw-text" onclick={retryUnits}>Try again</button>{/if}</div>
    {:else}
      {#if loaded?.fetched}<p class="meta coming" role="status">Getting its layer's lens files: {bytesText(loaded.fetched.done)} of {bytesText(loaded.fetched.total)}</p>{/if}
      <div class="grid" aria-hidden="true">
        {#each [0, 1] as k (k)}<div class="group"><i class="ghost-head"></i><div class="toks">{#each [56, 72, 48, 64, 80, 52] as w, j (j)}<i class="ghost-tok" style:width="{w}px"></i>{/each}</div></div>{/each}
      </div>
    {/if}
    </div>
  </section>

  {#if reply && (trace || activity?.status === "loading" || activity?.status === "error")}
    <section class="dw-sec" aria-labelledby="unit-here-head">
      <div class="dw-sec-head">
        <h3 class="head" id="unit-here-head">On this conversation</h3>
        {#if trace}<span class="meta here">{#if peakAt >= 0}<span>peak <b>{factText(trace[peakAt]!)}</b> at <button type="button" class="tok" onclick={() => toRaw(tokens[peakAt]?.raw_index)}>{shown(tokens[peakAt].token)}</button></span>{/if}{#if at >= 0 && trace[at] !== null}<span>at “{shown(tokens[at].token)}” <b>{factText(trace[at]!)}</b></span>{/if}<span>fires on {fired} of {trace.length} tokens</span></span>{/if}
      </div>
      {#if trace}
        <UnitTrace values={trace} tokens={tokens.map((t) => t.token)} {sign} {at} onpick={(i) => toRaw(tokens[i]?.raw_index)} label={`${unitTitle(id)} on each of the ${trace.length} tokens of the reply`} />
        <Shaded tokens={tokens.map((t) => t.token)} values={trace.map((v) => (v === null ? null : v * sign))} {at} named={(v) => formatValue(v)} onpick={(i) => toRaw(tokens[i]?.raw_index)} label="The reply, shaded by how strongly {unitTitle(id)} fires" />
      {:else if activity?.status === "error"}
        <div class="dw-row"><span class="meta">{activity.error}</span>{#if !activity.never}<button type="button" class="dw-text" onclick={retryUnits}>Try again</button>{/if}</div>
      {:else}
        <i class="ghost-plot" aria-hidden="true"></i>
      {/if}
    </section>
  {/if}
  {#if real && examples.length > 0}
    <section class="dw-sec" aria-labelledby="unit-real-head">
      <div class="dw-sec-head"><h3 class="head" id="unit-real-head">In real text</h3>{#if real.rate !== null}<span class="meta">fires on {tiny(real.rate)} of tokens{Object.keys(real.slices).length ? `: ${Object.entries(real.slices).map(([name, share]) => `${KINDS[name] ?? name} ${tiny(share)}`).join(", ")}` : ""}</span>{/if}</div>
      <ul class="real">{#each examples as line, i (i)}<li>{#each pieces(line) as { text, hit, from }, j (j)}{#if hit}<mark>{text}</mark>{:else if from}<mark class="from">{text}</mark>{:else}{text}{/if}{/each}</li>{/each}</ul>
      {#if isHead}<span class="meta key"><mark>fired here</mark><mark class="from">looked at</mark></span>{/if}
    </section>
  {/if}
  {#if looks}
    <section class="dw-sec" aria-labelledby="unit-looks-head">
      <div class="dw-sec-head"><h3 class="head" id="unit-looks-head">Where it looks</h3>{#if pattern?.value}<span class="meta">{pattern.value.total.toLocaleString()} positions, prompt and reply</span>{/if}</div>
      {#if pattern?.value}<HeadPattern pattern={pattern.value} depth={depth ?? 0.5} from={own === null ? null : pattern.value.prompt - 1 + own} onpick={(position) => toRaw(pattern.value!.columns[position]?.raw_index)} />
      {:else if pattern?.status === "error"}<div class="dw-row"><span class="meta">{pattern.error}</span>{#if !pattern.never}<button type="button" class="dw-text" onclick={retryUnits}>Try again</button>{/if}</div>
      {:else}<i class="ghost-plot" aria-hidden="true"></i>{/if}
    </section>
  {/if}
{/if}
</div>
{/if}

<style>
  .coming { margin: 0 0 var(--s3); font-variant-numeric: tabular-nums; }
  .unit { container: unit / inline-size; display: grid; grid-template-columns: minmax(0, 1fr); gap: var(--s6); min-width: 0; }
  header { display: grid; gap: var(--s3); min-width: 0; }
  .top { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 0 var(--s4); }
  h2 { display: flex; align-items: center; gap: 12px; }
  .out { display: inline-flex; align-items: center; gap: 6px; height: 36px; color: var(--ink2); font: var(--type-control); text-decoration: none; transition: color var(--fast) var(--ease); }
  .out:hover { color: var(--ink); }
  .acts { display: flex; flex-wrap: wrap; align-items: center; gap: var(--s2); }
  .act { background: color-mix(in oklab, var(--tint) var(--much), var(--wash)); }
  .act:hover:not(:disabled) { background: color-mix(in oklab, var(--tint) 16%, var(--wash)); }
  .act[aria-pressed="true"] { background: color-mix(in oklab, var(--tint) 30%, var(--paper)); }
  .expr { overflow-wrap: anywhere; }
  .fetch { justify-self: start; }

  .labels { display: grid; min-width: 0; margin: 0 calc(-1 * var(--s3)); }
  .lrow { display: grid; grid-template-columns: 16px repeat(2, minmax(0, 1fr)); gap: var(--s4); align-items: start; padding: var(--s4) var(--s3); border: 0; border-radius: var(--r-row); background: transparent; color: var(--ink); font: var(--type-label); text-align: left; }
  .three .lrow { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .lrow.heads { padding-top: 0; padding-bottom: 6px; }
  .lrow.bare > span:first-child:empty { display: none; }
  button.lrow { cursor: pointer; transition: background-color var(--fast) var(--ease); }
  button.lrow:hover { background: var(--wash); }
  .lrow[aria-pressed="true"], .lrow.on { background: color-mix(in oklab, var(--tint) var(--much), var(--wash)); }
  .sign { font: 600 16px/24px var(--display); }
  .cell { min-width: 0; overflow-wrap: anywhere; }
  .cell small { display: block; margin-top: 2px; color: var(--ink3); font: var(--type-meta); font-variant-numeric: tabular-nums; }
  .cell.weak { color: var(--ink2); }
  .none { color: var(--ink3); }
  .credit { padding: 8px var(--s3) 0; }

  .reads { display: grid; gap: var(--s4); min-width: 0; }
  h3, h4 { margin: 0; }
  .here { display: flex; flex-wrap: wrap; align-items: baseline; gap: 0 var(--s4); font-variant-numeric: tabular-nums; }
  .here b { color: var(--ink); font-weight: 600; }
  .here .tok { padding: 2px 6px; border: 0; border-radius: var(--r-chip); background: var(--wash); color: var(--ink); font: inherit; cursor: pointer; }
  .here .tok:hover { background: var(--wash2); }
  .dw-sec-head { align-items: center; min-height: 28px; flex-wrap: wrap; }
  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: var(--s5); min-width: 0; transition: opacity var(--fast) var(--ease); }
  .grid.three { grid-template-columns: repeat(3, minmax(0, 1fr)); }
  .grid.stale { opacity: var(--dim); }
  .col { display: grid; gap: var(--s5); align-content: start; min-width: 0; }
  .group { display: grid; gap: var(--s2); align-content: start; min-width: 0; }
  .gh { display: flex; align-items: baseline; gap: var(--s2); min-height: 16px; }
  .gh .head { color: var(--ink); }
  .other { display: grid; gap: var(--s1); margin-top: var(--s1); }
  .other:not(:hover) { --ink: var(--ink3); --ink2: var(--ink3); }

  .real { display: grid; gap: 4px; margin: 0 calc(-1 * var(--s3)); padding: 0; list-style: none; }
  .real li { padding: 9px var(--s3); border-radius: var(--r-box); background: var(--wash); color: var(--ink2); font: 400 14px/22px var(--text); overflow-wrap: anywhere; white-space: pre-wrap; }
  mark { padding: 3px 1px; border-radius: 4px; background: color-mix(in oklab, var(--tint) 42%, transparent); color: var(--ink); }
  mark.from { background: color-mix(in oklab, var(--tint) 18%, transparent); }
  .key { display: flex; gap: 10px; }
  .key mark { padding: 1px 6px; }

  /* Loading: wash blocks where the reads will land. */
  .ghost-head { display: block; width: 64px; height: 16px; border-radius: var(--r-chip); background: var(--wash); }
  .ghost-tok { display: block; height: 24px; border-radius: var(--r-chip); background: var(--wash); }
  .ghost-plot { display: block; height: 112px; border-radius: var(--r-box); background: var(--wash); }

  /* On the phone's sheet (a wash), the side switch steps up to wash2 like the sheet's other pieces. */
  :global(.sheet-body) .reads :global(.seg) { background: var(--wash2); }
  @container unit (min-width: 640px) { .lrow:not(.heads) { font: 500 18px/26px var(--text); } }
  @container unit (max-width: 520px) {
    .three .lrow, .grid.three { grid-template-columns: minmax(0, 1fr); }
    .three .heads { display: none; }
    .three .lrow { gap: var(--s3); }
    .three .cell:nth-child(1)::before { content: "Fires on"; }
    .three .cell:nth-child(2)::before { content: "Attends to"; }
    .three .cell:nth-child(3)::before { content: "Writes"; }
    .three .cell::before { display: block; color: var(--ink3); font: var(--type-head); }
  }
  @container unit (max-width: 340px) { .grid { grid-template-columns: minmax(0, 1fr); } }
  @media (max-width: 720px), (pointer: coarse) {
    .hubs :global(.switch) { height: 44px; }
    .out { height: 44px; }
  }
</style>
