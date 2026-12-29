<script lang="ts">
  // The neurons, every one of the model: a column for each layer and a light for each neuron, those of the attention too
  // (NeuronField), a layer that opens, and beside it all that there is, by how hard it fired in the last answer, by its
  // number or by a word. Of the one that was chosen: what it goes up or down on, what it writes, where in this chat it
  // fired, and the hand to turn it with.
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { Icon, IconButton, Segmented, fadeIn, stagger } from "@stdlogits/logprob";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { runtimeClient } from "../../lib/runtime/client";
  import { chatLog, chatOr, genStatus } from "../../lib/stores/chat.svelte";
  import { openWordReading, setSimpleSurface, simpleUi } from "../../lib/stores/mode.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { setUnitTerm, steerRack } from "../../lib/stores/steering.svelte";
  import { fitsAttention, latestReply, nodeActivity, requestNodeActivity, requestUnitEntry, requestUnitRead, retryUnits, unitActivityAvailable, unitEntry, unitRead, unitsState, unitTerm } from "../../lib/stores/units.svelte";
  import { UnitLabels } from "../../drawers/token/labels.svelte";
  import { replayIndex } from "../../lib/tokenRows";
  import { canPush, canSilence, isPoled, UNIT_PUSH_MAX, type UnitKind } from "../../lib/unitTerms";
  import { absentUnit, isFitted, isFittedRead, parseUnit, peakPole, unitTitle } from "../../lib/units";
  import { about, capital, firings, headings, type Told } from "../../lib/simple/explore";
  import { hasAttention, kindsOf, loud, boundsOf, peakKey, readPeaks, unitAt, type Bounds, type Loud, type Peaks, type Side } from "../../lib/simple/field";
  import type { AttentionKind } from "../../lib/attention";
  import { Finder } from "../../lib/simple/finder.svelte";
  import { checkReadingData, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import { Named, NOUN } from "../../lib/simple/named.svelte";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import type { Place } from "../../lib/simple/place";
  import { glides } from "../../lib/ui/glides";
  import Waits from "../../lib/ui/Waits.svelte";
  import About from "../../lib/ui/About.svelte";
  import type { Topic } from "../../lib/standardLogits";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import WhyGold from "../../lib/ui/WhyGold.svelte";
  import { clamp } from "../../lib/river/courses";
  import { sheet } from "../../lib/ink/change";
  import { hint } from "../../lib/ends";
  import Dial from "./Dial.svelte";
  import LayerList from "./LayerList.svelte";
  import NeuronField from "./NeuronField.svelte";
  import UnitRow from "./UnitRow.svelte";

  let { place, ontry }: { place: Place; ontry: () => void } = $props();

  const shape = $derived(sessionState.info?.architecture ?? null), layers = $derived(shape?.layers ?? 24);
  const depth = (layer: number) => layer / Math.max(1, layers - 1);
  const fits = fitsAttention(), made = (kind: UnitKind, layer: number) => isFitted({ kind, layer }, shape);
  const tintOf = (kind: UnitKind, layer: number) => (made(kind, layer) ? depthTint2 : depthTint)(depth(layer)) ?? "var(--tint)";
  const ABOUT: Partial<Record<UnitKind, { topic: Topic; text: string }>> = { mlp: { topic: "neuron", text: "About neurons" }, ov: { topic: "ov-neuron", text: "About OV neurons" }, qk: { topic: "qk-neuron", text: "About QK neurons" }, q: { topic: "qk-neuron", text: "About query neurons" }, k: { topic: "qk-neuron", text: "About key neurons" }, head: { topic: "attention", text: "About attention" } };
  const HALVES = $derived([{ value: "mlp" as const, label: "Neurons" }, { value: "attention" as const, label: place.w < 1080 ? "Attention" : "Attention neurons" }]), ORDERS = [{ value: "loud" as const, label: "Loudest first" }, { value: "number" as const, label: "By number" }];
  const labels = new UnitLabels();
  const finder = new Finder(labels, ["writes", "fires"], 6);
  const named = new Named(() => labels, () => (next ? [] : (finder.word ? listed : layer !== null ? insight.map(({ unit }) => unit) : [...listed, ...loudest.map(({ unit }) => unit)]).flatMap((id) => { const unit = parseUnit(id); return unit ? [{ unit: id, kind: unit.kind }] : []; })));
  const canFind = $derived(typeof runtimeClient.instruments.unitTop === "function" && !unitsState.unread);

  // ---- the one that is open -------------------------------------------------------------------------------------

  /** The one that was pressed. */
  const next = $derived(simpleUi.unit ? parseUnit(simpleUi.unit.id) : null), known_ = $derived(next !== null && absentUnit(next, shape, fits) === null);
  /** The one the card is about: the one before, until there is as much to say of the next one (a moment at most). So the card changes once, and whole. */
  let held = $state.raw(untrack(() => next));
  const ref = $derived(next && held);
  const inside = $derived(ref !== null && absentUnit(ref, shape, fits) === null), gold = $derived(ref !== null && inside && made(ref.kind, ref.layer));
  const poled = $derived(ref ? isPoled(ref.kind) : false);
  let side = $state<"+" | "-">("+");
  const pole = $derived(poled ? side : null);
  const loaded = $derived(ref && inside ? unitRead(ref.id, true) : null), read = $derived(loaded?.value ?? null);
  const label = $derived(ref ? labels.label(ref.id, ref.kind, pole) : null), row = $derived(ref ? labels.rawRow(ref.id, ref.kind, pole) : null);
  const groups = $derived(read ? about(read, side) : []);
  /** What it is called: its label, or for one that was made for the model the words it was seen with. */
  const seen = $derived(read !== null && isFittedRead(read)), guess = $derived(row?.weak === true);
  /** (Words that belong together come before a label nobody is sure of, and for a query-key neuron before any: they were measured.) */
  const measured = $derived(ref?.kind === "qk"), own = $derived(ref && seen && (!label || guess || measured) ? named.of(ref.id, ref.kind, pole) : null);
  const labelled = $derived(label !== null && !(measured && (guess || loaded?.status === "loading")) && !(own?.sure && (guess || own.text !== capital(label.text))));
  /** What its weights say, or the room for it. */
  const parts = $derived<(Omit<Told, "words"> & { words: string[] | null })[]>(read ? groups : ref ? headings(ref.kind, gold).map((title) => ({ title, words: null, absent: null })) : []);
  /** Which one has been waited for long enough: it's called by its number until its name is here. */
  let late = $state<string | null>(null);
  const awaited = $derived(ref !== null && inside && !labelled && own === null && late !== ref.id && named.awaited(ref.id, ref.kind, pole));
  const title = $derived(!ref || awaited ? "" : labelled ? capital(label!.text) : own?.text ?? `${NOUN[ref.kind]} ${ref.index}`);
  /** What its weights don't tell in this model, its page on Neuron Lens does, where it has one. (And of a query-key neuron it has whole
   *  sentences: they are shown over the words it was measured with where Neuron Lens is sure of them. It seldom is.) */
  const mute = $derived(groups.length > 0 && groups.every(({ absent }) => absent !== null)), lookedUp = $derived(ref !== null && row !== null && (mute || (ref.kind === "qk" && read !== null))), page = $derived(lookedUp ? unitEntry(ref!.id)?.poles.find((own) => own.pole === pole) ?? null : null);
  $effect(() => { if (lookedUp) requestUnitEntry(ref!.id); });
  const known = $derived.by(() => {
    const own = page?.label;
    if (!own) return [];
    const all = [["Fires on", own.fires, own.fires_conf], ["Looks at", own.attends, own.attends_conf], ["Looks for", own.key, own.key_conf], ["Looks from", own.query, own.query_conf], ["Writes", own.writes, own.writes_conf]] as const;
    return all.flatMap(([what, text, sure]) => (text && !/^unclear\b/i.test(text) && capital(text) !== title ? [{ what, text: capital(text), guess: (sure ?? 0) < 50 }] : []));
  });
  /** Where it fired in other texts: the token it fired on between its words. */
  const met = $derived((page?.contexts ?? []).filter((line) => !line.includes("\uFFFD")).slice(0, 3).map((line) => line.replace(/[⟪⟫]/g, "").replace(/⏎+/g, " ").split(/⟦|⟧/)).filter((parts) => parts.length === 3)
    .map(([before, hit, after]) => [before.split(/(?=\s)/).slice(-4).join("").trimStart() + (/^\s/.test(hit) ? " " : ""), hit.trim(), after] as const));
  $effect(() => { if (next && known_ && !genStatus.active) requestUnitRead(next.id, true); });
  $effect(() => { if (next && known_) labels.want([{ unit: next.id }]); });

  // ---- what it did in this chat -----------------------------------------------------------------------------------

  const reply = $derived(unitActivityAvailable() ? latestReply() : null), turnIdx = $derived(reply ? chatLog.turns.findIndex(({ nodeId }) => nodeId === reply.nodeId) : -1);
  /** Everything of the last answer: what each neuron came to in it. */
  const ALL = { top: 24, whole: true };
  const tracing = (one: typeof next, there: boolean) => (reply && one && there && (one.kind === "mlp" || one.kind === "head" || fits) ? { units: [one.id], top: 1 } : null);
  const traced = $derived(tracing(ref, inside)), coming = $derived(tracing(next, known_));
  $effect(() => { if (reply && !genStatus.active) { if (coming) requestNodeActivity(reply.nodeId, coming); requestNodeActivity(reply.nodeId, ALL); } });
  const active = $derived(reply && traced ? nodeActivity(reply.nodeId, traced) : null), trace = $derived(ref && active?.value ? active.value.traces[ref.id] ?? null : null);
  const arriving = $derived(reply && coming ? nodeActivity(reply.nodeId, coming) : null);
  /** Where a line about it begins: late enough for the word it is about to be on it. */
  function begins(one: { from: number; at: number }): number {
    let from = one.from, before = texts.slice(from, one.at).reduce((sum, { token }) => sum + token.length, 0);
    while (from < one.at && before > (place.narrow || place.w < 1240 ? 20 : 44)) { before -= texts[from].token.length; from += 1; }
    while (from < one.at && !/[\p{L}\p{N}]/u.test(texts[from].token)) from += 1;
    return from;
  }
  const fired = $derived(trace ? firings(trace, poled ? (side === "+" ? 1 : -1) : 0) : []);
  const texts = $derived(active?.value?.tokens ?? []);
  // It opens on the side it was opened on, on the one that is pushed, or on the one that fired here.
  let sided: string | null = null;
  const facing = $derived.by<"+" | "-" | null>(() => {
    if (!next || !simpleUi.unit) return null;
    const term = untrack(() => unitTerm(next.id)), pushed = term === "plus" ? "+" : term === "minus" ? "-" : null, own = arriving?.value?.traces[next.id];
    return simpleUi.unit.pole ?? pushed ?? (own ? peakPole(own) : null);
  });
  $effect(() => { if (next && next === held && facing && next.id !== sided) { side = facing; sided = next.id; } });
  const ready = $derived.by(() => {
    if (!next || !known_) return true;
    const own = unitRead(next.id, true);
    return own !== null && own.status !== "loading" && (!coming || (arriving !== null && arriving.status !== "loading")) && !named.awaited(next.id, next.kind, isPoled(next.kind) ? facing : null);
  });
  $effect(() => {
    const to = next, now = untrack(() => held);
    if (to === now) return;
    const show = (): void => { held = to; if (to && facing) { side = facing; sided = to.id; } };
    if (!to || ready) { untrack(show); return; }
    const timer = setTimeout(show, now ? 260 : 140);
    return () => clearTimeout(timer);
  });
  /** The attention's neurons are read one kind after the other: what is carried to a word, what it looks for, what it is found by. */
  const KINDS: AttentionKind[] = ["ov", "q", "k"], whole = (kind: AttentionKind) => ({ ...ALL, attention: kind });
  const half = $derived<Side>(simpleUi.field.side === "attention" && hasAttention(shape) ? "attention" : "mlp");
  const reads = $derived(!reply ? [] : half === "mlp" ? [nodeActivity(reply.nodeId, ALL)] : fits ? KINDS.map((kind) => nodeActivity(reply.nodeId, whole(kind))) : []);
  $effect(() => {
    if (!reply || genStatus.active || half !== "attention" || !fits) return;
    const next = KINDS.find((kind) => { const own = nodeActivity(reply.nodeId, whole(kind)); return !own || own.status === "loading"; });
    if (next) untrack(() => requestNodeActivity(reply.nodeId, whole(next)));
  });
  const peaks = $derived.by<Peaks | null>(() => { const out: Peaks = new Map(); for (const own of reads) readPeaks(half === "mlp" ? own?.value?.peaks : own?.value?.attention?.peaks, out); return out.size ? out : null; });
  const bounds = $derived(peaks ? boundsOf(peaks) : new Map<UnitKind, Bounds>()), loading = $derived(reads.some((own) => own?.status === "loading"));
  /** Of what a kind's values are told: its usual strength, its strongest on ordinary text, or what an even share would be. */
  const over_ = $derived(new Map(KINDS.map((kind, i) => [kind as UnitKind, (half === "mlp" ? null : reads[i]?.value?.attention?.over) ?? "typical"])));
  function strength(value: number, kind: UnitKind): string {
    const v = Math.abs(value), by = over_.get(kind === "qk" ? "q" : kind) ?? "typical", times = v < 10 ? v.toFixed(1) : Math.round(v).toLocaleString("en-US");
    return by === "strongest" ? `${Math.round(v * 100)}% of its strongest` : by === "alike" ? `${times} times the average` : `${times} times its usual`;
  }
  /** (One that fires on nearly anything says little about this chat: at most two of a layer.) */
  const kinds = $derived(shape ? Array.from({ length: layers }, (_, layer) => kindsOf(shape, half, layer).map((own) => ({ ...own, layer }))) : []);
  // (The kinds of the attention are read one after the other. The field fills as they come. A list would be put in another order each time: it waits for the last.)
  const ranked = $derived(loading ? null : peaks);
  const loudest = $derived<Loud[]>(ranked ? loud(ranked, kinds.flat(), bounds, 14, 2) : []);
  $effect(() => { if (loudest.length) labels.want(loudest); });
  /** The word that one of the loudest fired hardest on, where that is known. */
  const heard = (id: string): string | null => { for (const own of reads) { const at = (half === "mlp" ? own?.value?.top : own?.value?.attention?.top)?.find(({ unit }) => unit === id); if (at) return wordAt(at.raw_index); } return null; };
  /** The word of the answer that one of its tokens is in, whole. */
  function wordAt(raw: number): string | null {
    const all = reply ? nodeActivity(reply.nodeId, ALL)?.value?.tokens ?? [] : [], at = all.findIndex(({ raw_index }) => raw_index === raw);
    if (at < 0) return null;
    let from = at, to = at + 1;
    while (from > 0 && /^[\p{L}\p{N}'’]/u.test(all[from].token) && /[\p{L}\p{N}'’]$/u.test(all[from - 1].token)) from -= 1;
    while (to < all.length && /[\p{L}\p{N}'’]$/u.test(all[to - 1].token) && /^[\p{L}\p{N}'’]/u.test(all[to].token)) to += 1;
    return formatTokenDisplay(all.slice(from, to).map(({ token }) => token).join("")).trim() || null;
  }
  function goTo(at: number): void {
    const raw = texts[at]?.raw_index, tokenIdx = chatLog.turns[turnIdx]?.tokens?.findIndex((token) => replayIndex(token) === raw) ?? -1;
    if (tokenIdx < 0) return;
    setSimpleSurface("chat");
    void tick().then(() => openWordReading(turnIdx, tokenIdx, { tab: "neurons" }));
  }

  // ---- turning it ---------------------------------------------------------------------------------------------------

  const entry = $derived.by(() => { const own = ref ? steerRack.entries.get(ref.id) : null; return own?.mode === "unit" && own.enabled ? own : null; });
  /** More of what is looked at is a push toward its own side. */
  const toward = $derived(side === "-" ? -1 : 1);
  const amount = (alpha: number) => `${alpha > 0 ? "+" : alpha < 0 ? "−" : ""}${Math.abs(alpha).toFixed(1)}`;
  const turned = $derived([...steerRack.entries].flatMap(([key, one]) => { const unit = parseUnit(key); return unit && one.mode === "unit" && one.enabled ? [{ ...unit, amount: one.ablate ? "silenced" : amount(one.alpha), pole: (one.ablate || one.alpha >= 0 ? "+" : "-") as "+" | "-" }] : []; }));
  $effect(() => { if (turned.length) labels.want(turned.map(({ id }) => ({ unit: id }))); });

  // ---- where everything stands ------------------------------------------------------------------------------------------

  const h = $derived(place.h - place.top), narrow = $derived(place.narrow), lying = $derived(narrow && h < 420);
  const panel = $derived(narrow ? (lying ? Math.round(place.w * 0.5) : place.w) : Math.round(clamp(place.w * 0.36, 360, 500)) + Math.max(0, place.shore - 32)), margin = $derived(narrow ? 16 : 32), outer = $derived(Math.max(margin, place.shore));
  const mw = $derived(lying ? place.w - panel : narrow ? place.w : place.w - panel - margin - 28), mh = $derived(narrow && !lying ? Math.round(clamp(h * 0.44, 210, 440)) : h);
  const rim = $derived(Math.max(narrow ? 16 : 40, place.shore));
  let over = $state<string | null>(null), scroller = $state<HTMLElement | null>(null), order = $state<"loud" | "number">("loud"), insight = $state.raw<{ unit: string; kind: UnitKind }[]>([]);
  $effect(() => { if (finder.left && readingData.state !== "missing") untrack(() => finder.search(canFind)); });
  onMount(() => void checkReadingData());
  onDestroy(() => finder.stop());

  /** What stands in the list beside it stands out in the field, too. */
  const listed = $derived(finder.word ? [...new Set(finder.hits.flatMap(({ list }) => list.map(({ unit }) => unit)))] : turned.map(({ id }) => id));
  $effect(() => { const id = over ?? simpleUi.unit?.id ?? null; if (!id) return; const timer = setTimeout(() => { late = id; }, 160); return () => clearTimeout(timer); });
  const HINT = "A word, or a neuron like L14n392";
  const say = (id: string, kind: UnitKind, own: "+" | "-") => ({ ...named.of(id, kind, own), awaited: late !== id && named.awaited(id, kind, own) });

  // The layer that lies open goes along with the neuron that is chosen, and so does the half of the model that is shown.
  const layer = $derived(simpleUi.field.layer !== null && simpleUi.field.layer < layers ? simpleUi.field.layer : null);
  $effect(() => {
    const own = next;
    if (!own || !known_) return;
    untrack(() => { const side: Side = own.kind === "mlp" ? "mlp" : "attention"; if (side !== half || (layer !== null && layer !== own.layer)) simpleUi.field = { side, layer: layer === null ? null : own.layer }; });
  });
  function open(id: string, own: "+" | "-" | null = null): void { over = null; simpleUi.unit = { id, pole: own }; }
  function turn(to: Side): void { over = null; simpleUi.unit = null; finder.clear(); simpleUi.field = { side: to, layer }; }
  /** To a layer, or out to all of them. One that was chosen goes along as far as there is one like it. */
  function into(to: number | null): void {
    over = null;
    if (to !== null && next && next.layer !== to) simpleUi.unit = null;
    simpleUi.field = { side: half, layer: to };
    scroller?.scrollTo({ top: 0 });
  }
  function out(): void { if (next) simpleUi.unit = null; else into(null); }
  /** The one before and the one after it in its layer. */
  const many = $derived(next && shape ? kindsOf(shape, half, next.layer).find(({ kind }) => kind === next.kind)?.n ?? 0 : 0);
  const beside = (by: 1 | -1): void => { if (next && many) open(unitAt(next.layer, next.kind, (next.index + by + many) % many)); };
  $effect(() => { void ref?.id; untrack(() => scroller?.scrollTo({ top: 0 })); });
  onMount(() => { if (!steerRack.entries.size) return; labels.want([...steerRack.entries.keys()].flatMap((key) => { const unit = parseUnit(key); return unit ? [{ unit: unit.id }] : []; })); });
</script>

{#snippet line(id: string, own: "+" | "-" | null, share: number | null, told: string | undefined, by: string | null, on: string | null = null, writes = false)}
  {@const unit = parseUnit(id)}
  {#if unit}
    {@const known = named.of(id, unit.kind, own, writes)}{@const name = !known.sure && on !== null && labels.without(id, unit.kind) ? { text: `Fired hardest on “${on}”`, sure: true } : known}
    <UnitRow unit={id} kind={unit.kind} fitted={made(unit.kind, unit.layer)} late={(unit.index % 7) * 0.7} text={name.text} sure={name.sure} awaited={named.awaited(id, unit.kind, own)} tint={tintOf(unit.kind, unit.layer)} {share} {told} amount={by} over={over === id} onover={(on) => { over = on ? id : over === id ? null : over; }} onclick={() => open(id, own)} />
  {/if}
{/snippet}

<section class="neurons" class:narrow class:lying>
  {#if shape}
    <NeuronField w={mw} h={mh} spare={place.w - mw} {rim} {narrow} {shape} side={half} {layer} selected={next && known_ ? next.id : null} face={next === held ? pole : facing} bind:over {peaks} {bounds} unit={strength} picked={listed.length ? listed : null} {say}
      want={(units) => labels.want(units)} onpick={open} onlayer={into} onleave={out}>
      {#if hasAttention(shape)}<Segmented label="Which neurons" options={HALVES} value={half} onchange={turn} />{/if}
    </NeuronField>
  {/if}

  <div class="panel" style:top="{narrow && !lying ? mh : 0}px" style:width="{panel}px" style:padding-inline="{margin}px {outer}px">
    {#if canFind}
      <label class="find" data-catch><Icon name="search" size={16} /><input bind:value={finder.query} oninput={() => { simpleUi.unit = null; finder.search(canFind); }} aria-label="Find neurons" placeholder={HINT} use:hint={HINT} autocomplete="off" autocapitalize="off" spellcheck="false" />{#if finder.query}<button type="button" aria-label="Clear the search" onclick={() => { finder.clear(); simpleUi.unit = null; }}><Icon name="close" size={14} /></button>{/if}</label>
    {/if}
    <div class="body" bind:this={scroller}>
      {#if ref && inside}
        <article class:gold style:--own={tintOf(ref.kind, ref.layer)} aria-busy={!read && loaded?.status === "loading"} use:glides in:fadeIn={{ duration: 200 }}>
          <header use:glides>
            <nav><button type="button" onclick={() => { simpleUi.unit = null; }}><Icon name="left" size={16} />{layer !== null ? `Layer ${layer}` : finder.word ? `“${finder.word}”` : "All neurons"}</button>{#if many > 1}<IconButton icon="left" label="The neuron before" onclick={() => beside(-1)} /><IconButton icon="right" label="The neuron after" onclick={() => beside(1)} />{/if}</nav>
            {#if labelled}<small>{row?.writes && !row.fires ? "Writes" : ref.kind === "head" ? "Looks at" : ref.kind === "qk" || ref.kind === "q" ? "Looks for" : "Fires on"}{guess ? " · a guess" : ""}</small>{/if}
            <h2 aria-label={title || undefined}><span use:sheet.says={{ text: title, gold }}></span></h2>
            <p><UnitMark kind={ref.kind} tint={tintOf(ref.kind, ref.layer)} fitted={gold} unit={ref.id} size={12} />{title === `${NOUN[ref.kind]} ${ref.index}` ? "In" : `${NOUN[ref.kind]} ${ref.index} in`} layer {ref.layer}{poled ? (side === "+" ? ", positive side" : ", negative side") : ""}</p>
          </header>

          <!-- (What is done to it stands over what is read of it, which comes later: nothing one is about to press moves away.) -->
          {#if canSilence(ref.kind, fits)}
            <div class="hand">
              {#if canPush(ref.kind) && !entry?.ablate}
                <Dial snug value={toward * (entry?.alpha ?? 0)} min={-UNIT_PUSH_MAX} max={UNIT_PUSH_MAX} step={0.5} start={3} ends={["Less", "More"]} name="Less or more of this" amount={amount(entry?.alpha ?? 0)} tint={tintOf(ref.kind, ref.layer)} onset={(value) => setUnitTerm(ref.id, value === 0 ? null : { ablate: false, alpha: toward * value })} />
              {/if}
              <div class="does">
                <button type="button" aria-pressed={entry?.ablate ?? false} onclick={() => setUnitTerm(ref.id, entry?.ablate ? null : { ablate: true, alpha: 1 })}>{entry?.ablate ? "Silenced" : "Silence it"}</button>
                {#if entry}<button type="button" class="go" disabled={genStatus.active} in:fadeIn onclick={ontry}>{reply ? "Try it" : chatOr("Ask something", "Start writing")}</button>{#if !entry.ablate}<output>{amount(entry.alpha)}</output>{/if}{/if}
              </div>
            </div>
          {/if}
          {#if reply && traced && (trace || active?.status === "loading")}
            <div class="group">
              <h3>{chatOr("In this chat", "In this text")}</h3>
              {#if !trace}<Waits what={chatOr("Looking through the last answer", "Looking through what it wrote")} />
              {:else if !fired.length}<p>{chatOr("It stayed quiet in the last answer.", "It stayed quiet in what the model wrote last.")}</p>
              {:else}{#each fired as one (one.at)}<button type="button" class="where" aria-label="Read “{formatTokenDisplay(texts[one.at]?.token ?? '').trim()}”" onclick={() => goTo(one.at)}><span>{#each texts.slice(begins(one), one.to) as { token }, i (i)}{@const flat = token.replace(/\n+/g, " ").replace(/\*\*|^#+ /g, "")}{#if begins(one) + i === one.at}{flat.startsWith(" ") ? " " : ""}<mark style:--by="{Math.round(clamp(24 + one.value * 14, 24, 62))}%">{flat.trim() || (token.includes("\n") ? "↵" : "·")}</mark>{:else}{flat}{/if}{/each}</span></button>{/each}{/if}
            </div>
          {/if}

          {#if !read && loaded?.status === "error"}
            <div class="group"><p>{loaded.error}</p>{#if !loaded.never}<button type="button" class="again" onclick={retryUnits}>Try again</button>{/if}</div>
          {:else}
            {#if mute && (known.length || met.length)}
              {#each known as { what, text, guess } (what)}<div class="group" in:fadeIn><h3>{what}{#if guess}<small>&nbsp;· a guess</small>{/if}</h3><p>{text}</p></div>{/each}
              {#if met.length}<div class="group" in:fadeIn><h3>In other texts</h3>{#each met as [before, hit, after], i (i)}<p class="met">{before}<mark style:--by="26%">{hit}</mark>{after}</p>{/each}</div>{/if}
            {:else if mute}<div class="group" in:fadeIn><p>What it fires on and the words it writes can't be read in this model.</p></div>
            {:else}{#each parts as { title, words, absent, loose } (title)}{@const sentence = known.find(({ what, guess }) => what === title && !guess)}
              <div class="group" in:fadeIn><h3>{title}{#if loose && (words?.length ?? 0) > 1}<small in:fadeIn>&nbsp;· little in common</small>{/if}</h3>{#if sentence}<p in:fadeIn>{sentence.text}</p>{/if}{#if !words}<ul class="blank" aria-hidden="true">{#each [54, 72, 46, 64] as wide, i (i)}<li style:width="{wide}px">&nbsp;</li>{/each}</ul>{:else if words.length}<ul class:loose>{#each words as word, i (`${i}:${word}`)}<li in:fadeIn={{ duration: 180 }}>{word}</li>{/each}</ul>{:else}<p>{absent ? "This can't be read in this model." : "Nothing stands out."}</p>{/if}</div>
            {/each}{/if}
          {/if}

          {#if gold}<WhyGold one />{/if}
          <div class="more">
            {#if poled}<button type="button" onclick={() => { side = side === "+" ? "-" : "+"; }}>See its other side</button>{/if}
            {#if row?.url}<a href={row.url} target="_blank" rel="noopener">Open in Neuron Lens<Icon name="external" size={14} /></a>{/if}
            {#if !gold && ABOUT[ref.kind]}<About {...ABOUT[ref.kind]!} />{/if}
            {#if row?.credit}<p>{row.credit.replace("Labels", "Label").replace(/ (?=[\d.]+$)/, "\u00a0")}</p>{/if}
          </div>
        </article>
      {:else if ref || (finder.asked.mode === "id" && finder.asked.ref)}
        {@const asked = (ref ?? (finder.asked.mode === "id" ? finder.asked.ref : null))!}
        {@const none = absentUnit(asked, shape, fits)}
        {#if none}<p class="note">{none}</p>{:else}<div class="rows">{@render line(asked.id, null, null, undefined, null)}</div>{/if}
      {:else if finder.word}
        {#each finder.hits as { by, list }, n (by)}
          <div class="rows" in:fadeIn={{ delay: stagger(n) }}><h3>{by === "writes" ? "Write" : "Fire on"} “{finder.word}”</h3>{#each list as hit (`${hit.unit}${hit.pole}`)}{@render line(hit.unit, hit.pole, null, undefined, null, null, by === "writes")}{/each}</div>
        {/each}
        {#if finder.left}<div class="note"><ReadingData /></div>{:else if finder.looking}<div class="note">{#if readingDataMissing()}<ReadingData small />{:else}<Waits what="Looking for “{finder.word}”" />{/if}</div>{:else if finder.nothing}<p class="note" in:fadeIn>{finder.nothing}</p>{/if}
      {:else}
        {#if unitsState.unread}<p class="lead">Neurons can't be read in this model yet.</p>{:else if shape}
          {@const own = layer === null ? [] : kinds[layer]}{@const all = (layer === null ? kinds.flat() : own).reduce((sum, { n }) => sum + n, 0)}
          <header class="top">
            <h2>{layer === null ? (half === "mlp" ? "Every neuron" : "Every attention neuron") : `Layer ${layer}`}</h2>
            <p class="lead">{all.toLocaleString("en-US")} {half === "mlp" ? "neurons" : "attention neurons"}{layer === null ? ` in ${layers} layers` : ""}. {peaks || loading ? chatOr("The stronger its light, the harder it fired in the last answer.", "The stronger its light, the harder it fired in what the model wrote last.") : chatOr("Ask something and they light up as they fire.", "Have it write something and they light up as they fire.")}{layer === null ? " Press a layer to open it." : ""}</p>
          </header>
          {#if half === "attention" && !peaks && fits && readingDataMissing()}<div class="note"><ReadingData /></div>{:else if loading && layer === null}<div class="note"><Waits what={chatOr("Looking through the last answer", "Looking through what it wrote")} /></div>{/if}
          {#if turned.length && layer === null}<div class="rows"><h3>Turned by you</h3>{#each turned as one (one.id)}{@render line(one.id, one.pole, null, undefined, one.amount)}{/each}</div>{/if}
          {#if layer !== null}
            {#if peaks || loading}<div class="order"><Segmented label="In which order" options={ORDERS} value={order} onchange={(to) => { order = to; }} /></div>{/if}
            {#if !loading}<LayerList {layer} {layers} kinds={own} peaks={ranked} {bounds} order={ranked ? order : "number"} selected={null} bind:over {scroller} {say} told={strength} want={(units) => { labels.want(units); insight = units; }} onpick={open} />{:else}<Waits what={chatOr("Looking through the last answer", "Looking through what it wrote")} />{/if}
          {:else if loudest.length}
            <div class="rows" in:fadeIn><h3>{chatOr("Loudest in the last answer", "Loudest in what it wrote last")}</h3>{#each loudest as one (one.unit)}{@render line(one.unit, one.value < 0 ? "-" : "+", one.share / loudest[0].share, strength(one.value, one.kind), null, heard(one.unit))}{/each}</div>
          {:else if !reply && canFind}<div class="rows"><h3>Look for</h3><div class="words">{#each ["ocean", "music", "doctor", "money", "winter", "Paris"] as word (word)}<button type="button" onclick={() => { finder.query = word; finder.search(canFind); }}>{word}</button>{/each}</div></div>{/if}
          {#if half === "attention" && !loading && kinds.flat().some(({ gold }) => gold)}<WhyGold some={kinds.flat().some(({ gold }) => !gold)} />{/if}
        {/if}
      {/if}
    </div>
  </div>
</section>

<style>
  .neurons { position: absolute; inset: 0; }
  .panel { position: absolute; right: 0; top: 0; bottom: 0; display: flex; flex-direction: column; gap: 16px; padding-top: 4px; }
  .find { flex: none; display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 8px 0 16px; border-radius: 23px; background: var(--wash); color: var(--ink3); transition: background-color var(--fast) var(--ease); }
  .find:focus-within { background: color-mix(in oklab, var(--wash2), var(--tint) 9%); }
  :global(:root:is([data-input-modality="keyboard"], [data-look="plain"])) .find:focus-within { box-shadow: 0 0 0 2px var(--tint); }
  .find input { flex: 1; min-width: 0; height: 46px; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); text-overflow: ellipsis; }
  .find input::placeholder { color: var(--ink3); opacity: 1; }
  .find button { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
  .body { container-type: inline-size; flex: 1; min-height: 0; margin: 0 -10px; padding: 6px 10px 32px; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; -webkit-mask-image: linear-gradient(#000 calc(100% - 32px), transparent); mask-image: linear-gradient(#000 calc(100% - 32px), transparent); }
  nav { display: flex; align-items: center; gap: 6px; margin: 0 0 10px -10px; }
  nav button:first-child { display: inline-flex; align-items: center; gap: 6px; height: 40px; margin-right: auto; padding: 0 14px 0 8px; border: 0; border-radius: 20px; background: none; color: var(--ink2); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .top { margin-bottom: 20px; }
  .top .lead { display: block; margin: 0; color: var(--ink2); font: 400 16px/26px var(--text); }
  .order { margin-bottom: 14px; }
  article { display: grid; grid-template-columns: minmax(0, 1fr); gap: 28px; }
  header { display: grid; gap: 5px; }
  small { color: var(--ink2); font: 500 15px/20px var(--text); }
  h2 { min-height: 32px; margin: 0; color: var(--ink); font: 600 26px/32px var(--display); letter-spacing: -0.012em; text-wrap: pretty; }
  header p { display: flex; align-items: center; gap: 9px; margin: 4px 0 0; color: var(--ink2); font: 500 14px/20px var(--text); font-variant-numeric: tabular-nums; }
  .more { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
  .more button, .more a { display: inline-flex; align-items: center; gap: 5px; height: 40px; padding: 0 14px; border: 0; border-radius: 20px; background: var(--wash); color: var(--ink); font: var(--type-control); text-decoration: none; cursor: pointer; }
  .more p { width: 100%; margin: 6px 0 0; color: var(--ink3); font: var(--type-small); }
  .hand { display: grid; gap: 10px; }
  /* (Gold on the bluish wash would be gray.) */
  .gold { --ground: var(--paper); --much: 16%; }
  .does { display: flex; flex-wrap: wrap; gap: 8px; }
  .does button, .again { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--own) var(--much), var(--ground, var(--wash))); color: var(--ink); font: var(--type-control); cursor: pointer; }
  .does button[aria-pressed="true"] { background: color-mix(in oklab, var(--own) 24%, transparent); }
  .does .go { background: var(--ink); color: var(--paper); transition: background-color var(--glide) var(--ease), color var(--glide) var(--ease); }
  .does .go:disabled { background: var(--wash2); color: var(--ink-off); }
  output { align-self: center; padding: 0 4px; color: var(--ink2); font: 600 15px/20px var(--text); font-variant-numeric: tabular-nums; }
  .group { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; justify-items: start; }
  h3 { margin: 0; color: var(--ink2); font: 600 14px/20px var(--text); }
  ul { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
  h3 small { color: var(--ink3); font: inherit; font-weight: 500; }
  .loose li { background: var(--wash); color: var(--ink2); }
  .gold .loose li { background: color-mix(in oklab, var(--own) 8%, var(--ground)); }
  li { max-width: 100%; padding: 0 10px; overflow: hidden; border-radius: 9px; background: color-mix(in oklab, var(--own) var(--much), var(--ground, var(--wash))); color: var(--ink); font: 500 15px/32px var(--text); white-space: nowrap; text-overflow: ellipsis; }
  .group p, .note, .lead { margin: 0; color: var(--ink2); font: 400 16px/24px var(--text); text-wrap: pretty; }
  .group p, .note, .lead { line-height: 26px; }
  .lead { margin-bottom: 28px; }
  .where { width: calc(100% + 20px); margin: 0 -10px; padding: 7px 10px; border: 0; border-radius: var(--r-box); background: none; color: var(--ink2); font: 400 16px/24px var(--text); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .met { max-width: 100%; overflow-wrap: anywhere; text-wrap: pretty; }
  .where span { display: block; overflow-wrap: anywhere; text-wrap: pretty; }
  mark { margin: 0 1px; padding: 2px 4px; border-radius: 6px; background: color-mix(in oklab, var(--own) var(--by), transparent); color: var(--ink); font-weight: 600; }
  .rows { margin-bottom: 28px; }
  .rows h3 { margin: 0 0 8px; }
  .rows :global(.unit) { width: calc(100% + 20px); margin: 0 -10px; }
  .words { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .words button { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); color: var(--ink); font: var(--type-control); cursor: pointer; }
  @media (hover: hover) { nav button:first-child:hover, .where:hover, .words button:hover, .does button:hover:not(.go) { background: var(--wash2); } }
</style>
