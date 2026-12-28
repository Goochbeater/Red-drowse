<script lang="ts">
  // The mark a unit is known by, wherever one stands: a dot for an MLP neuron, a tile for a neuron of what attention
  // carries, a diamond for one of how it looks. What a word looks for is that diamond's lower half and what it is found by
  // the upper one: they fit together where the two match. A head is a slab, an expert a pill. All of them are drawn as the
  // river draws its own larger lights, in the color of their layer, and in gold where one was made for the model. (They
  // are cut by scripts/make-marks.mjs; shaders.ts, MARK, is the same in the river.)
  import type { UnitKind } from "../unitTerms";

  let { kind, tint, fitted = false, size = 11, late = 0, unit = "" }: { kind: UnitKind; tint: string; fitted?: boolean; /** How wide a dot would be, in px. */ size?: number; /** When it catches the light, in s after its neighbors do. */ late?: number; /** Which one it is: no two have the same grain. */ unit?: string } = $props();
  const grain = $derived.by(() => { let n = 2166136261; for (const letter of `${kind}${unit}${late}`) n = Math.imul(n ^ letter.charCodeAt(0), 16777619); n ^= n >>> 15; return `${(n >>> 0) % 24}px ${((n >>> 8) >>> 0) % 24}px`; });
</script>

<i class="mark {kind}" class:fitted style:--own={tint} style:--d="{size}px" style:--glint="{-late}s" style:--grain={grain} aria-hidden="true"></i>

<style>
  .mark { --cut: url("./marks/dot.png"); position: relative; display: inline-block; flex: none; overflow: hidden; width: var(--d); height: var(--d); background: linear-gradient(rgb(255 255 255 / 0.16), transparent 60%), url("./marks/grain.png") var(--grain) / 24px, var(--own); -webkit-mask: var(--cut) 0 0 / 100% 100%; mask: var(--cut) 0 0 / 100% 100%; vertical-align: middle; }
  .ov { --cut: url("./marks/ov.png"); width: calc(var(--d) * 0.92); height: calc(var(--d) * 0.92); }
  .qk { --cut: url("./marks/qk.png"); width: calc(var(--d) * 1.2); height: calc(var(--d) * 1.2); }
  .q, .k { width: calc(var(--d) * 1.28); height: calc(var(--d) * 0.78); }
  .q { --cut: url("./marks/q.png"); }
  .k { --cut: url("./marks/k.png"); }
  .head, .expert { width: calc(var(--d) * 1.45); height: calc(var(--d) * 0.7); }
  .head { --cut: url("./marks/head.png"); }
  .expert { --cut: url("./marks/expert.png"); }

  /* One that was made for the model is of gold light, and now and then it brightens. */
  .fitted { background-color: color-mix(in oklab, var(--own), #ffe08a 22%); }
  :global(:root[data-theme="light"]) .fitted { background-color: color-mix(in oklab, var(--own), #ffab00 46%); }
  .fitted::after { content: ""; position: absolute; inset: -30% -60%; background: linear-gradient(112deg, transparent 30%, rgb(255 252 235 / 0.6) 50%, transparent 70%); translate: -100% 0; animation: glint 7s cubic-bezier(0.45, 0, 0.3, 1) var(--glint) infinite; }
  @keyframes glint { 0%, 72% { translate: -100% 0; } 92%, 100% { translate: 100% 0; } }
  /* (Cut three times over, its middle is as full as its edge.) */
  :global([data-look="plain"]) .mark { background-image: none; -webkit-mask: var(--cut) 0 0 / 100% 100%, var(--cut) 0 0 / 100% 100%, var(--cut) 0 0 / 100% 100%; mask: var(--cut) 0 0 / 100% 100%, var(--cut) 0 0 / 100% 100%, var(--cut) 0 0 / 100% 100%; }
  :global([data-look="plain"]) .fitted::after { content: none; }
  @media (prefers-reduced-motion: reduce) { .fitted::after { animation: none; } }
</style>
