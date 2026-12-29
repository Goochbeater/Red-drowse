<script lang="ts">
  // Turning something in the model up or down before it answers again: the ways it can lean, a word to keep in mind, a
  // single neuron. A dial that is off is a line; one that is on has the color of the layers where it acts.
  import About from "../../lib/ui/About.svelte";
  import Waits from "../../lib/ui/Waits.svelte";
  import { onDestroy, onMount, untrack } from "svelte";
  import { Icon, IconButton, fadeIn } from "@stdlogits/logprob";
  import type { ManifoldInfo, SteerEntry, Variant } from "../../lib/types";
  import { tintAt } from "../../lib/charts/depth";
  import { fitGeometry } from "../../lib/manifolds/fitKind";
  import { manifoldSelectorOptions, selectedManifoldOption } from "../../lib/manifolds/selectors";
  import { runtimeClient } from "../../lib/runtime/client";
  import { unitReadsAvailable } from "../../lib/runtime/contracts";
  import { apiInstruments } from "../../lib/runtime/services";
  import { chatOr, genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { addJLensToRack, addManifoldToRack, addSubspaceToRack, applyRecipe, patchSteerEntry, refreshManifoldList, removeSteerEntry, setSteerAlong, setSteerLabel, setUnitTerm, steerRack } from "../../lib/stores/steering.svelte";
  import { placeOf } from "../../lib/steering/termLayers.svelte";
  import { openNeuron, simpleUi } from "../../lib/stores/mode.svelte";
  import { fitsAttention } from "../../lib/stores/units.svelte";
  import { canPush, canSilence, isPoled, UNIT_PUSH_MAX } from "../../lib/unitTerms";
  import { isFitted, isMade, parseUnit } from "../../lib/units";
  import { capital } from "../../lib/simple/explore";
  import { Named } from "../../lib/simple/named.svelte";
  import { Finder } from "../../lib/simple/finder.svelte";
  import { checkReadingData, hasLens, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import { UnitLabels } from "../../drawers/token/labels.svelte";
  import { load, pressed, strengthOf, wordStrength } from "../../lib/simple/strengths";
  import type { Place } from "../../lib/simple/place";
  import Beside from "./Beside.svelte";
  import Dial from "./Dial.svelte";
  import UnitRow from "./UnitRow.svelte";

  let { place, replies, ontry }: { place: Place; /** There is an answer to ask for again. */ replies: boolean; ontry: () => void } = $props();

  const model = $derived(sessionState.info?.model_id ?? null), layers = $derived(sessionState.info?.architecture?.layers ?? 24);
  const plain = (text: string) => text.replaceAll("_", " ");
  const signed = (value: number, places: number) => `${value < 0 ? "−" : "+"}${Math.abs(value).toFixed(places)}`;

  // ---- what there is to turn ----------------------------------------------------------------------------

  interface Concept { kind: "concept"; key: string; info: ManifoldInfo; variant: Variant; curved: boolean; labels: string[] }
  type Row = Concept | { kind: "word"; key: string; word: string } | { kind: "unit"; key: string; /** The side of it that is meant. */ pole: "+" | "-" } | { kind: "other"; key: string };

  const GROUPS: readonly { name: string; tags: readonly string[] }[] = [
    { name: chatOr("How it talks", "How it writes"), tags: ["register", "tone"] },
    { name: "How sure it is", tags: ["epistemic"] },
    { name: "How it treats you", tags: ["alignment"] },
    { name: "What it leans toward", tags: ["cultural"] },
  ];
  const concepts = $derived.by((): Concept[] => steerRack.catalog.flatMap((info) => {
    const choice = info.fitted_for_session && info.node_labels?.length ? selectedManifoldOption(manifoldSelectorOptions(info, model), undefined) : null;
    return choice?.available ? [{ kind: "concept" as const, key: `${info.namespace}/${info.name}`, info, variant: choice.variant, curved: fitGeometry(info) === "curved", labels: info.node_labels }] : [];
  }));
  const grouped = $derived.by(() => {
    const left = new Set(concepts), out: { name: string; rows: Concept[] }[] = [];
    for (const { name, tags } of GROUPS) { const rows = concepts.filter((one) => left.has(one) && one.info.tags?.some((tag) => tags.includes(tag))); for (const one of rows) left.delete(one); if (rows.length) out.push({ name, rows }); }
    if (left.size) out.push({ name: out.length ? "Others" : "Ways it can lean", rows: [...left] });
    return out;
  });

  /** A word can be kept in mind where the model's lens says what a layer has of it: some models are published without one. */
  const hasWords = $derived(hasLens());
  const hasUnits = unitReadsAvailable(runtimeClient);
  const labels = new UnitLabels();

  // ---- looking for one -------------------------------------------------------------------------------------

  const finder = new Finder(labels, ["writes"], 8);
  const named = new Named(() => labels, () => shown.flatMap(({ rows }) => rows.flatMap((row) => { const unit = row.kind === "unit" ? parseUnit(row.key) : null; return unit ? [{ unit: row.key, kind: unit.kind }] : []; })));
  const word = $derived(finder.word);
  /** What was on when the panel was opened or the search changed stands first, each neuron by the side it was pushed to.
   *  (What is turned after that stays where the hand is.) */
  const now = () => [...steerRack.entries].map(([key, entry]) => ({ key, pole: (entry.mode === "unit" && !entry.ablate && entry.alpha < 0 ? "-" : "+") as "+" | "-" }));
  let first = $state(now()), nothing = $state<string | null>(null);
  let list: HTMLElement | null = $state(null);
  function search(): void { first = now(); nothing = null; finder.search(hasUnits); list?.scrollTo({ top: 0 }); }

  const rowOf = ({ key, pole }: { key: string; pole: "+" | "-" }): Row => {
    const concept = concepts.find((one) => one.key === key);
    if (concept) return concept;
    if (key.startsWith("jlens/")) return { kind: "word", key, word: key.slice(6) };
    const unit = parseUnit(key);
    return unit ? { kind: "unit", key: unit.id, pole } : { kind: "other", key };
  };
  const shown = $derived.by((): { name: string | null; rows: Row[] }[] => {
    const on = first.filter(({ key }) => steerRack.entries.has(key)), out: { name: string | null; rows: Row[] }[] = [], asked = finder.asked;
    const q = finder.query.trim().toLowerCase();
    // (What is looked for stands first, then: what is on is still there under it.)
    if (on.length && !q) out.push({ name: "On now", rows: on.map(rowOf) });
    const still = () => { if (on.length) out.push({ name: "On now", rows: on.map(rowOf) }); return out.filter(({ rows }) => rows.length); };
    const rest = (rows: Row[]) => rows.filter(({ key }) => !on.some((one) => one.key === key));
    if (!q) { for (const { name, rows } of grouped) { const left = rest(rows); if (left.length) out.push({ name, rows: left }); } return out; }
    if (asked.mode === "id") { if (asked.ref && !finder.missing) out.push({ name: null, rows: rest([{ kind: "unit", key: asked.ref.id, pole: "+" }]) }); return still(); }
    const like = concepts.filter(({ info, labels: names }) => info.name.toLowerCase().includes(q) || names.some((one) => plain(one).toLowerCase().includes(q)));
    if (like.length) out.push({ name: null, rows: rest(like) });
    if (word && hasWords && !/\s/.test(word)) out.push({ name: "A word to keep in mind", rows: rest([{ kind: "word", key: `jlens/${word}`, word }]) });
    for (const { list } of finder.hits) { const seen = new Map(list.map(({ unit, pole }) => [parseUnit(unit)?.id ?? unit, pole === "-" ? "-" as const : "+" as const])); out.push({ name: `Neurons that write “${word}”`, rows: rest([...seen].map(([key, pole]) => ({ kind: "unit" as const, key, pole }))) }); }
    return still();
  });

  // ---- turning it ------------------------------------------------------------------------------------------

  const entryOf = (key: string): SteerEntry | null => { const entry = steerRack.entries.get(key); return entry?.enabled ? entry : null; };
  function lean(one: Concept): number {
    const entry = entryOf(one.key);
    if (entry?.mode === "manifold") return entry.blend;
    if (entry?.mode !== "subspace" || entry.ablate) return 0;
    const by = entry.along ?? steerRack.subspaceAlong;
    return one.labels.length === 2 && entry.label === one.labels[1] ? -by : by;
  }
  function turn(one: Concept, value: number, label?: string): void {
    if (value === 0) { removeSteerEntry(one.key); return; }
    if (one.curved || one.labels.length > 2) {
      if (!steerRack.entries.has(one.key)) { if (one.curved) addManifoldToRack(one.key, one.variant); else addSubspaceToRack(one.key, one.variant); }
      if (label) setSteerLabel(one.key, label);
      if (one.curved) patchSteerEntry(one.key, { blend: Number(value.toFixed(2)) }, ["manifold"]); else setSteerAlong(one.key, Number(value.toFixed(2)));
      return;
    }
    if (!steerRack.entries.has(one.key)) addSubspaceToRack(one.key, one.variant);
    setSteerLabel(one.key, one.labels.length === 2 && value < 0 ? one.labels[1] : one.labels[0]);
    setSteerAlong(one.key, Number((one.labels.length === 2 ? Math.abs(value) : value).toFixed(2)));
  }
  const alphaOf = (key: string) => { const entry = entryOf(key); return entry && "alpha" in entry && typeof entry.alpha === "number" && !("ablate" in entry && entry.ablate) ? entry.alpha : 0; };
  const wordsOn = $derived([...steerRack.entries.keys()].filter((key) => key.startsWith("jlens/") && alphaOf(key)));
  /** How much of what the model stands is used up by each trait and word that is on, and by all of them. */
  const used = $derived(new Map([...concepts.flatMap((one) => { const value = lean(one), end = value < 0 ? one.labels[1] ?? `-${one.labels[0]}` : one.labels[0]; return value ? [[one.key, load([{ value, most: strengthOf(model, one.key, end).most }])] as const] : []; }), ...wordsOn.map((key) => [key, load([{ value: alphaOf(key), most: wordStrength(model).most }])] as const)]));
  const total = $derived([...used.values()].reduce((sum, own) => sum + own, 0)), heavy = $derived(used.size > 1 && total > 1.15);
  /** Bring all of them down together until the model stands it. */
  function ease(): void {
    const by = 1 / total, less = (value: number) => Math.sign(value) * Math.max(0.01, Math.abs(value) * by);
    for (const one of concepts) { const value = lean(one); if (value) turn(one, less(value), one.labels.length > 2 ? undefined : one.labels[value < 0 ? 1 : 0]); }
    for (const key of wordsOn) patchSteerEntry(key, { alpha: Number(less(alphaOf(key)).toFixed(2)) } as never, ["jlens"]);
  }
  /** A word is on as soon as it is turned, and taken off again if the model has no one piece for it. */
  async function keep(key: string, own: string, value: number): Promise<void> {
    if (value === 0) { removeSteerEntry(key); return; }
    const fresh = !steerRack.entries.has(key);
    if (fresh) addJLensToRack(own);
    patchSteerEntry(key, { alpha: Number(value.toFixed(2)) } as never, ["jlens"]);
    if (!fresh) return;
    try { await apiInstruments.validateLensToken?.(own); }
    catch (error) { if ((error as { code?: string }).code === "MULTI_TOKEN_WORD") { nothing = `To this model “${own}” is more than one piece. It can't be kept in mind as one word.`; removeSteerEntry(key); } /* (Anything else is said when the answer is asked for.) */ }
  }
  const silenced = (key: string) => { const entry = entryOf(key); return entry?.mode === "unit" && entry.ablate; };

  const active = $derived([...steerRack.entries].filter(([, entry]) => entry.enabled));
  const depthOf = (layer: number) => layer / Math.max(1, layers - 1);
  /** Where each acts, as the runtime says: the layers and its share at each. */
  const where = $derived(new Map(active.map(([key, entry]) => { const at = placeOf(key, entry, model); return [key, at.where] as const; })));
  function middle(key: string): number | null {
    const unit = parseUnit(key);
    if (unit) return unit.layer;
    const at = where.get(key);
    if (!at?.fitted.length) return null;
    const all = at.share.reduce((sum, share) => sum + share, 0) || 1;
    return at.fitted.reduce((sum, layer, i) => sum + layer * at.share[i], 0) / all;
  }
  const tintOf = (key: string) => { const at = middle(key), made = isMade(key, sessionState.info?.architecture); return (at === null ? null : tintAt(depthOf(at), made)) ?? (made ? "var(--made)" : "var(--tint)"); };
  $effect(() => { if (finder.left && readingData.state !== "missing") untrack(() => finder.search(hasUnits)); });
  onMount(() => { void checkReadingData(); if (!steerRack.catalog.length && !steerRack.loading) void refreshManifoldList(); if (active.length) labels.want(active.flatMap(([key]) => { const unit = parseUnit(key); return unit ? [{ unit: unit.id, kind: unit.kind, layer: unit.layer, index: unit.index }] : []; }) as never); });
  onDestroy(() => finder.stop());
</script>

<Beside {place} label={chatOr("Steer the next answer", "Steer what it writes next")} foot={active.length || steerRack.readOnlyRecipe ? heavy ? 108 : 60 : 0} onclose={() => { simpleUi.steerOpen = false; }}>
  {#snippet head()}
    <div class="top"><h2>Steer</h2><div class="ends"><IconButton icon="close" label="Close (Esc)" onclick={() => { simpleUi.steerOpen = false; }} /></div></div>
    <p>{chatOr("Turn something up and ask again.", "Turn something up, then have the model continue your text.")} <About topic="steering-vector" text="About steering" small={place.w < 420} /></p>
    <div class="find" data-catch><Icon name="search" size={16} /><input bind:value={finder.query} oninput={search} aria-label="Find something to turn" placeholder={!hasUnits ? "Find a trait" : !hasWords ? "A trait or a neuron like L4n392" : place.w < 420 ? "A trait, a word, or a neuron" : "A trait, a word, or a neuron like L14n392"} autocomplete="off" autocapitalize="off" spellcheck="false" />{#if finder.query}<button type="button" aria-label="Clear the search" onclick={() => { finder.query = ""; search(); }}><Icon name="close" size={14} /></button>{/if}</div>
  {/snippet}
  {#snippet picture()}
    <div bind:this={list} class="list">
      {#each shown as { name, rows }, n (`${n}:${name}`)}
        <section>
          {#if name}<h3>{name}</h3>{/if}
          {#each rows as row (row.key)}
            <div class="one">
              {#if row.kind === "concept" && row.labels.length > 2}
                {@const entry = entryOf(row.key)}
                <div class="many"><span>{capital(plain(row.info.name))}</span>{#each row.labels as label (label)}<button type="button" aria-pressed={entry !== null && "label" in entry && entry.label === label} onclick={() => turn(row, entry !== null && "label" in entry && entry.label === label ? 0 : lean(row) || strengthOf(model, row.key, label).first * 1.4, label)}>{plain(label)}</button>{/each}</div>
                {#if entry}<Dial value={lean(row)} min={0} max={row.curved ? 1 : 0.6} start={0.3} ends={[null, "More"]} name="How strongly: {plain(row.info.name)}" amount={lean(row).toFixed(2)} tint={tintOf(row.key)} onset={(value) => turn(row, value)} />{/if}
              {:else if row.kind === "concept"}
                {@const [up, down] = row.labels}
                {@const right = strengthOf(model, row.key, up)}
                {@const left = strengthOf(model, row.key, down ?? `-${up}`)}
                {@const others = total - (used.get(row.key) ?? 0)}
                <!-- (Each side goes as far as the model stands it, so a dial's end means the same on all of them.) -->
                <Dial value={lean(row) / (lean(row) < 0 ? left : right).most} step={0.01 / Math.min(left.most, right.most)} start={[pressed(left, others) / left.most, pressed(right, others) / right.most]} ends={[down ? capital(plain(down)) : "Less", capital(plain(up))]} name={down ? `${plain(down)} or ${plain(up)}` : plain(up)} amount={Math.abs(lean(row)).toFixed(2)} tint={tintOf(row.key)} onset={(value) => turn(row, value * (value < 0 ? left : right).most)} />
              {:else if row.kind === "word"}
                {@const stands = wordStrength(model)}
                {@const others = total - (used.get(row.key) ?? 0)}
                <Dial value={alphaOf(row.key) / stands.most} min={0} step={0.01 / stands.most} start={Math.min(stands.first / stands.most, Math.max(0.3, 1 - others))} ends={[null, `“${row.word}”`]} name="How much it keeps “{row.word}” in mind" amount={alphaOf(row.key).toFixed(2)} tint={tintOf(row.key)} onset={(value) => void keep(row.key, row.word, value * stands.most)} />
              {:else if row.kind === "unit"}
                {@const unit = parseUnit(row.key)!}
                {@const side = isPoled(unit.kind) ? row.pole : null}
                {@const name = named.of(row.key, unit.kind, side, true)}
                {@const toward = side === "-" ? -1 : 1}
                <UnitRow unit={row.key} kind={unit.kind} fitted={isFitted(unit, sessionState.info?.architecture)} text={name.text} sure={name.sure} tint={tintOf(row.key)} amount={silenced(row.key) ? "silenced" : alphaOf(row.key) ? signed(alphaOf(row.key), 1) : null} onclick={() => { simpleUi.steerOpen = false; openNeuron(row.key, side); }} />
                {#if canSilence(unit.kind, fitsAttention())}<div class="hand">
                  {#if canPush(unit.kind) && !silenced(row.key)}<Dial snug written value={toward * alphaOf(row.key)} min={-UNIT_PUSH_MAX} max={UNIT_PUSH_MAX} step={0.5} start={3} ends={["Less", "More"]} name="Less or more of this" amount={signed(alphaOf(row.key), 1)} tint={tintOf(row.key)} onset={(value) => setUnitTerm(row.key, value === 0 ? null : { ablate: false, alpha: toward * value })} />{/if}
                  <button type="button" aria-pressed={silenced(row.key)} onclick={() => setUnitTerm(row.key, silenced(row.key) ? null : { ablate: true, alpha: 1 })}>{silenced(row.key) ? "Silenced" : "Silence it"}</button>
                </div>{/if}
              {:else}
                <div class="other"><b>{plain(row.key)}</b><button type="button" onclick={() => removeSteerEntry(row.key)}>Take off</button></div>
              {/if}
            </div>
          {/each}
        </section>
      {/each}
      {#if finder.left}<div class="note"><ReadingData /></div>{:else if finder.looking}<div class="note">{#if readingDataMissing()}<ReadingData small />{:else}<Waits what="Looking for neurons that write “{word}”" />{/if}</div>{:else if nothing ?? finder.nothing}<p class="note" in:fadeIn>{nothing ?? finder.nothing}</p>
      {:else if !shown.length}<p class="note">{steerRack.loading ? "Getting its traits ready" : finder.query.trim() ? "Nothing by that name." : hasWords ? "No traits have been measured for this model. Search for a word or a neuron." : "No traits have been measured for this model. Search for a neuron by its name."}</p>{/if}
      {#if steerRack.readOnlyRecipe}<p class="note">Steering by a recipe: <code>{steerRack.readOnlyRecipe}</code></p>{/if}
    </div>
    {#if active.length || steerRack.readOnlyRecipe}
      <div class="foot" class:heavy in:fadeIn={{ duration: 420 }}>
        {#if heavy}<p in:fadeIn>{chatOr("Together these may be too much. The answer can fall apart.", "Together these may be too much. The text can fall apart.")}</p>{/if}
        <button type="button" class="go" disabled={genStatus.active} onclick={ontry}>{replies ? "Try it" : chatOr("Ask something", "Start writing")}</button><button type="button" onclick={() => { applyRecipe(""); first = []; }}>Reset</button>{#if heavy}<button type="button" in:fadeIn onclick={ease}>Ease them</button>{/if}
      </div>
    {/if}
  {/snippet}
</Beside>

<style>
  .find { display: flex; align-items: center; gap: 10px; height: 46px; margin-top: 10px; padding: 0 7px 0 16px; border-radius: 23px; background: var(--wash); color: var(--ink3); transition: background-color var(--fast) var(--ease); }
  :global(.over) .find { background: var(--wash2); }
  .find input { flex: 1; min-width: 0; height: 46px; padding: 0; border: 0; outline: 0; background: none; color: var(--ink); font: 500 16px/24px var(--text); }
  .find input::placeholder { color: var(--ink3); opacity: 1; }
  .find:focus-within { background: color-mix(in oklab, var(--wash2), var(--tint) 9%); }
  :global(:root:is([data-input-modality="keyboard"], [data-look="plain"])) .find:focus-within { box-shadow: 0 0 0 2px var(--tint); }
  .find button { display: grid; place-items: center; width: 32px; height: 32px; padding: 0; border: 0; border-radius: 50%; background: none; color: inherit; cursor: pointer; }
  .list { container-type: inline-size; position: absolute; top: -10px; left: -16px; right: -16px; bottom: 0; padding: 18px 16px 24px; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; -webkit-mask-image: linear-gradient(transparent, #000 14px calc(100% - 30px), transparent); mask-image: linear-gradient(transparent, #000 14px calc(100% - 30px), transparent); }
  section { display: grid; gap: 2px; margin-bottom: 32px; }
  /* (Under it there is room for the strength that stands over a thumb.) */
  h3 { margin: 0 0 14px; color: var(--ink2); font: 600 14px/20px var(--text); }
  /* (A dial's strength stands over its thumb.) */
  h3:has(+ .one :global(.dial)) { margin-bottom: 22px; }
  .one :global(.unit) { width: calc(100% + 20px); margin: 0 -10px; }
  .hand { display: flex; align-items: center; gap: 14px; padding: 0 0 10px 18px; }
  .hand :global(.dial) { flex: 1; min-width: 0; }
  .hand > :global(.dial button) { width: auto; }
  .other { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 6px 0 2px; }
  b { overflow-wrap: anywhere; color: var(--ink); font: 600 16px/22px var(--text); text-wrap: pretty; }
  .hand button, .other button, .foot button { flex: none; height: 36px; padding: 0 14px; border: 0; border-radius: 18px; background: color-mix(in oklab, var(--own, var(--ink)) var(--much), var(--ground, var(--wash))); color: var(--ink); font: var(--type-control); cursor: pointer; }
  .hand > button[aria-pressed="true"] { background: color-mix(in oklab, var(--tint) 28%, transparent); }
  .many { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 0; }
  .many span { width: 100%; color: var(--ink2); font: 500 15px/20px var(--text); }
  .many button { height: 36px; padding: 0 14px; border: 0; border-radius: 18px; background: var(--wash2); color: var(--ink2); font: var(--type-control); cursor: pointer; }
  .many button[aria-pressed="true"] { background: color-mix(in oklab, var(--tint) 30%, transparent); color: var(--ink); }
  .note { margin: 0; color: var(--ink3); font: var(--type-body); text-wrap: pretty; }
  code { color: var(--ink2); overflow-wrap: anywhere; }
  .foot { position: absolute; left: 0; right: 0; bottom: -56px; display: flex; flex-wrap: wrap; gap: 8px; }
  .foot.heavy { bottom: -104px; }
  .foot p { width: 100%; margin: 0; color: var(--ink2); font: 500 14px/20px var(--text); text-wrap: pretty; }
  .foot button { height: 44px; padding: 0 18px; border-radius: 22px; }
  .foot button:not(.go) { background: var(--wash2); }
  .foot .go { background: var(--ink); color: var(--paper); transition: background-color var(--glide) var(--ease), color var(--glide) var(--ease); }
  .foot .go:disabled { background: var(--wash2); color: var(--ink-off); }
</style>
