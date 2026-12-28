<script lang="ts">
  // The sheet over the page that text is drawn on while it changes. Nothing is on it otherwise.
  import { onMount } from "svelte";
  import { sheet } from "./change";
  let canvas: HTMLCanvasElement;
  onMount(() => sheet.hold(canvas));
</script>

<div class="ink-sheet" aria-hidden="true"><canvas bind:this={canvas}></canvas></div>

<style>
  /* (It lies in the page and is moved along as the page is scrolled. Were it `fixed`, an iPhone would cut the page off above its address bar.) */
  div { position: absolute; inset: 0; z-index: 48; overflow: clip; pointer-events: none; }
  canvas { position: absolute; left: 0; top: 0; width: 100vw; height: 100vh; height: 100lvh; }
</style>
