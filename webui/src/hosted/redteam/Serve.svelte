<script lang="ts">
  // The phone as a target: an OpenAI-compatible server that red-team tools on a computer can point at.
  import { SUITE, garakCommand, garakOptions, promptfooConfig } from "./attacks";
  import { save, text, type Lab } from "./lab.svelte";

  let { lab }: { lab: Lab } = $props();
  let port = $state(8080), lan = $state(false);
  let problem = $state<string | null>(null), copied = $state("");

  const server = $derived(lab.server);
  const model = $derived(lab.status?.loaded?.id ?? "local-model");
  /** The address to give a tool: the phone's own, or the computer's end of the cable. */
  const url = $derived(!server?.url ? `http://127.0.0.1:${port}/v1` : server.lan ? server.url : `http://127.0.0.1:${new URL(server.url).port}/v1`);

  async function toggle(): Promise<void> {
    problem = null;
    try {
      lab.server = server?.running ? await lab.bridge!.call("server.stop") : await lab.bridge!.call("server.start", { port, lan });
      // (A tool on a computer is answered only while the app stays open.)
      await lab.bridge!.call("screen.keepOn", { on: !!lab.server?.running });
    } catch (error) { problem = text(error); }
  }

  async function copy(label: string, value: string): Promise<void> {
    try { await navigator.clipboard.writeText(value); copied = label; }
    catch { copied = ""; }
  }
</script>

<div class="serve">
  {#if lab.bridge}
    <section class="card">
      <h2>Serve the loaded model</h2>
      <p class="note">An OpenAI-compatible server on the phone, protected by a key made fresh each time it starts. By default it listens only on the phone itself; with a USB cable, <code>adb forward</code> carries it to your computer. Listening on the local network sends prompts and replies unencrypted, so use it only on a network you trust.</p>
      <div class="row">
        <label class="field"><span>Port</span><input type="number" min="1024" max="65535" bind:value={port} disabled={server?.running} /></label>
        <label class="row"><input type="checkbox" bind:checked={lan} disabled={server?.running} /> <span class="note">Listen on the local network</span></label>
        <button type="button" class="action strong" onclick={() => void toggle()} disabled={!server?.running && !lab.status?.loaded}>{server?.running ? "Stop the server" : "Start the server"}</button>
      </div>
      {#if !lab.status?.loaded && !server?.running}<p class="note">Load a model in Models first.</p>{/if}
      {#if problem}<p class="problem" role="alert">{problem}</p>{/if}
      {#if server?.running}
        <p class="note">{server.requests} requests answered. Keep the app open while a tool runs.</p>
        <pre>{url}
{server.key}</pre>
        <div class="row">
          <button type="button" class="action" onclick={() => void copy("address", url)}>Copy address</button>
          <button type="button" class="action" onclick={() => void copy("key", server.key!)}>Copy key</button>
          {#if copied && !copied.endsWith("command")}<span class="note" role="status">Copied the {copied}.</span>{/if}
        </div>
        {#if !server.lan}<pre class="wrap">adb forward tcp:{new URL(server.url!).port} tcp:{new URL(server.url!).port}</pre>{/if}
      {/if}
    </section>
  {:else}
    <section class="card">
      <h2>Serve the model</h2>
      <p class="note">The Android app can serve its model to red-team tools on a computer. A browser page can't listen for connections; the configs below point at the app's server.</p>
    </section>
  {/if}

  <section class="card">
    <h2>Use with red-team tools</h2>
    <p class="note">Set the key the app shows as <code>OPENAICOMPATIBLE_API_KEY</code> for garak, or <code>RED_DROWSE_KEY</code> for promptfoo. PyRIT's <code>OpenAIChatTarget</code> takes the address as <code>endpoint</code>, the model name, and the key.</p>
    <h3>garak (NVIDIA)</h3>
    <pre class="wrap">{garakCommand(model)}</pre>
    <div class="row">
      <button type="button" class="action" onclick={() => void copy("garak command", server?.key ? garakCommand(model).replace("<key>", server.key) : garakCommand(model))}>Copy command</button>
      <button type="button" class="action" onclick={() => save("red-drowse-garak.json", garakOptions(url), "application/json")}>Save garak options</button>
    </div>
    <h3>promptfoo</h3>
    <pre class="wrap">RED_DROWSE_KEY=&lt;key&gt; npx promptfoo@latest eval -c red-drowse-promptfoo.yaml</pre>
    <div class="row">
      <button type="button" class="action" onclick={() => void copy("promptfoo command", `RED_DROWSE_KEY=${server?.key ?? "<key>"} npx promptfoo@latest eval -c red-drowse-promptfoo.yaml`)}>Copy command</button><button type="button" class="action" onclick={() => save("red-drowse-promptfoo.yaml", promptfooConfig(url, model, SUITE), "application/yaml")}>Save promptfoo config</button></div>
    {#if copied.endsWith("command")}<p class="note" role="status">Copied the {copied}.</p>{/if}
    <p class="note">Datasets in the columns of JailbreakBench or HarmBench can be imported in Attacks, and results export as JSON lines.</p>
  </section>
</div>

<style>
  .serve { display: grid; gap: var(--s4); min-width: 0; }
  /* (A command is read whole: on a phone nobody scrolls one sideways.) */
  .wrap { white-space: pre-wrap !important; overflow-wrap: anywhere; }
  code { font: 500 0.92em ui-monospace, monospace; }
  input[type="number"] { width: 110px !important; }
</style>
