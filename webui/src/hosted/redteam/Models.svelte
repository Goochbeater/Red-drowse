<script lang="ts">
  // What runs: the phone's own LiteRT-LM models (as AI Edge Gallery runs them), and the Drowse model that reads replies.
  import { tick } from "svelte";
  import { Segmented } from "@stdlogits/logprob";
  import Loading from "../../lib/ui/Loading.svelte";
  import { isAxisVariant } from "./engines";
  import { type Lab } from "./lab.svelte";
  import type { NativeModel, SpeedRun } from "./native";

  let { lab }: { lab: Lab } = $props();
  let token = $state("");
  let tokenFor = $state<string | null>(null);
  let field = $state<HTMLInputElement | null>(null);
  let backend = $state<"auto" | "gpu" | "cpu">("auto");
  let context = $state("4096");
  let loading = $state<string | null>(null);
  const gb = (bytes: number) => bytes >= 1e9 ? `${(bytes / 1e9).toFixed(2)} GB` : `${Math.round(bytes / 1e6)} MB`;

  const BACKENDS = [{ value: "auto" as const, label: "Auto" }, { value: "gpu" as const, label: "GPU" }, { value: "cpu" as const, label: "CPU" }];
  const CONTEXTS = [{ value: "1024", label: "1K" }, { value: "2048", label: "2K" }, { value: "4096", label: "4K" }, { value: "8192", label: "8K" }];

  const drowseModels = $derived(
    (lab.shell?.models ?? []).filter((model) => model.catalogAvailable !== false && model.modelType !== "base")
      .sort((a, b) => (isAxisVariant(a.id) ? 0 : 1) - (isAxisVariant(b.id) ? 0 : 1)),
  );
  const busy = $derived(!!lab.nativeBusy || lab.writing);
  const percent = (received: number, total: number) => (total > 0 ? Math.min(100, (100 * received) / total) : 0);
  const way = (run: { backend: string; draft?: boolean }) => `${run.backend.toUpperCase()}${run.draft ? " with drafter" : ""}`;
  const inUse = (run: SpeedRun) => lab.status?.loaded?.backend === run.backend && !!lab.status.loaded.draft === run.draft;

  async function load(id: string, on = backend, again = false): Promise<void> {
    loading = id;
    try { await lab.load(id, on, Number(context), again); }
    finally { loading = null; }
  }

  async function download(model: NativeModel): Promise<void> {
    if (model.gated && !token.trim()) {
      tokenFor = model.id;
      await tick();
      field?.focus();
      return;
    }
    await lab.download(model.id, model.gated ? token.trim() : undefined);
  }
</script>

<div class="models">
  {#if lab.bridge}
    <section class="card">
      <h2>On the phone (LiteRT-LM)</h2>
      {#if lab.device}
        <p class="note">{lab.device.manufacturer} {lab.device.model} · {lab.device.soc} · {lab.device.cores} cores · {gb(lab.device.ramFree)} of {gb(lab.device.ram)} memory free · {gb(lab.device.storageFree)} storage free{lab.device.thermal && lab.device.thermal !== "none" && lab.device.thermal !== "no throttling" ? ` · running hot: ${lab.device.thermal}` : ""}</p>
      {/if}
      <div class="row">
        <div class="field"><span>Run on</span><Segmented label="Run on" options={BACKENDS} value={backend} onchange={(to) => { backend = to as typeof backend; }} /></div>
        <div class="field"><span>Context</span><Segmented label="Context length in tokens" options={CONTEXTS} value={context} onchange={(to) => { context = to; }} /></div>
      </div>
      {#if lab.nativeBusy}<Loading small what={lab.nativeBusy} share={null} note={lab.nativeBusy.startsWith("Measuring") ? "Done once for each model, to find how this phone runs it fastest." : ""} />{/if}
      {#if lab.nativeError}<p class="problem" role="alert">{lab.nativeError}</p>{/if}
      {#if lab.status?.loaded}
        {@const loaded = lab.status.loaded}
        <div class="row">
          <p class="grow running"><b>{loaded.name}</b> is running on the {way(loaded)}, {loaded.contextTokens} tokens of context.</p>
          <button type="button" class="action" onclick={() => void lab.unload()} disabled={busy}>Unload</button>
        </div>
        {#if loaded.measured}
          <ul class="speeds" aria-label="Measured on this phone">
            {#each loaded.measured as run (way(run))}
              <li class="row">
                <span class="grow note">
                  <b>{way(run)}</b>
                  {#if run.tokensPerSecond === null}did not run{run.error ? `: ${run.error.slice(0, 160)}` : ""}
                  {:else}{run.tokensPerSecond.toFixed(1)} tokens a second{run.firstTokenMs === null ? "" : `, first after ${(run.firstTokenMs / 1000).toFixed(2)} s`}{/if}
                </span>
                {#if inUse(run)}<span class="chip good">in use</span>
                {:else if run.tokensPerSecond !== null && !run.draft}<button type="button" class="action" onclick={() => void load(loaded.id, run.backend)} disabled={busy}>Use {way(run)}</button>{/if}
              </li>
            {/each}
          </ul>
          <div class="row"><button type="button" class="action quiet" onclick={() => void load(loaded.id, "auto", true)} disabled={busy}>Measure again</button></div>
        {/if}
      {/if}

      <ul class="list">
        {#each lab.models as model (model.id)}
          {@const moving = lab.progress[model.id] && !["done", "failed"].includes(lab.progress[model.id].state) ? lab.progress[model.id] : model.downloading}
          <li>
            <div class="row">
              <div class="grow">
                <b>{model.name}</b> <span class="note">{gb(model.size)}{model.license ? ` · ${model.license}` : ""}{model.imported ? " · imported" : model.found ? ` · found in ${model.found}` : ""}</span>
                {#if model.about}<p class="note">{model.about}</p>{/if}
              </div>
              {#if moving}
                <button type="button" class="action" onclick={() => void lab.bridge!.call("models.cancel", { id: model.id }).then(() => lab.refreshModels())}>Cancel</button>
              {:else if model.installed}
                <button type="button" class="action strong" onclick={() => void load(model.id)} disabled={busy || lab.status?.loaded?.id === model.id}>{lab.status?.loaded?.id === model.id ? "Loaded" : loading === model.id ? "Loading" : "Load"}</button>
                <button type="button" class="action quiet" onclick={() => { if (confirm(model.found ? `Take ${model.name} off the list? The file stays in ${model.found}.` : `Delete ${model.name} from this phone?`)) void lab.remove(model.id); }} disabled={busy}>{model.found ? "Remove" : "Delete"}</button>
              {:else}
                <button type="button" class="action strong" onclick={() => void download(model)} disabled={busy}>Download</button>
              {/if}
            </div>
            {#if moving}
              <Loading small what={moving.state === "verifying" ? "Checking the file" : moving.state === "waiting" ? "Waiting for the network" : "Downloading"} share={moving.state === "downloading" && moving.total > 0 ? moving.received / moving.total : null} much="{gb(moving.received)} of {gb(moving.total)}" />
            {:else if model.gated && !model.installed}
              {#if tokenFor === model.id || token}
                <div class="gate">
                  <p class="note">Google asks you to accept this model's license first. <a href="https://huggingface.co/{model.repo}">1. Accept it on Hugging Face</a>, then <a href="https://huggingface.co/settings/tokens">2. make a read token</a> and paste it here. It goes only to huggingface.co and is not saved.</p>
                  <input type="password" bind:this={field} bind:value={token} autocomplete="off" spellcheck="false" placeholder="hf_…" aria-label="Hugging Face read token" />
                </div>
              {:else}
                <p class="note">Needs a free Hugging Face token. To read the axis you don't need this one: the Reader below is the same model, with no sign-in.</p>
              {/if}
            {/if}
          </li>
        {/each}
      </ul>
      <div class="row"><button type="button" class="action" onclick={() => void lab.searchModels()} disabled={busy}>Find models on this phone</button><button type="button" class="action" onclick={() => void lab.importModel()} disabled={busy}>Import a .litertlm file</button></div>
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
    {#if lab.shell?.phase === "checking" || lab.shell?.phase === "idle"}<Loading small what="Checking this device" share={null} />{/if}
    {#if lab.shell?.phase === "unsupported"}<p class="problem">{lab.shell.headline}: {lab.shell.detail}</p>{/if}
    <ul class="list">
      {#each drowseModels as model (model.id)}
        {@const opening = lab.drowseBusy === model.id}
        {@const progress = lab.shell?.download.modelVariantId === model.id ? lab.shell.download.progress : null}
        <li>
          <div class="row">
            <div class="grow">
              <b>{model.name}</b> <span class="note">{model.size}{model.setupComplete ? " · on this device" : ""}{isAxisVariant(model.id) ? " · has an axis" : ""}</span>
              {#if model.fit === "blocked" || model.fit === "uncertain"}<p class="note">{model.reason}</p>{/if}
            </div>
            <button type="button" class="action" class:strong={!!isAxisVariant(model.id)} onclick={() => void lab.openDrowse(model.id)} disabled={lab.shell?.phase !== "supported" || model.fit === "blocked" || !!lab.drowseBusy || lab.writing || lab.drowseModel?.id === model.id}>
              {lab.drowseModel?.id === model.id ? "Loaded" : opening ? "Working" : model.setupComplete ? "Load" : "Download and load"}
            </button>
          </div>
          {#if opening}
            {#if progress && progress.bytesReceived < progress.bytesTotal}
              <Loading small what="Downloading" share={progress.bytesReceived / progress.bytesTotal} much="{gb(progress.bytesReceived)} of {gb(progress.bytesTotal)}" />
            {:else}
              <Loading small what={lab.shell?.runtime.phase === "loading" ? "Loading into the GPU" : "Preparing"} share={null} />
            {/if}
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
  .speeds { display: grid; gap: var(--s2); margin: 0; padding: 0; list-style: none; }
  .speeds b, .running b { color: var(--ink); }
  .running { color: var(--ink2); font: var(--type-small); }
  .list b { color: var(--ink); font: var(--type-label); }
  .gate { display: grid; gap: var(--s2); }
  .gate a { color: var(--ink); }
</style>
