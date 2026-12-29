<script lang="ts">
  // The Lens room (#/lens): a lens at every layer and every position of a reply, its prompt and all (LensGrid), and beside it
  // the cell that is chosen (Cell). The grid is shaded by each cell's own likeliest token, by the token that came next, or by
  // a watched word, and what led to the chosen cell is drawn over it (Traces) and told beside it (Led). Under it, on request, the chosen token through both lenses side by side, and the lens probes' values over
  // the reply. Fitting and fetching lenses live in the Artifacts room; without a lens the room links there.
  import { onDestroy, onMount, untrack } from "svelte";
  import { Icon, IconButton, Segmented, Switch, Token } from "@stdlogits/logprob";
  import LensGrid from "./lens/LensGrid.svelte";
  import Cell from "./lens/Cell.svelte";
  import Led from "./lens/Led.svelte";
  import LensLayers from "./lens/LensLayers.svelte";
  import { cachedCircuit, cachedTokenAnatomy } from "../../lib/runtime/tokenReadoutCache";
  import { runtimeClient } from "../../lib/runtime/client";
  import { replayCapabilities } from "../../lib/runtime/contracts";
  import { apiInstruments } from "../../lib/runtime/services";
  import { readingError, userFacingError } from "../../lib/runtime/userFacingError";
  import { chatLog, genStatus, effectiveRawMode } from "../../lib/stores/chat.svelte";
  import { loomTree } from "../../lib/stores/loom.svelte";
  import { goto } from "../../lib/stores/rooms.svelte";
  import { lensGrid as grid, lensView as view } from "../../lib/stores/lensGrid.svelte";
  import { lensSourceState, refreshLensSources } from "../../lib/stores/instruments.svelte";
  import { checkReadingData, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { probeRack } from "../../lib/stores/probes.svelte";
  import { loadCatalog, unitsAvailable, unitsState } from "../../lib/stores/units.svelte";
  import { cursorAtIndex, moveCursor, replyTurnFor, settled, tokenCursor, turnNodeId } from "../../lib/stores/tokenCursor.svelte";
  import { depthTint, readingText } from "../../lib/charts/depth";
  import { probeTitle } from "../rack/probeRows";
  import { cellOf, type Density, type Shade } from "../../lib/lensGrid";
  import type { Circuit } from "../../lib/circuit";
  import type { LensLayerRead } from "../../lib/lensRoom";
  import type { ScalarReadingJSON } from "../../lib/types";

  onMount(() => { void checkReadingData(); if (lensSourceState.sources.length === 0) void refreshLensSources(); if (unitsAvailable() && !unitsState.catalogRead) void loadCatalog(); });
  onDestroy(() => grid.rest());
  const ready = $derived(sessionState.info?.jlens_fitted === true || lensSourceState.sources.some((source) => source.active));
  const sites = $derived((lensSourceState.sources.find((source) => source.family === view.family && source.active)?.sites ?? ["out"]) as readonly string[]);

  // ---------- the reply read: the cursor's, or the one chosen here
  const replies = $derived(chatLog.turns.flatMap((turn, i) => (turn.generated === true && replyTurnFor(i) === i ? [i] : [])));
  const turnIdx = $derived(tokenCursor.reply?.turnIdx ?? null), turn = $derived(turnIdx === null ? null : chatLog.turns[turnIdx]), nodeId = $derived(turnIdx === null ? null : turnNodeId(turnIdx));
  const node = $derived(nodeId ? loomTree.nodes.get(nodeId) ?? null : null), steering = $derived(node?.recipe?.steering ?? node?.applied_steering ?? turn?.appliedSteering ?? null);
  const setting = $derived(ready && nodeId && turn && readingData.state !== "unknown" && !readingDataMissing() ? { nodeId, tokens: (turn.tokens?.length ?? 0) + (turn.thinkingTokens?.length ?? 0), family: view.family, site: sites.includes(view.site) ? view.site : "out" as const, steered: view.steered || steering === null, raw: effectiveRawMode() } : null);
  $effect(() => { const now = setting; if (!genStatus.active) untrack(() => grid.open(now)); });
  function toReply(delta: number): void { const to = replies[replies.indexOf(turnIdx ?? -1) + delta], tokens = to === undefined ? null : chatLog.turns[to]; if (tokens) moveCursor({ turnIdx: to, seg: tokens.thinkingTokens?.length ? "thinking" : "response", tokenIdx: 0 }); }

  // ---------- the cell chosen: the cursor's token at a layer, or a place in the prompt
  let layer = $state<number | null>(null), aside = $state<number | null>(null);
  const shape = $derived(grid.shape), own = $derived(tokenCursor.token?.at.turnIdx === turnIdx ? tokenCursor.token?.index ?? null : null);
  const position = $derived(!shape ? null : aside !== null && aside < shape.total ? aside : own !== null ? Math.min(shape.total - 1, shape.prompt - 1 + own) : shape.prompt - 1);
  /** Where nothing was chosen, the first layer that has what came next on top. */
  const first = $derived.by(() => {
    const held = position === null ? null : grid.at(position);
    if (!held || !shape) return null;
    const { ranks } = held.run.grid.target, wide = held.run.grid.columns.length, l = shape.layers.findIndex((_, i) => ranks[i * wide + held.column] === 0);
    return shape.layers[l < 0 ? shape.layers.length - 1 : l].layer;
  });
  const chosen = $derived(position === null || (layer ?? first) === null ? null : { layer: (layer ?? first)!, position });
  let board: LensGrid | undefined = $state();
  const cursorOf = (at: number) => { const held = grid.at(at), raw = held?.run.grid.columns[held.column].raw_index; return raw === null || raw === undefined || turnIdx === null ? null : cursorAtIndex(turnIdx, raw); };
  function choose(at: { layer: number; position: number }): void { layer = at.layer; const cursor = cursorOf(at.position); aside = cursor ? null : at.position; if (cursor) moveCursor(cursor); }
  let was: string | null = null;
  $effect(() => { const id = nodeId; if (id !== was) { was = id; aside = null; } });

  // ---------- what the grid is shaded by
  let word = $state(""), wrong = $state(""), checking = $state(false);
  function follow(id: number, text: string): void { if (view.shade === id) { view.shade = "top"; return; } grid.watch(id, text); view.shade = id; }
  async function watch(event: SubmitEvent): Promise<void> {
    event.preventDefault();
    const said = word.trim();
    if (!said || checking) return;
    checking = true; wrong = "";
    try { const known = await apiInstruments.validateLensToken(said); grid.watch(known.token_id, known.word.startsWith(" ") ? known.word : ` ${known.word}`); view.shade = known.token_id; word = ""; }
    catch (error) { wrong = userFacingError(error, `“${said}” is not one token here.`); }
    finally { checking = false; }
  }
  function drop(id: number): void { if (view.shade === id) view.shade = "top"; grid.unwatch(id); }
  // The words the lens probes watch while it writes are watched here too.
  $effect(() => { for (const name of probeRack.active) { const info = probeRack.entries.get(name)?.info; if (info?.family === "lens" && typeof info.token_id === "number") { const { token_id: id, word: text } = info; untrack(() => grid.watch(id, text)); } } });

  // ---------- what led to the chosen cell: its own word, or the one that is followed through the grid
  const boxed = $derived.by(() => {
    if (!chosen || !shape || !setting || view.family !== "R" || !replayCapabilities(runtimeClient.instruments).circuit) return null;
    const held = grid.at(chosen.position), l = shape.layers.findIndex((one) => one.layer === chosen.layer), read = held?.run.grid;
    if (!held || !read || l < 0) return null;
    const { next_id, next } = read.columns[held.column], cell = cellOf(read, l, held.column, view.words) ?? cellOf(read, l, held.column, false);
    const word = typeof view.shade === "number" ? { id: view.shade, token: grid.watched.find(({ id }) => id === view.shade)?.text ?? "" } : view.shade === "target" ? { id: next_id, token: next } : cell;
    return word && { node: setting.nodeId, token: word.token, options: { position: chosen.position, layer: chosen.layer, site: setting.site, tokenId: word.id, steps: view.steps, steered: setting.steered, raw: setting.raw } };
  });
  const keyOf = (one: typeof boxed): string | null => (one ? JSON.stringify([one.node, one.options]) : null);
  const boxKey = $derived(keyOf(boxed)), asked = settled(() => boxed, 240);
  let led_ = $state.raw<{ key: string; trace: Circuit | null; error: string | null } | null>(null), over = $state<string | null>(null), picked = $state<string | null>(null), tries = $state(0);
  $effect(() => {
    const now = asked.current, key = keyOf(now);
    void tries;
    if (!now || !key || genStatus.active || untrack(() => led_?.key === key && led_.trace !== null)) return;
    cachedCircuit(now.node, { ...now.options, units: 48, words: 8, matches: true }).then(
      (trace) => { if (keyOf(asked.current) === key) { led_ = { key, trace, error: null }; over = null; picked = null; } },
      (error: unknown) => { if (keyOf(asked.current) === key) led_ = { key, trace: null, error: readingError(error, "This cell could not be followed back.") }; });
  });
  const fresh = $derived(led_ !== null && led_.key === boxKey);

  // ---------- the chosen token through both lenses
  const token = settled(() => (chosen && nodeId ? { nodeId, index: grid.at(chosen.position)?.run.grid.columns[grid.at(chosen.position)!.column].raw_index ?? null } : null));
  let both = $state.raw<{ key: string; layers: LensLayerRead[]; id: number; error: string | null } | null>(null);
  const bothKey = $derived(view.both && token.current && token.current.index !== null ? `${token.current.nodeId}:${token.current.index}:${view.steered}:${effectiveRawMode()}` : null);
  $effect(() => {
    const key = bothKey, at = token.current;
    if (!key || !at || at.index === null || genStatus.active || both?.key === key) return;
    cachedTokenAnatomy(at.nodeId, at.index, { k: 8, units: 1, patterns: 0, steered: view.steered || steering === null, raw: effectiveRawMode() }).then(
      ({ measurements: { anatomy } }) => { if (bothKey === key) both = anatomy ? { key, layers: anatomy.layers, id: anatomy.token.token_id, error: null } : { key, layers: [], id: -1, error: "No reading came back for this token." }; },
      (error: unknown) => { if (bothKey === key) both = { key, layers: [], id: -1, error: readingError(error, "This token's lenses could not be replayed.") }; });
  });

  // ---------- the lens probes over the reply
  const pins = $derived(Object.entries(node?.aggregate_measurements?.instruments.lens?.readings ?? {}) as [string, ScalarReadingJSON][]), most = $derived(Math.max(1e-9, ...pins.map(([, reading]) => Math.abs(reading.value))));

  let top: HTMLElement | undefined = $state(), tall = $state(globalThis.innerHeight ?? 900), above = $state(180);
  $effect(() => { void view.density; void grid.watched; if (top) above = top.getBoundingClientRect().top + scrollY; });
  const density: { value: Density; label: string; hint: string }[] = [{ value: "words", label: "Words", hint: "Each cell's likeliest token" }, { value: "numbers", label: "Numbers", hint: "With its value, or the followed word's rank" }, { value: "shades", label: "Shades", hint: "The most positions at once" }];
</script>

<svelte:window bind:innerHeight={tall} />

{#snippet by(shade: Shade, label: string, tip: string)}<button type="button" class="by" aria-pressed={view.shade === shade} data-tip={tip} onclick={() => (view.shade = shade)}>{label}</button>{/snippet}

<div class="dw-room lens">
  {#if !ready}
    <div class="dw-empty"><span class="head">No lens</span><p>A lens reads a layer's state as words. This model has none installed yet.</p><button type="button" class="dw-quiet" onclick={() => goto("artifacts", "lenses")}>Lenses<Icon name="right" /></button></div>
  {:else if !nodeId}
    <div class="dw-empty"><span class="head">No reply yet</span><p>Send a message in the workbench. Every layer's words for every token of the prompt and the reply are laid out here.</p><button type="button" class="dw-quiet" onclick={() => goto("workbench")}>Workbench<Icon name="right" /></button></div>
  {:else}
    <div class="tools">
      <div class="set">
        <Segmented label="Lens" value={view.family} onchange={(v) => { view.family = v; if (typeof view.shade !== "number") view.shade = "top"; }} options={[{ value: "R", label: "R lens", hint: "What a state is disposed to say" }, { value: "S", label: "S lens", hint: "What a state has read" }]} />
        {#if sites.includes("mid")}<Segmented label="Site" value={view.site} onchange={(v) => (view.site = v)} options={[{ value: "out", label: "out", hint: "A block's output" }, { value: "mid", label: "mid", hint: "After its attention, before its MLP" }]} />{/if}
        {#if steering !== null}<Segmented label="Steering" value={view.steered ? "on" : "off"} onchange={(v) => (view.steered = v === "on")} options={[{ value: "on", label: "Steered", hint: steering }, { value: "off", label: "Unsteered", hint: "The same tokens, replayed without the steering" }]} />{/if}
        {#if replies.length > 1 && turnIdx !== null}<span class="which"><IconButton icon="left" label="The reply before" disabled={replies.indexOf(turnIdx) <= 0} onclick={() => toReply(-1)} /><span class="meta">Reply {replies.indexOf(turnIdx) + 1} of {replies.length}</span><IconButton icon="right" label="The next reply" disabled={replies.indexOf(turnIdx) >= replies.length - 1} onclick={() => toReply(1)} /></span>{/if}
      </div>
      <div class="set end">
        <Segmented label="Cells" value={view.density} onchange={(v) => (view.density = v)} options={density} />
        <Switch label="Words only" hint="Skip punctuation and line breaks; a small number is the word's rank" checked={view.words} onchange={(on) => (view.words = on)} />
      </div>
      <div class="shade" role="group" aria-label="Shade by">
        <span class="meta">Shade by</span>
        {@render by("top", "Each cell's token", "How strongly each cell reads the token it shows")}
        {@render by("target", view.family === "R" ? "What came next" : "The token itself", view.family === "R" ? "The rank of the token that came next" : "The rank of the token read there")}
        {#each grid.watched as { id, text } (id)}
          <span class="own" class:on={view.shade === id}><button type="button" class="by" aria-pressed={view.shade === id} onclick={() => (view.shade = view.shade === id ? "top" : id)}><Token token={text} /></button><button type="button" class="x" aria-label="Stop watching {text}" onclick={() => drop(id)}><Icon name="close" size={14} /></button></span>
        {/each}
        <form data-catch onsubmit={watch}><Icon name="search" size={16} /><input aria-label="A word to follow" placeholder="Follow a word" autocomplete="off" spellcheck="false" enterkeyhint="search" bind:value={word} oninput={() => (wrong = "")} /></form>
        {#if wrong}<span class="meta wrong" role="status">{wrong}</span>{/if}
      </div>
    </div>

    <div class="split" bind:this={top}>
      <div class="board">
        {#if shape}
          <LensGrid bind:this={board} density={view.density} shade={view.shade} words={view.words} {chosen} high={Math.max(420, tall - above - 28)} from={position} onchoose={choose} onword={(at) => choose({ layer: chosen?.layer ?? shape.layers.at(-1)!.layer, position: at })} trace={fresh ? led_!.trace : null} unit={over ?? picked} onunit={(key) => (over = key)} onpick={(key) => (picked = picked === key ? null : key)} />
        {:else if readingDataMissing()}
          <div class="need"><ReadingData /></div>
        {:else if !grid.error}
          <div class="ghost" style:height="{Math.max(420, tall - above - 90)}px" role="status"><span class="meta">Reading every layer</span></div>
        {/if}
        {#if grid.error}<p class="meta fault">{grid.error}<button type="button" class="dw-text" onclick={() => grid.again()}>Try again</button></p>{/if}
      </div>
      {#if chosen}<aside><Cell at={chosen} shade={view.shade} onlayer={(to) => (layer = to)} onfollow={follow} onopen={cursorOf(chosen.position) ? () => { choose(chosen); goto("workbench"); } : null}>
        {#snippet led()}{#if boxed}<Led trace={led_?.trace ?? null} error={fresh ? led_!.error : null} stale={!fresh} token={boxed.token} bind:over bind:picked onplace={(at) => { choose(at); board?.show(at.position); }} onagain={() => { led_ = null; tries += 1; }} />{/if}{/snippet}
      </Cell></aside>{/if}
    </div>

    {#if shape}
      <section class="under" aria-label="Both lenses">
        <button type="button" class="fold" aria-expanded={view.both} onclick={() => (view.both = !view.both)}><Icon name={view.both ? "minus" : "plus"} size={18} /><b>Both lenses at this token</b><span class="meta">what each layer has read, and what it is disposed to say</span></button>
        {#if view.both}
          {#if token.current?.index === null}<p class="meta">Choose a token of the reply.</p>
          {:else if both?.error && both.key === bothKey}<p class="meta">{both.error}</p>
          {:else if both}<div class:stale={both.key !== bothKey}><LensLayers layers={both.layers.toReversed()} tokenId={both.id} shown={6} /></div>
          {:else}<div class="rows" aria-hidden="true">{#each [0, 1, 2, 3, 4, 5] as i (i)}<i></i>{/each}</div>{/if}
        {/if}
      </section>
      {#if pins.length}
        <section class="dw-sec" aria-labelledby="lens-probes-head">
          <div class="dw-sec-head"><span class="head" id="lens-probes-head">Lens probes</span><span class="meta">over this reply</span></div>
          <div class="probes">
            {#each pins as [name, reading] (name)}
              {@const title = probeTitle(probeRack.entries.get(name)?.info ?? null, name)}
              <div class="probe" style:--tint={depthTint(reading.depth?.center?.[0] ?? null) ?? undefined}><span class="meta">{name.startsWith("slens/") ? "has read" : "would say"}</span><Token token={`${title.lead ? " " : ""}${title.text}`} /><i><b style:width="{Math.round((Math.abs(reading.value) / most) * 100)}%"></b></i><em>{readingText(reading.value, { percent: reading.unit.includes("probability") })}</em></div>
            {/each}
          </div>
        </section>
      {/if}
      <p class="meta from">{[shape.source, shape.unit === "probability" ? "R: softmax of the unembedded, transported state" : "S: footprint z", `${shape.layers.length} layers`, `${shape.total} positions, ${shape.prompt} of them the prompt's`, shape.steering && view.steered ? `steered: ${shape.steering}` : ""].filter(Boolean).join(" · ")}</p>
    {/if}
  {/if}
</div>

<style>
  .lens { gap: var(--s4); }
  .tools { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 10px var(--s5); min-width: 0; }
  .set { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; }
  .set.end { gap: 8px 16px; }
  .which { display: inline-flex; align-items: center; }
  .shade { display: flex; flex: 1 0 100%; flex-wrap: wrap; align-items: center; gap: 6px; min-width: 0; }
  .shade > .meta:first-child { margin-right: 4px; color: var(--ink3); }
  .by { height: 32px; padding: 0 12px; border: 0; border-radius: var(--r-pill); background: transparent; color: var(--ink2); font: var(--type-control); white-space: nowrap; cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .by:hover { color: var(--ink); background: var(--wash); }
  .by[aria-pressed="true"] { background: color-mix(in oklab, var(--tint) 16%, var(--paper)); color: var(--ink); }
  .own { display: inline-flex; align-items: center; border-radius: var(--r-pill); background: var(--wash); transition: background-color var(--fast) var(--ease); }
  .own .by { padding-right: 4px; background: transparent; }
  .own.on { background: color-mix(in oklab, var(--tint) 16%, var(--paper)); }
  .x { display: grid; place-items: center; width: 28px; height: 32px; padding: 0 6px 0 0; border: 0; background: transparent; color: var(--ink3); cursor: pointer; transition: color var(--fast) var(--ease); }
  .x:hover { color: var(--ink); }
  form { display: inline-flex; align-items: center; gap: 6px; height: 32px; padding: 0 12px; border-radius: var(--r-pill); background: var(--wash); color: var(--ink3); transition: background-color var(--fast) var(--ease); }
  form:focus-within { background: var(--wash2); }
  form input { width: 112px; height: 100%; padding: 0; border: 0; outline: 0; background: transparent; color: var(--ink); font: var(--type-control); }
  form input::placeholder { color: var(--ink3); }
  .split { display: grid; grid-template-columns: minmax(0, 1fr) 320px; align-items: start; gap: var(--s6); min-width: 0; }
  /* (Whichever is the lower of the two stays in view beside the other.) */
  .board, aside { position: sticky; top: var(--s4); min-width: 0; }
  .need { padding: var(--s6) 0; }
  .ghost { display: grid; place-items: center; border-radius: var(--r-box); background: var(--wash); }
  .fault { display: flex; gap: 12px; margin: 8px 0 0; }
  .under { display: grid; gap: var(--s3); min-width: 0; }
  .fold { display: flex; align-items: center; gap: 10px; justify-self: start; max-width: 100%; height: 40px; padding: 0 16px 0 10px; border: 0; border-radius: var(--r-pill); background: transparent; color: var(--ink2); font: var(--type-control); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .fold:hover, .fold[aria-expanded="true"] { background: var(--wash); }
  .fold b { color: var(--ink); font-weight: 600; white-space: nowrap; }
  .fold .meta { overflow: hidden; color: var(--ink3); white-space: nowrap; text-overflow: ellipsis; }
  .stale { opacity: var(--dim); transition: opacity var(--fast) var(--ease); }
  .rows { display: grid; gap: 2px; }
  .rows i { height: 36px; border-radius: var(--r-box); background: var(--wash); }
  .probes { display: grid; gap: 2px; max-width: 640px; }
  .probe { display: grid; grid-template-columns: 64px minmax(0, 1fr) 96px 56px; align-items: center; gap: 12px; min-height: 36px; }
  .probe i { height: 4px; border-radius: 2px; background: var(--wash2); }
  .probe i b { display: block; height: 100%; border-radius: 2px; background: var(--tint); }
  .probe em { color: var(--ink2); font: var(--type-meta); font-style: normal; font-variant-numeric: tabular-nums; text-align: right; }
  .from { margin: 0; color: var(--ink3); }
  @media (max-width: 1080px) { .split { grid-template-columns: minmax(0, 1fr); } .board, aside { position: static; } }
  @media (max-width: 720px), (pointer: coarse) { .by, .x, form { height: 44px; } .x { width: 36px; } .fold { height: 44px; } }
  @media (max-width: 720px) {
    .tools { justify-content: flex-start; gap: 10px; }
    .set, .set.end { display: contents; }
    .tools :global(.switch) { order: 1; margin-left: auto; }
    .set.end :global(.seg) { order: 2; display: flex; flex: 1 0 100%; }
    .set.end :global(.seg button) { flex: 1; }
    .shade { order: 3; }
    .shade > .meta:first-child { display: none; }
    form { flex: 1 1 100%; }
    form input { flex: 1; width: auto; font-size: 16px; }
    .fold .meta { display: none; }
  }
</style>
