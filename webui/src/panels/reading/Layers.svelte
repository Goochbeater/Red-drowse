<script lang="ts">
  // When it settled on this word, layer by layer. Every word that a layer would have said has a lane of its own, the light in
  // it as wide as that layer was sure of it, and says what it is and how far it came. A line stands at one layer: under the
  // picture is what that layer would have said, in numbers, and what in that layer pushed for the word that was written. Each
  // word can be followed back to what led to it, and each neuron opened.
  import Waits from "../../lib/ui/Waits.svelte";
  import { untrack } from "svelte";
  import { fadeIn } from "@stdlogits/logprob";
  import { percent, type Anatomy, type Rung } from "../../lib/simple/word";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { steps } from "../../lib/simple/steps";
  import type { Named, Unnamed } from "../../lib/simple/named.svelte";
  import { clamp, told } from "../../lib/river/courses";
  import type { Scene } from "../../lib/river/stage.svelte";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { night, onNight } from "../../lib/night";
  import { brief } from "../../lib/brief";
  import { textWidth } from "../../lib/ui/textWidth.svelte";
  import { unitShort } from "../../drawers/token/anatomy";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import Scale from "../simple/Scale.svelte";

  let { w, h, narrow, scene, rungs, word, settled, waiting, anatomy = null, called = undefined, onlayer, onfollow, onunit }: {
    w: number;
    h: number;
    narrow: boolean;
    scene: Scene | null;
    rungs: readonly Rung[];
    word: string;
    /** The layer from which on it was this word. */
    settled: number | null;
    waiting: boolean;
    anatomy?: Anatomy | null;
    /** What those that pushed in a layer are called: told what is on screen and what will be. (The homepage's example has none.) */
    called?: (seen: () => readonly Unnamed[], all: () => readonly Unnamed[]) => Pick<Named, "of">;
    /** The layer that is looked at, by its own best guess; null once nobody is looking. */
    onlayer?: (guess: string | null) => void;
    /** What led to a word at a layer; without a layer, to the word at the end. */
    onfollow?: (layer: number | null, word: { id: number | null; text: string }) => void;
    onunit?: (unit: string, pole: "+" | "-" | null) => void;
  } = $props();

  const n = $derived(Math.max(2, rungs.length)), pad = 10, tidy = (text: string): string => formatTokenDisplay(text).trim() || formatTokenDisplay(text);
  /** (On a phone on its side what is told stands beside the picture: there is no room under it.) */
  const beside = $derived(narrow && h < 300 && w > 520), pw = $derived(beside ? Math.round(w * 0.52) : w);
  const high = $derived(beside ? h - 40 : clamp(h * (narrow ? 0.46 : 0.52), 130, 360)), mid = $derived(high / 2), under = $derived(beside ? 0 : high + (narrow ? 50 : 62));
  const X = (layer: number) => pad + ((pw - 2 * pad) * layer) / (n - 1), step = $derived((pw - 2 * pad) / (n - 1));
  const way = $derived(steps(rungs, word, { high, full: narrow ? 12 : 15, most: narrow ? 5 : 7 }));

  let at = $state<number | null>(null), held = $state(false);
  const seen = $derived(clamp(at ?? settled ?? n - 1, 0, n - 1)), rung = $derived(rungs[seen] ?? null), guesses = $derived(rung !== null && rung.trust >= 0.5);
  // (Another word begins where that one was settled.)
  let of = untrack(() => rungs);
  $effect(() => { if (rungs !== of) { of = rungs; at = null; } });
  $effect(() => { onlayer?.(at === null || !guesses ? null : rung?.top[0]?.text ?? null); return () => onlayer?.(null); });

  // (By day what is thin is hardly there: it is drawn fuller.)
  let dark = $state(night());
  $effect(() => onNight(() => { dark = night(); }));
  const courses = $derived([{ key: "layers", braid: way.braid, lights: narrow ? 24_000 : 70_000, speed: 0.16, fade: 0.02, gather: 1, grain: 0.7, light: dark ? 1 : 1.7, at: told((s) => [pad + (pw - 2 * pad) * s, mid, high * 0.42, 1] as const) }]);
  $effect(() => { if (scene) { scene.floor = high; scene.mark([]); scene.fire(null); scene.glass(null); scene.lay(rungs.length ? courses : [], { seconds: 1.15 }); } });

  /** Each word is named where it comes up, over its light, with the most it came to. */
  /** How wide a list under the picture is, whose names end where there is room for them. */
  let across = $state(0);
  const column = $derived((across - 20 - (!beside && w >= 500 ? 36 : 0)) / (!beside && w >= 500 ? 2 : 1));
  const NAME = $derived(narrow ? 14.5 : 16);
  const names = $derived(way.lanes.map((lane) => {
    const text = tidy(lane.text), much = percent(lane.p), wide = textWidth(text, NAME, { weight: 600, family: "--text" }) + textWidth(much, 13, { weight: 500, family: "--text" }) + 24, x = clamp(X(lane.from) - 8, 0, Math.max(0, pw - wide));
    return { ...lane, text, much, x, y: mid + lane.off - way.half(lane, lane.from, lane.from + wide / step) - 14, tint: depthTint(lane.from / Math.max(1, n - 1)) };
  }));
  /** What the layers before the first guess have taken in. */
  function held_(read: Rung["read"], most: number): string[] {
    const out: string[] = [], least = Math.max(3.5, 0.68 * Math.max(0, ...read.map(({ z }) => z)));
    // (Pieces of a word that is there already say nothing new.)
    for (const { text, z } of read) { const own = tidy(text).toLowerCase(); if (z >= least && /\p{L}{2}/u.test(own) && !out.some((one) => one.includes(own) || own.includes(one))) out.push(own); }
    return out.slice(0, most);
  }

  /** The words a layer would have said, each once however it is written, and none that is hardly there. */
  const said = $derived.by(() => {
    const out: { text: string; p: number; id?: number; raw: string }[] = [];
    for (const { text, p, id } of rung?.top ?? []) { const own = tidy(text), old = out.find((one) => one.text === own); if (old) old.p += p; else out.push({ text: own, p, id, raw: text }); }
    return out.filter(({ p }, i) => p >= 0.001 || i < 1).slice(0, 5);
  });

  const named = untrack(() => called)?.(() => units, () => pushed.flat()) ?? null;
  const pushed = $derived((anatomy?.layers ?? []).map((row) => [...row.neurons, ...(row.ov?.length ? row.ov : row.heads)].filter(({ contribution }) => Math.abs(contribution) >= 0.05).sort((a, b) => Math.abs(b.contribution) - Math.abs(a.contribution)).slice(0, 5)
    .map((one) => ({ unit: one.unit, kind: one.kind as "mlp" | "ov" | "head", layer: row.layer, by: one.contribution, gold: (one as { fitted?: boolean }).fitted === true, pole: (one.kind === "head" ? null : (one.activation ?? one.contribution) >= 0 ? "+" : "-") as "+" | "-" | null })).sort((a, b) => b.by - a.by)));
  const units = $derived(pushed[seen] ?? []);
  const signed = (by: number) => `${by >= 0 ? "+" : "−"}${Math.abs(by).toFixed(Math.abs(by) < 0.95 ? 2 : 1)}`;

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

<div class="layers" class:narrow>
  {#if rungs.length}
    <div class="way" role="slider" tabindex="0" aria-label="Layer" aria-orientation="vertical" aria-valuemin={0} aria-valuemax={n - 1} aria-valuenow={seen} aria-valuetext="Layer {seen}: {guesses ? `${tidy(rung?.top[0]?.text ?? '')}, ${percent(rung?.top[0]?.p ?? 0)}` : 'taking the words in'}" style:height="{high}px" style:width="{pw}px"
      onpointermove={look} onpointerdown={(event) => { held = true; event.currentTarget.setPointerCapture(event.pointerId); look(event); }} onpointerup={() => { held = false; }} onpointercancel={() => { held = false; }} onkeydown={keys}>
      <i class="line" style:translate="{X(seen)}px 0"></i>
      {#if way.early * step > 128}<p class="early">Still taking<br />the words in</p>{/if}
      {#each names as one (one.text)}<span class="name" data-catch class:own={one.final} class:on={guesses && rung?.top[0] && tidy(rung.top[0].text) === one.text} style:left="{one.x}px" style:top="{one.y}px" style:font-size="{NAME}px" style:--own={one.tint} in:fadeIn={{ delay: 420 }}>{one.text}<small>{one.much}</small></span>{/each}
    </div>
    <div class="foot" style:top="{high + 4}px" style:width="{pw}px"><Scale {n} w={pw} x={X} at={seen} /></div>
    {#if rung}
      <div class="under" bind:clientWidth={across} class:two={!beside && w >= 500 && units.length > 0} style:top="{under}px" style:left="{beside ? pw + 24 : 0}px">
        <section>
          {#if guesses || !rung.read.length}
            <h3>{seen === n - 1 ? "The last layer says" : `Layer ${seen} would say`}</h3>
            <ol>{#each said as { text, p, id, raw } (text)}<li class:own={text === tidy(word)} style:--own={depthTint(rung.depth)}>
              <button type="button" disabled={!onfollow} data-tip={onfollow ? "See what led to it" : undefined} onclick={() => onfollow?.(seen === n - 1 && raw === word ? null : rung.layer, { id: id ?? null, text: raw })}><b>{text}</b><i><em style:width="{Math.max(1.5, p * 100)}%"></em></i><span>{percent(p)}</span></button>
            </li>{/each}</ol>
          {:else}
            {@const words = held_(rung.read, 6)}
            <h3>Layer {seen} is still taking the words in</h3>
            {#if words.length}<ul>{#each words as text (text)}<li>{text}</li>{/each}</ul>{:else}<p>No word stands out in it yet.</p>{/if}
          {/if}
        </section>
        {#if units.length}
          <section>
            <h3>What it did for “{tidy(word)}”</h3>
            {#each units as one (one.unit)}
              {@const name = named?.of(one.unit, one.kind, one.pole, true) ?? { text: unitShort(one.unit), sure: false }}{@const tint = (one.gold ? depthTint2 : depthTint)(rung.depth) ?? "var(--tint)"}
              {@const short = brief(name.text, (some) => textWidth(some, 16, { weight: 600, family: "--text" }) <= column - 92)}
              <button type="button" class="unit" class:tall={short === null} disabled={!onunit || one.kind === "head"} data-tip="{name.text} · {unitShort(one.unit)}" onclick={() => onunit?.(one.unit, one.pole)}><UnitMark kind={one.kind} {tint} fitted={one.gold} unit={one.unit} size={11} /><b class:quiet={!name.sure} class:all={short === null}>{short ?? name.text}</b><span class:less={one.by < 0}>{signed(one.by)}</span></button>
            {/each}
          </section>
        {/if}
      </div>
    {/if}
  {:else if waiting}<Waits what="Reading its layers" />{/if}
</div>

<style>
  .layers { position: absolute; inset: 0; }
  .way { position: relative; border-radius: var(--r-row); outline-offset: 4px; cursor: ew-resize; touch-action: pan-y; }
  .line { position: absolute; left: -0.75px; top: 0; bottom: -6px; width: 1.5px; border-radius: 1px; background: linear-gradient(transparent, color-mix(in oklab, var(--ink) 62%, transparent) 14%, color-mix(in oklab, var(--ink) 62%, transparent)); pointer-events: none; transition: translate 90ms linear; }
  .name { position: absolute; translate: 0 -50%; padding: 0 8px; border-radius: 9px; background: color-mix(in oklab, var(--own) 9%, color-mix(in oklab, var(--under) 80%, transparent)); color: var(--ink2); font: 600 16px/21px var(--text); white-space: pre; pointer-events: none; transition: color var(--fast) var(--ease), background-color var(--fast) var(--ease); }
  .name::after { opacity: var(--in-picture, 0.55); }
  .name small { margin-left: 7px; color: var(--ink2); font: 500 13px/20px var(--text); font-variant-numeric: tabular-nums; }
  .name.own, .name.on { color: var(--ink); }
  .name.on { background: color-mix(in oklab, var(--own) 24%, color-mix(in oklab, var(--under) 80%, transparent)); }
  .early { position: absolute; left: 0; bottom: 4px; padding: 2px 8px; border-radius: 9px; background: color-mix(in oklab, var(--under) 80%, transparent); color: var(--ink2); font: 500 13.5px/18px var(--text); white-space: nowrap; pointer-events: none; }
  .foot { position: absolute; left: 0; right: 0; height: 30px; }
  .under { position: absolute; right: 0; bottom: 0; display: grid; grid-template-columns: minmax(0, 1fr); align-content: start; gap: 26px 36px; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; margin: 0 -10px; padding: 0 10px 24px; -webkit-mask-image: linear-gradient(#000 calc(100% - 24px), transparent); mask-image: linear-gradient(#000 calc(100% - 24px), transparent); }
  .two { grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); }
  section { min-width: 0; }
  h3 { margin: 0 0 6px; color: var(--ink2); font: 600 14px/20px var(--text); font-variant-numeric: tabular-nums; }
  ol, ul { margin: 0; padding: 0; list-style: none; }
  button { display: flex; align-items: center; gap: 12px; width: calc(100% + 20px); height: 36px; margin: 0 -10px; padding: 0 10px; border: 0; border-radius: 12px; background: none; color: var(--ink); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  button:disabled { cursor: default; }
  b { flex: 1; min-width: 0; overflow: hidden; font: 600 16px/24px var(--text); white-space: pre; text-overflow: ellipsis; }
  /* (A name that comes to no end on one line has two.) */
  .all { overflow: visible; white-space: normal; overflow-wrap: anywhere; line-height: 20px; }
  .tall { height: auto; min-height: 36px; padding-block: 4px; }
  ol b { color: var(--ink2); }
  ol li:first-child b, .own b { color: var(--ink); }
  ol i { flex: none; width: clamp(56px, 30%, 110px); height: 6px; }
  em { display: block; height: 100%; border-radius: 3px; background: color-mix(in oklab, var(--own) 62%, transparent); transition: width var(--glide) var(--ease); }
  .own em { background: var(--own); }
  ol span, .unit span { flex: none; min-width: 44px; color: var(--ink2); font: 500 14px/20px var(--text); font-variant-numeric: tabular-nums; text-align: right; }
  .unit { gap: 10px; }
  .unit b { font-size: 15px; }
  .unit .quiet { color: var(--ink2); font-weight: 500; }
  .unit .less { color: var(--ink3); }
  ul { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 4px; }
  ul li { padding: 0 10px; border-radius: 9px; background: var(--wash); color: var(--ink); font: 500 15px/32px var(--text); }
  p { margin: 0; color: var(--ink2); font: 400 16px/26px var(--text); }
  @media (pointer: coarse) { button { height: 44px; } }
  @media (hover: hover) { button:not(:disabled):hover { background: var(--wash); } }
</style>
