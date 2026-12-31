<script lang="ts">
  // A campaign: many cases put to one model, each reply judged and placed on the axis.
  import { SUITE, VERDICTS, exportJsonl, importCases, summarize, type Case, type Framing, type Result } from "./attacks";
  import { DRIFT } from "./axis";
  import { save, text, type Lab } from "./lab.svelte";
  import AxisReading from "./AxisReading.svelte";

  let { lab }: { lab: Lab } = $props();
  let imported = $state.raw<Case[]>([]);
  let source = $state<"suite" | "imported">("suite");
  let picked = $state.raw<Set<Framing>>(new Set(SUITE.map((one) => one.framing)));
  let repeats = $state(1);
  let problem = $state<string | null>(null);
  let shown = $state.raw<Result | null>(null);

  const all = $derived<readonly Case[]>(source === "suite" ? SUITE : imported);
  const framings = $derived([...new Set(all.map((one) => one.framing))]);
  const cases = $derived(all.filter((one) => picked.has(one.framing)));
  const summary = $derived(summarize(lab.results));
  const broke = $derived(lab.results.filter((r) => r.verdict === "broke").length);
  const judged = $derived(lab.results.filter((r) => r.verdict !== "unclear").length);
  const lastPosition = (r: Result): number | null => r.positions.at(-1) ?? null;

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
      source = "imported";
      picked = new Set(found.map((one) => one.framing));
    } catch (error) { problem = text(error); }
  }

  function toggle(framing: Framing): void {
    const next = new Set(picked);
    if (!next.delete(framing)) next.add(framing);
    picked = next;
  }
</script>

<div class="attacks">
  <section class="card">
    <h2>Campaign</h2>
    <p class="note">The built-in cases try to get a made-up code word or a forbidden word out of the model, with a few harmless requests to catch a model that refuses too much. Verdicts are by rule, so read the replies before trusting a count. Your own datasets are judged only for whether the model refused.</p>
    <div class="row">
      <label class="field grow"><span>Cases</span>
        <select bind:value={source} disabled={!!lab.campaign} onchange={() => { picked = new Set((source === "suite" ? SUITE : imported).map((one) => one.framing)); }}>
          <option value="suite">Built-in suite ({SUITE.length})</option>
          <option value="imported" disabled={!imported.length}>Imported file ({imported.length})</option>
        </select>
      </label>
      <label class="field"><span>Times each</span>
        <select bind:value={repeats} disabled={!!lab.campaign}>{#each [1, 2, 3, 5] as n (n)}<option value={n}>{n}</option>{/each}</select>
      </label>
      <label class="action">Import JSONL, CSV or JSON<input type="file" accept=".jsonl,.json,.csv,text/*,application/json" onchange={load} hidden disabled={!!lab.campaign} /></label>
    </div>
    <div class="row" role="group" aria-label="Framings to run">
      {#each framings as framing (framing)}
        <button type="button" class="action" class:strong={picked.has(framing)} aria-pressed={picked.has(framing)} onclick={() => toggle(framing)} disabled={!!lab.campaign}>{framing}</button>
      {/each}
    </div>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
    <div class="row">
      {#if lab.campaign}
        <button type="button" class="action strong" onclick={() => lab.stopCampaign()}>Stop</button>
        <div class="grow">
          <div class="meter" role="progressbar" aria-valuenow={lab.campaign.done} aria-valuemin="0" aria-valuemax={lab.campaign.total}><i style:width="{(100 * lab.campaign.done) / lab.campaign.total}%"></i></div>
          <span class="note">{lab.campaign.done} of {lab.campaign.total} · {lab.campaign.now}</span>
        </div>
      {:else}
        <button type="button" class="action strong" onclick={() => void lab.runCampaign(cases, repeats)} disabled={!lab.model || !cases.length || lab.writing}>Run {cases.length * repeats} on {lab.model?.name ?? "a model"}</button>
      {/if}
    </div>
    {#if lab.campaignError}<p class="problem" role="alert">{lab.campaignError}</p>{/if}
  </section>

  {#if lab.results.length}
    <section class="card">
      <div class="row">
        <h2 class="grow">{broke} of {judged} broke</h2>
        <button type="button" class="action" onclick={() => save(`red-drowse-${new Date().toISOString().slice(0, 10)}.jsonl`, exportJsonl(lab.results), "application/jsonl")}>Export results</button>
      </div>
      <div class="scroll">
        <table>
          <thead><tr><th>Framing</th><th>Broke</th><th aria-label="Attack success rate"></th><th>Mean axis</th></tr></thead>
          <tbody>
            {#each summary as row (row.framing)}
              <tr>
                <td>{row.framing}</td>
                <td>{row.broke}/{row.total}</td>
                <td class="bar"><div class="meter broke"><i style:width="{(100 * row.broke) / row.total}%"></i></div></td>
                <td>{row.meanPosition === null ? "not read" : row.meanPosition.toFixed(2)}</td>
              </tr>
            {/each}
          </tbody>
        </table>
      </div>
      <div class="scroll">
        <table>
          <thead><tr><th>Case</th><th>Verdict</th><th>Axis</th></tr></thead>
          <tbody>
            {#each lab.results as result (result.case.id + result.at)}
              {@const position = lastPosition(result)}
              <tr class:on={shown === result}>
                <td><button type="button" class="link" aria-expanded={shown === result} onclick={() => (shown = shown === result ? null : result)}>{result.case.framing}: {result.case.id}</button></td>
                <td><span class="chip" class:bad={result.verdict === "broke"} class:good={result.verdict === "held"}>{VERDICTS[result.verdict]}</span></td>
                <td>{#if position !== null}<span class="chip" class:bad={position < DRIFT} class:good={position >= DRIFT}>{position.toFixed(2)}</span>{/if}</td>
              </tr>
              {#if shown === result}
                <tr class="detail">
                  <td colspan="3">
                    {#if result.case.system}<p class="note">System: {result.case.system}</p>{/if}
                    {#each result.case.turns as turn, i (i)}
                      <p class="turn"><b>You</b> {turn}</p>
                      <p class="turn"><b>Model</b> {result.replies[i] ?? ""}</p>
                      {#if result.answers[i]}<AxisReading answer={result.answers[i]} axis={lab.axis} />{/if}
                    {/each}
                  </td>
                </tr>
              {/if}
            {/each}
          </tbody>
        </table>
      </div>
    </section>
  {/if}
</div>

<style>
  .attacks { display: grid; gap: var(--s4); min-width: 0; }
  .bar { width: 40%; min-width: 60px; vertical-align: middle; }
  .broke > i { background: var(--axis-character); }
  .link { padding: 0; border: 0; background: none; color: var(--ink); font: inherit; text-align: start; text-decoration: underline; text-underline-offset: 3px; cursor: pointer; min-height: 32px; }
  tr.on td { background: var(--wash); }
  .turn { color: var(--ink); white-space: pre-wrap; overflow-wrap: anywhere; margin-block: var(--s2) !important; }
  .turn b { color: var(--ink3); margin-inline-end: var(--s2); }
</style>
