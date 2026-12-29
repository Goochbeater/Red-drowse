<script lang="ts">
  // One thing to turn up or down: what it is toward at either end, nothing in the middle. A press on an end's name goes a
  // measured way toward it; a second press on it, or a double press on the dial, takes it off again.
  let { value, min = -1, max = 1, step = 0.01, start, ends, name, amount, tint = "var(--tint)", snug = false, written = false, onset }: {
    value: number;
    min?: number;
    max?: number;
    step?: number;
    /** How far a press on an end's name goes; for each end, the left one first, where they differ. */
    start: number | readonly [number, number];
    /** What each end is toward: the left one below nothing, the right one above. An end without a name isn't there. */
    ends: readonly [string | null, string];
    /** What it is, for someone who can't see it. */
    name: string;
    /** The strength as it is written in a recipe. */
    amount: string | null;
    tint?: string;
    /** It stands alone: its names take no more room than they need. */
    snug?: boolean;
    /** The strength stands beside it already, so the thumb needn't carry it. */
    written?: boolean;
    onset: (value: number) => void;
  } = $props();

  /** Where a finger has it. The thumb stays under it, while what it is set to goes in steps. */
  let held = $state<number | null>(null), pressed = false, x = 0;
  const at = $derived(held ?? ((Math.max(min, Math.min(max, value)) - min) / (max - min)) * 100), zero = $derived(((0 - min) / (max - min)) * 100);
  const under = (input: HTMLInputElement) => { const box = input.getBoundingClientRect(); return Math.max(0, Math.min(100, ((x - box.left - 10) / (box.width - 20)) * 100)); };
  function press(event: PointerEvent & { currentTarget: HTMLInputElement }): void { if (event.button !== 0) return; pressed = true; x = event.clientX; event.currentTarget.setPointerCapture(event.pointerId); }
  // (Only once it has moved the dial: an iPhone lets a press beside the thumb do nothing.)
  function drag(event: PointerEvent & { currentTarget: HTMLInputElement }): void { x = event.clientX; if (held !== null) held = under(event.currentTarget); }
  const free = () => { pressed = false; held = null; };
  function slide(event: Event & { currentTarget: HTMLInputElement }): void {
    // (A finger finds nothing by coming near it. A key goes step by step, and would never get away from it.)
    const raw = Number(event.currentTarget.value), next = pressed && Math.abs(raw) < (max - min) * 0.022 ? 0 : raw;
    if (next === 0) event.currentTarget.value = "0";
    if (pressed) held = under(event.currentTarget);
    onset(next);
  }
  const go = (side: 1 | -1) => onset(Math.sign(value) === side ? 0 : side * (typeof start === "number" ? start : start[side < 0 ? 0 : 1]));
</script>

<div class="dial" class:on={value !== 0} class:one={min >= 0} class:snug class:held={held !== null} style:--own={tint}>
  {#if ends[0] !== null}<button type="button" class:toward={value < 0} aria-pressed={value < 0} onclick={() => go(-1)}>{ends[0]}</button>{/if}
  <div class="way">
    <i class="track"></i><i class="fill" style:left="{Math.min(at, zero)}%" style:width="{Math.abs(at - zero)}%"></i>{#if min < 0}<i class="none" style:left="{zero}%"></i>{/if}<i class="thumb" data-catch style:left="{at}%" style:--at={at}>{#if !written}<b aria-hidden="true">{amount}</b>{/if}</i>
    <input type="range" {min} {max} {step} {value} aria-label={name} aria-valuetext={value === 0 ? "off" : `${value < 0 ? ends[0] : ends[1]}, ${amount}`} oninput={slide} ondblclick={() => onset(0)} onpointerdown={press} onpointermove={drag} onpointerup={free} onpointercancel={free} onlostpointercapture={free} />
  </div>
  <button type="button" class:toward={value > 0} aria-pressed={value > 0} onclick={() => go(1)}>{ends[1]}</button>
</div>

<style>
  .dial { display: grid; grid-template-columns: 104px minmax(0, 1fr) 104px; align-items: center; column-gap: 14px; height: 40px; }
  .snug, .dial.snug { grid-template-columns: auto minmax(0, 1fr) auto; column-gap: 16px; }
  .one { grid-template-columns: minmax(0, 1fr) auto; }
  button { min-width: 0; height: 36px; padding: 0; border: 0; background: none; overflow: hidden; color: var(--ink2); font: 500 15px/36px var(--text); text-align: left; white-space: nowrap; text-overflow: ellipsis; cursor: pointer; transition: color var(--glide) var(--ease), font-weight var(--glide) var(--ease); }
  button:first-child { text-align: right; }
  .on button { color: var(--ink3); }
  .on .toward { color: var(--ink); font-weight: 600; }
  /* (Where there is only one it needn't be told from another, and the way beside it keeps its length.) */
  .one .toward { font-weight: 500; }
  @media (hover: hover) { button:hover { color: var(--ink); } }
  @media (pointer: coarse) { .dial, button { height: 44px; } button { line-height: 44px; } }
  .way { position: relative; height: 36px; container-type: inline-size; }
  i { position: absolute; top: 50%; translate: 0 -50%; pointer-events: none; }
  .track { left: 0; right: 0; height: 2px; border-radius: 1px; background: var(--way); }
  .none { width: 2px; height: 10px; margin-left: -1px; border-radius: 1px; background: color-mix(in oklab, var(--ink) 66%, var(--paper)); }
  .fill { height: 4px; border-radius: 2px; background: var(--own); transition: left var(--fast) var(--ease), width var(--fast) var(--ease); }
  .thumb { width: 18px; height: 18px; margin-left: -9px; border-radius: 50%; background: color-mix(in oklab, var(--ink) 55%, var(--paper)); scale: 0.6; transition: left var(--fast) var(--ease), background-color var(--glide) var(--ease), scale var(--glide) var(--ease); }
  .held .fill { transition: none; }
  .held .thumb { transition: background-color var(--glide) var(--ease), scale var(--glide) var(--ease); }
  .on .thumb, .way:hover .thumb, .way:active .thumb, .way:focus-within:has(input:focus-visible) .thumb { scale: 1; }
  .on .thumb { background: var(--own); }
  .way:active .thumb { scale: 1.2; }
  /* (It stands over the thumb, but never beyond either end of the way: a sheet would cut it there.) */
  .thumb b { --x: calc(var(--at) * 1cqi); --in: calc(-50% + max(0px, 20px - var(--x)) - max(0px, 20px - 100cqi + var(--x))); position: absolute; left: 50%; bottom: calc(100% + 5px); translate: var(--in) 0; padding: 0 7px; border-radius: 7px; background: var(--ink); color: var(--paper); font: 600 12px/20px var(--text); font-variant-numeric: tabular-nums; opacity: 0; transition: opacity var(--glide) var(--ease); }
  .on .way:active .thumb b, .on .way:has(input:focus-visible) .thumb b { opacity: 1; }
  input { position: absolute; inset: 0 -10px; width: calc(100% + 20px); height: 100%; margin: 0; opacity: 0; cursor: pointer; touch-action: pan-y; }
  .way:focus-within:has(input:focus-visible) .thumb { box-shadow: 0 0 0 3px var(--paper), 0 0 0 5px var(--tint); }
  @media (max-width: 420px) { .dial:not(.one, .snug) { grid-template-columns: 92px minmax(0, 1fr) 92px; column-gap: 10px; } button { font-size: 14.5px; } }
</style>
