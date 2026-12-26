<script lang="ts">
  // How the app is to look, chosen by its picture: the two views, and the two ways its pictures are drawn. Each picture is
  // the thing itself, from the recorded reply: the same three chances in light and in plain lines, the same word read in
  // Simple and in Technical. What is chosen here is kept, and the page around it is drawn that way at once.
  import { onMount } from "svelte";
  import { tokenParts } from "@stdlogits/logprob";
  import River from "@stdlogits/drowse/webui/lib/river/River.svelte";
  import { fan } from "@stdlogits/drowse/webui/lib/river/courses";
  import { css, ramp } from "@stdlogits/drowse/webui/lib/river/colour";
  import { lines, sample, type Scene } from "@stdlogits/drowse/webui/lib/river/stage.svelte";
  import { look, type Look } from "@stdlogits/drowse/webui/lib/look.svelte";
  import { night, onNight } from "@stdlogits/drowse/webui/lib/night";
  import type { AppMode } from "@stdlogits/drowse/webui/lib/appMode";
  import { strengthOf } from "@stdlogits/drowse/webui/lib/lensGrid";
  import { depth, first, rungsOf } from "../sample/sea";
  import { view } from "./door.svelte";

  const AT = 10, chances = first.tokens[AT].odds!.slice(0, 3).map(({ text, logprob }) => ({ text: text.trim(), p: Math.exp(logprob) }));
  const columns = [7, 10, 13].map((i) => ({ text: tokenParts(first.tokens[i].text).text, rungs: rungsOf(i) })), rows = [27, 25, 23, 19, 17, 14];
  let host: HTMLElement, seen = $state(false), dark = $state(night()), w = $state(0), h = $state(0), lit = $state<Scene | null>(null), plain = $state<Scene | null>(null);
  onMount(() => { const watch = new IntersectionObserver(([one]) => { seen = one.isIntersecting; }, { rootMargin: "80px" }); watch.observe(host); const off = onNight(() => { dark = night(); }); return () => { watch.disconnect(); off(); }; });
  const ys = $derived(chances.map((_, i) => h * [0.26, 0.6, 0.84][i]));
  const courses = $derived(fan({ key: "example", from: [-8, h * 0.5], wide: Math.min(58, h * 0.4), lights: 16_000, branches: chances.map(({ text, p }, i) => ({ key: text, share: p, to: [w * (w < 200 ? 0.4 : 0.55), ys[i]] as const })) }));
  $effect(() => { if (w && h) for (const scene of [lit, plain]) scene?.lay(courses, { seconds: 0.9 }); });
  const drawn: { value: Look; label: string; tells: string }[] = [{ value: "light", label: "Immersive", tells: "Drawn in light" }, { value: "plain", label: "Minimal", tells: "Plain lines" }];
  const views: { value: AppMode; label: string; tells: string }[] = [{ value: "simple", label: "Simple", tells: "Press any word" }, { value: "technical", label: "Technical", tells: "Every number" }];
</script>

<div bind:this={host} class="choices">
  <fieldset>
    <legend>View</legend>
    {#each views as { value, label, tells } (value)}
      <label class:on={view.mode === value}>
        <input type="radio" name="view" {value} checked={view.mode === value} onchange={() => view.set(value)} />
        <span class="picture {value}" aria-hidden="true">
          {#if value === "simple"}<span class="ask">Describe the sea at night in one sentence.</span><span class="says">The sea at night is calm, dark, and <b>alive</b> with the quiet beauty</span>
          {:else}<span class="grid">{#each rows as layer (layer)}<i>{layer}</i>{#each columns as { rungs }, c (c)}{@const best = rungs[layer].top[0]}<em style:background={css(ramp(layer / (depth - 1), dark), strengthOf(best.p, "probability") * (dark ? 0.42 : 0.5))}>{tokenParts(best.text).text}</em>{/each}{/each}<i></i>{#each columns as { text }, c (c)}<strong>{text}</strong>{/each}</span>{/if}
        </span>
        <span class="name">{label}</span><span class="tells">{tells}</span>
      </label>
    {/each}
  </fieldset>
  <fieldset>
    <legend>Graphics</legend>
    {#each drawn as { value, label, tells }, i (value)}
      <label class:on={look.now === value}>
        <input type="radio" name="look" {value} checked={look.now === value} onchange={() => look.set(value)} />
        {#snippet picture()}{#each chances as { text }, k (text)}<b style:top="{ys[k]}px">{text}</b>{/each}{/snippet}
        {#if i === 0}<span class="picture drawn" aria-hidden="true" bind:clientWidth={w} bind:clientHeight={h}>{#if seen}<River bind:scene={lit} stage={sample} />{/if}{@render picture()}</span>
        {:else}<span class="picture drawn" aria-hidden="true">{#if seen}<River bind:scene={plain} stage={lines} />{/if}{@render picture()}</span>{/if}
        <span class="name">{label}</span><span class="tells">{tells}</span>
      </label>
    {/each}
  </fieldset>
</div>

<style>
  .choices { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 24px clamp(20px, 3vw, 40px); }
  fieldset { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; min-width: 0; margin: 0; padding: 0; border: 0; }
  legend { margin-bottom: 10px; padding: 0; color: var(--ink2); font: var(--type-control); }
  label { container-type: inline-size; position: relative; display: grid; align-content: start; min-width: 0; padding: 6px 6px 14px; border-radius: 22px; background: var(--wash); cursor: pointer; transition: background-color var(--glide) var(--ease), scale var(--fast) var(--ease); }
  label:active { scale: 0.99; }
  .on { background: color-mix(in oklab, var(--tint) 22%, var(--paper)); }
  input { position: absolute; opacity: 0; pointer-events: none; }
  label:has(input:focus-visible) { outline: 2px solid var(--tint); outline-offset: 2px; }
  .picture { position: relative; display: block; height: 148px; overflow: hidden; border-radius: 17px; background: var(--paper); color: var(--ink); }
  .name { margin: 12px 10px 0; color: var(--ink); font: 600 16px/22px var(--text); }
  .tells { margin: 0 10px; color: var(--ink2); font: 500 14px/20px var(--text); }
  .simple { display: grid; align-content: center; gap: 10px; padding: 0 14px; font: 400 13.5px/21px var(--text); }
  .ask { justify-self: end; max-width: 92%; padding: 6px 11px; border-radius: 14px; border-bottom-right-radius: 5px; background: color-mix(in oklab, var(--tint) 13%, var(--wash)); line-height: 18px; }
  .says b { padding: 1px 3px; border-radius: 5px; background: color-mix(in oklab, var(--tint) 24%, var(--paper)); font-weight: inherit; }
  .grid { position: absolute; inset: 0; display: grid; grid-template-columns: 24px repeat(3, minmax(0, 1fr)); align-content: center; gap: 2px; padding: 0 10px 0 6px; font: 500 11.5px/18px var(--text); }
  .grid i { color: var(--ink3); font-style: normal; font-variant-numeric: tabular-nums; text-align: end; padding-right: 4px; }
  .grid em, .grid strong { overflow: hidden; padding: 0 4px; border-radius: 3px; font-style: normal; font-weight: 500; white-space: nowrap; text-overflow: clip; }
  .grid strong { font-weight: 650; }
  .drawn b { position: absolute; left: 60%; translate: 0 -50%; font: 600 14px/20px var(--text); }
  .drawn b:first-of-type { font-size: 17px; }
  @media (hover: hover) { label:not(.on):hover { background: var(--wash2); } }
  @media (max-width: 900px) { .choices { grid-template-columns: minmax(0, 1fr); } }
  @container (max-width: 205px) { .picture { height: 132px; } .simple { padding: 0 10px; font-size: 12px; line-height: 17px; gap: 6px; } .ask { max-width: 100%; padding: 5px 9px; line-height: 15px; } .grid { grid-template-columns: 20px repeat(2, minmax(0, 1fr)); line-height: 16px; } .grid em:nth-of-type(3n - 1), .grid strong:nth-of-type(2) { display: none; } .drawn b { left: 44%; font-size: 13px; } .drawn b:first-of-type { font-size: 14px; } }
  @container (max-width: 160px) { .simple { font-size: 11px; line-height: 15px; } .ask { line-height: 14px; } .grid { font-size: 10px; } .drawn b, .drawn b:first-of-type { left: 43%; font-size: 12px; } }
</style>
