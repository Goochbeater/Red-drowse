<script lang="ts">
  // What Drowse keeps in this browser: each model, the neurons that came with it, how much room there is, and the way to
  // take any of it off the device. In the app it reads the runtime that is open; at the door, the shell's.
  import { APP_NAME, named } from "../../lib/appName";
  import { onMount } from "svelte";
  import { MorphText, expand } from "@stdlogits/logprob";
  import { getHostedController } from "../../lib/runtime/registry";
  import { userFacingError } from "../../lib/runtime/userFacingError";
  import { neuronsWanted, wantNeurons } from "../../lib/neuronFiles";
  import { fetchReadingData, forgetReadingData, pauseReadingData, readingData, readingPercent } from "../../lib/stores/readingData.svelte";
  import { deleteAllConversations } from "../../lib/stores/savedConversations.svelte";
  import { bytesText } from "../../lib/bytes";
  import LightBar from "../../lib/ui/LightBar.svelte";
  import type { HostedController, ModelHoldings, RuntimeCapabilities, RuntimeSnapshot } from "../../lib/runtime/contracts";

  let { controller = getHostedController(), onwanted }: { controller?: HostedController | null; /** The neurons of a model are to come, or not. */ onwanted?: (id: string, wanted: boolean) => void } = $props();
  let snapshot = $state.raw<RuntimeSnapshot | null>(null), storage = $state.raw<RuntimeCapabilities["storage"] | null>(null);
  let kept = $state.raw<ModelHoldings[] | null>(null), names = $state.raw<Map<string, string>>(new Map()), wanted = $state<Record<string, boolean>>({});
  /** What is asked about, before it goes. */
  let asked = $state<string | null>(null), busy = $state<string | null>(null), error = $state<string | null>(null), refused = $state(false);
  const open = $derived(snapshot?.lifecycle === "ready" ? snapshot.modelVariantId : null);
  const running = $derived(open !== null && readingData.state === "running"), had = $derived(Math.max(0, readingData.total - readingData.missing));

  async function look(): Promise<void> {
    if (!controller) return;
    try {
      const [own, space] = await Promise.all([controller.holdings(), controller.refreshStorage()]);
      kept = own; storage = space; wanted = Object.fromEntries(own.map(({ modelVariantId: id }) => [id, neuronsWanted(id)]));
    } catch (reason) { error = userFacingError(reason, "What is stored here could not be read. Try again."); }
  }
  onMount(() => {
    if (!controller) return;
    void controller.catalog().then(({ models }) => { names = new Map(models.flatMap((model) => model.variants.map((variant) => [variant.id, model.displayName] as const))); }).catch(() => {});
    void look();
    return controller.subscribe((next) => { const changed = snapshot !== null && next.installedModelVariantIds.join() !== snapshot.installedModelVariantIds.join(); snapshot = next; if (changed) void look(); });
  });
  // (What has come meanwhile counts as here.)
  let was = "";
  $effect(() => { const now = readingData.state; if (was === "running" && now === "here") void look(); was = now; });

  async function run(what: string, work: () => Promise<void>, failed: string): Promise<void> {
    if (busy) return;
    busy = what; error = null;
    try { await work(); asked = null; } catch (reason) { error = userFacingError(reason, failed); } finally { busy = null; }
    void look();
  }
  const leave = (id: string) => run(`neurons:${id}`, async () => {
    if (id === open && readingData.state === "running") await pauseReadingData();
    wantNeurons(id, false); onwanted?.(id, false);
    await controller!.deleteReading(id);
    if (id === open) await forgetReadingData();
  }, "The neurons could not be removed. Try again.");
  const bring = (id: string) => { wantNeurons(id, true); onwanted?.(id, true); wanted = { ...wanted, [id]: true }; if (id === open) void fetchReadingData(); };
  const remove = (id: string) => run(`model:${id}`, () => controller!.deleteModel(id), named("The model could not be removed. Close other Drowse tabs and try again."));
  const clear = () => run("everything", () => deleteAllConversations(() => controller!.clearAll()), named("Not everything could be removed. Close other Drowse tabs and try again."));
  const protect = () => run("protect", async () => { refused = !(await controller!.requestPersistence()); }, "The browser did not answer. Try again.");
</script>

{#if controller}
  <section aria-labelledby="settings-device" aria-busy={busy !== null}>
    <h3 id="settings-device">On this device{#if storage?.availableBytes != null}<span class="free">{bytesText(storage.availableBytes)} free</span>{/if}</h3>
    {#if error}<p class="error" role="alert" transition:expand>{error}</p>{/if}
    {#if kept && !kept.length}<p>No model is stored here yet.</p>{/if}
    {#each kept ?? [] as { modelVariantId: id, bytes, reading } (id)}
      <div class="model" transition:expand>
        <div class="row">
          <span class="what"><b>{names.get(id) ?? id}</b><small>{bytesText(bytes)}{id === open ? ", open now" : ""}</small></span>
          {#if asked !== id}<button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => { asked = id; }}>Remove</button>{/if}
        </div>
        {#if asked === id}
          <div class="ask" role="group" aria-label="Remove {names.get(id) ?? id}" transition:expand>
            <p>Remove {names.get(id) ?? "it"}{reading.held > 0 ? " and its neurons" : ""}?{id === open ? " It closes first." : ""} Your chats are kept.</p>
            <div class="pair"><button type="button" class="dw-button" disabled={busy !== null} onclick={() => void remove(id)}><MorphText text={busy === `model:${id}` ? "Removing" : "Remove"} /></button><button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => { asked = null; }}>Keep it</button></div>
          </div>
        {/if}
        {#if reading.total > 0}
          <div class="row own">
            {#if id === open && running}
              <span class="what grow"><b>Its neurons</b><small>{readingData.waiting ? "Waiting for the reply to finish" : readingData.loaded !== null ? "Getting them ready" : `${readingPercent()} here, ${bytesText(had)} of ${bytesText(readingData.total)}`}</small><LightBar share={readingData.loaded ?? (readingData.total > 0 ? had / readingData.total : 0)} label="Downloading the neurons" says={`${bytesText(had)} of ${bytesText(readingData.total)}`} high={18} /></span>
              <button type="button" class="dw-quiet" onclick={() => void pauseReadingData()}>Pause</button>
            {:else if reading.held >= reading.total * 0.999}
              <span class="what"><b>Its neurons</b><small>{bytesText(reading.held)}</small></span>
              <button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => void leave(id)}><MorphText text={busy === `neurons:${id}` ? "Removing" : "Remove"} /></button>
            {:else if id === open || !wanted[id]}
              <span class="what"><b>Its neurons</b><small>{reading.held > 0 ? `${bytesText(reading.held)} of ${bytesText(reading.total)} here` : `${bytesText(reading.total)}, not on this device`}</small></span>
              <button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => bring(id)}>Download</button>
            {:else}
              <span class="what"><b>Its neurons</b><small>{bytesText(reading.total - reading.held)} to come when you open it</small></span>
              <button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => void leave(id)}>Don't download</button>
            {/if}
          </div>
        {/if}
      </div>
    {/each}
    {#if storage && storage.persisted !== true}
      <div class="row"><span class="what"><b>Protection</b><small>{refused ? "The browser said no for now. Keep a backup of the chats you need." : "The browser may clear models and chats when it runs low on room."}</small></span>{#if !refused}<button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => void protect()}>Protect them</button>{/if}</div>
    {/if}
    {#if kept?.length}
      <div class="row"><span class="what"><b>Everything</b><small>Models, chats and settings</small></span>{#if asked !== "everything"}<button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => { asked = "everything"; }}>Remove all</button>{/if}</div>
      {#if asked === "everything"}<div class="ask" transition:expand><p>This deletes every model, chat and setting {APP_NAME} has in this browser. It can't be undone.</p><div class="pair"><button type="button" class="dw-button" disabled={busy !== null} onclick={() => void clear()}><MorphText text={busy === "everything" ? "Removing" : "Remove all"} /></button><button type="button" class="dw-quiet" disabled={busy !== null} onclick={() => { asked = null; }}>Keep it</button></div></div>{/if}
    {/if}
  </section>
{/if}

<style>
  h3 { display: flex; justify-content: space-between; gap: 16px; }
  .free { font-variant-numeric: tabular-nums; }
  p { margin: 0; color: var(--ink2); font: 500 15px/23px var(--text); text-wrap: pretty; }
  .error { padding: 6px 0 10px; color: var(--ink); }
  .model { display: grid; }
  .own { padding-left: 16px; }
  .grow { flex: 1; }
  .ask { display: grid; gap: 14px; padding: 6px 0 16px; }
  .pair { display: flex; flex-wrap: wrap; gap: 8px; }
</style>
