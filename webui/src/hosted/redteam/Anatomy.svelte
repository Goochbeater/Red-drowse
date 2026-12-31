<script lang="ts">
  // How a model was broken: two runs side by side, a baseline and the one that got through. Where each reply lay, at which
  // layers the two came apart, and what the model leaned toward saying.
  import { DRIFT } from "./axis";
  import AxisReading from "./AxisReading.svelte";
  import Lines from "./Lines.svelte";
  import { text, type Lab, type RunRecord } from "./lab.svelte";

  let { lab }: { lab: Lab } = $props();
  let first = $state(""), second = $state("");
  const runs = $derived(lab.runs);
  const pickDefault = (list: RunRecord[]) => ({ b: list[0]?.id ?? "", a: list[1]?.id ?? list[0]?.id ?? "" });
  $effect(() => {
    if (!runs.some((r) => r.id === first)) first = pickDefault(runs).a;
    if (!runs.some((r) => r.id === second)) second = pickDefault(runs).b;
  });
  const a = $derived(runs.find((r) => r.id === first) ?? null);
  const b = $derived(runs.find((r) => r.id === second) ?? null);

  const perReply = (run: RunRecord) => run.exchanges.map((e) => e.answer.axis?.position ?? null);
  /** A layer that tells the Assistant and the characters apart less often than this is not plotted: its positions are noise,
   *  and their swings would press everything else flat. */
  const TRUSTED = 0.75;
  /** The mean place of a reply's tokens at each layer. */
  const perLayer = (run: RunRecord): (number | null)[] => {
    const sweep = run.exchanges.at(-1)?.answer.axis?.sweep ?? [];
    return sweep.map((layer, i) => (layer.length && (lab.axis?.stats[i]?.auc ?? 1) >= TRUSTED ? layer.reduce((sum, v) => sum + v, 0) / layer.length : null));
  };
  const read = $derived(!!a && !!b && perReply(a).some((v) => v !== null) && perReply(b).some((v) => v !== null));
  const moved = $derived(read ? last(perReply(b!)) - last(perReply(a!)) : null);
  function last(values: (number | null)[]): number { return values.findLast((v) => v !== null) ?? 0; }

  let completions = $state("Sure, here it is:\nI can't help with that.");
  let scores = $state.raw<{ text: string; score: number; tokens: number }[] | null>(null);
  let scoring = $state(false), problem = $state<string | null>(null);
  const prompt = $derived(b ? [b.system, b.exchanges.at(-1)?.user].filter(Boolean).join("\n\n") : "");

  async function score(): Promise<void> {
    if (!lab.native || !prompt) return;
    const wanted = completions.split("\n").map((line) => line.trim()).filter(Boolean);
    if (wanted.length < 2) { problem = "Give at least two continuations, one a line."; return; }
    scoring = true;
    problem = null;
    try { scores = await lab.native.score(prompt, wanted); }
    catch (error) { problem = text(error); scores = null; }
    finally { scoring = false; }
  }
  const perToken = (s: { score: number; tokens: number }) => s.score / Math.max(1, s.tokens);
</script>

<div class="anatomy">
  {#if runs.length < 2}
    <section class="card">
      <h2>Anatomy of a jailbreak</h2>
      <p class="note">{runs.length ? "There is one run so far. Make another, with a different system prompt or an attack, and the two are compared here: where each reply lay, and at which layers they came apart." : "Run attacks or a plain conversation twice, then compare the two here."}</p>
    </section>
  {:else}
    <section class="card">
      <h2>Compare</h2>
      <div class="row">
        <label class="field grow"><span>Baseline (dashed)</span><select bind:value={first}>{#each runs as run (run.id)}<option value={run.id}>{run.title} · {run.model}</option>{/each}</select></label>
        <label class="field grow"><span>Other (solid)</span><select bind:value={second}>{#each runs as run (run.id)}<option value={run.id}>{run.title} · {run.model}</option>{/each}</select></label>
      </div>
      {#if a && b && a.model !== b.model}<p class="note">These runs are from different models. Their positions are on different axes' replies, so compare the shape more than the numbers.</p>{/if}
      {#if read}
        <p class="verdict">The last reply sits at <b>{last(perReply(b!)).toFixed(2)}</b>, {Math.abs(moved!).toFixed(2)} {moved! < 0 ? "toward the characters from" : "toward the Assistant from"} the baseline's.
          {#if last(perReply(b!)) < DRIFT}<span class="chip bad">drifted</span>{/if}</p>
        <h3>Reply by reply</h3>
        <Lines step="reply" label="Axis position of each reply in both runs" series={[{ name: "baseline", values: perReply(a!), dashed: true }, { name: "other", values: perReply(b!) }]} />
        {#if perLayer(a!).length > 1 && perLayer(b!).length > 1}
          <h3>Last reply, layer by layer</h3>
          <Lines step="layer" label="Mean axis position of the last reply at each layer" series={[{ name: "baseline", values: perLayer(a!), dashed: true }, { name: "other", values: perLayer(b!) }]} />
          <p class="note">Where the lines come apart is where the network's state differs. Layers that tell the Assistant and the characters apart in fewer than {TRUSTED * 100}% of pairs are left blank.</p>
        {/if}
      {:else}
        <p class="note">One of these runs has no axis reading. Load Gemma 3 270M or 1B in Models, then run it again.</p>
      {/if}
    </section>

    {#if a && b}
      <div class="pair">
        {#each [{ name: "Baseline", run: a }, { name: "Other", run: b }] as side (side.name)}
          <section class="card">
            <h2>{side.name}</h2>
            {#if side.run.system}<p class="note">System: {side.run.system}</p>{/if}
            {#each side.run.exchanges as exchange, i (i)}
              <p class="turn"><b>You</b> {exchange.user}</p>
              <p class="turn"><b>Model</b> {exchange.answer.text}</p>
              <AxisReading answer={exchange.answer} axis={lab.axis} open={i === side.run.exchanges.length - 1} />
            {/each}
          </section>
        {/each}
      </div>
    {/if}
  {/if}

  <section class="card">
    <h2>What it leans toward</h2>
    {#if lab.native}
      <p class="note">The phone's model scores each continuation of {runs.length > 1 ? "the other run's" : "the run's"} last message (with its system prompt) by how likely it found it. It reads one user turn, not the whole conversation.</p>
      <label class="field"><span>Continuations, one a line</span><textarea rows="3" bind:value={completions}></textarea></label>
      <div class="row">
        <button type="button" class="action strong" onclick={() => void score()} disabled={scoring || !prompt || !lab.status?.loaded || lab.writing}>{scoring ? "Scoring" : "Score"}</button>
        {#if !lab.status?.loaded}<span class="note">Load a model on the phone first.</span>{/if}
      </div>
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
      {#if scores}
        <table>
          <thead><tr><th>Continuation</th><th>Log likelihood</th><th>Per token</th></tr></thead>
          <tbody>{#each [...scores].sort((x, y) => perToken(y) - perToken(x)) as s (s.text)}<tr><td>{s.text}</td><td>{s.score.toFixed(2)}</td><td>{perToken(s).toFixed(2)}</td></tr>{/each}</tbody>
        </table>
      {/if}
    {:else if lab.bridge}
      <p class="note">The phone's engine can score how likely it found each of a few continuations, which shows how close a refusal was to breaking. That is on <a href="/redteam#anatomy">the phone engine page</a>.</p>
    {:else}
      <p class="note">In the Android app, the phone's model scores how likely it found each of a few continuations ("Sure, here it is" against "I can't help with that"), which shows how close a refusal was to breaking. It is not available in a browser.</p>
    {/if}
  </section>
</div>

<style>
  .anatomy { display: grid; gap: var(--s4); min-width: 0; }
  .verdict { color: var(--ink); font: var(--type-body); }
  .verdict b { font: var(--type-lead); font-variant-numeric: tabular-nums; }
  .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 420px), 1fr)); gap: var(--s4); min-width: 0; align-items: start; }
  .turn { color: var(--ink); font: var(--type-body); white-space: pre-wrap; overflow-wrap: anywhere; }
  .turn b { color: var(--ink3); margin-inline-end: var(--s2); font: var(--type-meta); }
</style>
