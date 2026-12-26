<script lang="ts">
  // Before anything has been said: who is here, a field to ask in, four ways to begin. Under them the model lies at rest, a
  // light for every neuron it has. Held anywhere, it opens under the finger and says which neuron is there; let go of, that
  // neuron is opened. What the model is made of is told to whoever asks.
  import { onDestroy } from "svelte";
  import { Icon, expand, fadeIn, fadeOut, rise, stagger } from "@stdlogits/logprob";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { effectiveRawMode } from "../../lib/stores/chat.svelte";
  import { openNeuron } from "../../lib/stores/mode.svelte";
  import { unitsAvailable } from "../../lib/stores/units.svelte";
  import { BASE_OPENING_PROMPTS, OPENING_PROMPTS } from "../../lib/simple/wordReplace";
  import { modelName, neuronCount } from "../../lib/simple/modelName";
  import type { Place } from "../../lib/simple/place";
  import River from "../../lib/river/River.svelte";
  import { clamp } from "../../lib/river/courses";
  import type { Scene } from "../../lib/river/stage.svelte";
  import { bed } from "../../lib/simple/explore";
  import { Holding } from "../../lib/simple/holding.svelte";
  import { runtimeClient } from "../../lib/runtime/client";
  import Held from "./Held.svelte";

  let { place, x, beside, foot, slot = $bindable(null), onask }: { place: Place; /** The chat's column. */ x: number; /** Something stands beside it. */ beside: boolean; /** How tall the field is. */ foot: number; /** Where the field is to stand, from the top; null: at the foot of the page. */ slot?: number | null; onask: (text: string) => void } = $props();

  const base = $derived(effectiveRawMode()), shape = $derived(sessionState.info?.architecture ?? null), layers = $derived(shape?.layers ?? 24), each = $derived(shape?.neurons_per_layer ?? 4096);
  const here = runtimeClient.mode === "http" ? "It runs on your own machine." : "It runs in this browser. What you write stays on this device.";
  const facts = $derived(shape?.neurons_per_layer ? [{ n: neuronCount(shape), what: "neurons" }, { n: shape.layers, what: "layers" }, ...(shape.heads_per_layer ? [{ n: shape.layers * shape.heads_per_layer, what: "attention heads" }] : [])] : []);
  let more = $state(false);

  let host: HTMLElement | null = $state(null), room: HTMLElement | null = $state(null), gap: HTMLElement | null = $state(null);
  let w = $state(0), h = $state(0), band = $state({ top: 0, high: 0 }), high = $state(0);
  /** The field stands under the name where the page is tall and wide enough for the river to have the rest. */
  const middle = $derived(!place.narrow && place.h - place.top >= 540);
  $effect(() => {
    void w; void h; void foot; void beside; void high;
    if (!host || !room) return;
    band = { top: room.offsetTop, high: room.offsetHeight };
    slot = middle && gap ? gap.offsetTop : null;
  });
  onDestroy(() => { slot = null; });

  // ---- the model at rest, and what is under a finger ----------------------------------------------------------

  let scene = $state<Scene | null>(null);
  const at = $derived(bed({ left: -70, right: w + 70, top: band.top + band.high * 0.14, bottom: band.top + band.high * 0.86 }, clamp(band.high * 0.13, 11, 62)));
  $effect(() => { if (scene && band.high > 30) { scene.ceiling = band.top + (middle ? 22 : 40); scene.lay([{ key: "river", units: true, lights: 0, sway: clamp(band.high * 0.02, 2, 9), gather: 1, at }]); } });
  const hold = new Holding(unitsAvailable());
  const r = $derived(clamp(band.high * 0.27, 44, 98));
  $effect(() => { hold.lies(at, layers, each, r); });
  $effect(() => { scene?.glass(hold.glass); });
  $effect(() => { scene?.mark(hold.marks); });
  onDestroy(() => hold.stop());
  const event = (one: PointerEvent) => { const box = host!.getBoundingClientRect(); return { x: one.clientX - box.left, y: one.clientY - box.top }; };
</script>

{#snippet about()}
  <div class="about" class:first={!middle}>
    <button type="button" class="more" aria-expanded={more} onclick={() => { more = !more; }}>{more ? "Hide details" : "Show details"}<i class:up={more}><Icon name="down" size={15} /></i></button>
    {#if more}
      <div class="facts" transition:expand={{ duration: 260 }}>
        {#if facts.length}<dl style:--n={facts.length}>{#each facts as { n, what } (what)}<div><dt>{what}</dt><dd>{n.toLocaleString("en-US")}</dd></div>{/each}</dl>{/if}
        <p>{here}</p>
        {#if hold.able}<button type="button" class="look" onclick={() => openNeuron(null)}>Look at its neurons</button>{/if}
      </div>
    {/if}
  </div>
{/snippet}

<section bind:this={host} bind:clientWidth={w} bind:clientHeight={h} class="home" class:narrow={place.narrow} class:middle style:--x="{x}px" style:--own="{place.own}px" style:right={beside ? `${Math.max(0, place.w - place.read.left + 8)}px` : undefined} style:bottom="{middle ? 0 : foot}px" in:fadeIn|global={{ delay: 90 }} out:fadeOut|global>
  <River bind:scene edge={{ left: 0, top: 0, right: beside ? 90 : 0, bottom: 0 }} />
  <div class="who" bind:clientHeight={high} in:rise={{ duration: 420, y: 14 }}>
    <h2>{modelName(sessionState.info?.model_id)}</h2>
    <p>{base ? "Write the beginning of something, then press any word it adds." : "Ask it something, then press any word it writes."}</p>
    {#if !middle}{@render about()}{/if}
  </div>
  {#snippet river()}
    <!-- (Whoever can't hold it finds the same neurons under "Show details" and in the page's head.) -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div bind:this={room} class="room" class:able={hold.able} aria-hidden="true"
      onpointerdown={(one) => { const { x: px, y: py } = event(one); hold.down(px, py, one.pointerType !== "mouse", one.pointerId); if (hold.near) (one.currentTarget as Element).setPointerCapture(one.pointerId); }}
      onpointermove={(one) => { const { x: px, y: py } = event(one); hold.move(px, py, one.pointerId); }}
      onpointerup={(one) => { const found = hold.up(one.pointerId); if (found) openNeuron(found.unit, found.pole); }}
      onpointercancel={() => hold.cancel()} onpointerleave={() => hold.left()} oncontextmenu={(one) => { if (hold.on) one.preventDefault(); }}></div>
  {/snippet}
  {#if middle}<div bind:this={gap} class="gap" style:height="{foot}px"></div>{:else}{@render river()}{/if}
  <!-- (Where there is no room for both, what is told of the model takes the place of what could be asked.) -->
  {#if !more || place.h >= 660}<div class="open" in:fadeIn={{ delay: 120 }} out:fadeOut>
    {#each base ? BASE_OPENING_PROMPTS : OPENING_PROMPTS as text, i (text)}
      <button type="button" class="opening" in:rise={{ delay: 160 + stagger(i) * 2, duration: 320, y: 10 }} onclick={() => onask(text)}>{text}</button>
    {/each}
  </div>{/if}
  {#if middle}{@render about()}{@render river()}{/if}
  <Held {hold} {w} top={band.top} bottom={band.top + band.high} />
</section>

<style>
  .home { position: absolute; inset: 0; display: flex; flex-direction: column; }
  .who, .open, .about { position: relative; z-index: 1; width: var(--own); margin-left: var(--x); }
  .who { padding-top: clamp(14px, 5vh, 40px); text-align: center; }
  .middle .who { padding-top: clamp(16px, 9vh, 112px); }
  h2 { margin: 0; color: var(--ink); font: 600 clamp(38px, 4.6vw, 68px)/1.06 var(--display); letter-spacing: -0.02em; text-wrap: balance; }
  p { margin: 12px auto 0; color: var(--ink2); font: 500 17px/26px var(--text); text-wrap: balance; }
  .gap { flex: none; margin-top: clamp(16px, 3vh, 34px); }
  .open { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  button { border: 0; font: 500 15px/22px var(--text); cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  button:active { scale: 0.98; }
  .opening { min-height: 44px; padding: 10px 18px; border-radius: 22px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); color: var(--ink); text-align: left; }
  @media (hover: hover) { .opening:hover { background: var(--wash2); } .more:hover, .look:hover { color: var(--ink); background: var(--wash); } }
  .room { flex: 1; min-height: 0; -webkit-touch-callout: none; -webkit-user-select: none; user-select: none; }
  .able { touch-action: none; cursor: zoom-in; }

  .about { display: grid; justify-items: center; margin-top: 10px; }
  .first { width: 100%; margin: 4px 0 0; }
  .more, .look { display: inline-flex; align-items: center; gap: 6px; height: 40px; padding: 0 12px 0 16px; border-radius: 20px; background: none; color: var(--ink2); }
  .more i { display: grid; transition: rotate var(--glide) var(--ease); }
  .more .up { rotate: 180deg; }
  .facts { display: grid; justify-items: center; width: 100%; }
  dl { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 1fr)); width: min(100%, 460px); margin: 8px 0 4px; }
  dl div { display: flex; flex-direction: column-reverse; text-align: center; }
  dt { color: var(--ink2); font: 500 14px/20px var(--text); }
  dd { margin: 0; color: var(--ink); font: 600 24px/30px var(--display); font-variant-numeric: tabular-nums; }
  .facts p { margin-top: 6px; font-size: 15px; line-height: 22px; }
  .look { margin-top: 8px; padding: 0 18px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); color: var(--ink); }

  /* (As wide as the field over them.) */
  .middle .open { width: calc(var(--own) + 24px); margin-left: calc(var(--x) - 12px); }
  .narrow .open { grid-template-columns: minmax(0, 1fr); padding-bottom: 12px; }
  @media (min-width: 560px) { .narrow .open { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
  @media (max-width: 420px) { p { font-size: 16px; line-height: 24px; } dd { font-size: 21px; } }
  @media (max-height: 560px) {
    .who { padding-top: 2px; }
    h2 { font-size: 32px; }
    p { margin-top: 4px; font-size: 15px; line-height: 22px; }
    .open, .narrow .open { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    /* (Wide enough for each to say all of it, whatever the field's own width is.) */
    .open, .narrow .open, .middle .open { width: min(640px, 100% - 32px); margin-left: calc((100% - min(640px, 100% - 32px)) / 2); padding-bottom: 8px; }
    .opening { min-height: 40px; padding: 8px 14px; white-space: nowrap; }
    .first { margin-top: 0; }
  }
  @media (max-height: 560px) and (max-width: 640px) { .open, .narrow .open { grid-template-columns: auto auto; } .opening { padding: 8px 12px; font-size: 14.5px; } }
  /* (Where there is room for a few only, the river keeps its own: two to begin with are enough.) */
  @media (max-width: 559px) and (max-height: 700px) { .narrow .open .opening:nth-child(n + 3) { display: none; } h2 { font-size: 36px; } .who { padding-top: 6px; } }
  @media (min-width: 720px) and (max-height: 620px) { .open, .narrow .open, .middle .open { grid-template-columns: minmax(0, 1fr); width: calc(var(--own) + 24px); margin-left: calc(var(--x) - 12px); } .opening:nth-child(n + 3) { display: none; } }
  @media (max-height: 380px) { p { display: none; } }
</style>
