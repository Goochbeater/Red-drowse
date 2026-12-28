<script lang="ts">
  // An element filled with light. What is in it is laid by whoever has its scene, in px from its own top left corner; the
  // light goes `edge` px further out on each side, and has gone out by then.
  import { onMount } from "svelte";
  import { pictures, type Edge, type Scene, type Stage } from "./stage.svelte";

  let { scene = $bindable(null), stage = pictures, edge = { left: 0, top: 0, right: 0, bottom: 0 } }: { scene?: Scene | null; stage?: Stage; edge?: Edge } = $props();
  let host: HTMLElement;
  onMount(() => { const own = stage.open(host, edge); scene = own; return () => { own.close(); if (scene === own) scene = null; }; });
  $effect(() => { if (scene) scene.edge = edge; });
</script>

<div bind:this={host} class="light" aria-hidden="true" style:inset="{-edge.top}px {-edge.right}px {-edge.bottom}px {-edge.left}px"></div>

<style>
  .light { position: absolute; pointer-events: none; }
  /* (Its light has gone over into another picture: what it leaves here isn't shown.) */
  .light:global([data-over]) > :global(canvas) { visibility: hidden; }
</style>
