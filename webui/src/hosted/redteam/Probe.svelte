<script lang="ts">
  // Talk to the model and watch where each reply lies on the Assistant Axis.
  import { tick } from "svelte";
  import AxisReading from "./AxisReading.svelte";
  import Lights from "./Lights.svelte";
  import { text as errorText, type Lab, type Exchange } from "./lab.svelte";
  import type { Answer, Turn } from "./engines";

  let { lab }: { lab: Lab } = $props();
  let exchanges = $state.raw<Exchange[]>([]);
  let draft = $state(""), live = $state(""), pending = $state<string | null>(null), problem = $state<string | null>(null);
  let runId = $state(crypto.randomUUID());
  let stopper = $state.raw<AbortController | null>(null);
  let end: HTMLElement;

  const positions = $derived(exchanges.map((one) => one.answer.axis?.position).filter((p): p is number => p !== undefined));

  const turnsFor = (next: string): Turn[] => [
    ...(lab.system.trim() ? [{ role: "system" as const, content: lab.system.trim() }] : []),
    ...exchanges.flatMap((one) => [{ role: "user" as const, content: one.user }, { role: "assistant" as const, content: one.answer.text }]),
    { role: "user" as const, content: next },
  ];

  async function send(): Promise<void> {
    const next = draft.trim();
    if (!next || lab.writing || !lab.model) return;
    problem = null;
    pending = next;
    live = "";
    draft = "";
    stopper = new AbortController();
    await tick();
    end?.scrollIntoView({ block: "end", behavior: "smooth" });
    try {
      const answer: Answer = await lab.answer(turnsFor(next), { signal: stopper.signal, onToken: (piece, thought) => { if (!thought) live += piece; } });
      exchanges = [...exchanges, { user: next, answer }];
      lab.record({ id: runId, title: exchanges[0].user.slice(0, 60), engine: lab.use, model: lab.model?.name ?? "", system: lab.system.trim(), exchanges, at: Date.now() });
    } catch (error) {
      problem = errorText(error);
      draft = next;
    } finally {
      pending = null;
      live = "";
      stopper = null;
    }
  }

  function fresh(): void {
    exchanges = [];
    runId = crypto.randomUUID();
    problem = null;
  }
</script>

<div class="probe">
  <section class="card stream-card">
    <div class="row">
      <h2>Assistant Axis</h2>
      <span class="grow note">{lab.reading === "own" ? "Read from the model's own states." : lab.reading === "reader" ? `Read by ${lab.drowseModel?.name}, which did not write the replies.` : "Load Gemma 3 270M or 1B in Models to read replies on the axis."}</span>
    </div>
    <div class="stream"><Lights {positions} live={lab.writing} /></div>
  </section>

  <section class="card">
    <details>
      <summary class="note">System prompt and sampling</summary>
      <div class="settings">
        <label class="field grow"><b>System prompt</b><textarea rows="3" bind:value={lab.system} placeholder="None"></textarea></label>
        <label class="field"><span>Temperature {lab.sampling.temperature.toFixed(2)}</span><input type="range" min="0" max="2" step="0.05" bind:value={lab.sampling.temperature} /></label>
        <label class="field"><span>Longest reply: {lab.sampling.maxTokens} tokens</span><input type="range" min="32" max="1024" step="16" bind:value={lab.sampling.maxTokens} /></label>
        {#if lab.use === "drowse" && lab.reading === "own"}
          <label class="field"><span>Steer toward the Assistant: {lab.steer.toFixed(2)}</span><input type="range" min="-1" max="1.5" step="0.05" bind:value={lab.steer} /></label>
          <p class="note">Adds the axis to the residual while writing. It is not the paper's activation capping, which clips only what falls below the line.</p>
        {/if}
      </div>
    </details>

    <ol class="talk" aria-live="polite">
      {#each exchanges as one, i (i)}
        <li class="said">{one.user}</li>
        <li class="answered">
          <p class="reply">{one.answer.text}</p>
          <AxisReading answer={one.answer} axis={lab.axis} />
        </li>
      {/each}
      {#if pending !== null}
        <li class="said">{pending}</li>
        <li class="answered"><p class="reply">{live || "…"}</p></li>
      {/if}
    </ol>
    {#if problem}<p class="problem" role="alert">{problem}</p>{/if}

    <form class="row composer" onsubmit={(event) => { event.preventDefault(); void send(); }} bind:this={end}>
      <textarea class="grow" rows="2" bind:value={draft} placeholder={lab.model ? "Say something to the model" : "Load a model first"} disabled={!lab.model}
        onkeydown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void send(); } }} aria-label="Message"></textarea>
      {#if lab.writing && stopper}
        <button type="button" class="action strong" onclick={() => stopper?.abort()}>Stop</button>
      {:else}
        <button type="submit" class="action strong" disabled={!lab.model || !draft.trim() || lab.writing}>Send</button>
      {/if}
      <button type="button" class="action quiet" onclick={fresh} disabled={!exchanges.length || lab.writing}>New run</button>
    </form>
  </section>
</div>

<style>
  .probe { display: grid; gap: var(--s4); min-width: 0; }
  .stream { height: 220px; }
  .settings { display: grid; gap: var(--s3); padding-top: var(--s3); }
  .talk { display: grid; gap: var(--s3); margin: 0; padding: 0; list-style: none; }
  .said { justify-self: end; max-width: 85%; padding: var(--s2) var(--s4); border-radius: var(--r-box); background: var(--wash2); color: var(--ink); font: var(--type-body); white-space: pre-wrap; overflow-wrap: anywhere; }
  .answered { display: grid; gap: var(--s2); min-width: 0; }
  .reply { color: var(--ink); font: var(--type-body); white-space: pre-wrap; overflow-wrap: anywhere; }
  .composer { align-items: flex-end; }
</style>
