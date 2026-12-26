<script lang="ts">
  // The models: the first page of a first visit, and where another model is fetched later. Whoever has none sees one that
  // suits the device, by itself; while it comes in they can write to it, say how the app should look, and read a reply that
  // was recorded. Whoever has some sees them all, and goes on from there.
  import { onMount, tick } from "svelte";
  import { Expander, Pane, expand, fadeOut, rise, tips } from "@stdlogits/logprob";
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
  import PageFooter from "./PageFooter.svelte";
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
  const alone = $derived(step === "checking" || step === "unable" || (model !== null && (first || !model.setupComplete || door.moving || step === "stuck")));
  const failed = $derived(door.snapshot.phase === "unsupported" || door.snapshot.phase === "failed");
  // (A first visit has to fetch what runs the models. What failed says nothing of that.)
  const guidance = $derived(step === "unable" && !navigator.onLine ? "Drowse needs the internet for its first visit. After that it opens without it." : door.snapshot.catalogError ?? (failed ? `${door.snapshot.detail} ${recoveryGuidance(door.runtimeClass, door.apple)}` : door.snapshot.detail));

  let list: HTMLElement | null = $state(null), meanwhile: HTMLElement | null = $state(null), hero: HTMLElement | null = $state(null), looks: HTMLElement | null = $state(null);
  /** Whether the recorded reply is being looked at (the page's river is there then), and whether the model on its way is out of sight. */
  let reading = $state(false), away = $state(false);
  $effect(() => { if (!hero) { away = false; return; } const watch = new IntersectionObserver(([one]) => { away = !one.isIntersecting; }, { threshold: 0.25 }); watch.observe(hero); return () => watch.disconnect(); });
  const to = (place: HTMLElement | null) => place?.scrollIntoView({ block: "start" });
  async function get(id: string): Promise<void> { forget(id); door.choose(id); scrollTo({ top: 0 }); await tick(); void door.get(); }
  function open(id: string, fresh: boolean): void { forget(id); void door.open({ id, fresh }); }

  const CHECKED: Record<HostedCheckState, string> = { pending: "Waiting", running: "Checking", pass: "Ready", warn: "To be seen", fail: "Missing" };
  const passed = $derived(door.snapshot.checks.filter(({ state }) => state === "pass").length);
  const asks = typeof navigator.storage?.persist === "function";
  const heard = $derived(
    step === "coming" ? `${model?.name} is downloading.` : step === "stopping" ? "Pausing the download." : step === "paused" ? "The download is paused." : step === "opening" ? `Opening ${model?.name}.`
    : step === "checking" ? "Checking this device." : door.snapshot.phase === "supported" ? "This device is ready." : "",
  );
  const alarm = $derived(failed ? door.snapshot.detail : step === "failed" ? `The download stopped. ${door.snapshot.download.reason}` : step === "stuck" ? door.snapshot.runtime.reason : "");
</script>

{#snippet waiting()}
  <section bind:this={meanwhile} class="part" aria-labelledby="meanwhile-title">
    <h2 id="meanwhile-title">{alone && door.moving ? "While it comes in" : "See what you can do with a reply"}</h2>
    <p class="lead">This is a real reply from Qwen3 1.7B. Press any word of it to see what else it could have said there, and how it came to that word.</p>
    <div class="reply"><Sample technical={view.mode === "technical"} onseen={(on) => { reading = on; }} /></div>
    <h3 bind:this={looks}>How should Drowse look?</h3>
    <p class="lead">The reply above changes with it. You can change it at any time in the menu.</p>
    <LookChoice />
  </section>
{/snippet}

{#snippet models()}
  <section bind:this={list} class="part" aria-labelledby={alone ? "models-list-title" : "models-title"}>
    {#if alone}<h2 id="models-list-title">All models</h2>{:else}<h1 id="models-title" tabindex="-1">Models</h1>{/if}
    <p class="lead">Smaller ones come sooner and need less memory. Larger ones usually answer better.</p>
    {#if door.told}<p class="told" role="status" transition:expand>{door.told}</p>{/if}
    {#if door.error && !alone}<p class="told" role="alert" transition:expand>{door.error}</p>{/if}
    <ModelRows {door} under={alone ? 3 : 2} onget={(id) => void get(id)} onopen={open} />
  </section>
{/snippet}

<a class="skip-link" href="#models">Skip to the models</a>
<Sheet />
<div class="app-shell" use:tips>
  <DoorHeader current="models" places={!first} onChats={onChats ?? onBack} onModels={() => to(list)} />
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
      <div bind:this={hero}><Arrival {door} {chat} live={!reading} {guidance} more={door.moving ? "Read a reply" : "See what it does"} onothers={() => to(list)} onmore={() => to(meanwhile)} onlook={() => to(looks)} /></div>
      {@render waiting()}
      {#if door.models.length}{@render models()}{/if}
    {:else}
      {@render models()}
      {@render waiting()}
    {/if}

    <section class="part" aria-labelledby="device-title">
      <h2 id="device-title">This device</h2>
      <div class="device">
        {#if door.snapshot.storage}
          <div class="fact"><span><b>Room</b><small>{door.snapshot.storage.availableBytes == null ? "This browser doesn't say how much there is." : `${formatBytes(door.snapshot.storage.availableBytes)} free for models and chats`}</small></span></div>
          <div class="fact"><span><b>Storage</b><small>{door.loose ? door.refused ? "The browser said no for now. It may clear models and chats if it runs low on room, so keep a backup of your chats." : asks ? "The browser may clear models and chats if it runs low on room." : "The browser may clear models and chats if it runs low on room, so keep a backup of your chats." : "Protected: the browser won't clear it by itself."}{door.apple && door.loose ? " On an iPhone or iPad, adding Drowse to the Home Screen helps. Chats and models don't move there, so back up first." : ""}</small></span>
            {#if door.loose && asks && !door.refused}<button type="button" class="dw-quiet" disabled={door.busy} onclick={() => void door.protect()}>Protect it</button>{/if}</div>
        {/if}
        <Expander label={step === "checking" ? "Checking this device" : `${passed} of ${door.snapshot.checks.length} checks passed`} open={failed}>
          <ul class="checks">{#each door.snapshot.checks as check (check.id)}<li class:bad={check.state === "fail"}><span><b>{check.label}</b><small>{check.detail}</small></span><em>{CHECKED[check.state]}</em></li>{/each}</ul>
          <button type="button" class="dw-quiet" disabled={door.loading} onclick={() => void controller.check()}>Check again</button>
        </Expander>
      </div>
    </section>
  </main>
  <PageFooter />
</div>

{#if away && (door.moving || step === "paused" || step === "failed")}
  <div class="dock" in:rise={{ y: 16 }} out:fadeOut>
    <Pane radius="26px" pad="0" class="dock-pane">
      <button type="button" class="back" onclick={() => scrollTo({ top: 0, behavior: "smooth" })}><b>{model?.name}</b><span>{step === "opening" ? "Opening" : step === "paused" ? "Paused" : step === "failed" ? "Stopped" : `${Math.floor(door.share * 100)}%`}{#if step === "coming"}<span class="when">{" · "}{door.left}</span>{/if}</span><i style:width="{door.share * 100}%"></i></button>
    </Pane>
  </div>
{/if}

<style>
  .skip-link { position: fixed; left: 16px; top: 12px; z-index: 60; padding: 10px 18px; border-radius: 20px; background: var(--ink); color: var(--paper); font: var(--type-control); translate: 0 -80px; }
  .skip-link:focus { translate: 0; }
  .app-shell { min-height: 100dvh; }
  main { display: grid; }
  .part { box-sizing: border-box; width: min(100%, var(--page)); margin: 0 auto; padding: clamp(40px, 7vh, 88px) var(--gutter) 0; scroll-margin-top: -16px; }
  .part:last-of-type { padding-bottom: 72px; }
  h1, h2 { margin: 0; color: var(--ink); font: 600 clamp(28px, 3.2vw, 40px)/1.14 var(--display); letter-spacing: -0.015em; outline: 0; }
  h3 { margin: 72px 0 0; scroll-margin-top: 88px; color: var(--ink); font: 600 22px/30px var(--display); letter-spacing: -0.01em; }
  .lead { max-width: 40em; margin: 8px 0 28px; color: var(--ink2); font: 500 16.5px/25px var(--text); text-wrap: pretty; }
  h3 + .lead { margin: 4px 0 20px; }
  .told { margin: 0 0 16px; padding: 12px 18px; border-radius: 18px; background: color-mix(in oklab, var(--tint) 10%, var(--paper)); color: var(--ink); font: 500 15px/22px var(--text); }
  .broke { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 16px; box-sizing: border-box; width: calc(min(100%, var(--page)) - 2 * var(--gutter)); margin: 12px auto 0; padding: 18px 22px; border-radius: 22px; background: var(--wash); color: var(--ink2); font: 500 15px/22px var(--text); }
  .broke strong { color: var(--ink); }
  .broke p { margin: 4px 0 0; }
  .device { display: grid; gap: 4px; max-width: 720px; margin-top: 20px; }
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
  @media (max-width: 720px), (max-height: 520px) { .part { padding-top: 44px; } h3 { margin-top: 48px; } .lead { font-size: 16px; line-height: 24px; margin-bottom: 20px; } }
  @media (max-width: 360px) { .when { display: none; } }
</style>
