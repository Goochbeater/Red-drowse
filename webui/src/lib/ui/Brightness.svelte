<script lang="ts">
  // How bright light is drawn, with a little of it to see that by.
  import { clamp, told } from "../river/courses";
  import River from "../river/River.svelte";
  import { sample, type Scene } from "../river/stage.svelte";
  import { DIMMEST, look } from "../look.svelte";
  import Slider from "../Slider.svelte";

  let scene = $state<Scene | null>(null), w = $state(0), open = $state(false);
  // (The light comes once the window it stands in has opened.)
  $effect(() => { const timer = setTimeout(() => { open = true; }, 380); return () => clearTimeout(timer); });
  const HIGH = 76, wave = (s: number) => HIGH / 2 + Math.sin(s * 7.4 + 0.6) * 9;
  $effect(() => { if (scene && w) scene.lay([{ key: "river", units: true, lights: 0, speed: 0.6, gather: 0.7, sway: 2, fade: 0.06, at: told((s) => [w * s, wave(s), clamp(9 + 5 * Math.sin(s * 11), 5, 15), 1] as const) }], { seconds: 0.9 }); });
</script>

<div class="row bright"><span class="what"><b>Brightness</b><small>How strong all light is drawn.</small></span><span class="by"><Slider value={look.light} min={DIMMEST} max={1} step={0.01} ariaLabel="Brightness" displayValue={`${Math.round(look.light * 100)}%`} oninput={(to) => look.shine(to)} /></span></div>
<div class="sample" bind:clientWidth={w} style:height="{HIGH}px" aria-hidden="true">{#if open}<River bind:scene stage={sample} edge={{ left: 16, top: 24, right: 16, bottom: 24 }} />{/if}</div>

<style>
  .by { width: min(200px, 46%); }
  .sample { position: relative; margin: 14px 0 6px; }
</style>
