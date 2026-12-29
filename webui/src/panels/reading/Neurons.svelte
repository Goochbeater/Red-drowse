<script lang="ts">
  // What inside it pushed for this word: every neuron it has, first layer to last, each as bright as it fired just then.
  // The ones that pushed hardest leap out of the stream, up for the word and down against it, as far as they pushed. Take
  // one in hand and the next answer changes.
  import { Icon, expand, fadeIn, stagger } from "@stdlogits/logprob";
  import { looks, pushes, type Anatomy, type Push } from "../../lib/simple/word";
  import { MARK } from "../../lib/simple/explore";
  import type { WordData } from "../../lib/simple/reading.svelte";
  import { clamp, told } from "../../lib/river/courses";
  import { night, onNight } from "../../lib/night";
  import type { Scene, Spot } from "../../lib/river/stage.svelte";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { steerRack, setUnitTerm } from "../../lib/stores/steering.svelte";
  import { openNeuron } from "../../lib/stores/mode.svelte";
  import { canPush, UNIT_PUSH_MAX } from "../../lib/unitTerms";
  import { Named } from "../../lib/simple/named.svelte";
  import Dial from "../simple/Dial.svelte";
  import Scale from "../simple/Scale.svelte";
  import UnitRow from "../simple/UnitRow.svelte";
  import Waits from "../../lib/ui/Waits.svelte";

  let { w, h, narrow, scene, data, anatomy, layers, word, onlit, ontry, onfollow }: { w: number; h: number; narrow: boolean; scene: Scene | null; data: WordData; anatomy: Anatomy | null; layers: number; word: string; onlit: () => void; ontry: () => void; /** Back through the words before. */ onfollow?: () => void } = $props();

  const n = $derived(anatomy?.layers.length ?? layers), pad = 12;
  /** (On a phone on its side the list stands beside the picture: there is no room under it. The stream drifts a little past its last layer, and not under the list.) */
  const beside = $derived(narrow && h < 300 && w > 520), pw = $derived(beside ? Math.round(w * 0.48) - 30 : w);
  const high = $derived(beside ? h - 40 : clamp(h * (narrow ? 0.36 : 0.42), 96, 290)), mid = $derived(high * 0.63), half = $derived(clamp(high * 0.12, 13, 32));
  const X = (layer: number) => pad + ((pw - 2 * pad) * (layer + 0.5)) / n;
  let held = $state<string | null>(null), over = $state<string | null>(null);
  const list = $derived(anatomy ? pushes(anatomy, 12).sort((a, b) => Number(b.by > 0) - Number(a.by > 0) || Math.abs(b.by) - Math.abs(a.by)) : []);
  const peak = $derived(Math.max(1e-6, ...list.map(({ by }) => Math.abs(by))));
  const depth = (layer: number) => layer / Math.max(1, n - 1);

  /** Each stands over its own layer, as high as it pushed, with a little room between any two. */
  const spots = $derived.by((): Spot[] => {
    const out = list.map((one, i) => {
      const reach = Math.sqrt(Math.abs(one.by) / peak), x = X(one.layer) + ((one.index % 7) / 6 - 0.5) * ((pw - 2 * pad) / n) * 0.8;
      return { key: one.unit, x, y: one.by > 0 ? mid - half * 0.5 - reach * (mid - half * 0.5 - 14) : mid + half * 0.5 + reach * (high - mid - half * 0.5 - 12), size: (narrow ? 3 : 3.6) + 3.4 * reach, kind: MARK[one.kind], depth: depth(one.layer), second: one.fitted, light: 1.5, foot: [x, mid] as const, i };
    });
    for (let round = 0; round < 24; round += 1) for (const a of out) for (const b of out) {
      if (a.i >= b.i) continue;
      const dx = b.x - a.x || 0.01, room = 17 - Math.abs(b.y - a.y) * 0.55, short = room - Math.abs(dx);
      if (short > 0) { const by = (Math.sign(dx) * short) / 2; a.x = clamp(a.x - by, pad, pw - pad); b.x = clamp(b.x + by, pad, pw - pad); }
    }
    const lit = held ?? over;
    return out.map(({ i: _, ...spot }) => ({ ...spot, light: lit === null || lit === spot.key ? 1.5 : 0.6 }));
  });
  const spotOf = $derived(spots.find(({ key }) => key === (held ?? over)) ?? null);

  // (Most of them fire weakly, and on paper what is weak is hardly there: they are drawn fuller by day.)
  let dark = $state(night());
  $effect(() => onNight(() => { dark = night(); }));
  const courses = $derived([{ key: "river", units: true, lights: 0, speed: 0.3, gather: 0.85, fade: 0.01, light: (narrow ? 0.85 : 1) * (dark ? 1 : 2.2), at: told((s) => [pad + (pw - 2 * pad) * s, mid, half, 1] as const) }]);
  const unread = $derived(anatomy !== null ? list.length === 0 : !data.loading && data.error !== null);
  $effect(() => { if (scene) { scene.floor = high - 24; scene.lay(unread ? [] : courses, { seconds: 1.15 }); } });
  $effect(() => { scene?.mark(spots); });
  $effect(() => { scene?.glass(spotOf ? { x: spotOf.x, y: spotOf.y, r: narrow ? 21 : 27, strength: 1.4 } : null); });

  // The river is lit by what fired. 1 is as strongly as a unit fires over ninety-six ordinary sentences: few go that far.
  $effect(() => { if (anatomy) onlit(); });
  $effect(() => {
    const { fired } = data;
    scene?.fire(fired ? (layer, kind, index) => { const row = fired.layers[layer], v = Math.abs((kind === 0 ? row?.neurons : kind === 1 ? row?.ov : null)?.[index] ?? 0); return Math.sqrt(clamp((v - 0.5) / 22)); } : null);
  });

  const named = new Named(() => data.labels, () => list);
  /** (Of a head without a label it is known what it did here: the word it looked at most.) */
  function name(one: Push): { text: string; sure: boolean } {
    const pattern = one.kind === "head" && data.labels.without(one.unit, "head") ? anatomy?.patterns?.find(({ unit }) => unit === one.unit) : null;
    const most = pattern ? looks(pattern, anatomy?.context ?? [], 1).list[0] : null;
    return most && most.weight >= 0.12 ? { text: `Looked at “${most.text.trim()}”`, sure: true } : named.of(one.unit, one.kind, one.pole, true);
  }
  const term = (unit: string) => { const entry = steerRack.entries.get(unit); return entry?.mode === "unit" && entry.enabled ? entry : null; };
  function set(unit: string, alpha: number): void { setUnitTerm(unit, Math.abs(alpha) < 0.25 ? null : { ablate: false, alpha }); }
  const tint = (one: Push) => (one.fitted ? depthTint2 : depthTint)(depth(one.layer)) ?? "var(--tint)";
  const amount = (alpha: number) => `${alpha > 0 ? "+" : alpha < 0 ? "−" : ""}${Math.abs(alpha).toFixed(1)}`;

  function near(event: MouseEvent): string | null {
    const box = (event.currentTarget as HTMLElement).getBoundingClientRect(), x = event.clientX - box.left, y = event.clientY - box.top;
    let best: string | null = null, far = "pointerType" in event && event.pointerType === "touch" ? 34 : 24;
    for (const spot of spots) { const d = Math.hypot(spot.x - x, spot.y - y); if (d < far) { far = d; best = spot.key; } }
    return best;
  }
  function show(unit: string): void { host?.querySelector(`[data-unit="${CSS.escape(unit)}"]`)?.scrollIntoView({ block: "nearest", behavior: "smooth" }); }
  let host: HTMLElement | null = $state(null);
</script>

<div class="neurons">
  <!-- (The same units are in the list under it, for a keyboard.) -->
  <!-- svelte-ignore a11y_no_static_element_interactions, a11y_click_events_have_key_events -->
  <div class="stream" class:hit={over !== null} style:height="{high}px" style:width="{pw}px" aria-hidden="true" onpointermove={(event) => { const unit = near(event); if (unit !== over) { over = unit; if (unit) show(unit); } }} onpointerleave={() => { over = null; }} onclick={(event) => { const unit = near(event); if (unit) { held = held === unit ? null : unit; show(unit); } }}>
  </div>
  {#if anatomy && !unread}<div class="foot" style:top="{high + 4}px" style:width="{pw}px"><Scale {n} w={pw} x={X} at={list.find(({ unit }) => unit === (held ?? over))?.layer ?? null} /></div>{/if}
  <div class="list" bind:this={host} style:top="{beside ? 0 : high + (narrow ? 48 : 60)}px" style:left={beside ? `${pw + 38}px` : undefined}>
    {#each list as one, i (one.unit)}
      {@const what = name(one)}
      {@const now = term(one.unit)}
      {@const toward = one.pole === "-" ? -1 : 1}
      {#if one.by < 0 && (i === 0 || list[i - 1].by > 0)}<h4 in:fadeIn={{ delay: 300 }}>Against it</h4>{/if}
      <div class="row" class:dim={held !== null && held !== one.unit} style:--own={tint(one)} in:fadeIn={{ delay: 120 + stagger(i) * 1.5, duration: 260 }}>
        <UnitRow unit={one.unit} kind={one.kind} fitted={one.fitted} late={i * 0.6} text={what.text} sure={what.sure} tint={tint(one)} share={Math.abs(one.by) / peak} told="{Math.round((Math.abs(one.by) / peak) * 100)}% of the hardest push{one.by < 0 ? ', against it' : ''}" amount={now ? (now.ablate ? "silenced" : amount(now.alpha)) : null}
          over={over === one.unit} held={held === one.unit} onover={(on) => { over = on ? one.unit : over === one.unit ? null : over; }} onclick={() => { held = held === one.unit ? null : one.unit; }} />
        {#if held === one.unit}
          <div class="hand" transition:expand>
            {#if canPush(one.kind) && !now?.ablate}<Dial snug value={toward * (now?.alpha ?? 0)} min={-UNIT_PUSH_MAX} max={UNIT_PUSH_MAX} step={0.5} start={3} ends={["Less", "More"]} name="Less or more of this" amount={amount(now?.alpha ?? 0)} tint={tint(one)} onset={(value) => set(one.unit, toward * value)} />{/if}
            <div class="does">
              <button type="button" aria-pressed={now?.ablate ?? false} onclick={() => setUnitTerm(one.unit, now?.ablate ? null : { ablate: true, alpha: 1 })}>{now?.ablate ? "Silenced" : "Silence it"}</button>
              <button type="button" onclick={() => openNeuron(one.unit, one.pole)}>Look closer</button>
              {#if now}<button type="button" class="go" in:fadeIn onclick={ontry}>Try it</button>{/if}
            </div>
          </div>
        {/if}
      </div>
    {/each}
    {#if list.length && onfollow}<button type="button" class="on" in:fadeIn={{ delay: 420 }} onclick={onfollow}>Follow it back to earlier words<Icon name="right" size={16} /></button>{/if}
    {#if !anatomy && data.loading}<div class="wait"><Waits what="Finding what pushed for “{word}”" /></div>{:else if !anatomy}<p class="wait" in:fadeIn>{data.error ?? "This model's neurons can't be read here."}</p>{/if}
  </div>
</div>

<style>
  .neurons { position: absolute; inset: 0; }
  .stream { position: relative; }
  .hit { cursor: pointer; }
  .foot { position: absolute; left: 0; right: 0; height: 30px; }
  .list { container-type: inline-size; position: absolute; left: -10px; right: -10px; bottom: 0; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; -webkit-mask-image: linear-gradient(#000 calc(100% - 28px), transparent); mask-image: linear-gradient(#000 calc(100% - 28px), transparent); padding-bottom: 28px; }
  h4 { margin: 22px 10px 6px; color: var(--ink3); font: var(--type-control); }
  .row { transition: opacity var(--glide) var(--ease); }
  .dim { --ink: var(--ink3); --ink2: var(--ink3); }
  .dim :global(:is(.mark, .bar)) { opacity: 0.5; }
  .hand { display: grid; gap: 10px; padding: 6px 10px 20px 38px; }
  .does { display: flex; flex-wrap: wrap; gap: 8px; }
  .does button { height: 40px; padding: 0 16px; border: 0; border-radius: 20px; background: color-mix(in oklab, var(--own) var(--much), var(--ground, var(--wash))); color: var(--ink); font: var(--type-control); cursor: pointer; }
  .does button[aria-pressed="true"] { background: color-mix(in oklab, var(--own) 30%, var(--paper)); }
  .does .go { background: var(--ink); color: var(--paper); }
  .on { display: inline-flex; align-items: center; gap: 8px; min-height: 44px; margin: 14px 0 0; padding: 0 10px; border: 0; border-radius: 14px; background: transparent; color: var(--ink2); font: var(--type-control); cursor: pointer; transition: color var(--fast) var(--ease); }
  .on:hover { color: var(--ink); }
  .wait { margin: 0 10px; color: var(--ink3); font: var(--type-body); }
  @container (max-width: 480px) { .hand { padding-left: 10px; } }
</style>
