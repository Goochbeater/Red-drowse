<script lang="ts">
  // Fish-eye horizontal token scrubber adapted from Daughter's Strand physics in pure Logprob.
  // The active token sits centered over a depth-ramp wash; dragging, horizontal wheeling, clicking,
  // or using arrow keys glides through the reply while keeping Word Reading live.
  import { onMount, untrack } from "svelte";
  import { Soft } from "@stdlogits/logprob";
  import type { TokenScore } from "../../lib/types";
  import { reducedMotion } from "../../lib/simple/layout";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";

  let {
    tokens,
    at,
    tint = "var(--tint)",
    onpick,
  }: {
    tokens: readonly TokenScore[];
    at: number;
    tint?: string;
    onpick: (index: number) => void;
  } = $props();

  let strandEl: HTMLElement | null = $state(null);
  const itemEls: (HTMLElement | null)[] = $state([]);
  let half = 180;

  const widthCache = new Map<string, number>();
  let measureCtx: CanvasRenderingContext2D | null = null;
  function measureLabelWidth(label: string): number {
    const cached = widthCache.get(label);
    if (cached !== undefined) return cached;
    if (!measureCtx && typeof document !== "undefined") {
      measureCtx = document.createElement("canvas").getContext("2d");
      if (measureCtx) measureCtx.font = `500 14px "Wix Madefor Text", system-ui, sans-serif`;
    }
    const raw = measureCtx ? measureCtx.measureText(label).width : label.length * 8.6;
    const width = Math.max(36, Math.min(168, Math.ceil(raw) + 22));
    if (widthCache.size > 2048) widthCache.clear();
    widthCache.set(label, width);
    return width;
  }

  const labels = $derived(tokens.map((t) => formatTokenDisplay(t.text)));
  const widths = $derived(labels.map(measureLabelWidth));
  const spread = $derived(widths.map((w) => Math.min(32, w * 0.24 + 8)));

  let middles: number[] = [];
  function rebuildMiddles(w: readonly number[]): void {
    let x = 0;
    middles = w.map((one, i) => (x += i ? (one + w[i - 1]) / 2 : 0));
  }
  untrack(() => rebuildMiddles(widths));

  let pos = untrack(() => Math.max(0, Math.min(tokens.length - 1, at)));
  const spring = new Soft([pos], 0.22);
  let aim = pos;
  let lastTs = 0;
  let rafId = 0;
  let hold: { x: number; from: number; moved: boolean; velocity: number; then: number; seen: number } | null = null;

  function interp(arr: readonly number[], index: number): number {
    if (arr.length === 0) return 0;
    const lo = Math.max(0, Math.min(arr.length - 1, Math.floor(index)));
    const hi = Math.min(arr.length - 1, lo + 1);
    return arr[lo] + (arr[hi] - arr[lo]) * Math.max(-1, Math.min(1, index - lo));
  }

  function along(i: number): number {
    return (middles[i] ?? 0) - interp(middles, pos) + Math.tanh((i - pos) * 1.6) * interp(spread, pos);
  }

  function indexAtX(x: number): number {
    if (middles.length <= 1) return 0;
    let i = 0;
    while (i < middles.length - 1 && middles[i + 1] <= x) i += 1;
    const next = middles[i + 1] ?? middles[i] + 44;
    return x < 0 ? x / 44 : i + (x - middles[i]) / Math.max(1, next - middles[i]);
  }

  function layout(): void {
    if (!strandEl) return;
    const washW = Math.max(56, Math.min(160, interp(widths, pos) * 1.24));
    strandEl.style.setProperty("--strand-wash", `${washW.toFixed(1)}px`);
    for (let i = 0; i < middles.length; i += 1) {
      const el = itemEls[i];
      if (!el) continue;
      const x = along(i);
      const far = Math.max(0, Math.abs(x) + (widths[i] ?? 40) / 2 - 20) / Math.max(40, half);
      if (far > 1.18) {
        el.style.visibility = "hidden";
        continue;
      }
      el.style.visibility = "";
      const scale = 1 + 0.24 * Math.exp(-(((i - pos) / 0.65) ** 2));
      const opacity = Math.max(0.08, 1 - far ** 4);
      el.style.transform = `translate(-50%, -50%) translateX(${x.toFixed(2)}px) scale(${scale.toFixed(3)})`;
      el.style.opacity = opacity.toFixed(3);
    }
  }

  function startFrame(): void {
    if (!rafId) {
      lastTs = performance.now();
      rafId = requestAnimationFrame(step);
    }
  }

  function step(now: number): void {
    rafId = 0;
    const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000));
    lastTs = now;
    let moving = false;
    if (hold) {
      spring.snap([pos]);
    } else {
      spring.aim([aim]);
      moving = spring.step(dt);
      pos = spring.at[0];
      if (!moving || Math.abs(aim - pos) < 0.003) {
        pos = aim;
        spring.snap([aim]);
        moving = false;
      }
    }
    layout();
    if (!hold && moving) startFrame();
  }

  function clampIdx(i: number): number {
    return Math.max(0, Math.min(tokens.length - 1, Math.round(i)));
  }

  function pick(to: number): void {
    const next = clampIdx(to);
    if (next !== at && tokens.length > 0) onpick(next);
  }

  $effect(() => {
    rebuildMiddles(widths);
    aim = clampIdx(at);
    if (pos > tokens.length - 1) pos = aim;
    if (!hold) startFrame();
  });

  function onPointerDown(event: PointerEvent): void {
    if (event.button !== 0 || !strandEl) return;
    strandEl.setPointerCapture(event.pointerId);
    hold = {
      x: event.clientX,
      from: interp(middles, pos),
      moved: false,
      velocity: 0,
      then: event.timeStamp,
      seen: event.clientX,
    };
  }

  function onPointerMove(event: PointerEvent): void {
    if (!hold) return;
    const dx = event.clientX - hold.x;
    const dt = event.timeStamp - hold.then;
    if (!hold.moved && Math.abs(dx) < 5) return;
    hold.moved = true;
    if (dt > 0) {
      hold.velocity = hold.velocity * 0.6 + 0.4 * ((event.clientX - hold.seen) / dt);
      hold.seen = event.clientX;
      hold.then = event.timeStamp;
    }
    pos = Math.max(-0.4, Math.min(tokens.length - 0.6, indexAtX(hold.from - dx)));
    startFrame();
    pick(pos);
  }

  function onPointerUp(event: PointerEvent): void {
    if (!hold || !strandEl) return;
    const { moved, velocity, then } = hold;
    hold = null;
    if (moved) {
      const coast = !reducedMotion() && event.timeStamp - then < 80 ? velocity * 120 : 0;
      aim = clampIdx(pos - coast / Math.max(36, interp(widths, pos)));
      spring.snap([pos]);
      spring.aim([aim]);
    } else {
      const box = strandEl.getBoundingClientRect();
      const x = event.clientX - box.left - box.width / 2;
      let best = 0;
      let bestDist = Infinity;
      for (let i = 0; i < tokens.length; i += 1) {
        const d = Math.abs(along(i) - x);
        if (d < bestDist) {
          bestDist = d;
          best = i;
        }
      }
      aim = clampIdx(best);
    }
    pick(aim);
    startFrame();
  }

  let wheelAccum = 0;
  function onWheel(event: WheelEvent): void {
    const delta = Math.abs(event.deltaX) >= Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(delta) < 0.5) return;
    event.preventDefault();
    wheelAccum += delta / Math.max(36, interp(widths, pos));
    const stepBy = Math.trunc(wheelAccum);
    if (stepBy !== 0) {
      wheelAccum -= stepBy;
      pick(at + stepBy);
    }
  }

  function onKeyDown(event: KeyboardEvent): void {
    const target = {
      ArrowLeft: at - 1,
      ArrowRight: at + 1,
      ArrowUp: at - 1,
      ArrowDown: at + 1,
      Home: 0,
      End: tokens.length - 1,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    pick(target);
  }

  onMount(() => {
    rebuildMiddles(widths);
    if (strandEl) {
      half = strandEl.clientWidth / 2;
      layout();
      const ro = new ResizeObserver(() => {
        if (!strandEl) return;
        half = strandEl.clientWidth / 2;
        layout();
      });
      ro.observe(strandEl);
      return () => {
        ro.disconnect();
        cancelAnimationFrame(rafId);
      };
    }
    return () => cancelAnimationFrame(rafId);
  });
</script>

<div
  class="strand"
  role="slider"
  tabindex="0"
  aria-label="Words in this reply"
  aria-valuemin="1"
  aria-valuemax={Math.max(1, tokens.length)}
  aria-valuenow={at + 1}
  aria-valuetext={labels[at] ?? ""}
  style:--strand-tint={tint}
  style:--strand-wash="68px"
  bind:this={strandEl}
  onpointerdown={onPointerDown}
  onpointermove={onPointerMove}
  onpointerup={onPointerUp}
  onpointercancel={() => { hold = null; startFrame(); }}
  onwheel={onWheel}
  onkeydown={onKeyDown}
>
  {#each labels as label, i (i)}
    <span class="tok-item" class:own={i === at} bind:this={itemEls[i]}>{label}</span>
  {/each}
</div>

<style>
  .strand {
    position: relative;
    isolation: isolate;
    height: 52px;
    overflow: hidden;
    border-radius: var(--r-box);
    mask-image: linear-gradient(90deg, transparent, #000 32px, #000 calc(100% - 32px), transparent);
    cursor: grab;
    touch-action: pan-y;
    user-select: none;
    -webkit-user-select: none;
  }
  .strand:active { cursor: grabbing; }
  .strand:focus-visible { outline: 2px solid var(--tint); outline-offset: -2px; }
  .strand::before {
    content: "";
    position: absolute;
    z-index: -1;
    left: 50%;
    top: 50%;
    width: var(--strand-wash, 68px);
    height: 36px;
    translate: -50% -50%;
    border-radius: var(--r-pill);
    background: color-mix(in oklch, var(--strand-tint, var(--tint)) 16%, transparent);
    transition: background-color var(--glide) var(--ease);
  }
  .tok-item {
    position: absolute;
    left: 50%;
    top: 50%;
    color: var(--ink3);
    font: var(--type-small);
    white-space: pre;
    will-change: transform, opacity;
    transition: color var(--fast) var(--ease);
  }
  .tok-item.own {
    color: var(--ink);
    font-weight: 600;
  }
</style>
