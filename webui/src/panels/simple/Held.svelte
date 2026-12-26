<script lang="ts">
  // What is said at a finger held on the model: which neuron is under the glass, and what it fires on. After a press that
  // didn't last: how it is done.
  import { fadeIn, fadeOut, rise } from "@stdlogits/logprob";
  import type { Holding } from "../../lib/simple/holding.svelte";
  import { clamp } from "../../lib/river/courses";

  let { hold, w, top, bottom, open = true }: { hold: Holding; w: number; top: number; bottom: number; /** Letting go opens it. */ open?: boolean } = $props();

  const found = $derived(hold.on ? hold.found : null), label = $derived(found ? hold.labels.label(found.unit, "mlp", found.pole) : null);
  const wide = $derived(Math.min(280, w - 24));
  /** Beside the glass where there is room, over or under it where there isn't. */
  const at = $derived.by(() => {
    if (!found) return null;
    const { x, y } = found, { r } = hold, right = x + r + 14 + wide < w - 12, left = x - r - 14 - wide > 12;
    if (w >= 640 && (right || left)) return { left: right ? x + r + 14 : x - r - 14 - wide, top: clamp(y - 38, top, Math.max(top, bottom - 76)), side: right ? "right" : "left" };
    return { left: clamp(x - wide / 2, 12, w - wide - 12), top: y - r - 88 > top - 60 ? y - r - 88 : y + r + 12, side: "mid" };
  });
</script>

{#if at && found}
  <div class="held {at.side}" style:left="{at.left}px" style:top="{at.top}px" style:width="{wide}px" aria-hidden="true" in:rise={{ duration: 200, y: 4 }} out:fadeOut>
    <span><b class:quiet={!label}>{label?.text ?? `Neuron ${found.index}`}</b><small>Layer {found.layer}, neuron {found.index}{open ? ". Let go to open it" : ""}</small></span>
  </div>
{:else if hold.hint}
  <div class="held mid" style:left="{clamp(hold.hint.x - wide / 2, 12, w - wide - 12)}px" style:top="{hold.hint.y - 58}px" style:width="{wide}px" role="status" in:rise={{ duration: 200, y: 4 }} out:fadeOut><span><small>Press and hold to look closer</small></span></div>
{/if}

<style>
  .held { position: absolute; z-index: 3; display: flex; pointer-events: none; }
  .left { justify-content: flex-end; }
  .mid { justify-content: center; text-align: center; }
  span { display: grid; gap: 1px; max-width: 100%; padding: 9px 14px 10px; border-radius: 16px; background: color-mix(in oklab, var(--paper) 92%, transparent); -webkit-backdrop-filter: blur(16px) saturate(1.3); backdrop-filter: blur(16px) saturate(1.3); box-shadow: 0 0 0 1px var(--pane-edge); }
  b { display: -webkit-box; overflow: hidden; -webkit-line-clamp: 2; line-clamp: 2; -webkit-box-orient: vertical; color: var(--ink); font: 600 16px/21px var(--text); }
  .quiet { font-weight: 500; }
  small { color: var(--ink2); font: 500 13.5px/19px var(--text); font-variant-numeric: tabular-nums; }
  :global([data-look="plain"]) span { background: var(--paper); }
</style>
