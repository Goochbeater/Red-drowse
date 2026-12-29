<script lang="ts">
  // How far something has come. The one loading bar there is: a thread of light through a line of dust (lightBar.ts), or a
  // plain bar where the pictures are plain. Without a share, something is being done and nobody knows for how long.
  import { onMount } from "svelte";
  import { reducedMotion } from "@stdlogits/logprob";
  import { look } from "../look.svelte";
  import { night, onNight } from "../night";
  import { lightBar, type LightBar } from "./lightBar";

  let { share, label, says, high = 26 }: { /** From 0 to 1. */ share: number | null; label: string; /** How far it is, in words, where that is more than a percentage. */ says?: string; /** How tall it stands, in px. */ high?: number } = $props();
  let canvas: HTMLCanvasElement | null = $state(null), w = $state(0), bar: LightBar | null = null;
  const percent = $derived(share === null ? undefined : Math.floor(Math.min(1, share) * 100));

  $effect(() => {
    if (!canvas) { bar = null; return; }
    const own = bar = lightBar(canvas, { still: reducedMotion(), dark: night() });
    const off = onNight(() => own.night(night()));
    return () => { off(); own.stop(); if (bar === own) bar = null; };
  });
  $effect(() => { if (canvas && w) bar?.size(w, high); });
  $effect(() => { if (canvas) bar?.show(share); else void share; });
  let ready = $state(false);
  onMount(() => { ready = true; });
</script>

<div class="light-bar" style:height="{high}px" role="progressbar" aria-label={label} aria-valuemin="0" aria-valuemax="100" aria-valuenow={percent} aria-valuetext={says || undefined} bind:clientWidth={w}>
  {#if look.plain}<span class="track"><i class:unknown={share === null} style:scale="{share ?? 1} 1"></i></span>
  {:else if ready}<canvas bind:this={canvas}></canvas>{/if}
</div>

<style>
  .light-bar { position: relative; width: 100%; min-width: 0; }
  canvas { position: absolute; inset: 0; width: 100%; height: 100%; opacity: max(0.6, var(--light, 1)); }
  .track { position: absolute; left: 0; right: 0; top: 50%; height: 6px; margin-top: -3px; overflow: hidden; border-radius: 3px; background: color-mix(in oklab, var(--ink3) 26%, var(--ground, var(--paper))); }
  i { display: block; height: 100%; border-radius: 3px; background: var(--tint); transform-origin: left; transition: scale 400ms linear; }
  .unknown { opacity: 0.4; }
  @media (forced-colors: active) { canvas { display: none; } .light-bar { outline: 1px solid CanvasText; } }
</style>
