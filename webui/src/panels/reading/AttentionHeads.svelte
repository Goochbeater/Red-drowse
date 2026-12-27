<script lang="ts">
  // Which earlier words it looked at. The mirror of what else it could have written: from each word a head looked at runs
  // as much light as attention it had, and all of it comes together in the word that was being written. In the chat the
  // same words are lit. The heads that did the most stand over it, one of them at a time.
  import { fadeIn, rise, stagger } from "@stdlogits/logprob";
  import { looks, percent, type Anatomy, type Look } from "../../lib/simple/word";
  import type { WordData } from "../../lib/simple/reading.svelte";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { clamp, confluence } from "../../lib/river/courses";
  import type { Scene } from "../../lib/river/stage.svelte";
  import { depthTint } from "../../lib/charts/depth";
  import { unitShort } from "../../drawers/token/anatomy";
  import { textWidth } from "../../lib/ui/textWidth.svelte";
  import Waits from "../../lib/ui/Waits.svelte";

  let { w, h, narrow, scene, data, anatomy, word, onlook }: { w: number; h: number; narrow: boolean; scene: Scene | null; data: WordData; anatomy: Anatomy | null; word: string; /** The words that are being looked at, for the chat to light. */ onlook?: (list: readonly Look[] | null, depth: number) => void } = $props();

  let chosen = $state<string | null>(null), over = $state<number | null>(null), top = $state(96);
  const heads = $derived((anatomy?.patterns ?? []).slice().sort((a, b) => Math.abs(b.contribution ?? 0) - Math.abs(a.contribution ?? 0)));
  /** The first to be shown is the strongest that looked at anything: one that only looked at the first word says nothing. */
  const head = $derived(heads.find(({ unit }) => unit === chosen) ?? heads.find((one) => looks(one, anatomy?.context ?? [], 1).list[0]?.weight >= 0.12) ?? heads[0] ?? null);
  /** As many of them as stand in one line, sharing it out between them; the one that is shown always among them. */
  const many = $derived(Math.min(heads.length, clamp(Math.floor((w + 6) / (narrow ? 78 : 102)), 2, 6)));
  const shown = $derived.by(() => { const list = heads.slice(0, many); return head && !list.includes(head) ? [...list.slice(0, -1), head] : list; });
  const seen = $derived(head && anatomy?.context ? looks(head, anatomy.context, clamp(Math.floor((h - top - 40) / 40), 3, narrow ? 6 : 9)) : null);
  const deep = (layer: number) => layer / Math.max(1, (anatomy?.layers.length ?? 2) - 1);
  const depth = $derived(head ? deep(head.layer) : 0.5);
  $effect(() => { onlook?.(seen?.list ?? null, depth); return () => onlook?.(null, 0); });

  const rows = $derived.by(() => {
    const list = seen?.list ?? [], room = h - top - 34, wide = clamp(h * 0.2, 40, narrow ? 80 : 108);
    let least = narrow ? 42 : clamp((room * 0.72) / Math.max(1, list.length), 42, 66);
    const high = () => list.map(({ weight }) => Math.max(least, weight * wide + 14));
    let sum = high().reduce((a, b) => a + b, 0);
    while (sum > room && least > 26) { least -= 1; sum = high().reduce((a, b) => a + b, 0); }
    let y = 0;
    return { wide, high: sum, all: high().map((height, i) => { const row = { ...list[i], top: y, height, size: Math.max(15, Math.min(clamp(15.5 + 12 * Math.sqrt(list[i].weight), 16, 26), (w * (narrow ? 0.6 : 0.42) - 62) / Math.max(0.5, textWidth(list[i].text.trim(), 1)))) }; y += height; return row; }) };
  });
  /** Where the words end and the streams begin, and where they have come together. */
  const starts = $derived(clamp(Math.max(0, ...rows.all.map(({ text, size }) => textWidth(text.trim(), size))) + 62, 124, w * (narrow ? 0.6 : 0.42))), most = $derived(textWidth(word, 24)), ends = $derived(narrow ? w + 26 : w - clamp(most + 12, 60, w * 0.3));
  const joins = $derived(top + rows.all.reduce((sum, { weight, top: y, height }) => sum + weight * (y + height / 2), 0) / (rows.all.reduce((sum, { weight }) => sum + weight, 0) || 1));

  const courses = $derived(confluence({ key: "looks", to: [ends, joins], wide: rows.wide, depth, lights: narrow ? 16_000 : 44_000, branches: rows.all.map(({ row, weight, top: y, height }) => ({ key: `${row}`, share: weight, to: [starts + 10, top + y + height / 2] as const, light: over === null ? 1 : over === row ? 1.3 : 0.4 })) }));
  let was = "";
  $effect(() => {
    if (!scene) return;
    const now = `${head?.unit}|${courses.map(({ key }) => key).join()}`;
    scene.floor = null; scene.mark([]); scene.glass(null); scene.fire(null);
    scene.lay(courses, now === was ? { seconds: 0.3, swerve: 0 } : { seconds: 1.05 });
    was = now;
  });
</script>

<div class="attention" style:--own={depthTint(depth)}>
  {#if head && seen}
    {@const row = data.labels.rawRow(head.unit, "head", null)}
    <div class="over" bind:clientHeight={top}>
      <div class="heads" role="group" aria-label="Attention heads, the strongest first" style:--n={many}>
        {#each shown as one (one.unit)}<button type="button" aria-pressed={one.unit === head.unit} style:--own={depthTint(deep(one.layer))} onclick={() => { chosen = one.unit; }}>{#if !narrow}<i></i>{/if}{unitShort(one.unit)}</button>{/each}
      </div>
      {#key head.unit}<div class="says" class:roomy={h > 420} in:fadeIn>
        {#if row?.attends}<p><b>{(row.attends_conf ?? 0) >= 40 ? "Usually looks at" : "May look at"}</b> {row.attends}</p>{/if}
        {#if head.contribution && h > 300}<p>{head.contribution > 0 ? "It pushed for" : "It pushed against"} “{word}”.</p>{/if}
      </div>{/key}
    </div>
    {#key head.unit}
      <ul>
        {#each rows.all as { row, text, weight, top: y, height, size }, i (row)}
          <li style:top="{top + y}px" style:height="{height}px" style:width="{starts}px" in:rise={{ delay: 60 + stagger(i) * 1.4 }} onpointerenter={() => { over = row; }} onpointerleave={() => { over = null; }}><span class="word" style:font-size="{size}px">{formatTokenDisplay(text).trim() || formatTokenDisplay(text)}</span><span class="p">{percent(weight)}</span></li>
        {/each}
      </ul>
      {#if !narrow}<p class="own" style:left="{ends + 8}px" style:top="{joins}px" style:font-size="{Math.min(24, 24 * (w - ends - 9) / Math.max(1, most))}px" in:rise={{ delay: 420 }}>{word}</p>{/if}
      {#if seen.sink > 0.02 && top + rows.high + (narrow ? 56 : 40) < h}<p class="sink" style:top="{top + rows.high + 14}px" in:fadeIn={{ delay: 400 }}>{percent(seen.sink)} went to the very first token. A head leaves there what it has no use for.</p>{/if}
    {/key}
  {:else if data.loading}<Waits what="Finding where it looked" />{:else}<p class="wait" in:rise>{data.error ?? (anatomy ? "The lens in use doesn't reach into this model's attention." : "This model's attention can't be read here.")}</p>{/if}
</div>

<style>
  .attention { position: absolute; inset: 0; }
  .over { padding-bottom: 26px; }
  .heads { display: grid; grid-template-columns: repeat(var(--n), minmax(0, 128px)); gap: 6px; }
  .heads button { display: flex; align-items: center; justify-content: center; gap: 8px; height: 40px; padding: 0; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--own) var(--much), var(--ground, var(--wash))); color: var(--ink2); font: var(--type-control); font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .heads i { width: 12px; height: 5px; border-radius: 2px; background: var(--own); }
  .heads button[aria-pressed="true"] { background: color-mix(in oklab, var(--own) 30%, var(--paper)); color: var(--ink); }
  .says { display: grid; align-content: start; gap: 6px; max-width: 36em; margin-top: 20px; color: var(--ink2); font: 400 16px/24px var(--text); }
  /* (Its label may come a moment later: the words under it are where they will be already.) */
  .roomy { min-height: 78px; }
  .says p { display: -webkit-box; margin: 0; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; line-clamp: 3; text-wrap: pretty; }
  .says b { color: var(--ink); font-weight: 600; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { position: absolute; left: 0; display: flex; align-items: center; justify-content: flex-end; gap: 12px; cursor: default; }
  .word { min-width: 0; overflow: hidden; color: var(--ink); font-family: var(--display); font-weight: 600; line-height: 1.25; white-space: pre; text-overflow: ellipsis; }
  .p { flex: none; width: 42px; color: var(--ink3); font: 500 14px/20px var(--text); font-variant-numeric: tabular-nums; }
  .own { position: absolute; right: 0; margin: 0; translate: 0 -50%; overflow: hidden; color: var(--ink); font: 600 24px/1.25 var(--display); white-space: pre; text-overflow: ellipsis; }
  .sink { position: absolute; left: 0; right: 0; margin: 0; color: var(--ink3); font: var(--type-small); }
  .wait { margin: 0; color: var(--ink3); font: var(--type-body); }
</style>
