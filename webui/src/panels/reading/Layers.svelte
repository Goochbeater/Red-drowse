<script lang="ts">
  // When it settled on this word. The light runs from the first layer to the last, and gathers with the words each layer
  // would have said, by how likely it held them. The glass stands over one layer; what that layer would have said is
  // written under it, and in the place of the word itself. Each of those words can be followed back to what led to it.
  import Waits from "../../lib/ui/Waits.svelte";
  import { untrack } from "svelte";
  import { fadeIn, stagger } from "@stdlogits/logprob";
  import { percent, type Rung } from "../../lib/simple/word";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { braid } from "../../lib/simple/braid";
  import { clamp, told } from "../../lib/river/courses";
  import type { Scene } from "../../lib/river/stage.svelte";
  import Scale from "../simple/Scale.svelte";

  let { w, h, narrow, scene, rungs, word, settled, waiting, onlayer, onfollow }: {
    w: number;
    h: number;
    narrow: boolean;
    scene: Scene | null;
    rungs: readonly Rung[];
    word: string;
    /** The layer from which on it was this word. */
    settled: number | null;
    waiting: boolean;
    /** The layer that is looked at, by its own best guess; null once nobody is looking. */
    onlayer?: (guess: string | null) => void;
    /** What led to a word at a layer; without a layer, to the word at the end. */
    onfollow?: (layer: number | null, word: { id: number | null; text: string }) => void;
  } = $props();

  const n = $derived(Math.max(2, rungs.length)), pad = 14;
  /** (On a phone on its side the words stand beside the picture: there is no room under it.) */
  const beside = $derived(narrow && h < 300 && w > 520), pw = $derived(beside ? w - 218 : w);
  const high = $derived(beside ? h - 40 : clamp(h * (narrow ? 0.46 : 0.5), 120, 330)), mid = $derived(high * 0.5), under = $derived(beside ? 0 : high + (narrow ? 56 : 76));
  const X = (layer: number) => pad + ((pw - 2 * pad) * layer) / (n - 1);
  const full = $derived(clamp(high * 0.1, 11, 30)), gap = $derived(clamp(high * 0.175, 24, 56));
  const way = $derived(braid(rungs, word, { full, gap, most: narrow ? 5 : 7, step: (pw - 2 * pad) / (n - 1) }));

  let at = $state<number | null>(null), held = $state(false);
  const seen = $derived(clamp(at ?? settled ?? n - 1, 0, n - 1)), rung = $derived(rungs[seen] ?? null);
  // (Over the last layer it still stands inside a phone's window.)
  const r = $derived(clamp(high * 0.16, 24, narrow ? 26 : 46));
  /** As large as it is likely, and no wider than its column. */
  const size = (text: string, p: number) => Math.max(14, Math.min(clamp(16 + 13 * Math.sqrt(p), 16, 28), (beside ? w - pw - 74 : w - 60) / Math.max(1, text.trim().length * 0.56)));
  // (Another word begins where that one was settled.)
  let of = untrack(() => rungs);
  $effect(() => { if (rungs !== of) { of = rungs; at = null; } });
  $effect(() => { onlayer?.(at === null || !rung ? null : rung.trust >= 0.5 ? rung.top[0]?.text ?? null : null); return () => onlayer?.(null); });

  const courses = $derived([{ key: "layers", braid: way.braid, lights: narrow ? 24_000 : 70_000, speed: 40, fade: 0.07, gather: 1, grain: 0.7, at: told((s) => [pad + (pw - 2 * pad) * s, mid, high * 0.4, 1] as const) }]);
  $effect(() => { if (scene) { scene.floor = high; scene.mark([]); scene.fire(null); scene.lay(rungs.length ? courses : [], { seconds: 1.15 }); } });
  $effect(() => { scene?.glass(rungs.length ? { x: X(seen), y: mid + way.off(seen), r, strength: 3.4 } : null); });

  /** Names keep inside the picture, off the glass and off each other: one that would lie on a likelier one steps outward, or stays away. */
  const labels = $derived.by(() => {
    const set: { text: string; x: number; y: number; half: number }[] = [];
    for (const one of way.labels.filter(({ final }) => !final).sort((a, b) => b.p - a.p)) {
      const half = one.text.trim().length * 4 + 4, side = one.off <= 0 ? -1 : 1, x = clamp(X(one.layer), half, pw - half);
      for (let y = clamp(mid + one.off + side * (full * one.p + 15), 9, high - 9), tries = 0; tries < 3; y += side * 18, tries += 1) {
        if (y < 9 || y > high - 9) break;
        if (set.some((other) => Math.abs(other.x - x) < other.half + half + 6 && Math.abs(other.y - y) < 18)) continue;
        set.push({ ...one, x, y, half });
        break;
      }
    }
    return set;
  });

  function look(event: PointerEvent): void {
    if (event.type === "pointermove" && event.pointerType !== "mouse" && !held) return;
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
    at = clamp(Math.round(((event.clientX - box.left - pad) / (pw - 2 * pad)) * (n - 1)), 0, n - 1);
  }
  function keys(event: KeyboardEvent): void {
    const to = event.key === "ArrowUp" ? seen + 1 : event.key === "ArrowDown" ? seen - 1 : event.key === "PageUp" ? seen + 5 : event.key === "PageDown" ? seen - 5 : event.key === "Home" ? 0 : event.key === "End" ? n - 1 : null;
    if (to === null) return;
    event.preventDefault();
    at = clamp(to, 0, n - 1);
  }
</script>

<div class="layers">
  {#if rungs.length}
    <div class="way" role="slider" tabindex="0" aria-label="Layer" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={seen} aria-valuetext="Layer {seen}: {(rung?.trust ?? 0) >= 0.5 ? `${formatTokenDisplay(rung?.top[0]?.text ?? '').trim()}, ${percent(rung?.top[0]?.p ?? 0)}` : 'taking the words in'}" style:height="{high}px" style:width="{pw}px"
      onpointermove={look} onpointerdown={(event) => { held = true; event.currentTarget.setPointerCapture(event.pointerId); look(event); }} onpointerup={() => { held = false; }} onpointercancel={() => { held = false; }} onkeydown={keys}>
      {#each labels as one (one.text)}<span class="name" class:under={Math.abs(X(seen) - one.x) < r + one.text.length * 3 && Math.abs(mid + way.off(seen) - one.y) < r} style:left="{one.x}px" style:top="{one.y}px" in:fadeIn={{ delay: 500 }}>{formatTokenDisplay(one.text).trim() || formatTokenDisplay(one.text)}</span>{/each}
    </div>
    <div class="foot" style:top="{high + 6}px" style:width="{pw}px"><Scale {n} w={pw} x={X} at={seen} /></div>
    {#if rung}
      <div class="said" style:top="{under}px" style:left="{beside ? pw + 14 : 0}px">
        {#if rung.trust >= 0.5 || !rung.read.length}
          <ol class:led={onfollow}>{#each rung.top.slice(0, clamp(Math.floor((h - under - (onfollow ? 34 : 0)) / 36), 2, 6)) as { text, p, id }, i (i)}<li class:own={text === word}>
            {#snippet told_()}<span class="p">{percent(p)}</span><span class="word" style:font-size="{size(text, p)}px">{formatTokenDisplay(text).trim() || formatTokenDisplay(text)}</span>{/snippet}
            {#if onfollow}<button type="button" onclick={() => onfollow(seen === n - 1 && text === word ? null : rung.layer, { id: id ?? null, text })}>{@render told_()}</button>{:else}{@render told_()}{/if}
          </li>{/each}</ol>
          {#if onfollow}<p class="hint">Press a word to see what led to it.</p>{/if}
        {:else}<p>Still taking the words in. It holds <i>{rung.read.slice(0, 5).map(({ text }) => text.trim()).join(", ")}</i>.</p>{/if}
      </div>
    {/if}
  {:else if waiting}<Waits what="Reading its layers" />{/if}
</div>

<style>
  .layers { position: absolute; inset: 0; }
  .way { position: relative; border-radius: var(--r-row); outline-offset: 4px; cursor: ew-resize; touch-action: pan-y; }
  .name { position: absolute; isolation: isolate; translate: -50% -50%; color: var(--ink); font: 500 14px/18px var(--text); white-space: pre; text-shadow: 0 0 2px var(--under), 0 0 3px var(--under), 0 0 5px var(--under); pointer-events: none; transition: opacity var(--fast) var(--ease); }
  /* (The light steps back behind it, however bright it is there.) */
  .name::before { content: ""; position: absolute; z-index: -1; inset: -12px -22px; background: radial-gradient(closest-side, color-mix(in oklab, var(--under) 76%, transparent), color-mix(in oklab, var(--under) 52%, transparent) 45%, transparent); }
  .under { opacity: 0; }
  .foot { position: absolute; left: 0; right: 0; height: 30px; }
  .said { position: absolute; left: 0; right: 0; }
  ol { margin: 0; padding: 0; list-style: none; }
  li, li button { display: flex; align-items: baseline; gap: 14px; height: 36px; }
  li button { min-width: 0; margin-left: -8px; padding: 0 16px 0 8px; border: 0; border-radius: 12px; background: transparent; font: inherit; text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  li button:active { background: var(--wash2); }
  @media (hover: hover) { li button:hover { background: var(--wash); } li button:hover .word { color: var(--ink); } }
  .p { flex: none; width: 46px; color: var(--ink3); font: 500 14px/34px var(--text); font-variant-numeric: tabular-nums; text-align: right; }
  .word { overflow: hidden; color: var(--ink2); font-family: var(--display); font-weight: 600; line-height: 34px; white-space: pre; text-overflow: ellipsis; }
  li:first-child .word { color: var(--ink); }
  .own .word, .own:first-child .word { margin: 0 -8px; padding: 0 8px; border-radius: 9px; background: var(--tint); color: var(--paper); }
  p { max-width: 34em; margin: 0; color: var(--ink2); font: 500 17px/28px var(--text); text-wrap: pretty; }
  p i { color: var(--ink); font-style: normal; }
  .hint { margin: 8px 0 0; color: var(--ink3); font: 400 14px/24px var(--text); }
</style>
