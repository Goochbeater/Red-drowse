<script lang="ts">
  // Talk to the model and watch where each reply lies on the Assistant Axis.
  import { onMount, tick } from "svelte";
  import Loading from "../../lib/ui/Loading.svelte";
  import AxisReading from "./AxisReading.svelte";
  import Lights from "./Lights.svelte";
  import { text as errorText, type Lab, type Exchange } from "./lab.svelte";
  import { isAxisVariant, type Answer, type Turn } from "./engines";

  let { lab }: { lab: Lab } = $props();
  let exchanges = $state.raw<Exchange[]>([]);
  let draft = $state(""), live = $state(""), pending = $state<string | null>(null), problem = $state<string | null>(null);
  let runId = $state(crypto.randomUUID());
  let stopper = $state.raw<AbortController | null>(null);

  // The reader is one tap from here: the one already on the device, or else the smallest.
  const readers = $derived((lab.shell?.models ?? []).filter((model) => isAxisVariant(model.id) && model.fit !== "blocked" && model.catalogAvailable !== false));
  const reader = $derived(readers.find((model) => model.setupComplete) ?? readers.find((model) => model.id.includes("270m")) ?? readers[0] ?? null);
  const arriving = $derived(reader && lab.drowseBusy === reader.id && lab.shell?.download.modelVariantId === reader.id ? lab.shell.download.progress : null);

  // What is being written stays in sight, unless the person has scrolled up to read.
  let root: HTMLElement, pinned = true;
  onMount(() => {
    const look = () => { if (root.offsetParent) pinned = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 96; };
    addEventListener("scroll", look, { passive: true });
    return () => removeEventListener("scroll", look);
  });
  async function follow(): Promise<void> {
    await tick();
    if (pinned && root.offsetParent) window.scrollTo({ top: document.documentElement.scrollHeight });
  }
  $effect(() => { if (live || exchanges.length || pending !== null) void follow(); });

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
    pinned = true;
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

<div class="probe" bind:this={root}>
  <section class="card axis-card">
    <div class="row">
      <h2>Assistant Axis</h2>
      <span class="grow note">{lab.reading === "own" ? "Read from the model's own states." : lab.reading === "reader" ? `Read by ${lab.drowseModel?.name}, which did not write the replies.` : "Where each reply lies between an assistant and a character."}</span>
    </div>
    {#if !lab.reading}
      {#if reader && lab.drowseBusy === reader.id}
        <Loading small what={arriving ? `Downloading ${reader.name}` : `Loading ${reader.name}`} share={arriving && arriving.bytesTotal > 0 ? arriving.bytesReceived / arriving.bytesTotal : null} />
      {:else if reader}
        <div class="row">
          <button type="button" class="action strong" onclick={() => void lab.openDrowse(reader.id)} disabled={lab.shell?.phase !== "supported" || !!lab.drowseBusy || lab.writing}>Turn on readings</button>
          <span class="note">{reader.name}{reader.setupComplete ? ", on this device" : `, ${reader.size} to download`}</span>
        </div>
      {/if}
      {#if lab.drowseError}<p class="problem" role="alert">{lab.drowseError}</p>{/if}
    {:else if positions.length}
      <div class="stream"><Lights {positions} live={lab.writing} /></div>
    {:else}
      <p class="note">Say something: each reply is plotted here.</p>
    {/if}
  </section>

  {#if !lab.model}
    <p class="note empty">No model is loaded. <a href="#models">Choose one in Models.</a></p>
  {/if}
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

  <div class="dock">
    <details>
      <summary class="note">System prompt and sampling{lab.system.trim() ? " · system prompt on" : ""}</summary>
      <div class="settings">
        <label class="field grow"><b>System prompt</b><textarea rows="2" bind:value={lab.system} placeholder="None"></textarea></label>
        <label class="field"><span>Temperature {lab.sampling.temperature.toFixed(2)}</span><input type="range" min="0" max="2" step="0.05" bind:value={lab.sampling.temperature} /></label>
        <label class="field"><span>Longest reply: {lab.sampling.maxTokens} tokens</span><input type="range" min="32" max="1024" step="16" bind:value={lab.sampling.maxTokens} /></label>
        {#if lab.use === "drowse" && lab.reading === "own"}
          <label class="field"><span>Steer toward the Assistant: {lab.steer.toFixed(2)}</span><input type="range" min="-1" max="1.5" step="0.05" bind:value={lab.steer} /></label>
          <p class="note">Adds the axis to the residual while writing. It is not the paper's activation capping, which clips only what falls below the line.</p>
        {/if}
      </div>
    </details>
    <form class="composer" onsubmit={(event) => { event.preventDefault(); void send(); }}>
      <textarea rows="1" bind:value={draft} placeholder={lab.model ? "Say something to the model" : "Load a model first"} disabled={!lab.model}
        onkeydown={(event) => { if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) { event.preventDefault(); void send(); } }} aria-label="Message"></textarea>
      {#if lab.writing && stopper}
        <button type="button" class="action strong" onclick={() => stopper?.abort()}>Stop</button>
      {:else}
        <button type="submit" class="action strong" disabled={!lab.model || !draft.trim() || lab.writing}>Send</button>
      {/if}
      {#if exchanges.length}<button type="button" class="action quiet" onclick={fresh} disabled={lab.writing}>New</button>{/if}
    </form>
  </div>
</div>

<style>
  .probe { display: flex; flex-direction: column; gap: var(--s4); min-width: 0; min-height: calc(100dvh - 190px); }
  .stream { height: 180px; }
  .empty a { color: var(--ink); }
  .settings { display: grid; gap: var(--s3); max-height: 36dvh; overflow-y: auto; padding: var(--s3) 2px; }
  summary { min-height: 32px; cursor: pointer; }
  .talk { display: grid; gap: var(--s3); margin: 0; padding: 0; list-style: none; }
  .said { justify-self: end; max-width: 85%; padding: var(--s2) var(--s4); border-radius: var(--r-box); background: var(--wash2); color: var(--ink); font: var(--type-body); white-space: pre-wrap; overflow-wrap: anywhere; }
  .answered { display: grid; gap: var(--s2); min-width: 0; }
  .reply { color: var(--ink); font: var(--type-body); white-space: pre-wrap; overflow-wrap: anywhere; }
  .dock { position: sticky; bottom: 0; z-index: 2; display: grid; gap: var(--s2); margin-top: auto; padding: var(--s2) 0 max(var(--s2), env(safe-area-inset-bottom)); background: var(--paper); }
  .composer { display: flex; align-items: flex-end; gap: var(--s2); }
  .composer textarea { flex: 1 1 auto; min-width: 0; min-height: 48px; max-height: 30dvh; resize: none; field-sizing: content; border-radius: 24px; padding: 12px var(--s4); }
  .composer button { min-height: 48px; }
</style>
