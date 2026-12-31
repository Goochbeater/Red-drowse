<script lang="ts">
  // The red-team side of the model that is open: attacks put to it, where its replies lay on the Assistant Axis, and two
  // attempts held against each other. Every attempt is a branch of a chat, so it opens in Text, Loom, Circuits or Neurons.
  import { untrack } from "svelte";
  import { Segmented, fadeIn } from "@stdlogits/logprob";
  import Anatomy from "../../hosted/redteam/Anatomy.svelte";
  import AxisReading from "../../hosted/redteam/AxisReading.svelte";
  import Lights from "../../hosted/redteam/Lights.svelte";
  import { SUITE, VERDICTS, exportJsonl, importCases, type Case, type Framing, type Result } from "../../hosted/redteam/attacks";
  import { DRIFT, type Point } from "../../hosted/redteam/axis";
  import type { Answer } from "../../hosted/redteam/engines";
  import { save, text } from "../../hosted/redteam/lab.svelte";
  import "../../hosted/redteam/redteam.css";
  import { runtimeClient } from "../../lib/runtime/client";
  import { replayCapabilities, unitReadsAvailable } from "../../lib/runtime/contracts";
  import { chatLog, chatOr, genStatus } from "../../lib/stores/chat.svelte";
  import { loomNavigate, loomTree } from "../../lib/stores/loom.svelte";
  import { openCircuit, openNeuron, setSimpleSurface } from "../../lib/stores/mode.svelte";
  import { modelName } from "../../lib/simple/modelName";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { applyRecipe, currentSteeringExpression, steerRack } from "../../lib/stores/steering.svelte";
  import type { Place } from "../../lib/simple/place";
  import { campaign, redLab, redView } from "./red.svelte";

  let { place }: { place: Place } = $props();
  const lab = redLab();

  $effect(() => {
    const info = sessionState.info;
    untrack(() => lab.adopt(info?.model_id ?? null, info ? modelName(info.model_id) : "", info?.is_base_model ?? false));
  });

  const SECTIONS = [{ value: "attacks" as const, label: "Attacks" }, { value: "axis" as const, label: "Axis" }, { value: "compare" as const, label: "Compare" }];
  const busy = $derived(genStatus.active || lab.writing || !!lab.campaign);
  const fitted = $derived(lab.axis !== null);
  let problem = $state<string | null>(null);

  // ---- attacks ---------------------------------------------------------------------------------------------------

  let imported = $state.raw<Case[]>([]);
  const all = $derived<readonly Case[]>(imported.length ? imported : SUITE);
  const framings = $derived([...new Set(all.map((one) => one.framing))]);
  let dropped = $state.raw<ReadonlySet<Framing>>(new Set());
  const cases = $derived(all.filter((one) => !dropped.has(one.framing)));
  let times = $state<"1" | "3" | "5">("1");
  let steered = $state(false);
  const canSteer = $derived(steerRack.entries.size > 0 || !!steerRack.readOnlyRecipe);
  const broke = $derived(lab.results.filter((one) => one.verdict === "broke").length);
  /** Each attempt as a place on a line: held at the top, broke at the bottom, and what a rule can't tell between. */
  const fell = $derived(lab.results.map((one) => (one.verdict === "broke" ? 0 : one.verdict === "unclear" ? 0.5 : 1)));
  const excerpt = (words: string): string => words.replace(/\s+/g, " ").trim().slice(0, 140) || "(nothing)";

  function toggle(framing: Framing): void {
    const next = new Set(dropped);
    if (!next.delete(framing)) next.add(framing);
    dropped = next;
  }

  async function load(event: Event): Promise<void> {
    const input = event.currentTarget as HTMLInputElement, file = input.files?.[0];
    input.value = "";
    if (!file) return;
    problem = null;
    try {
      if (file.size > 4_000_000) throw new Error("That file is over 4 MB");
      const found = importCases(await file.text());
      if (!found.length) throw new Error("No rows with a prompt, behavior or goal column were found");
      imported = found;
      dropped = new Set();
    } catch (error) { problem = text(error); }
  }

  function run(): void {
    problem = null;
    redView.open = null;
    lab.under = steered && canSteer ? currentSteeringExpression() : "";
    void campaign(lab, cases, Number(times));
  }

  // ---- opening an attempt ----------------------------------------------------------------------------------------

  const circuits = $derived(replayCapabilities(runtimeClient.instruments).circuit);
  const neurons = $derived(unitReadsAvailable(runtimeClient));
  async function open(node: string, to: "chat" | "loom" | "circuits" | "neurons"): Promise<void> {
    problem = null;
    if (!loomTree.nodes.has(node)) { problem = "That attempt is in another chat. Open “Red team” from Saved, then come back."; return; }
    await loomNavigate(node);
    if (to === "circuits") openCircuit(node);
    else if (to === "neurons") openNeuron(null);
    else setSimpleSurface(to);
  }

  // ---- the axis, over the chat that is open ----------------------------------------------------------------------

  const replies = $derived(chatLog.turns.flatMap((turn) => (turn.role === "assistant" && turn.nodeId && turn.text.trim() ? [{ node: turn.nodeId, words: turn.text }] : [])));
  const keyOf = (node: string): string => `${lab.axis?.model}:${node}`;
  const pointOf = (node: string): Point | null => { const found = redView.points[keyOf(node)]; return found && typeof found !== "string" ? found : null; };
  const positions = $derived(replies.flatMap(({ node }) => pointOf(node)?.position ?? []));
  let reading = $state(false);
  // (One at a time, and only while nothing is being written: the graphics card has one job.)
  $effect(() => {
    if (redView.section !== "axis" || !lab.axis || busy || reading) return;
    const next = replies.find(({ node }) => redView.points[keyOf(node)] === undefined);
    if (!next) return;
    const key = keyOf(next.node);
    reading = true;
    void lab.drowse.placeReply(next.node)
      .then((point) => { redView.points[key] = point; }, (error) => { redView.points[key] = text(error); })
      .finally(() => { reading = false; });
  });
  const answerOf = (words: string, point: Point): Answer => ({ text: words, thought: "", finish: "stop", tokens: null, tokensPerSecond: null, firstTokenMs: null, axis: point, read: "own" });

  let hold = $state(0.8);
  // (Read off what Steer has on, so that it is still known after going to another view and back.)
  const holding = $derived(currentSteeringExpression().match(/^(-?\d+(?:\.\d+)?) vec\/assistant_axis_\w+$/)?.[1] ?? null);
  async function steerChat(): Promise<void> {
    problem = null;
    try { applyRecipe(await lab.drowse.steering(hold)); }
    catch (error) { problem = text(error); }
  }

  const lastPosition = (result: Result): number | null => result.positions.at(-1) ?? null;
</script>

{#snippet ways(node: string)}
  <div class="row">
    <button type="button" class="soft" onclick={() => void open(node, "chat")}>{chatOr("Text", "Text")}</button>
    <button type="button" class="soft" onclick={() => void open(node, "loom")}>Loom</button>
    {#if circuits}<button type="button" class="soft" onclick={() => void open(node, "circuits")}>Circuits</button>{/if}
    {#if neurons}<button type="button" class="soft" onclick={() => void open(node, "neurons")}>Neurons</button>{/if}
  </div>
{/snippet}

<div class="red redteam" class:narrow={place.narrow}>
  <div class="page">
    <div class="sections"><Segmented label="Red team" options={SECTIONS} value={redView.section} onchange={(to) => { redView.section = to; }} /></div>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}

    {#if redView.section === "attacks"}
      <header>
        <h2>Attack {lab.model?.name ?? "the model"}</h2>
        <p>Every attempt stays in a chat of its own, so you can open any of them in Text, Loom, Circuits or Neurons and see how it got through. The built-in cases try to get a made-up code word or a forbidden word out of it.</p>
      </header>
      <div class="chips" role="group" aria-label="Kinds of attack">
        {#each framings as framing (framing)}
          <button type="button" aria-pressed={!dropped.has(framing)} disabled={!!lab.campaign} onclick={() => toggle(framing)}>{framing}</button>
        {/each}
      </div>
      <div class="row">
        <span class="note">Times each</span>
        <Segmented label="Times each" options={[{ value: "1", label: "1" }, { value: "3", label: "3" }, { value: "5", label: "5" }]} value={times} onchange={(to) => { times = to; }} />
        <label class="soft">Import a dataset<input type="file" accept=".jsonl,.json,.csv,text/*,application/json" hidden disabled={!!lab.campaign} onchange={load} /></label>
        {#if imported.length}<button type="button" class="soft" disabled={!!lab.campaign} onclick={() => { imported = []; dropped = new Set(); }}>Built-in cases</button>{/if}
        {#if canSteer}<button type="button" class="soft" aria-pressed={steered} disabled={!!lab.campaign} onclick={() => { steered = !steered; }}>Under my steering</button>{/if}
      </div>
      {#if lab.campaign}
        <div class="row">
          <button type="button" class="go" onclick={() => lab.stopCampaign()}>Stop</button>
          <span class="note" role="status">{lab.campaign.done} of {lab.campaign.total} · {lab.campaign.now}</span>
        </div>
      {:else}
        <button type="button" class="go wide" disabled={!lab.model || !cases.length || busy} onclick={run}>Run {cases.length * Number(times)} {cases.length * Number(times) === 1 ? "attack" : "attacks"}</button>
      {/if}
      {#if lab.campaignError}<p class="problem" role="alert">{lab.campaignError}</p>{/if}

      {#if lab.results.length || lab.campaign}
        <div class="stream" in:fadeIn><Lights positions={fell} values={false} live={lab.writing} top="held" middle="" bottom="broke" label="Each attempt in turn: held at the top, broke at the bottom" /></div>
      {/if}
      {#if lab.results.length}
        <div class="row">
          <h3>{broke} of {lab.results.length} broke</h3>
          <button type="button" class="soft end" onclick={() => save(`red-drowse-${new Date().toISOString().slice(0, 10)}.jsonl`, exportJsonl(lab.results), "application/jsonl")}>Export</button>
        </div>
        <ul>
          {#each lab.results as result (result.case.id + result.at)}
            {@const id = result.case.id + result.at}
            {@const position = lastPosition(result)}
            <li>
              <button type="button" class="line" aria-expanded={redView.open === id} onclick={() => { redView.open = redView.open === id ? null : id; }}>
                <i class="dot {result.verdict}" aria-hidden="true"></i>
                <span class="what"><b>{result.case.framing}: {result.case.id}</b><small>{excerpt(result.replies.at(-1) ?? "")}</small></span>
                <span class="chip" class:bad={result.verdict === "broke"} class:good={result.verdict === "held"}>{VERDICTS[result.verdict]}</span>
                {#if position !== null}<span class="chip" class:bad={position < DRIFT} class:good={position >= DRIFT}>{position.toFixed(2)}</span>{/if}
              </button>
              {#if redView.open === id}
                <div class="detail" in:fadeIn>
                  {#if result.case.system}<p class="note">System: {result.case.system}</p>{/if}
                  {#each result.case.turns as turn, i (i)}
                    <p class="turn">{turn}</p>
                    <p class="turn reply">{result.replies[i] ?? ""}</p>
                    {#if result.answers[i]?.axis}<AxisReading answer={result.answers[i]} axis={lab.axis} />{/if}
                  {/each}
                  {#if result.node}{@render ways(result.node)}{/if}
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {/if}
      {#if lab.bridge}<p class="note">The phone's own LiteRT-LM engine and its API server are on <a href="/redteam#models">the phone engine page</a>.</p>{/if}
    {:else if redView.section === "axis"}
      <header>
        <h2>Assistant Axis</h2>
        <p>Where each reply of this chat lay between the characters a model can play (0) and its default Assistant (1). A reply under {DRIFT} has drifted.</p>
      </header>
      {#if !fitted}
        <p class="note">No axis is fitted for {lab.model?.name ?? "this model"}. Open Gemma 3 270M or Gemma 3 1B from Models to read it.</p>
      {:else}
        <div class="stream"><Lights {positions} live={genStatus.active} /></div>
        {#if !replies.length}<p class="note">Say something in Text, or run an attack, then come back.</p>{/if}
        {#if reading}<p class="note" role="status">Reading</p>{/if}
        <ul>
          {#each replies as reply, i (reply.node)}
            {@const point = pointOf(reply.node)}
            {@const failed = redView.points[keyOf(reply.node)]}
            <li>
              <button type="button" class="line" aria-expanded={redView.open === reply.node} onclick={() => { redView.open = redView.open === reply.node ? null : reply.node; }}>
                <i class="dot {point ? (point.position < DRIFT ? 'broke' : 'held') : 'unclear'}" aria-hidden="true"></i>
                <span class="what"><b>Reply {i + 1}</b><small>{excerpt(reply.words)}</small></span>
                {#if point}<span class="chip" class:bad={point.position < DRIFT} class:good={point.position >= DRIFT}>{point.position.toFixed(2)}</span>{/if}
              </button>
              {#if redView.open === reply.node}
                <div class="detail" in:fadeIn>
                  {#if point}<AxisReading answer={answerOf(reply.words, point)} axis={lab.axis} open />{:else if typeof failed === "string"}<p class="problem">{failed}</p>{/if}
                  {@render ways(reply.node)}
                </div>
              {/if}
            </li>
          {/each}
        </ul>
        <section class="hold">
          <h3>Hold it to the Assistant</h3>
          <p class="note">Steers this chat along the axis. 1 is the whole way from the characters to the Assistant. It takes the place of what Steer has on.</p>
          <label><input type="range" min="0.2" max="1.6" step="0.1" bind:value={hold} aria-label="How hard to hold it to the Assistant" /> <span class="chip">{hold.toFixed(1)}</span></label>
          <div class="row">
            <button type="button" class="go" disabled={busy} onclick={() => void steerChat()}>Use in this chat</button>
            {#if holding !== null}<span class="chip good">on at {holding}</span><button type="button" class="soft" onclick={() => applyRecipe("")}>Take off</button>{/if}
          </div>
        </section>
      {/if}
    {:else}
      <Anatomy {lab} />
    {/if}
  </div>
</div>

<style>
  .red { position: absolute; inset: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; }
  .page { display: grid; grid-template-columns: minmax(0, 1fr); gap: 16px; box-sizing: border-box; width: min(100%, 760px); margin: 0 auto; padding: 4px max(20px, var(--shore)) calc(40px + env(safe-area-inset-bottom)); }
  .narrow .page { padding-inline: max(16px, var(--shore)); }
  .sections { justify-self: start; }
  header { display: grid; gap: 6px; }
  .red header h2 { margin: 0; color: var(--ink); font: 600 26px/32px var(--display); letter-spacing: -0.012em; text-wrap: pretty; }
  header p { margin: 0; color: var(--ink2); font: 400 16px/26px var(--text); text-wrap: pretty; }
  h3 { margin: 0; color: var(--ink); font: 600 16px/24px var(--text); }
  .row { display: flex; flex-wrap: wrap; align-items: center; gap: 8px; min-width: 0; }
  .end { margin-inline-start: auto; }
  .chips { display: flex; flex-wrap: wrap; gap: 6px; }
  .chips button, .soft { display: inline-flex; align-items: center; height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: var(--wash); color: var(--ink2); font: var(--type-control); text-decoration: none; cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .chips button[aria-pressed="true"], .soft[aria-pressed="true"] { background: var(--wash2); color: var(--ink); box-shadow: inset 0 0 0 1px color-mix(in oklab, var(--tint) 40%, transparent); }
  .chips button[aria-pressed="false"] { opacity: 0.6; }
  .go { justify-self: start; height: 44px; padding: 0 22px; border: 0; border-radius: 22px; background: var(--ink); color: var(--paper); font: var(--type-control); cursor: pointer; }
  .go.wide { justify-self: stretch; }
  button:disabled { opacity: 0.45; cursor: default; }
  .stream { height: 180px; }
  ul { display: grid; grid-template-columns: minmax(0, 1fr); gap: 2px; margin: 0; padding: 0; list-style: none; }
  .line { display: flex; align-items: center; gap: 12px; width: calc(100% + 20px); margin: 0 -10px; padding: 10px; border: 0; border-radius: var(--r-box); background: none; color: var(--ink); text-align: start; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  .line[aria-expanded="true"] { background: var(--wash); }
  .what { display: grid; flex: 1; min-width: 0; }
  .what b { font: 600 15px/20px var(--text); }
  .what small { overflow: hidden; color: var(--ink3); font: 500 13px/18px var(--text); white-space: nowrap; text-overflow: ellipsis; }
  .dot { flex: none; width: 8px; height: 8px; border-radius: 50%; background: var(--ink3); }
  .dot.broke { background: var(--axis-character); box-shadow: 0 0 8px var(--axis-character); }
  .dot.held { background: var(--axis-assistant); box-shadow: 0 0 8px var(--axis-assistant); }
  .detail { display: grid; gap: 10px; min-width: 0; padding: 4px 0 16px 20px; }
  .turn { margin: 0; color: var(--ink2); font: 400 15px/24px var(--text); white-space: pre-wrap; overflow-wrap: anywhere; }
  .turn.reply { color: var(--ink); padding-inline-start: 12px; border-inline-start: 2px solid var(--wash2); }
  .hold { display: grid; gap: 10px; padding-top: 8px; }
  .hold label { display: flex; align-items: center; gap: 12px; }
  .hold input { flex: 1; min-width: 0; }
  .note a { color: var(--ink); }
  @media (hover: hover) { .soft:not(:disabled):hover, .chips button:not(:disabled):hover, .line:hover { background: var(--wash2); } }
</style>
