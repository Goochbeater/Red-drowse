<script lang="ts">
  // The verse that is being read, on one line, drawn along under a finger: the character in the middle is the one the painting
  // below is of, and the painting follows as the line runs.
  import { onMount, untrack } from "svelte";
  import { still } from "./director.svelte";
  import { LETTERS, spelled } from "./mind/letters";
  import { gloss, word } from "./neurons";
  import { beside, broad, written } from "./plants";
  import { tongue } from "./tongue.svelte";

  let { ids, at, tone, onpick }: { ids: readonly number[]; at: number; tone: string; onpick: (at: number) => void } = $props();

  /** The verse as it is shown: when another is taken up, what differs in it pales first. */
  let shown = $state.raw(untrack(() => ids)), pales = 0;
  $effect(() => {
    if (ids === untrack(() => shown) || pales) return;
    if (still()) { shown = ids; return; }
    pales = window.setTimeout(() => { pales = 0; shown = ids; }, 130);
  });
  /** In English each character stands under its word, and has as much room as that takes. */
  const words = $derived(tongue.english ? shown.map((id) => word(LETTERS[id])) : null);
  const wide = $derived(words ? words.map((one) => Math.max(30, broad(one, 17)) + 20) : shown.map(() => 38));
  /** How far the others stand back from each when it is the one in the middle. */
  const back = $derived(words ? wide.map((one) => (one - 20) * 0.26 + 7) : wide.map(() => 17));
  /** What they are laid out by, as it last was: the strand may still be running while it is being taken away, when none of it is worked out any more. */
  let laid = untrack(() => ({ words, wide, back }));
  /** Both as they stand: the room of what is new opens or closes to its own. And where the middle of each is, from that of the first. */
  let stands = untrack(() => wide), room = untrack(() => back), middles: number[] = [];
  function settle(by: number) {
    let opens = false;
    const to = (all: readonly number[], had: readonly number[]) => all.map((one, i) => { const was = had[i] ?? one; if (Math.abs(one - was) < 0.2) return one; opens = by < 1; return was + (one - was) * by; });
    stands = to(laid.wide, stands); room = to(laid.back, room);
    let x = 0; middles = stands.map((one, i) => (x += i ? (one + stands[i - 1]) / 2 : 0));
    return opens;
  }
  untrack(() => settle(1));
  let strand: HTMLElement, half = 200;
  const letters: HTMLElement[] = $state([]);
  let pos = untrack(() => at), aim = pos, goes = pos, last = 0, running = 0;
  let hold: { x: number; from: number; moved: boolean; run: number; then: number; seen: number } | null = null;

  /** Something each of them has, at a place that may be between two of them. */
  const between = (of: readonly number[], at: number) => { const low = Math.max(0, Math.min(of.length - 1, Math.floor(at))), high = Math.min(of.length - 1, low + 1); return of[low] + (of[high] - of[low]) * Math.max(-1, Math.min(1, at - low)); };
  /** Where a character stands, from the middle of the strand: the one that is there has room around it. */
  const along = (i: number) => middles[i] - between(middles, pos) + Math.tanh((i - pos) * 1.7) * between(room, pos);
  /** Which place is so many px along from the first. */
  const placeAt = (x: number) => { let i = 0; while (i < middles.length - 1 && middles[i + 1] <= x) i += 1; const next = middles[i + 1] ?? middles[i] + 40; return x < 0 ? x / 40 : i + (x - middles[i]) / (next - middles[i]); };
  function lay() {
    const { words } = laid, large = words ? 0.5 : 0.95;
    strand.style.setProperty("--wash", `${(words ? Math.max(76, between(stands, pos) * 1.5 + 14) : 68).toFixed(1)}px`);
    letters.forEach((letter, i) => {
      if (!letter || i >= middles.length) return;
      const x = along(i), far = Math.max(0, Math.abs(x) + (words ? stands[i] / 2 - 20 : 0)) / half;
      if (far > 1.15) { letter.style.visibility = "hidden"; return; }
      letter.style.visibility = "";
      letter.style.transform = `translate(-50%, -50%) translateX(${x.toFixed(2)}px) scale(${(1 + large * Math.exp(-(((i - pos) / 0.55) ** 2))).toFixed(3)})`;
      letter.style.opacity = String(Math.max(0, 1 - far ** 6).toFixed(3));
    });
  }
  function run() { if (!running) { last = performance.now(); running = requestAnimationFrame(step); } }
  function step(now: number) {
    running = 0;
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const by = still() ? 1 : 1 - Math.exp(-dt / 0.075), opens = settle(by);
    // (It sets out softly too, and not only stops so.)
    if (hold) goes = pos;
    else { const by = still() ? 1 : 1 - Math.exp(-dt / 0.055); goes += (aim - goes) * by; pos = Math.abs(aim - pos) < 0.004 ? aim : pos + (goes - pos) * by; }
    lay();
    if (opens || (!hold && pos !== aim)) run();
  }
  const within = (to: number) => Math.max(0, Math.min(ids.length - 1, Math.round(to)));
  function pick(to: number) { if (within(to) !== at) onpick(within(to)); }
  // (It runs to wherever the verse is taken up, unless it is a hand that took it there.)
  $effect(() => { laid = { words, wide, back }; aim = Math.min(at, shown.length - 1); if (!hold) run(); });

  function down(event: PointerEvent) {
    if (event.button) return;
    strand.setPointerCapture(event.pointerId);
    hold = { x: event.clientX, from: between(middles, pos), moved: false, run: 0, then: event.timeStamp, seen: event.clientX };
  }
  function move(event: PointerEvent) {
    if (!hold) return;
    const gone = event.clientX - hold.x, dt = event.timeStamp - hold.then;
    if (!hold.moved && Math.abs(gone) < 5) return;
    hold.moved = true;
    if (dt > 0) { hold.run = hold.run * 0.6 + 0.4 * ((event.clientX - hold.seen) / dt); hold.seen = event.clientX; hold.then = event.timeStamp; }
    pos = Math.max(-0.45, Math.min(shown.length - 0.55, placeAt(hold.from - gone)));
    run();
    pick(pos);
  }
  function up(event: PointerEvent) {
    if (!hold) return;
    const { moved, run: speed, then } = hold;
    hold = null;
    // A flick carries it on a little; a press goes to what was pressed.
    if (moved) aim = within(pos - (event.timeStamp - then < 80 ? speed * 130 : 0) / between(laid.wide, pos));
    else {
      const box = strand.getBoundingClientRect(), x = event.clientX - box.left - box.width / 2;
      aim = within(shown.reduce((best, _, i) => (Math.abs(along(i) - x) < Math.abs(along(best) - x) ? i : best), 0));
    }
    pick(aim);
    run();
  }
  let rolled = 0;
  function wheel(event: WheelEvent) {
    if (Math.abs(event.deltaX) <= Math.abs(event.deltaY)) return;
    event.preventDefault();
    rolled += event.deltaX / between(laid.wide, pos);
    const by = Math.trunc(rolled);
    if (by) { rolled -= by; pick(at + by); }
  }
  function keys(event: KeyboardEvent) {
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - 1, ArrowDown: at + 1, Home: 0, End: ids.length - 1 }[event.key];
    if (to === undefined) return;
    event.preventDefault();
    pick(to);
  }
  onMount(() => {
    settle(1);
    const watch = new ResizeObserver(() => { half = strand.clientWidth / 2; lay(); });
    watch.observe(strand);
    return () => { watch.disconnect(); cancelAnimationFrame(running); clearTimeout(pales); };
  });
</script>

<div class="strand" role="slider" tabindex="0" aria-label="Character of the verse" aria-valuemin="1" aria-valuemax={ids.length} aria-valuenow={at + 1} aria-valuetext="{spelled([ids[at]])}, {gloss(LETTERS[ids[at]])?.[1] ?? ""}" lang="zh-Hant" style:--tone={tone} bind:this={strand} onpointerdown={down} onpointermove={move} onpointerup={up} onpointercancel={() => { hold = null; run(); }} onwheel={wheel} onkeydown={keys}>
  {#each shown as id, i (i)}<span class="one" class:own={i === at} class:goes={ids[i] !== id} bind:this={letters[i]}>{#key id}<span class="said">{#if words}<b lang="en">{words[i]}</b>{/if}<i>{words ? beside(id) : written(id)}</i></span>{/key}</span>{/each}
</div>

<style>
  .strand { transition: --tone .4s; position: relative; isolation: isolate; height: var(--strand, 74px); overflow: hidden; mask-image: linear-gradient(90deg, transparent, #000 34px, #000 calc(100% - 34px), transparent); cursor: grab; touch-action: pan-y; user-select: none; -webkit-user-select: none; -webkit-tap-highlight-color: transparent; border-radius: var(--brushed); }
  .strand:focus-visible { outline: 2px solid var(--red); outline-offset: -2px; }
  .strand::before { content: ""; position: absolute; z-index: -1; left: 50%; top: 50%; width: var(--wash, 68px); height: min(68px, var(--strand, 74px)); translate: -50% -50%; border-radius: 52% 48% 55% 45% / 47% 54% 46% 53%; background: radial-gradient(closest-side, color-mix(in srgb, var(--tone) 34%, transparent), color-mix(in srgb, var(--tone) 44%, transparent) 74%, color-mix(in srgb, var(--tone) 58%, transparent) 90%, transparent); }
  .one { position: absolute; left: 50%; top: 50%; display: grid; justify-items: center; color: var(--ink2); white-space: nowrap; will-change: transform; transition: color .25s; }
  /* (Another verse is taken up: what is new in it soaks in.) */
  .said { display: grid; justify-items: center; transition: opacity .12s; animation: daughter-soak .35s var(--soak); }
  .goes .said { opacity: 0; }
  i { font: 400 21px/38px var(--chinese); }
  b { font: 400 17px/21px var(--serif); }
  b + i { color: var(--ink3); font-size: 14px; line-height: 18px; }
  .own { color: var(--ink); }
  .own b + i { color: var(--ink2); }
</style>
