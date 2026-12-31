<script lang="ts">
  // What else it could have written here. The stream leaves what was written so far and parts among the words that could
  // have come next: of its lights, as many run to each word as the chance the model gave it. A press takes one.
  import { onDestroy } from "svelte";
  import { stagger, fadeIn } from "@stdlogits/logprob";
  import { percent, type Option } from "../../lib/simple/word";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { clamp, fan, lerp } from "../../lib/river/courses";
  import type { Scene } from "../../lib/river/stage.svelte";

  let { w, h, narrow, scene, before = "", list, rest, whole, still = false, written = true, only = "Only the word that was written was kept for this place.", wait = () => 0, onpick, onwrite, onover }: {
    w: number;
    h: number;
    narrow: boolean;
    scene: Scene | null;
    /** What was written up to here. */
    before?: string;
    list: readonly Option[];
    /** The share of all the words that aren't shown. */
    rest: number;
    /** These are the model's own odds, not only what sampling left. */
    whole: boolean;
    /** It can't be changed: there is nothing to go on from. */
    still?: boolean;
    /** Someone can put in a word of their own. */
    written?: boolean;
    /** What is said where only the written word is here. */
    only?: string;
    /** How long the words wait for the lights of another view to be on their way here, in ms. */
    wait?: () => number;
    onpick: (option: Option) => void;
    onwrite: (text: string) => void;
    /** Someone is looking at another word, or no longer. */
    onover?: (option: Option | null) => void;
  } = $props();

  let over = $state<number | null>(null), taken = $state<number | null>(null), own = $state("");
  // (Only a moment's stay counts: a hand on its way to somewhere else changes nothing, nor does a row that comes to lie under a pointer at rest.)
  let resting: ReturnType<typeof setTimeout> | null = null, seen = false;
  function look(i: number | null): void {
    if (over === i) return;
    over = i;
    if (resting !== null) clearTimeout(resting);
    resting = setTimeout(() => { resting = null; const option = over === null ? null : rows.all[over]?.option ?? null; if (option || seen) onover?.(option); seen = option !== null; }, i === null ? 60 : 110);
  }
  onDestroy(() => { if (resting !== null) clearTimeout(resting); if (seen) onover?.(null); });

  /** The last words of what came before, as many as there is room for. */
  const lead = $derived.by(() => {
    const room = w >= 470 ? clamp(w * 0.21, 92, 140) : 0, text = before.replace(/\s+/g, " ").trimEnd();
    if (!room || !text.trim()) return { room: 0, text: "" };
    const most = Math.floor((room - 8) / 8.7), end = text.slice(-most), cut = end.length < text.length && !/\s/.test(text[text.length - most - 1] ?? " ") ? end.indexOf(" ") + 1 : 0;
    return { room, text: (cut > 0 ? end.slice(cut) : end.length < text.length && !end.includes(" ") ? `…${end.slice(1)}` : end).trim() };
  });

  const rows = $derived.by(() => {
    // (Where there is little room, fewer of them, the word that was written always among them.)
    // (A phone on its side with Safari's row of tabs leaves less than two rows and the field want: the rows then share what the field leaves.)
    const tight = !still && h < 130, room = h - (still ? 0 : tight ? 48 : 70), most = clamp(Math.floor((room - 44) / 29), 2, list.length), own = list.findIndex(({ chosen }) => chosen), first = own >= most ? [...list.slice(0, most - 1), list[own]] : list.slice(0, most);
    const others = rest + list.reduce((sum, option) => sum + (first.includes(option) ? 0 : option.p), 0), all = [...first.map((option) => ({ option, p: option.p })), ...(others > 0.004 && !tight ? [{ option: null, p: others }] : [])];
    let least = narrow ? 40 : 50, wide = clamp(h * 0.16, 40, narrow ? 64 : 84);
    const high = () => all.map(({ p }) => (tight ? room / all.length : Math.max(least, p * wide + 14)));
    let sum = high().reduce((a, b) => a + b, 0);
    while (sum > room && least > 27) { least -= 1; wide *= 0.97; sum = high().reduce((a, b) => a + b, 0); }
    if (tight) wide = Math.min(wide, room / all.length);
    let y = clamp((room - sum) * 0.22, 0, 60);
    const end = lead.room + clamp(w * 0.38, 92, 270), left = w - end - 72;
    return { end, wide, high: sum, top: y, gap: tight ? 4 : 18, all: high().map((height, i) => { const row = { ...all[i], top: y, height, size: Math.max(15, Math.min(clamp(16 + 15 * Math.sqrt(all[i].p), 16, tight ? 18 : 30), left / Math.max(1, (all[i].option?.text.trim().length ?? 0) * 0.56))) }; y += height; return row; }) };
  });
  /** Level with the middle of what is likely, so that the most of it runs nearly straight. */
  const enters = $derived(lerp(rows.all.reduce((sum, { p, top, height }) => sum + p * (top + height / 2), 0) / (rows.all.reduce((sum, { p }) => sum + p, 0) || 1), rows.top + rows.high / 2, 0.24));

  const courses = $derived(fan({
    key: "instead", from: lead.room ? [lead.room + 6, enters] : [-26, enters], wide: rows.wide, lights: narrow ? 20_000 : 60_000,
    branches: rows.all.map(({ option, p, top, height }, i) => ({
      key: option ? `${option.id ?? option.text}` : "rest", share: taken === null ? Math.max(0.0012, p) : i === taken ? 1 : 0.0012, to: [rows.end, top + height / 2] as const,
      pale: option ? 0 : 0.86, light: over === null && taken === null ? 1 : (taken ?? over) === i ? 1.3 : 0.42,
    })),
  }));
  let was = { words: "", over: false };
  $effect(() => {
    if (!scene) return;
    const words = courses.map(({ key }) => key).join() + taken, now = over !== null;
    scene.floor = null; scene.mark([]); scene.glass(null); scene.fire(null);
    scene.lay(courses, words !== was.words ? { seconds: 1.1 } : { seconds: now || was.over ? 0.3 : 0.5, swerve: 0 });
    was = { words, over: now };
  });

  function pick(option: Option, i: number): void {
    if (resting !== null) clearTimeout(resting);
    resting = null;
    seen = false;
    taken = i;
    over = null;
    setTimeout(() => { taken = null; }, 1100);
    onpick(option);
  }
</script>

<div class="instead" role="list" aria-label="Words that could have stood here">
  {#if lead.text}<p class="lead" aria-hidden="true" style:width="{lead.room - 4}px" style:top="{enters}px" in:fadeIn={{ delay: wait() }}>{lead.text}</p>{/if}
  {#each rows.all as { option, p, top, height, size }, i (option ? `${option.id ?? option.text}` : "rest")}
    {#if option}
      <div role="listitem" class="row" style:left="{lead.room}px" style:top="{top}px" style:height="{height}px">
        <button type="button" class:chosen={option.chosen} disabled={still || option.chosen} style:padding-left="{rows.end - lead.room + 10}px" aria-label="{formatTokenDisplay(option.text)}, {percent(p)}{option.chosen ? ', what it wrote' : ''}"
          onpointermove={(event) => { if (!still && event.pointerType !== "touch") look(option.chosen ? null : i); }} onpointerleave={() => look(null)} onfocus={(event) => { if (event.currentTarget.matches(":focus-visible")) look(option.chosen ? null : i); }} onblur={() => look(null)}
          onclick={() => pick(option, i)}>
          <span class="in" in:fadeIn={{ delay: 80 + wait() + stagger(i) * 1.4, duration: 260 }}><span class="p">{percent(p)}</span><span class="word" style:font-size="{size}px">{formatTokenDisplay(option.text).trim() || formatTokenDisplay(option.text)}</span></span>
        </button>
      </div>
    {:else}
      <div role="listitem" class="row other" style:left="{lead.room}px" style:top="{top}px" style:height="{height}px" style:padding-left="{rows.end - lead.room + 10}px"><span class="in" in:fadeIn={{ delay: 200 + wait() }}><span class="p">{percent(p)}</span>any other word</span></div>
    {/if}
  {/each}
  {#if !still && written}
    <form style:top="{rows.top + rows.high + rows.gap}px" style:left="{narrow ? 0 : Math.max(0, Math.min(rows.end + 52, w - 212))}px" style:max-width={narrow ? undefined : "340px"} onsubmit={(event) => { event.preventDefault(); if (own.trim()) { onwrite(own); own = ""; } }}>
      <label data-catch><input bind:value={own} aria-label="Put in a word of your own" placeholder={narrow ? "Or put in a word of your own" : "A word of your own"} autocomplete="off" autocapitalize="off" spellcheck="false" /></label>
      {#if own.trim()}<button type="submit" in:fadeIn>Go on</button>{/if}
    </form>
  {/if}
  {#if !whole && list.length < 2}<p class="only" style:top="{rows.top + rows.high + 74}px" style:left="{narrow ? 0 : rows.end + 68}px">{only}</p>{/if}
</div>

<style>
  .instead { position: absolute; inset: 0; }
  .lead { position: absolute; left: 0; margin: 0; translate: 0 -50%; overflow: hidden; color: var(--ink2); font: 500 17px/24px var(--text); white-space: nowrap; text-align: right; }
  .row { position: absolute; right: 0; }
  .row > button { display: flex; align-items: center; width: 100%; height: 100%; padding: 0; border: 0; background: none; color: var(--ink); text-align: left; cursor: pointer; }
  .row > button:disabled { cursor: default; }
  .in { display: flex; align-items: baseline; gap: 18px; min-width: 0; }
  .p { flex: none; width: 46px; color: var(--ink3); font: 500 14px/20px var(--text); font-variant-numeric: tabular-nums; text-align: right; }
  .word { min-width: 0; overflow: hidden; font-family: var(--display); font-weight: 600; line-height: 1.25; letter-spacing: -0.01em; white-space: pre; text-overflow: ellipsis; transition: translate var(--glide) var(--ease); }
  /* (Blue is the word that is being looked at, here as in the sentence.) */
  .chosen .word { margin: 0 -8px; padding: 0 8px; border-radius: 9px; background: var(--tint); color: var(--paper); }
  @media (hover: hover) { button:not(:disabled):hover .word { translate: 5px 0; } }
  .other { display: flex; align-items: center; color: var(--ink3); font: 500 15px/20px var(--text); }
  form { position: absolute; right: 0; display: flex; gap: 8px; }
  label { flex: 1; min-width: 0; border-radius: 22px; background: color-mix(in oklab, var(--tint) var(--much), var(--ground, var(--wash))); }
  input { width: 100%; height: 44px; padding: 0 16px; border: 0; border-radius: inherit; background: none; color: var(--ink); font: 500 16px/24px var(--text); }
  input::placeholder { color: var(--ink3); opacity: 1; }
  form button { height: 44px; padding: 0 18px; border: 0; border-radius: 22px; background: var(--ink); color: var(--paper); font: var(--type-control); cursor: pointer; }
  .only { position: absolute; right: 0; margin: 0; color: var(--ink3); font: var(--type-small); }
</style>
