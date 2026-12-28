<script lang="ts">
  // The neurons: the whole model as a stream, its first layer to its last, to look into anywhere. Drag over it, step
  // through it, or look for a word. Beside it stands what the one under the glass goes up or down on, what it writes, where
  // in this chat it fired, and the hand to turn it with.
  import { onDestroy, onMount, tick, untrack } from "svelte";
  import { Icon, fadeIn, stagger } from "@stdlogits/logprob";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { runtimeClient } from "../../lib/runtime/client";
  import { chatLog, genStatus } from "../../lib/stores/chat.svelte";
  import { openWordReading, setSimpleSurface, simpleUi } from "../../lib/stores/mode.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { setUnitTerm, steerRack } from "../../lib/stores/steering.svelte";
  import { fitsAttention, latestReply, nodeActivity, requestNodeActivity, requestUnitEntry, requestUnitRead, retryUnits, unitActivityAvailable, unitEntry, unitRead, unitsState, unitTerm } from "../../lib/stores/units.svelte";
  import { UnitLabels } from "../../drawers/token/labels.svelte";
  import { replayIndex } from "../../lib/tokenRows";
  import { canPush, canSilence, isPoled, UNIT_PUSH_MAX, type UnitKind } from "../../lib/unitTerms";
  import { absentUnit, isFitted, isFittedRead, parseUnit, peakPole, unitTitle } from "../../lib/units";
  import { about, along, bed, capital, firings, MARK, near, stands, telling } from "../../lib/simple/explore";
  import { Finder } from "../../lib/simple/finder.svelte";
  import { checkReadingData, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import { Named, NOUN } from "../../lib/simple/named.svelte";
  import { Holding } from "../../lib/simple/holding.svelte";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import type { Place } from "../../lib/simple/place";
  import { look } from "../../lib/look.svelte";
  import River from "../../lib/river/River.svelte";
  import Waits from "../../lib/ui/Waits.svelte";
  import About from "../../lib/ui/About.svelte";
  import type { Topic } from "../../lib/standardLogits";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import WhyGold from "../../lib/ui/WhyGold.svelte";
  import { pictures, type Scene, type Spot } from "../../lib/river/stage.svelte";
  import { clamp } from "../../lib/river/courses";
  import { sheet } from "../../lib/ink/change";
  import Dial from "./Dial.svelte";
  import Held from "./Held.svelte";
  import Scale from "./Scale.svelte";
  import UnitRow from "./UnitRow.svelte";

  let { place, ontry }: { place: Place; ontry: () => void } = $props();

  const shape = $derived(sessionState.info?.architecture ?? null), layers = $derived(shape?.layers ?? 24), each = $derived(shape?.neurons_per_layer ?? 4096);
  const depth = (layer: number) => layer / Math.max(1, layers - 1);
  const fits = fitsAttention(), made = (kind: UnitKind, layer: number) => isFitted({ kind, layer }, shape);
  const tintOf = (kind: UnitKind, layer: number) => (made(kind, layer) ? depthTint2 : depthTint)(depth(layer)) ?? "var(--tint)";
  const ABOUT: Partial<Record<UnitKind, { topic: Topic; text: string }>> = { mlp: { topic: "neuron", text: "About neurons" }, ov: { topic: "ov-neuron", text: "About OV neurons" }, qk: { topic: "qk-neuron", text: "About QK neurons" }, q: { topic: "qk-neuron", text: "About query neurons" }, k: { topic: "qk-neuron", text: "About key neurons" }, head: { topic: "attention", text: "About attention" } };
  const labels = new UnitLabels();
  const finder = new Finder(labels, ["writes", "fires"], 6);
  const named = new Named(() => labels, () => (ref ? [] : (finder.word ? listed : turned.map(({ id }) => id)).flatMap((id) => { const unit = parseUnit(id); return unit ? [{ unit: id, kind: unit.kind }] : []; })));
  const canFind = $derived(typeof runtimeClient.instruments.unitTop === "function" && !unitsState.unread);

  // ---- the one that is open -------------------------------------------------------------------------------------

  const ref = $derived(simpleUi.unit ? parseUnit(simpleUi.unit.id) : null);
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
  const title = $derived(!ref ? "" : labelled ? capital(label!.text) : own?.text ?? `${NOUN[ref.kind]} ${ref.index}`);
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
  $effect(() => { if (ref && inside && !genStatus.active) requestUnitRead(ref.id, true); });
  $effect(() => { if (ref && inside) labels.want([{ unit: ref.id }]); });

  // ---- what it did in this chat -----------------------------------------------------------------------------------

  const reply = $derived(unitActivityAvailable() ? latestReply() : null), turnIdx = $derived(reply ? chatLog.turns.findIndex(({ nodeId }) => nodeId === reply.nodeId) : -1);
  const traced = $derived(reply && ref && inside && (ref.kind === "mlp" || ref.kind === "head" || fits) ? { units: [ref.id], top: 1 } : null);
  $effect(() => { if (reply && !genStatus.active) { if (traced) requestNodeActivity(reply.nodeId, traced); else requestNodeActivity(reply.nodeId, { top: 24 }); } });
  const active = $derived(reply && traced ? nodeActivity(reply.nodeId, traced) : null), trace = $derived(ref && active?.value ? active.value.traces[ref.id] ?? null : null);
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
  $effect(() => {
    const own = simpleUi.unit;
    if (!own || own.id === sided) return;
    const held = untrack(() => unitTerm(own.id)), pushed = held === "plus" ? "+" : held === "minus" ? "-" : null;
    if (own.pole ?? pushed) { side = (own.pole ?? pushed)!; sided = own.id; } else if (trace) { side = peakPole(trace); sided = own.id; }
  });
  const loudest = $derived.by(() => {
    if (!reply) return null;
    const all = nodeActivity(reply.nodeId, { top: 24 });
    // (One that fires on nearly anything says little about this chat: at most two of a layer.)
    const of = new Map<number, number>();
    return { loading: all?.status === "loading", list: (all?.value?.top ?? []).filter(({ kind, layer }) => { const n = of.get(layer) ?? 0; if (kind !== "mlp" || n > 1) return false; of.set(layer, n + 1); return true; }).slice(0, 8) };
  });
  $effect(() => { if (loudest?.list.length) labels.want(loudest.list); });
  /** The word of the answer that one of its tokens is in, whole. */
  function wordAt(raw: number): string | null {
    const all = reply ? nodeActivity(reply.nodeId, { top: 24 })?.value?.tokens ?? [] : [], at = all.findIndex(({ raw_index }) => raw_index === raw);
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
  const mw = $derived(lying ? place.w - panel : narrow ? place.w : place.w - panel - margin - 28), mh = $derived(narrow && !lying ? Math.round(clamp(h * 0.32, 150, 300)) : h);
  /** What the scale of layers takes at the foot of the picture. */
  const foot = $derived(narrow ? 34 : 64);
  const half = $derived(clamp(mh * (narrow ? 0.12 : 0.11), 16, 96) * (look.plain ? 1.5 : 1)), rim = $derived(Math.max(narrow ? 16 : 40, place.shore)), middle = $derived((mh - foot) * 0.52), bow = $derived(mh * (narrow ? 0.11 : 0.13));
  const at = $derived(bed({ left: rim, right: mw - rim, top: middle - bow, bottom: middle + bow }, half, 0.13));
  const r = $derived(clamp(half * 0.86, 34, 84));

  let scene = $state<Scene | null>(null), map: HTMLElement | null = $state(null), over = $state<string | null>(null);
  $effect(() => { if (scene) { scene.ceiling = 46; scene.floor = mh - foot - 24; } });
  $effect(() => { scene?.lay([{ key: "river", units: true, lights: 0, sway: clamp(mh * 0.008, 1, 5), gather: 1, fade: 0.012, come: 1, at }]); });
  const hold = new Holding(true, 0);
  $effect(() => { hold.lies(at, layers, each, r); });
  $effect(() => { if (finder.left && readingData.state !== "missing") untrack(() => finder.search(canFind)); });
  onMount(() => void checkReadingData());
  onDestroy(() => { hold.stop(); finder.stop(); });

  const spot = (id: string, size: number, light: number): Spot | null => { const unit = parseUnit(id); return unit && unit.layer < layers ? { key: id, ...stands(at, layers, unit.layer, unit.index), size, kind: MARK[unit.kind], depth: depth(unit.layer), second: made(unit.kind, unit.layer), light, apart: id === ref?.id } : null; };
  /** What is in the list beside it stands out in the stream, too. */
  const listed = $derived(ref ? [] : finder.word ? finder.hits.flatMap(({ list }) => list.map(({ unit }) => unit)) : [...turned.map(({ id }) => id), ...(loudest?.list ?? []).map(({ unit }) => unit)]);
  const spots = $derived([...new Set([...(ref && inside ? [ref.id] : []), ...listed])].map((id) => spot(id, id === ref?.id ? clamp(r * 0.1, 4, 8) : id === over ? 7 : narrow ? 4 : 5, id === ref?.id || id === over ? 2.4 : 1.9)).filter((one): one is Spot => one !== null));
  $effect(() => { scene?.mark(hold.on ? hold.marks : spots); });
  const looked = $derived(hold.glass ?? (() => { const own = over ? spots.find(({ key }) => key === over) : ref ? spots[0] : null; return own ? { x: own.x, y: own.y, r: over && !ref ? r * 0.6 : r, strength: over && !ref ? 2 : 4.4, gold: own.second } : null; })());
  // (With some of them picked out, the rest steps back.)
  $effect(() => { scene?.glass(looked, spots.length && !hold.on ? 0.55 : 0); });

  /** The layer the glass is at. */
  const stood = $derived(hold.on ? hold.found?.layer ?? null : over ? parseUnit(over)?.layer ?? null : ref && inside ? ref.layer : null);
  const point = (event: PointerEvent) => { const box = map!.getBoundingClientRect(); return { x: event.clientX - box.left, y: event.clientY - box.top }; };
  function open(id: string, own: "+" | "-" | null = null): void { over = null; simpleUi.unit = { id, pole: own }; }
  function step(by: { layer?: number; across?: number }): void {
    const from = ref && ref.kind === "mlp" && inside ? ref : { layer: Math.floor(layers / 2), index: 0 }, layer = clamp(from.layer + (by.layer ?? 0), 0, layers - 1), stood = stands(at, layers, from.layer, from.index);
    // (To the next layer at the same height of the stream; or up and down in this one.)
    const share = (stood.y - along(at, (from.layer + 0.5) / layers, 1)) / Math.max(1, along(at, (from.layer + 0.5) / layers, 2)), s = (layer + 0.5) / layers, y = along(at, s, 1) + (share + (by.across ?? 0)) * along(at, s, 2);
    const { list } = near(at, layers, each, along(at, s, 0), y, 24);
    open(`L${layer}/n${telling(labels, layer, by.across ? list.filter((index) => index !== from.index) : list)}`, side);
  }
  function keys(event: KeyboardEvent): void {
    const go = ({ ArrowLeft: { layer: -1 }, ArrowRight: { layer: 1 }, ArrowUp: { across: -0.14 }, ArrowDown: { across: 0.14 }, PageUp: { layer: 5 }, PageDown: { layer: -5 } } as Record<string, { layer?: number; across?: number }>)[event.key];
    if (!go) return;
    event.preventDefault();
    step(go);
  }
  onMount(() => { if (!steerRack.entries.size) return; labels.want([...steerRack.entries.keys()].flatMap((key) => { const unit = parseUnit(key); return unit ? [{ unit: unit.id }] : []; })); });
</script>

{#snippet line(id: string, own: "+" | "-" | null, share: number | null, told: string | undefined, by: string | null, on: string | null = null, writes = false)}
  {@const unit = parseUnit(id)}
  {#if unit}
    {@const name = on !== null && labels.without(id, unit.kind) ? { text: `Fired hardest on “${on}”`, sure: true } : named.of(id, unit.kind, own, writes)}
    <UnitRow unit={id} kind={unit.kind} fitted={made(unit.kind, unit.layer)} late={(unit.index % 7) * 0.7} text={name.text} sure={name.sure} tint={tintOf(unit.kind, unit.layer)} {share} {told} amount={by} over={over === id} onover={(on) => { over = on ? id : over === id ? null : over; }} onclick={() => open(id, own)} />
  {/if}
{/snippet}

<section class="neurons" class:narrow class:lying>
  <!-- svelte-ignore a11y_no_noninteractive_tabindex, a11y_no_noninteractive_element_interactions -->
  <div bind:this={map} class="map" style:width="{mw}px" style:height="{mh}px" role="application" tabindex="0" aria-label="The model's neurons. Left and right go from layer to layer, up and down from neuron to neuron."
    onkeydown={keys} onpointerdown={(event) => { const { x, y } = point(event); hold.down(x, y, event.pointerType !== "mouse", event.pointerId); if (hold.near) map?.setPointerCapture(event.pointerId); }}
    onpointermove={(event) => { const { x, y } = point(event); hold.move(x, y, event.pointerId); if (!hold.on && !ref && event.pointerType === "mouse") { const near = spots.map((one) => ({ key: one.key, far: Math.hypot(one.x - x, one.y - y) })).sort((a, b) => a.far - b.far)[0]; over = near && near.far < 20 ? near.key : null; } }} onpointerleave={() => { over = null; }}
    onpointerup={(event) => { const found = hold.up(event.pointerId); if (over) open(over); else if (found) open(found.unit, found.pole); }} onpointercancel={() => hold.cancel()}>
    <River bind:scene edge={{ left: 0, top: 0, right: narrow ? 0 : 20, bottom: 0 }} />
    <div class="under"><Scale n={layers} w={mw} x={(layer) => rim + ((mw - 2 * rim) * (layer + 0.5)) / layers} at={stood} pad={rim} /></div>
    <Held {hold} w={mw} top={0} bottom={mh} open={false} />
  </div>

  <div class="panel" style:top="{narrow && !lying ? mh : 0}px" style:width="{panel}px" style:padding-inline="{margin}px {outer}px">
    {#if canFind}
      <label class="find" data-catch><Icon name="search" size={16} /><input bind:value={finder.query} oninput={() => { simpleUi.unit = null; finder.search(canFind); }} aria-label="Find neurons" placeholder="A word, or a neuron like L14n392" autocomplete="off" autocapitalize="off" spellcheck="false" />{#if finder.query}<button type="button" aria-label="Clear the search" onclick={() => { finder.clear(); simpleUi.unit = null; }}><Icon name="close" size={14} /></button>{/if}</label>
    {/if}
    <div class="body">
      {#if ref && inside}
        <article class:gold style:--own={tintOf(ref.kind, ref.layer)}>
          <header>
            {#if labelled}<small>{row?.writes && !row.fires ? "Writes" : ref.kind === "head" ? "Looks at" : ref.kind === "qk" || ref.kind === "q" ? "Looks for" : "Fires on"}{guess ? " · a guess" : ""}</small>{/if}
            <h2 aria-label={title}><span use:sheet.says={title}></span></h2>
            <p><UnitMark kind={ref.kind} tint={tintOf(ref.kind, ref.layer)} fitted={gold} unit={ref.id} size={12} />{title === `${NOUN[ref.kind]} ${ref.index}` ? "In" : `${NOUN[ref.kind]} ${ref.index} in`} layer {ref.layer}{poled ? (side === "+" ? ", positive side" : ", negative side") : ""}</p>
          </header>

          {#if reply && traced && (trace || active?.status === "loading")}
            <div class="group">
              <h3>In this chat</h3>
              {#if !trace}<Waits what="Looking through the last answer" />
              {:else if !fired.length}<p>It stayed quiet in the last answer.</p>
              {:else}{#each fired as one (one.at)}<button type="button" class="where" aria-label="Read “{formatTokenDisplay(texts[one.at]?.token ?? '').trim()}”" onclick={() => goTo(one.at)}><span>{#each texts.slice(begins(one), one.to) as { token }, i (i)}{@const flat = token.replace(/\n+/g, " ").replace(/\*\*|^#+ /g, "")}{#if begins(one) + i === one.at}{flat.startsWith(" ") ? " " : ""}<mark style:--by="{Math.round(clamp(24 + one.value * 14, 24, 62))}%">{flat.trim() || flat}</mark>{:else}{flat}{/if}{/each}</span></button>{/each}{/if}
            </div>
          {/if}
          {#if canSilence(ref.kind, fits)}
            <div class="hand">
              {#if canPush(ref.kind) && !entry?.ablate}
                <Dial snug value={toward * (entry?.alpha ?? 0)} min={-UNIT_PUSH_MAX} max={UNIT_PUSH_MAX} step={0.5} start={3} ends={["Less", "More"]} name="Less or more of this" amount={amount(entry?.alpha ?? 0)} tint={tintOf(ref.kind, ref.layer)} onset={(value) => setUnitTerm(ref.id, value === 0 ? null : { ablate: false, alpha: toward * value })} />
              {/if}
              <div class="does">
                <button type="button" aria-pressed={entry?.ablate ?? false} onclick={() => setUnitTerm(ref.id, entry?.ablate ? null : { ablate: true, alpha: 1 })}>{entry?.ablate ? "Silenced" : "Silence it"}</button>
                {#if entry}<button type="button" class="go" disabled={genStatus.active} in:fadeIn onclick={ontry}>{reply ? "Try it" : "Ask something"}</button>{#if !entry.ablate}<output>{amount(entry.alpha)}</output>{/if}{/if}
              </div>
            </div>
          {/if}

          {#if read}
            {#if mute && (known.length || met.length)}
              {#each known as { what, text, guess } (what)}<div class="group" in:fadeIn><h3>{what}{#if guess}<small>&nbsp;· a guess</small>{/if}</h3><p>{text}</p></div>{/each}
              {#if met.length}<div class="group" in:fadeIn><h3>In other texts</h3>{#each met as [before, hit, after], i (i)}<p class="met">{before}<mark style:--by="26%">{hit}</mark>{after}</p>{/each}</div>{/if}
            {:else if mute}<div class="group" in:fadeIn><p>What it fires on and the words it writes can't be read in this model.</p></div>
            {:else}{#each groups as { title, words, absent, loose } (title)}{@const sentence = known.find(({ what, guess }) => what === title && !guess)}
              <div class="group" in:fadeIn><h3>{title}{#if loose && words.length > 1}<small>&nbsp;· little in common</small>{/if}</h3>{#if sentence}<p in:fadeIn>{sentence.text}</p>{/if}{#if words.length}<ul class:loose>{#each words as word, i (`${i}:${word}`)}<li>{word}</li>{/each}</ul>{:else}<p>{absent ? "This can't be read in this model." : "Nothing stands out."}</p>{/if}</div>
            {/each}{/if}
          {:else if loaded?.status === "error"}
            <div class="group"><p>{loaded.error}</p>{#if !loaded.never}<button type="button" class="again" onclick={retryUnits}>Try again</button>{/if}</div>
          {:else if ref.kind !== "expert"}
            <div class="group wait" in:fadeIn={{ delay: 200 }}><h3>Reading its weights</h3><ul aria-hidden="true">{#each [54, 72, 46, 64, 80, 52] as wide, i (i)}<li style:width="{wide}px">&nbsp;</li>{/each}</ul></div>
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
        <p class="lead">{unitsState.unread ? "Neurons can't be read in this model yet" : look.plain ? `Every line is a layer of ${each.toLocaleString("en-US")} neurons` : pictures.each > 1 ? `Each light is ${Math.ceil(pictures.each)} neurons` : "Every light is a neuron"}.{unitsState.unread ? "" : " Drag over them or look for a word."}</p>
        {#if turned.length}<div class="rows"><h3>Turned by you</h3>{#each turned as one (one.id)}{@render line(one.id, one.pole, null, undefined, one.amount)}{/each}</div>{/if}
        {#if loudest?.list.length}
          {@const most = Math.max(...loudest.list.map(({ peak }) => Math.abs(peak)))}
          <div class="rows" in:fadeIn><h3>Loudest in the last answer</h3>{#each loudest.list as one (one.unit)}{@render line(one.unit, one.peak < 0 ? "-" : "+", Math.abs(one.peak) / most, `${Math.abs(one.peak).toFixed(1)} times as strong as usual`, null, wordAt(one.raw_index))}{/each}</div>
        {:else if loudest?.loading}<div class="note"><Waits what="Looking through the last answer" /></div>
        {:else if canFind}<div class="rows"><h3>Look for</h3><div class="words">{#each ["ocean", "music", "doctor", "money", "winter", "Paris"] as word (word)}<button type="button" onclick={() => { finder.query = word; finder.search(canFind); }}>{word}</button>{/each}</div></div>{/if}
      {/if}
    </div>
  </div>
</section>

<style>
  .neurons { position: absolute; inset: 0; }
  .map { position: absolute; left: 0; top: 0; outline: 0; cursor: grab; touch-action: none; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .map:active { cursor: grabbing; }
  .map:focus-visible::after { content: ""; position: absolute; inset: 6px; border-radius: var(--r-row); box-shadow: 0 0 0 2px var(--tint); pointer-events: none; }
  .under { position: absolute; left: 0; right: 0; bottom: 8px; height: 30px; }
  .panel { position: absolute; right: 0; top: 0; bottom: 0; display: flex; flex-direction: column; gap: 16px; padding-top: 4px; }
  .find { flex: none; display: flex; align-items: center; gap: 10px; height: 46px; padding: 0 8px 0 16px; border-radius: 23px; background: var(--wash); color: var(--ink3); transition: background-color var(--fast) var(--ease); }
  .find:focus-within { background: color-mix(in oklab, var(--wash2), var(--tint) 9%); }
  :global(:root:is([data-input-modality="keyboard"], [data-look="plain"])) .find:focus-within { box-shadow: 0 0 0 2px var(--tint); }
  .find input { flex: 1; min-width: 0; height: 46px; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); text-overflow: ellipsis; }
  .find input::placeholder { color: var(--ink3); opacity: 1; }
  .find button { display: grid; place-items: center; width: 36px; height: 36px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
  .body { container-type: inline-size; flex: 1; min-height: 0; margin: 0 -10px; padding: 6px 10px 32px; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; -webkit-mask-image: linear-gradient(#000 calc(100% - 32px), transparent); mask-image: linear-gradient(#000 calc(100% - 32px), transparent); }
  article { display: grid; grid-template-columns: minmax(0, 1fr); gap: 28px; }
  header { display: grid; gap: 5px; }
  small { color: var(--ink2); font: 500 15px/20px var(--text); }
  h2 { margin: 0; color: var(--ink); font: 600 26px/32px var(--display); letter-spacing: -0.012em; text-wrap: pretty; }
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
  .does .go { background: var(--ink); color: var(--paper); }
  .does .go:disabled { opacity: 0.5; }
  output { align-self: center; padding: 0 4px; color: var(--ink2); font: 600 15px/20px var(--text); font-variant-numeric: tabular-nums; }
  .group { display: grid; grid-template-columns: minmax(0, 1fr); gap: 10px; justify-items: start; }
  h3 { margin: 0; color: var(--ink2); font: 600 14px/20px var(--text); }
  ul { display: flex; flex-wrap: wrap; gap: 6px; margin: 0; padding: 0; list-style: none; }
  h3 small { color: var(--ink3); font: inherit; font-weight: 500; }
  .loose li { background: var(--wash); color: var(--ink2); }
  li { max-width: 100%; padding: 0 10px; overflow: hidden; border-radius: 9px; background: color-mix(in oklab, var(--own) var(--much), var(--ground, var(--wash))); color: var(--ink); font: 500 15px/32px var(--text); white-space: nowrap; text-overflow: ellipsis; }
  .group p, .note, .lead { margin: 0; color: var(--ink2); font: 400 16px/24px var(--text); text-wrap: pretty; }
  .group p, .note, .lead { line-height: 26px; }
  .lead { margin-bottom: 28px; }
  .where { width: calc(100% + 20px); margin: 0 -10px; padding: 7px 10px; border: 0; border-radius: var(--r-box); background: none; color: var(--ink2); font: 400 16px/24px var(--text); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .met { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  .where span { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
  mark { margin: 0 1px; padding: 2px 4px; border-radius: 6px; background: color-mix(in oklab, var(--own) var(--by), transparent); color: var(--ink); font-weight: 600; }
  .rows { margin-bottom: 28px; }
  .rows h3 { margin: 0 0 8px; }
  .rows :global(.unit) { width: calc(100% + 20px); margin: 0 -10px; }
  .words { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 8px; }
  .words button { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); color: var(--ink); font: var(--type-control); cursor: pointer; }
  @media (hover: hover) { .where:hover, .words button:hover, .does button:hover:not(.go) { background: var(--wash2); } }
</style>
