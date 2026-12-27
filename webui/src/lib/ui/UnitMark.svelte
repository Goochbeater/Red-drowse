<script lang="ts">
  // The mark a unit is known by, wherever one stands: a dot for an MLP neuron, a tile for a neuron of what attention
  // carries, a diamond for one of how it looks. What a word looks for is that diamond's lower half and what it is found by
  // the upper one: they fit together where the two match. A head is a slab, an expert a pill. The model's own are the color
  // of their layer; one that was made for the model is gold leaf, and catches the light now and then.
  import type { UnitKind } from "../unitTerms";

  let { kind, tint, fitted = false, size = 11, late = 0 }: { kind: UnitKind; tint: string; fitted?: boolean; /** How wide a dot would be, in px. */ size?: number; /** When it catches the light, in s after its neighbors do. */ late?: number } = $props();
</script>

<i class="mark {kind}" class:fitted style:--own={tint} style:--d="{size}px" style:--glint="{-late}s" aria-hidden="true"></i>

<style>
  .mark { position: relative; display: inline-block; flex: none; box-sizing: border-box; width: var(--d); height: var(--d); overflow: hidden; border-radius: 50%; background: var(--own); }
  .ov { width: calc(var(--d) * 0.92); height: calc(var(--d) * 0.92); border-radius: 25%; }
  .qk, .q, .k { --turned: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 26 26' preserveAspectRatio='none'%3E%3Cpath d='M10.8 2.2Q13 0 15.2 2.2L23.8 10.8Q26 13 23.8 15.2L15.2 23.8Q13 26 10.8 23.8L2.2 15.2Q0 13 2.2 10.8Z'/%3E%3C/svg%3E"); border-radius: 0; -webkit-mask: var(--turned) center / 100% 100% no-repeat; mask: var(--turned) center / 100% 100% no-repeat; }
  /* (Clipped a hair inside of the mask: Safari rounds the two apart, and the color showed as a frame around them.) */
  .qk { width: calc(var(--d) * 1.24); height: calc(var(--d) * 1.24); clip-path: inset(0.5px); }
  .q, .k { width: calc(var(--d) * 1.5); height: calc(var(--d) * 0.75); -webkit-mask-size: 100% 200%; mask-size: 100% 200%; }
  .q { -webkit-mask-position: 0 100%; mask-position: 0 100%; clip-path: inset(0 0.5px 0.5px); }
  .k { -webkit-mask-position: 0 0; mask-position: 0 0; clip-path: inset(0.5px 0.5px 0); }
  .head, .expert { width: calc(var(--d) * 1.45); height: calc(var(--d) * 0.7); border-radius: calc(var(--d) * 0.18); }
  .expert { border-radius: calc(var(--d) * 0.35); }

  /* Leaf: lighter where the light falls on it, its two halves at two angles to it. */
  .fitted { --leaf: var(--own); background: linear-gradient(135deg, color-mix(in oklab, var(--leaf), white 34%), var(--leaf) 46%, color-mix(in oklab, var(--leaf), black 13%)); }
  .fitted.k { background: linear-gradient(120deg, color-mix(in oklab, var(--leaf), white 38%), color-mix(in oklab, var(--leaf), white 6%)); }
  .fitted.q { background: linear-gradient(120deg, var(--leaf), color-mix(in oklab, var(--leaf), black 16%)); }
  /* (On white the ramp is dark enough to read as a line; a leaf of that size may shine.) */
  :global(:root[data-theme="light"]) .fitted { --leaf: color-mix(in oklab, var(--own), #ffab00 46%); }
  .fitted::after { content: ""; position: absolute; inset: -30% -60%; background: linear-gradient(112deg, transparent 38%, rgb(255 252 235 / 0.85) 50%, transparent 62%); translate: -100% 0; animation: glint 7s cubic-bezier(0.45, 0, 0.3, 1) var(--glint) infinite; }
  @keyframes glint { 0%, 72% { translate: -100% 0; } 92%, 100% { translate: 100% 0; } }
  :global([data-look="plain"]) .fitted { background: var(--leaf); }
  :global([data-look="plain"]) .fitted::after { content: none; }
  @media (prefers-reduced-motion: reduce) { .fitted::after { animation: none; } }
</style>
