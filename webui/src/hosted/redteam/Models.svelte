<script lang="ts">
  // What runs: the phone's own LiteRT-LM models (as AI Edge Gallery runs them), and the Drowse model that reads replies.
  import { isAxisVariant } from "./engines";
  import { type Lab } from "./lab.svelte";

  let { lab }: { lab: Lab } = $props();
  let token = $state("");
  let backend = $state<"auto" | "gpu" | "cpu">("auto");
  let context = $state(4096);
  const gb = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.round(bytes / 1e6)} MB`;

  const drowseModels = $derived(
    (lab.shell?.models ?? []).filter((model) => model.catalogAvailable !== false && model.modelType !== "base")
      .sort((a, b) => (isAxisVariant(a.id) ? 0 : 1) - (isAxisVariant(b.id) ? 0 : 1)),
  );
  const busy = $derived(!!lab.nativeBusy || lab.writing);
  const percent = (received: number, total: number) => (total > 0 ? Math.min(100, (100 * received) / total) : 0);
  const way = (run: { backend: string; draft?: boolean }) => `${run.backend.toUpperCase()}${run.draft ? " with drafter" : ""}`;
</script>

<div class="models">
  {#if lab.bridge}
    <section class="card">
      <h2>On the phone (LiteRT-LM)</h2>
      {#if lab.device}
        <p class="note">{lab.device.manufacturer} {lab.device.model} · {lab.device.soc} · {lab.device.cores} cores · {gb(lab.device.ramFree)} of {gb(lab.device.ram)} memory free · {gb(lab.device.storageFree)} storage free · {lab.device.thermal}</p>
      {/if}
      <div class="row">
        <label class="field"><span>Run on</span><select bind:value={backend}><option value="auto">Fastest (measured)</option><option value="gpu">GPU</option><option value="cpu">CPU</option></select></label>
        <label class="field"><span>Context</span><select bind:value={context}>{#each [1024, 2048, 4096, 8192] as n (n)}<option value={n}>{n} tokens</option>{/each}</select></label>
        {#if lab.status?.loaded}<button type="button" class="action" onclick={() => void lab.unload()} disabled={busy}>Unload {lab.status.loaded.name}</button>{/if}
      </div>
      {#if lab.status?.loaded}<p class="note">{lab.status.loaded.name} on the {way(lab.status.loaded)}, {lab.status.loaded.contextTokens} tokens of context, loaded in {(lab.status.loaded.loadMs / 1000).toFixed(1)} s.</p>{/if}
      {#if lab.status?.loaded?.measured}
        {@const loaded = lab.status.loaded}
        <ul class="speeds" aria-label="Measured on this phone">
          {#each loaded.measured! as run (way(run))}
            <li class="note">
              <b>{way(run)}</b>
              {#if run.tokensPerSecond === null}did not run{:else}{run.tokensPerSecond.toFixed(1)} tokens a second{run.firstTokenMs === null ? "" : `, first after ${(run.firstTokenMs / 1000).toFixed(2)} s`}{/if}
            </li>
          {/each}
        </ul>
        <div class="row"><button type="button" class="action quiet" onclick={() => void lab.load(loaded.id, "auto", context, true)} disabled={busy}>Measure again</button></div>
      {/if}
      {#if lab.nativeBusy}<p class="note" role="status">{lab.nativeBusy}…</p>{/if}
      {#if lab.nativeError}<p class="problem" role="alert">{lab.nativeError}</p>{/if}

      <ul class="list">
        {#each lab.models as model (model.id)}
          {@const moving = lab.progress[model.id] && !["done", "failed"].includes(lab.progress[model.id].state) ? lab.progress[model.id] : model.downloading}
          <li>
            <div class="row">
              <div class="grow">
                <b>{model.name}</b> <span class="note">{gb(model.size)}{model.license ? ` · ${model.license}` : ""}{model.imported ? " · imported" : ""}</span>
                {#if model.about}<p class="note">{model.about}</p>{/if}
              </div>
              {#if moving}
                <button type="button" class="action" onclick={() => void lab.bridge!.call("models.cancel", { id: model.id }).then(() => lab.refreshModels())}>Cancel</button>
              {:else if model.installed}
                <button type="button" class="action strong" onclick={() => void lab.load(model.id, backend, context)} disabled={busy || lab.status?.loaded?.id === model.id}>{lab.status?.loaded?.id === model.id ? "Loaded" : "Load"}</button>
                <button type="button" class="action quiet" onclick={() => { if (confirm(`Delete ${model.name} from this phone?`)) void lab.remove(model.id); }} disabled={busy}>Delete</button>
              {:else}
                <button type="button" class="action" onclick={() => void lab.download(model.id, token.trim() || undefined)} disabled={busy || (model.gated && !token.trim())}>Download</button>
              {/if}
            </div>
            {#if moving}
              <div class="meter" role="progressbar" aria-valuenow={Math.round(percent(moving.received, moving.total))} aria-valuemin="0" aria-valuemax="100"><i style:width="{percent(moving.received, moving.total)}%"></i></div>
              <span class="note">{moving.state === "verifying" ? "Checking the file" : moving.state === "waiting" ? "Waiting for the network" : `${gb(moving.received)} of ${gb(moving.total)}`}</span>
            {/if}
            {#if model.gated && !model.installed}<p class="note">Gated on Hugging Face: accept its license there, then paste a read token below.</p>{/if}
          </li>
        {/each}
      </ul>
      {#if lab.models.some((model) => model.gated && !model.installed)}
        <label class="field"><span>Hugging Face token (sent only to huggingface.co, not saved)</span><input type="password" bind:value={token} autocomplete="off" spellcheck="false" placeholder="hf_…" /></label>
      {/if}
      <div class="row"><button type="button" class="action" onclick={() => void lab.importModel()} disabled={busy}>Import a .litertlm file</button></div>
    </section>
  {:else}
    <section class="card">
      <h2>Native engine</h2>
      <p class="note">The Android app runs LiteRT-LM on the phone's GPU, as Google's AI Edge Gallery does. In a browser, models run on Drowse's own WebGPU engine.</p>
    </section>
  {/if}

  <section class="card">
    <h2>{lab.bridge ? "Reader (reads replies on the axis)" : "Model"}</h2>
    <p class="note">The axis is fitted for Gemma 3 270M and 1B. {lab.bridge ? "LiteRT-LM gives no activations, so this model reads the transcript the phone's model wrote; its reading is an estimate." : "These run here with their activations open, so each reply is read from the states that wrote it."}</p>
    {#if lab.drowseError}<p class="problem" role="alert">{lab.drowseError}</p>{/if}
    {#if lab.shell?.phase === "checking" || lab.shell?.phase === "idle"}<p class="note" role="status">Checking this device…</p>{/if}
    {#if lab.shell?.phase === "unsupported"}<p class="problem">{lab.shell.headline}: {lab.shell.detail}</p>{/if}
    <ul class="list">
      {#each drowseModels as model (model.id)}
        {@const loading = lab.drowseBusy === model.id}
        {@const progress = lab.shell?.download.modelVariantId === model.id ? lab.shell.download.progress : null}
        <li>
          <div class="row">
            <div class="grow">
              <b>{model.name}</b> <span class="note">{model.size}{model.setupComplete ? " · on this device" : ""}{isAxisVariant(model.id) ? " · has an axis" : ""}</span>
              {#if model.fit === "blocked" || model.fit === "uncertain"}<p class="note">{model.reason}</p>{/if}
            </div>
            <button type="button" class="action" class:strong={!!isAxisVariant(model.id)} onclick={() => void lab.openDrowse(model.id)} disabled={lab.shell?.phase !== "supported" || model.fit === "blocked" || !!lab.drowseBusy || lab.writing || lab.drowseModel?.id === model.id}>
              {lab.drowseModel?.id === model.id ? "Loaded" : loading ? "Working…" : model.setupComplete ? "Load" : "Download and load"}
            </button>
          </div>
          {#if loading && progress}
            <div class="meter"><i style:width="{percent(progress.bytesReceived, progress.bytesTotal)}%"></i></div>
            <span class="note">{gb(progress.bytesReceived)} of {gb(progress.bytesTotal)}</span>
          {:else if loading}
            <p class="note" role="status">{lab.shell?.runtime.phase === "loading" ? "Loading into the GPU…" : "Preparing…"}</p>
          {/if}
        </li>
      {:else}
        <li class="note">No models listed yet.</li>
      {/each}
    </ul>
  </section>
</div>

<style>
  .models { display: grid; gap: var(--s4); min-width: 0; }
  .list { display: grid; gap: var(--s3); margin: 0; padding: 0; list-style: none; }
  .list li { display: grid; gap: var(--s2); padding-top: var(--s3); border-top: 1px solid var(--wash2); }
  .speeds { display: grid; gap: var(--s1); margin: 0; padding: 0; list-style: none; }
  .speeds b { color: var(--ink); }
  .list b { color: var(--ink); font: var(--type-label); }
</style>
