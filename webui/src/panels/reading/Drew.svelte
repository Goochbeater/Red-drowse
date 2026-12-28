<script lang="ts">
  // The earlier words it drew on. The mirror of what else it could have written: from each of them runs as much light as it
  // did for the word, and all of it comes together there. Choose one, and what attention did there is done again before
  // one's eyes: the word sends out what it looks for, that meets what the earlier word is found by, and what was in it is
  // brought back. Under it, the neurons that were each of the three. (Only what it is given is drawn, so a recorded word is
  // shown the same way: Attention.svelte is this in the app.)
  import { untrack } from "svelte";
  import { fadeIn, reducedMotion, stagger } from "@stdlogits/logprob";
  import type { AttentionPart, TokenAttention } from "../../lib/attention";
  import { heads, naming, seen, telltale, type Seen } from "../../lib/simple/looks";
  import { percent, type Look } from "../../lib/simple/word";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { clamp, confluence, smooth } from "../../lib/river/courses";
  import type { Mark } from "../../lib/river/engine";
  import type { Rider, Riders, Scene } from "../../lib/river/stage.svelte";
  import { depthTint, depthTint2 } from "../../lib/charts/depth";
  import { look as drawn } from "../../lib/look.svelte";
  import { unitShort } from "../../drawers/token/anatomy";
  import UnitMark from "../../lib/ui/UnitMark.svelte";
  import { textWidth } from "../../lib/ui/textWidth.svelte";
  import Waits from "../../lib/ui/Waits.svelte";
  import WhyGold from "../../lib/ui/WhyGold.svelte";

  let { w, h, narrow, scene, read, said, loading = false, error = null, word, name = () => null, whole = false, onneed, onlook, onopen, ontall }: {
    w: number; h: number; narrow: boolean; scene: Scene | null;
    read: TokenAttention | null;
    /** Which rows of its context somebody said. */
    said: readonly boolean[];
    loading?: boolean;
    error?: string | null;
    word: string;
    /** What one of the model's own neurons is called, where that is known. */
    name?: (part: AttentionPart, writes: boolean) => string | null;
    /** The ones of those it is about to name. */
    onneed?: (parts: readonly AttentionPart[]) => void;
    /** The words it drew on, for the chat to light. */
    onlook?: (list: readonly Look[] | null, depth: number) => void;
    /** Somebody wants to see a neuron. */
    onopen?: (unit: string, pole: "+" | "-") => void;
    /** What it says takes the room it needs, and tells how much that is, px with the picture: on a page that is scrolled itself. */
    whole?: boolean;
    ontall?: (px: number) => void;
  } = $props();

  /** On a phone lying on its side the picture and what it says stand next to each other. */
  const beside = $derived(narrow && h < 300 && w > 520), low = $derived(h < 400), pw = $derived(beside ? Math.round(w * 0.5) : w);
  const high = $derived(beside ? h - 10 : clamp(h * (narrow ? 0.42 : 0.44), low ? 128 : 164, 320));
  const list = $derived(read ? seen(read, said, narrow || low ? clamp(Math.floor(high / 41), 3, 4) : clamp(Math.floor(high / 48), 4, 6)) : []);
  let chosen = $state.raw<{ of: TokenAttention; row: number; look: number | null } | null>(null), over = $state<number | null>(null), lit = $state<"q" | "k" | "ov" | null>(null), down = $state(false);
  const own = $derived(chosen && chosen.of === read ? chosen : null);
  const one = $derived<Seen | null>(list.find(({ row }) => row === own?.row) ?? list[0] ?? null);
  const looks = $derived(heads(one?.looks ?? [])), look = $derived(own?.row === one?.row && own?.look != null ? looks[Math.min(own.look, looks.length - 1)] : telltale(looks));
  const deep = (layer: number) => layer / Math.max(1, (read?.layers ?? 2) - 1), depth = $derived(look ? deep(look.layer) : 0.5);
  const plainly = (token: string) => formatTokenDisplay(token).trim() || formatTokenDisplay(token), text = (own: Seen) => plainly(own.text);
  /** The word all this is told of: the last one's, for as long as its reading still stands here. */
  const self = $derived(read ? plainly(read.token.token) : word);
  const told = $derived(read && one && look ? `${read.token.raw_index}/${one.row}/${look.layer}.${look.head}.${look.row}` : "");
  $effect(() => { onlook?.(read && list.length ? list.map(({ row, text, share }) => ({ row, text, weight: share, gold: leaf?.key === `drew:${row}` })) : null, depth); return () => onlook?.(null, 0); });

  /** (Too little room for the word itself where they end: it is the title of all this.) */
  const tight = $derived(narrow || w < 460);
  const all = $derived(list.reduce((sum, { share }) => sum + share, 0) || 1);
  const rows = $derived.by(() => {
    const least = Math.min(narrow ? 41 : 46, (high - 6) / Math.max(1, list.length)), spare = Math.max(0, Math.min(high - 6 - least * list.length, high * 0.4));
    let y = 0;
    const out = list.map((own) => { const height = least + (spare * own.share) / all, row = { own, top: y, height, size: Math.min(clamp(15.5 + 13 * Math.sqrt(own.share), 16, 27), (pw * (tight ? 0.56 : 0.4) - 58) / textWidth(text(own), 1)) }; y += height; return row; });
    return { high: y, all: out.map((row) => ({ ...row, top: row.top + (high - y) / 2 })) };
  });
  /** Where the words end and the streams begin, and where they have come together. */
  const starts = $derived(clamp(Math.max(0, ...rows.all.map(({ own, size }) => textWidth(text(own), size))) + 58, 108, pw * (tight ? 0.56 : 0.4))), most = $derived(textWidth(self, 24)), ends = $derived(beside || (tight && !narrow) ? pw - 8 : narrow ? w + 26 : w - clamp(most + 14, 62, w * 0.3));
  const joins = $derived(rows.all.reduce((sum, { own, top, height }) => sum + own.share * (top + height / 2), 0) / all);

  const courses = $derived(confluence({ key: "drew", to: [ends, joins], wide: clamp(high * 0.3, 40, 92), depth, lights: narrow ? 16_000 : 44_000, branches: rows.all.map(({ own, top, height }) => ({ key: `${own.row}`, share: own.share / all, to: [starts + 8, top + height / 2] as const, depth: deep(own.looks[0].layer), pale: own.push < 0 ? 0.55 : 0, light: (over ?? one?.row) === own.row ? 1.3 : 0.55 })) }));
  let was = "";
  $effect(() => {
    if (!scene) return;
    const now = `${read?.token.raw_index}|${courses.map(({ key }) => key).join()}`;
    scene.floor = null; scene.mark([]); scene.glass(null); scene.fire(null);
    scene.lay(untrack(() => gilded), now === was ? { seconds: 0.3, swerve: 0 } : { seconds: 1.05 });
    was = now;
  });

  /** Where a synthetic neuron was at work, the line between the two words is gold: from the end it stands at, and at the other in the color of what stands there. */
  interface Gilt { from: number; to: number; deep: number; come: number }
  const leaf = $derived.by((): { key: string; of: Omit<Gilt, "come"> } | null => {
    if (!look || !one) return null;
    const made = (...sides: Line["side"][]) => lines.some(({ side, part }) => part.fitted && sides.includes(side)), from = made("q", "k") ? 1 : 0, to = made("ov") ? 0.74 : 0;
    return from || to ? { key: `drew:${one.row}`, of: { from, to, deep: depth } } : null;
  });
  const gilding = $derived(leaf ? `${told}|${leaf.key}|${leaf.of.from}|${leaf.of.to}` : told);
  let gilt = $state.raw<Readonly<Record<string, Gilt>>>({});
  // It goes with the neurons: what looks for something leaves along the line, and what is brought back gilds it on its way.
  $effect(() => {
    void gilding;
    const own = untrack(() => leaf), before = untrack(() => gilt), began = performance.now();
    if (drawn.plain || reducedMotion()) { gilt = own ? { [own.key]: { ...own.of, come: 1 } } : {}; return; }
    let frame = 0;
    const step = () => {
      const t = (performance.now() - began) / 1000, next: Record<string, Gilt> = {};
      for (const [key, old] of Object.entries(before)) { const come = old.come * (1 - (key === own?.key ? smooth((t - 0.14) / 0.62) : smooth(t / 0.45))); if (come > 0.002) next[key] = { ...old, come }; }
      const comes = smooth((t - 0.86) / 0.76);
      if (own && comes > 0) next[own.key] = { ...own.of, come: comes };
      gilt = next;
      if (t < 1.7) frame = requestAnimationFrame(step);
    };
    step();
    return () => cancelAnimationFrame(frame);
  });
  const gilded = $derived(courses.map((course) => (gilt[course.key] ? { ...course, gold: gilt[course.key] } : course)));
  $effect(() => { scene?.shift(gilded); });

  /** The way between the two words, along the middle of their stream: as long as there is room for the marks at its ends. */
  const way = $derived.by(() => {
    const at = courses.find(({ key }) => key === `drew:${one?.row}`)?.at;
    if (!at) return null;
    const from = starts + 26, to = narrow && !beside ? w - 14 : ends - 18, points: [number, number][] = [];
    for (let i = 0; i < at.length; i += 4) if (at[i] >= from && at[i] <= to) points.push([at[i], at[i + 1]]);
    if (points.length < 3) return null;
    const far = [0];
    for (let i = 1; i < points.length; i++) far.push(far[i - 1] + Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]));
    /** Where one is that far along it: 0 at the other word, 1 at this one. */
    const spot = (share: number) => {
      const want = share * far[far.length - 1];
      let i = 1;
      while (i < far.length - 1 && far[i] < want) i++;
      const k = (want - far[i - 1]) / Math.max(1e-6, far[i] - far[i - 1]), [[ax, ay], [bx, by]] = [points[i - 1], points[i]];
      return [ax + (bx - ax) * k, ay + (by - ay) * k] as const;
    };
    return { spot };
  });
  const tint = (part: Pick<AttentionPart, "layer" | "fitted">) => (part.fitted ? depthTint2 : depthTint)(deep(part.layer)) ?? "var(--tint)";
  $effect(() => onneed?.(looks.flatMap(({ asked, found, brought }) => [asked, found, brought].flatMap((parts) => parts.slice(0, 1).filter(({ fitted, facts }) => !fitted && !facts)))));
  const SHORT = { q: "Looked for", k: "Marked as", ov: "Brought back" };
  interface Line { side: "q" | "k" | "ov"; caption: string; name: string | null; part: AttentionPart; much: string; tip: string }
  const lines = $derived.by((): Line[] => {
    if (!look) return [];
    const row = (side: Line["side"], caption: string, parts: readonly AttentionPart[]): Line[] => {
      // (The strongest that has a name.)
      const says = (one: AttentionPart) => (one.fitted ? null : name(one, side === "ov"));
      const named = naming(parts), part = named?.part ?? parts.find((one) => says(one) !== null) ?? parts[0];
      if (!part) return [];
      const much = side === "ov" ? (Math.abs(part.share) > 0.995 ? "all of it" : `${percent(Math.abs(part.share))} of it`) : part.without === null ? "" : `${percent(part.without)} without it`;
      return [{ side, caption, name: named?.words.join(", ") ?? says(part), part, much, tip: side === "ov" ? "Its part of everything this head brought back" : "The attention this word would have had without the neuron" }];
    };
    // (A QK neuron is both what looked and what was found.)
    return [...row("q", "It looked for words like", look.asked), ...(look.asked[0]?.kind === "qk" ? [] : row("k", "It was marked as one like", look.found)), ...row("ov", "And brought back", look.brought)];
  });
  // ---- what attention does, once: out to the other word, a meeting there, and back --------------------------------------

  const since = $derived.by(() => { void told; return performance.now(); }), swell = { q: 1, k: 1, ov: 1 };
  const riders = $derived.by((): Riders | null => {
    if (!way || !lines.length) return null;
    const { spot } = way, part = (side: Line["side"]) => lines.find((one) => one.side === side)?.part ?? null, q = part("q"), both = q?.kind === "qk", k = both ? q : part("k"), ov = part("ov"), s = narrow ? 7.6 : 8.4;
    const body = (side: Line["side"], own: AttentionPart, kind: Mark["kind"], x: number, y: number, light: number, trail?: Mark["stem"]) => {
      swell[side] += ((lit === (both && side === "k" ? "q" : side) ? 1.28 : 1) - swell[side]) * 0.2;
      return { key: `${side}${own.unit}`, x, y, size: s * swell[side], kind, depth: deep(own.layer), second: own.fitted, light, stem: trail };
    };
    return {
      since, lasts: drawn.plain || reducedMotion() ? 0 : 1.8,
      at: (t) => {
        const whole = drawn.plain || reducedMotion(), within = (from: number, takes: number) => (whole ? 1 : clamp((t - from) / takes)), goes = (v: number) => (v < 0.5 ? 4 * v ** 3 : 1 - (2 - 2 * v) ** 3 / 2);
        // (Their light rises as they come to fit together, and sinks again.)
        const met = whole ? 0 : smooth((t - 0.62) / 0.16) * Math.exp(-Math.max(0, t - 0.76) * 4.6), marks: Rider[] = [], stones: [number, number, number, number][] = [], [x, y] = spot(0);
        if (k) { const v = smooth(within(0.26, 0.36)); marks.push(body("k", k, 5, x, y - s * 0.8 * swell.k - 0.6 - 5 * (1 - v), 1.5 * v + 2.6 * met)); stones.push([x, y, 1.4 * s, 0.4 * v]); }
        if (q) { const v = goes(within(0.14, 0.62)), [qx, qy] = spot(1 - v), [tx, ty] = spot(Math.min(1, 1.17 - v)); marks.push(body("q", q, 4, qx, qy + s * 0.8 * swell.q + 0.6, 1.5 * within(0.14, 0.12) + 2.6 * met, [tx, ty + s * 0.8, 1.5 * Math.sin(Math.PI * v)])); if (v < 1) stones.push([qx, qy + s * 0.6, 1.2 * s, 0.4 * within(0.14, 0.12)]); }
        if (ov) { const v = goes(within(0.86, 0.72)), here = smooth(within(0.84, 0.2)), [ox, oy] = spot(v), [tx, ty] = spot(Math.max(0, v - 0.17)); if (here > 0) { marks.push(body("ov", ov, 1, ox, oy, 1.5 * here, [tx, ty, 1.5 * Math.sin(Math.PI * v)])); stones.push([ox, oy, 1.35 * s, 0.4 * here]); } }
        return { marks, stones };
      },
    };
  });
  $effect(() => { const on = scene; on?.ride(riders); return () => on?.ride(null); });

  let tall = $state(0);
  const under = $derived(beside ? 0 : high + (narrow || low ? 6 : 14));
  $effect(() => { if (whole && tall) ontall?.(under + tall); });
  const gold = $derived(lines.some(({ part }) => part.fitted)), real = $derived(lines.some(({ part }) => !part.fitted));
</script>

<div class="attention" style:--own={depthTint(depth)}>
  {#if read && one && look}
    {#key read}
      <ul aria-label="The earlier words it drew on, the strongest first">
        {#each rows.all as { own, top, height, size }, i (own.row)}
          <li style:top="{top}px" style:height="{height}px" style:width="{starts}px" in:fadeIn={{ delay: 60 + stagger(i) * 1.4 }}>
            <button type="button" aria-pressed={own.row === one.row} aria-label="“{text(own)}”, {percent(own.share)}{own.push < 0 ? ', against it' : ''}" onpointerenter={(event) => { if (event.pointerType === "mouse") over = own.row; }} onpointerleave={() => { over = null; }} onclick={() => { chosen = { of: read, row: own.row, look: null }; }}><span class="word" style:font-size="{size}px">{text(own)}</span><span class="p">{percent(own.share)}{#if own.push < 0}<small>against</small>{/if}</span></button>
          </li>
        {/each}
      </ul>
      {#if !tight}<p class="self" style:left="{ends + 14}px" style:max-width="{w - ends - 6}px" style:top="{joins}px" style:font-size="{Math.min(24, 24 * (w - ends - 24) / Math.max(1, most))}px" in:fadeIn={{ delay: 420 }}>{self}</p>{/if}
    {/key}

    <div bind:offsetHeight={tall} class="tells" class:whole class:low class:down onscroll={(event) => { down = event.currentTarget.scrollTop > 4; }} style:top="{under}px" style:left="{beside ? pw + 6 : -10}px">
      {#if looks.length > 1}
        <div class="heads" role="group" aria-label="The heads that looked at it, the strongest first">
          {#each looks as each, i (`${each.layer}.${each.head}.${each.row}`)}<button type="button" aria-pressed={each === look} style:--own={depthTint(deep(each.layer))} onclick={() => { chosen = { of: read, row: one.row, look: i }; }}><i></i>Layer {each.layer}</button>{/each}
        </div>
      {/if}
      {#key told}
        <p class="how" in:fadeIn>In layer {look.layer}, a head gave “{text(one)}” <b>{percent(look.weight)}</b> of its attention{(look.made?.place ?? 0) >= 0.6 ? ", mostly because of where it stands" : ""}.</p>
        {#each lines as { side, caption, name, part, much, tip }, i (side)}
          <svelte:element this={onopen ? "button" : "div"} role={onopen ? undefined : "group"} type={onopen ? "button" : undefined} class="row" class:still={!onopen} style:--own={tint(part)} in:fadeIn|global={{ delay: 80 + 190 * i }} onpointerenter={() => { lit = side; }} onpointerleave={() => { lit = null; }} onclick={() => onopen?.(part.unit, part.pole)}>
            <span class="mark"><UnitMark kind={part.kind} tint={tint(part)} fitted={part.fitted} unit={part.unit} size={14} late={i * 0.5} /></span>
            <span class="what"><small><span class="whole">{caption}</span><span class="short" aria-hidden="true">{SHORT[side]}</span></small><b class:quiet={name === null}>{name ?? "Something without a name"}</b></span>
            <span class="which"><span>{unitShort(part.unit)}</span><span data-tip={tip}>{much}</span></span>
          </svelte:element>
        {/each}
        {#if !lines.length}<p class="none">{read.fitted ? "What this head looked for can't be told apart yet." : "The neurons of this model's attention aren't here yet."}</p>{/if}
      {/key}
      {#if gold}<div class="why"><WhyGold some={real} /></div>{/if}
    </div>
  {:else if loading}<Waits what="Finding the words it drew on" />{:else}<p class="wait" in:fadeIn>{error ?? (read ? "It drew on nothing that was said here." : "This model's attention can't be read here.")}</p>{/if}
</div>

<style>
  .attention { position: absolute; inset: 0; }
  ul { margin: 0; padding: 0; list-style: none; }
  li { position: absolute; left: 0; }
  li button { display: flex; align-items: center; justify-content: flex-end; gap: 10px; width: 100%; height: 100%; padding: 0; border: 0; background: none; color: var(--ink2); cursor: pointer; }
  .word { min-width: 0; overflow: hidden; font-family: var(--display); font-weight: 500; line-height: 1.25; white-space: pre; text-overflow: ellipsis; transition: color var(--fast) var(--ease); }
  button[aria-pressed="true"] .word { color: var(--ink); font-weight: 650; }
  .p { display: grid; flex: none; width: 44px; color: var(--ink3); font: 500 14px/18px var(--text); font-variant-numeric: tabular-nums; text-align: left; }
  .p small { font: 500 11.5px/13px var(--text); }
  @media (hover: hover) { li button:hover .word { color: var(--ink); } }
  .self { position: absolute; margin: 0 -8px; padding: 0 8px; translate: 0 -50%; overflow: hidden; border-radius: 9px; background: var(--tint); color: var(--paper); font: 600 24px/1.25 var(--display); white-space: pre; text-overflow: ellipsis; }

  .tells { position: absolute; right: -10px; bottom: 0; display: flex; flex-direction: column; padding: 0 10px 28px; overflow: hidden auto; overscroll-behavior: contain; scrollbar-width: none; --above: #000; -webkit-mask-image: linear-gradient(var(--above), #000 22px calc(100% - 28px), transparent); mask-image: linear-gradient(var(--above), #000 22px calc(100% - 28px), transparent); container-type: inline-size; }
  .down { --above: transparent; }
  .tells.whole { bottom: auto; padding-bottom: 0; overflow: visible; -webkit-mask-image: none; mask-image: none; }
  .tells > * { flex: none; }
  /* (Where there is little room, what was found comes before the other heads that looked.) */
  .low .heads { order: 1; margin: 12px 0 0; }
  .low .why { order: 2; }
  .heads { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 10px; }
  .heads button { display: flex; align-items: center; gap: 8px; height: 36px; padding: 0 14px; border: 0; border-radius: 18px; background: color-mix(in oklab, var(--own) var(--much), var(--ground, var(--wash))); color: var(--ink2); font: var(--type-control); font-variant-numeric: tabular-nums; cursor: pointer; transition: background-color var(--fast) var(--ease), color var(--fast) var(--ease); }
  .heads i { width: 12px; height: 5px; border-radius: 2px; background: var(--own); }
  .heads button[aria-pressed="true"] { background: color-mix(in oklab, var(--own) 30%, var(--paper)); color: var(--ink); }
  .how { margin: 0 0 8px; color: var(--ink2); font: 400 15.5px/24px var(--text); text-wrap: pretty; }
  .how b { color: var(--ink); font-weight: 600; font-variant-numeric: tabular-nums; }
  .row { display: grid; grid-template-columns: 24px minmax(0, 1fr) auto; align-items: center; column-gap: 12px; min-height: 58px; margin: 0 -10px; padding: 7px 10px; border: 0; border-radius: var(--r-box); background: none; color: var(--ink); text-align: left; cursor: pointer; transition: background-color var(--fast) var(--ease); }
  @media (hover: hover) { .row:hover { background: color-mix(in oklab, var(--own) 13%, transparent); } }
  .still { cursor: default; }
  .mark { display: grid; place-items: center; }
  .what { display: grid; gap: 1px; min-width: 0; }
  .what small { color: var(--ink3); font: 500 13.5px/18px var(--text); }
  .what b { overflow: hidden; font: 600 16px/22px var(--text); text-overflow: ellipsis; white-space: nowrap; }
  .what .quiet { color: var(--ink2); font-weight: 500; }
  .which { display: grid; justify-items: end; gap: 1px; color: var(--ink3); font: 500 13.5px/18px var(--text); font-variant-numeric: tabular-nums; white-space: nowrap; }
  .which span + span { color: var(--ink2); line-height: 22px; }
  .none { margin: 4px 0 0; color: var(--ink3); font: var(--type-body); }
  .why { margin: 10px 0 0 4px; }
  .wait { margin: 0; color: var(--ink3); font: var(--type-body); }
  .short { display: none; }
  @container (max-width: 320px) { .whole { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); } .short { display: inline; } }
  @container (max-width: 380px) { .what b { white-space: normal; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; line-clamp: 2; } }
</style>
