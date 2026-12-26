<script lang="ts">
  // The sheet over the page that text is drawn on while it changes. Nothing is on it otherwise.
  import { onMount } from "svelte";
  import { sheet } from "./change";
  let canvas: HTMLCanvasElement;
  onMount(() => sheet.hold(canvas));
</script>

<canvas bind:this={canvas} aria-hidden="true"></canvas>

<style>
  canvas { position: fixed; inset: 0; z-index: 48; width: 100vw; height: 100vh; height: 100lvh; pointer-events: none; }
</style>
