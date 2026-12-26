<script lang="ts">
  // The loom, as much of it as fits on a page: one reply that was really written, and what the model went on to write from
  // other words it might have chosen. Its words are the page's own; the streams under them are as wide as the way is likely.
  import { onMount, tick } from "svelte";
  import River from "@stdlogits/drowse/webui/lib/river/River.svelte";
  import { along, bezier, evenly, route, type Point } from "@stdlogits/drowse/webui/lib/river/courses";
  import type { Course } from "@stdlogits/drowse/webui/lib/river/engine";
  import { pictures, type Scene } from "@stdlogits/drowse/webui/lib/river/stage.svelte";
  import { percent } from "@stdlogits/drowse/webui/lib/simple/word";
  import { first, shape, wayOf } from "../sample/sea";

  let { onseen }: { onseen?: (seen: boolean) => void } = $props();

  interface Knot { key: string; text: string; /** Its chance where it begins, and that of all of it from the start. */ p: number; all: number; /** Which of the page's columns it begins in, and how many rows from the middle. */ col: number; row: number; kids: Knot[]; up: Knot | null }
  const say = (from: number, to: number, tokens = first.tokens) => tokens.slice(from, to).map(({ text }) => text).join("").trim();
  const chance = (at: number, id: number | null | undefined) => Math.exp(first.tokens[at].odds!.find(({ id: own }) => own === id)!.logprob);
  const knot = (up: Knot | null, key: string, text: string, p: number, row = 0): Knot => { const own: Knot = { key, text, p, all: (up?.all ?? 1) * p, col: up ? up.col + 1 : 0, row, kids: [], up }; up?.kids.push(own); return own; };
  function other(up: Knot, at: number, word: string, row: number): void {
    const odd = first.tokens[at].odds!.find(({ text }) => text === word)!, way = wayOf(at, { id: odd.id, text: odd.text, p: 0, chosen: false })!;
    knot(up, way.id, say(at, way.tokens.length, way.tokens), Math.exp(odd.logprob), row);
  }
  const root = knot(null, "root", say(0, 5), 1);
  const calm = knot(root, "calm", say(5, 7), chance(5, first.tokens[5].tokenId));
  other(calm, 7, " silent", -2);
  const dark = knot(calm, "dark", say(7, 10), chance(7, first.tokens[7].tokenId));
  other(dark, 10, " mysterious", -1);
  const alive = knot(dark, "alive", say(10, first.tokens.length), chance(10, first.tokens[10].tokenId));
  other(dark, 10, " peaceful", 1);
  other(root, 5, " quiet", 2);
  const all: Knot[] = [], walk = (one: Knot): void => { all.push(one); one.kids.forEach(walk); };
  walk(root);

  let host: HTMLElement, seen = $state(false), scene = $state<Scene | null>(null), w = $state(0), taken = $state.raw<Knot>(alive), over = $state.raw<Knot | null>(null);
  const boxes: Record<string, HTMLElement> = $state({});
  const now = $derived(over ?? taken), way = $derived.by(() => { const out = new Set<string>(); for (let one: Knot | null = now; one; one = one.up) out.add(one.key); return out; });
  const down = $derived(w > 0 && w < 900), FULL = $derived(down ? 50 : 158);
  /** The ends, from the top down: each is one stream from the first word to its last, as wide all the way as it is likely. */
  const ends = all.filter(({ kids }) => !kids.length).sort((a, b) => a.row - b.row), broad = (one: Knot) => Math.max(2.4, one.all * FULL);
  const through = (one: Knot): Knot[] => (one.kids.length ? one.kids.flatMap(through) : [one]).sort((a, b) => a.row - b.row);
  /** How wide all of them are that go through a place, and how far each is from the middle of them there. */
  const wide = (one: Knot) => through(one).reduce((sum, end) => sum + broad(end), 0);
  onMount(() => { const watch = new IntersectionObserver(([one]) => { seen = one.isIntersecting; onseen?.(seen); }, { threshold: 0.25 }); watch.observe(host); return () => watch.disconnect(); });

  interface Spot { left: number; right: number; line: number }
  /** How far the page goes on to the left: the stream comes in from its edge. */
  let aside = $state(60);
  let placed = $state.raw<Map<string, Spot>>(new Map());
  const STEP = 148;
  /** Where each stands: on a wide page in columns, along one line from the first word to the reply that was written; on a narrow one under one another. */
  async function measure(): Promise<void> {
    await tick();
    if (!host) return;
    const from = host.getBoundingClientRect(), out = new Map<string, Spot>();
    aside = Math.max(20, Math.min(720, from.left));
    if (down) for (const one of all) { const box = boxes[one.key].getBoundingClientRect(); out.set(one.key, { left: box.left - from.left, right: box.right - from.left, line: box.bottom - from.top + 7 + wide(one) / 2 }); }
    else {
      const long = (one: Knot) => boxes[one.key].offsetWidth, own = [root, calm, dark].map(long), leaf = long(alive), gap = Math.max(56, Math.min(220, (w - own.reduce((sum, a) => sum + a, 0) - leaf) / 3));
      const xs = [0, own[0] + gap, own[0] + own[1] + 2 * gap, own[0] + own[1] + own[2] + 3 * gap];
      for (const one of all) out.set(one.key, { left: xs[one.col], right: xs[one.col] + long(one), line: (one.row + 2) * STEP + 112 });
    }
    placed = out;
  }
  $effect(() => { void w; void measure(); });
  onMount(() => { document.fonts?.addEventListener("loadingdone", measure); return () => document.fonts?.removeEventListener("loadingdone", measure); });

  const courses = $derived.by((): Course[] => {
    if (!placed.size) return [];
    const at = (one: Knot) => placed.get(one.key)!, total = wide(root);
    let before = -total / 2;
    return ends.map((end) => {
      const width = broad(end), off = before + width / 2, lit = way.has(end.key), path: Knot[] = [];
      before += width;
      for (let one: Knot | null = end; one; one = one.up) path.unshift(one);
      let points: Point[];
      if (down) {
        // (In a passage's own stream only those that go through it lie side by side.)
        const besides = (one: Knot) => { let sum = -wide(one) / 2; for (const other_ of through(one)) { if (other_ === end) break; sum += broad(other_); } return sum + width / 2; };
        const corners: Point[] = [[-40, at(root).line + besides(root)]];
        path.slice(1).forEach((one, i) => { const up = path[i], x = at(one).left - wide(up) / 2 - 11; corners.push([x - besides(up), at(up).line + besides(up)], [x - besides(up), at(one).line + besides(one)]); });
        points = route([...corners, [at(end).right, at(end).line]], 15);
      } else {
        const up = end.up!, leaves = at(up).right - (end.row === 0 ? 0 : 6), y = at(root).line + off, x = at(end).left;
        points = [[-aside - 60, y], ...bezier([leaves, y], [leaves + (x - leaves) * 0.55, y], [x - (x - leaves) * 0.6, at(end).line], [x, at(end).line], 40), [at(end).right, at(end).line]];
      }
      const far = down ? (at(end).line / (at(ends.at(-1)!).line || 1)) : at(end).right / Math.max(1, w);
      return { key: `ways:${end.key}`, at: along(evenly(points, 128), () => width / 2), from: 0, to: Math.min(1, far), light: lit ? 1.35 : 0.9, loose: 0, bed: lit ? 0.16 : 0.12, speed: 50, grain: 0.62, gather: 1, fade: 0.06, lights: Math.max(2600, 200_000 * end.all) };
    });
  });
  /** Its last line stands on its stream. */
  const stands = (one: Knot): string | undefined => { if (down) return `margin-bottom: ${wide(one) + 4}px`; const own = placed.get(one.key); return own ? `left: ${own.left}px; bottom: calc(100% - ${own.line - (one.kids.length ? wide(root) : wide(one)) / 2 - 7}px)` : undefined; };
  let was = "";
  $effect(() => { if (!scene || !courses.length) return; const at = [...placed.values()].map(({ line, right }) => `${line | 0}:${right | 0}`).join(); scene.lay(courses, { seconds: at === was ? 0.35 : 1.3, swerve: 0 }); was = at; });
  $effect(() => { if (seen) pictures.take(shape); });
</script>

{#snippet passage(one: Knot)}
  <div class="knot">
    {#if one.kids.length}<p bind:this={boxes[one.key]} class="text own" class:lit={way.has(one.key)} style={stands(one)}>{#if one.up}<span class="p">{percent(one.p)}</span>{/if}{one.text}</p>
      <div class="kids" style:padding-left={down ? `${wide(one) + 14}px` : undefined}>{#each one.kids as kid (kid.key)}{@render passage(kid)}{/each}</div>
    {:else}
      <button type="button" bind:this={boxes[one.key]} class="text leaf" class:lit={way.has(one.key)} style={stands(one)} aria-pressed={taken === one} onclick={() => { taken = one; over = null; }} onpointerenter={(event) => { if (event.pointerType !== "touch") over = one; }} onpointerleave={() => { over = null; }}><span class="p">{percent(one.p)}</span>{one.text}</button>
    {/if}
  </div>
{/snippet}

<div bind:this={host} bind:clientWidth={w} class="ways" class:down style:height={down ? undefined : `${4 * STEP + 150}px`} role="group" aria-label="Ways one reply could have gone. Choose one to follow it.">
  {#if seen}<River bind:scene edge={{ left: aside + 40, top: 30, right: 40, bottom: 30 }} />{/if}
  {@render passage(root)}
</div>

<style>
  .ways { position: relative; }
  .text { position: absolute; margin: 0; padding: 0; border: 0; background: none; color: var(--ink3); font: 500 clamp(17px, 1.3vw, 20px)/1.45 var(--text); text-align: start; text-wrap: pretty; transition: color var(--glide) var(--ease); }
  .own { white-space: nowrap; }
  .leaf { width: max-content; max-width: clamp(260px, 27vw, 420px); cursor: pointer; }
  .lit { color: var(--ink); }
  .p { display: block; color: var(--ink3); font: 500 13.5px/20px var(--text); font-variant-numeric: tabular-nums; }
  @media (hover: hover) { .leaf:hover { color: var(--ink); } }
  .down .knot, .down .kids { display: grid; justify-items: start; gap: 14px; }
  .down .text { position: relative; width: fit-content; max-width: 100%; font-size: 16.5px; line-height: 24px; }
</style>
