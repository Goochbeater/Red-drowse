<script lang="ts">
  // The models: the first page of a first visit, and where another model is fetched later. Whoever has none sees one that
  // suits the device, by itself on one screen; while it comes in they can write to it, and ask for a recorded reply to read
  // or for how the app is to look. All the models there are stand on a page of their own, where whoever has some begins.
  import { onMount, tick } from "svelte";
  import { Expander, Icon, Pane, expand, fadeIn, fadeOut, rise, tips } from "@stdlogits/logprob";
  import Sheet from "@stdlogits/drowse/webui/lib/ink/Sheet.svelte";
  import { registerModelPicker } from "@stdlogits/drowse/webui/lib/webmcp/lifecycle";
  import { clearConversationOpen, peekConversationOpen } from "@stdlogits/drowse/webui/lib/conversationOpen";
  import { conversationLibrary } from "@stdlogits/drowse/webui/lib/stores/savedConversations.svelte";
  import type { HostedCheckState, HostedShellController } from "@stdlogits/drowse/webui/lib/shell";
  import { appRefreshSafetyMessage, reloadInstructions } from "../runtime/chunkRecovery";
  import { formatBytes } from "../../lib/format/bytes";
  import Sample from "../sample/Sample.svelte";
  import Arrival from "./Arrival.svelte";
  import DoorHeader from "./DoorHeader.svelte";
  import LookChoice from "./LookChoice.svelte";
  import ModelRows from "./ModelRows.svelte";
  import Over from "./Over.svelte";
  import { Door, view } from "./door.svelte";
  import { recoveryGuidance } from "./guidance";

  let { controller, firstRun = true, onBack, onChats, workbenchError = null, workbenchNeedsReload = false, workbenchReloading = false, onRetryWorkbench }: {
    controller: HostedShellController;
    firstRun?: boolean;
    onBack?: () => void;
    onChats?: () => void;
    workbenchError?: string | null;
    workbenchNeedsReload?: boolean;
    workbenchReloading?: boolean;
    onRetryWorkbench?: () => void;
  } = $props();

  // svelte-ignore state_referenced_locally (a page is one visit's, to its last frame: the app it lets in calls it no longer the first)
  const first = firstRun;
  const query = new URL(window.location.href).searchParams;
  /** The model is open: the page's address says so, for when it is loaded again. */
  function opened(): void {
    const url = new URL(window.location.href);
    url.searchParams.delete("choose");
    url.searchParams.delete("model");
    url.searchParams.set("reopen", "1");
    if (url.hash === "#all") url.hash = "";
    window.history.replaceState(window.history.state, "", url);
  }
  // svelte-ignore state_referenced_locally (and one shell's)
  const door = new Door(controller, { first, wanted: query.get("model"), reopen: query.get("reopen") === "1", onopen: opened });
  onMount(() => { const stop = door.start(), off = registerModelPicker((id) => door.choose(id)); return () => { stop(); off(); }; });
  $effect(() => { document.title = "Models · Drowse"; });
  /** A chat that is to be opened with the model, once it is here. */
  let chat = $state<string | null>(null);
  onMount(() => { const id = peekConversationOpen()?.id; if (id) void conversationLibrary.get(id).then(({ name }) => { chat = name; }).catch(() => {}); });
  const forget = (id: string) => { if (id !== query.get("model")) { clearConversationOpen(); chat = null; } };

  const { step, model } = $derived(door);
  /** One model has the page to itself: it is the first, or it is on its way. */
  const one = $derived(step === "checking" || step === "unable" || (model !== null && (first || !model.setupComplete || door.moving || step === "stuck")));
  const failed = $derived(door.snapshot.phase === "unsupported" || door.snapshot.phase === "failed");
  // (A first visit has to fetch what runs the models. What failed says nothing of that.)
  const guidance = $derived(step === "unable" && !navigator.onLine ? "Drowse needs the internet for its first visit. After that it opens without it." : door.snapshot.catalogError ?? (failed ? `${door.snapshot.detail} ${recoveryGuidance(door.runtimeClass, door.apple)}` : door.snapshot.detail));

  /** All of them are being looked through. The address says so, so that the browser's own way back leads out of it. */
  const ALL = "#all";
  let listed = $state(location.hash === ALL);
  const alone = $derived(one && !(listed && door.models.length > 0));
  function all(): void { if (!listed) { history.pushState(history.state, "", ALL); listed = true; scrollTo({ top: 0 }); } }
  function back(): void { if (location.hash === ALL) history.replaceState(history.state, "", location.pathname + location.search); listed = false; scrollTo({ top: 0 }); }
  /** What is looked at over the page: the recorded reply, or the ways the app can look. */
  let over = $state<"reply" | "looks" | null>(null);
  $effect(() => { if (step === "opening") over = null; });
  async function get(id: string): Promise<void> { forget(id); door.choose(id); back(); await tick(); void door.get(); }
  function open(id: string, fresh: boolean): void { forget(id); void door.open({ id, fresh }); }

  const CHECKED: Record<HostedCheckState, string> = { pending: "Waiting", running: "Checking", pass: "Ready", warn: "Not sure", fail: "Missing" };
  const passed = $derived(door.snapshot.checks.filter(({ state }) => state === "pass").length);
  const asks = typeof navigator.storage?.persist === "function";
  const heard = $derived(
    step === "coming" ? `${model?.name} is downloading.` : step === "stopping" ? "Pausing the download." : step === "paused" ? "The download is paused." : step === "opening" ? `Opening ${model?.name}.`
    : step === "checking" ? "Checking this device." : door.snapshot.phase === "supported" ? "This device is ready." : "",
  );
  const alarm = $derived(failed ? door.snapshot.detail : step === "failed" ? `The download stopped. ${door.snapshot.download.reason}` : step === "stuck" ? door.snapshot.runtime.reason : "");
</script>

{#snippet checks(again: boolean)}
  <Expander label={step === "checking" ? "Checking this device" : `${passed} of ${door.snapshot.checks.length} checks passed`} open={failed && again}>
    <ul class="checks">{#each door.snapshot.checks as check (check.id)}<li class:bad={check.state === "fail"}><span><b>{check.label}</b><small>{check.detail}</small></span><em>{CHECKED[check.state]}</em></li>{/each}</ul>
    {#if again}<button type="button" class="dw-quiet" disabled={door.loading} onclick={() => void controller.check()}>Check again</button>{/if}
  </Expander>
{/snippet}

<svelte:window onpopstate={() => { listed = location.hash === ALL; }} />
<a class="skip-link" href="#models">Skip to the models</a>
<Sheet />
<div class="app-shell" inert={over !== null} use:tips>
  <DoorHeader current="models" places={!first} onChats={onChats ?? onBack} onModels={all} />
  <main id="models">
    <div class="sr-only" role="status" aria-live="polite">{heard}</div>
    <div class="sr-only" role="alert">{alarm}</div>

    {#if workbenchError}
      <section class="broke" role="alert" in:rise out:fadeOut>
        <div><strong>The app could not open.</strong><p>{workbenchError}</p>{#if workbenchNeedsReload}<p>{appRefreshSafetyMessage} {reloadInstructions()}</p>{/if}</div>
        <button type="button" class="dw-button" disabled={workbenchReloading} onclick={onRetryWorkbench}>{workbenchReloading ? "Loading again" : workbenchNeedsReload ? "Load the page again" : "Try again"}</button>
      </section>
    {/if}

    {#if alone}
      <div in:fadeIn={{ duration: 240 }}>
        <Arrival {door} {chat} live={over !== "reply"} {guidance} onothers={all} onread={() => { over = "reply"; }} onlook={() => { over = "looks"; }}>
          {#snippet missing()}<div class="missing">{@render checks(false)}</div>{/snippet}
        </Arrival>
      </div>
    {:else}
      <div class="all" in:fadeIn={{ duration: 240 }}>
        <section aria-labelledby="models-title">
          {#if one}<button type="button" class="to" onclick={back}><Icon name="left" size={16} />{model?.name ?? "Back"}</button>{/if}
          <h1 id="models-title" tabindex="-1">Models</h1>
          <p class="lead">Smaller ones come sooner and need less memory. Larger ones usually answer better.</p>
          {#if door.told}<p class="told" role="status" transition:expand>{door.told}</p>{/if}
          {#if door.error}<p class="told" role="alert" transition:expand>{door.error}</p>{/if}
          <ModelRows {door} under={2} onget={(id) => void get(id)} onopen={open} />
        </section>
        <section class="device" aria-label="This device">
          <Expander label={door.snapshot.storage?.availableBytes == null ? "This device" : `This device has ${formatBytes(door.snapshot.storage.availableBytes)} free`} openLabel="This device">
            <div class="facts">
              {#if door.snapshot.storage}
                <div class="fact"><span><b>Room</b><small>{door.snapshot.storage.availableBytes == null ? "This browser doesn't say how much there is." : `${formatBytes(door.snapshot.storage.availableBytes)} free for models and chats`}</small></span></div>
                <div class="fact"><span><b>Storage</b><small>{door.loose ? door.refused ? "The browser said no for now. It may clear models and chats if it runs low on room, so keep a backup of your chats." : asks ? "The browser may clear models and chats if it runs low on room." : "The browser may clear models and chats if it runs low on room, so keep a backup of your chats." : "Protected: the browser won't clear it by itself."}{door.apple && door.loose ? " On an iPhone or iPad, adding Drowse to the Home Screen helps. Chats and models don't move there, so back up first." : ""}</small></span>
                  {#if door.loose && asks && !door.refused}<button type="button" class="dw-quiet" disabled={door.busy} onclick={() => void door.protect()}>Protect it</button>{/if}</div>
              {/if}
              {@render checks(true)}
            </div>
          </Expander>
        </section>
      </div>
    {/if}
  </main>
</div>

{#if over === "reply"}
  <Over title="A recorded reply" lead="Qwen3 1.7B wrote it. Press any word to see what else it could have said there, and how it came to that word." onclose={() => { over = null; }}><Sample technical={view.mode === "technical"} /></Over>
{:else if over === "looks"}
  <Over title="How should Drowse look?" lead="You can change it at any time in the menu." onclose={() => { over = null; }}><LookChoice /></Over>
{/if}

{#if !alone && (door.moving || step === "paused" || step === "failed")}
  <div class="dock" in:rise={{ y: 16 }} out:fadeOut>
    <Pane radius="26px" pad="0" class="dock-pane">
      <button type="button" class="back" onclick={back}><b>{model?.name}</b><span>{step === "opening" ? "Opening" : step === "paused" ? "Paused" : step === "failed" ? "Stopped" : `${Math.floor(door.share * 100)}%`}{#if step === "coming"}<span class="when">{" · "}{door.left}</span>{/if}</span><i style:width="{door.share * 100}%"></i></button>
    </Pane>
  </div>
{/if}

<style>
  .skip-link { position: fixed; left: 16px; top: 12px; z-index: 60; padding: 10px 18px; border-radius: 20px; background: var(--ink); color: var(--paper); font: var(--type-control); translate: 0 -80px; }
  .skip-link:focus { translate: 0; }
  .app-shell { min-height: 100dvh; }
  main { display: grid; }
  /* (The same column as the chats, and the same heading in the same place: going from one to the other, only what is listed changes.) */
  .all { box-sizing: border-box; width: min(100%, calc(880px + 2 * var(--gutter))); margin: 0 auto; padding: clamp(20px, 6vh, 60px) var(--gutter) 112px; }
  .to { display: inline-flex; align-items: center; gap: 6px; height: 40px; margin: 0 0 20px -12px; padding: 0 16px 0 10px; border: 0; border-radius: 20px; background: none; color: var(--ink2); font: var(--type-control); cursor: pointer; }
  @media (hover: hover) { .to:hover { background: var(--wash); color: var(--ink); } }
  h1 { margin: 0; color: var(--ink); font: 600 clamp(32px, 3.6vw, 46px)/1.12 var(--display); letter-spacing: -0.018em; outline: 0; }
  .lead { max-width: 40em; margin: 12px 0 36px; color: var(--ink2); font: 400 17px/28px var(--text); text-wrap: pretty; }
  .told { margin: 0 0 16px; padding: 12px 18px; border-radius: 18px; background: color-mix(in oklab, var(--tint) 10%, var(--paper)); color: var(--ink); font: 500 15px/22px var(--text); }
  .broke { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; box-sizing: border-box; width: calc(min(100%, var(--page)) - 2 * var(--gutter)); margin: 12px auto 0; padding: 18px 22px; border-radius: 22px; background: var(--wash); color: var(--ink2); font: 500 15px/22px var(--text); }
  .broke strong { color: var(--ink); }
  .broke p { margin: 4px 0 0; }
  .device { max-width: 720px; margin-top: 56px; }
  .facts { display: grid; gap: 12px; padding: 8px 0 4px; }
  .missing { width: min(100%, 560px); margin-top: 20px; }
  .missing :global(.toggle) { justify-self: center; }
  .fact { display: flex; align-items: center; justify-content: space-between; gap: 20px; min-height: 56px; }
  b { display: block; color: var(--ink); font: 600 16px/23px var(--text); }
  small { display: block; color: var(--ink2); font: 500 15px/22px var(--text); text-wrap: pretty; }
  .checks { display: grid; gap: 14px; margin: 8px 0 18px; padding: 0; list-style: none; }
  .checks li { display: flex; justify-content: space-between; gap: 20px; }
  .checks em { flex: none; color: var(--ink3); font: 500 14.5px/23px var(--text); }
  .checks .bad em { color: var(--ink); font-weight: 600; }
  .dock { position: fixed; left: 50%; bottom: calc(18px + env(safe-area-inset-bottom)); z-index: 40; translate: -50% 0; }
  .dock :global(.dock-pane) { overflow: hidden; }
  .back { position: relative; display: flex; align-items: center; gap: 12px; height: 52px; padding: 0 24px; border: 0; background: none; color: var(--ink2); font: 500 15px/22px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; cursor: pointer; }
  .back b { font-size: 15px; }
  .back i { position: absolute; left: 0; bottom: 0; height: 3px; background: var(--tint); transition: width var(--shift) var(--ease); }
  @media (max-width: 720px), (max-height: 520px) { .to { margin-bottom: 12px; } .lead { font-size: 16px; line-height: 26px; margin-bottom: 24px; } .device { margin-top: 44px; } }
  @media (max-width: 360px) { .when { display: none; } }
</style>
