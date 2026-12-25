<script lang="ts">
  // One line put to Daughter and what it answered: the sheet they stand on, in English or as it was written, and what can be done
  // with the answer.
  import { tick, untrack } from "svelte";
  import { bloom } from "./bloom.svelte";
  import { careful } from "./careful.svelte";
  import { chosen } from "./chosen.svelte";
  import { daughter } from "./mind/client.svelte";
  import { director, still } from "./director.svelte";
  import { pales, palesUnder, regroup, rewrite, stands, tops, type Stood } from "./gust";
  import { compact } from "./layout";
  import Lines from "./Lines.svelte";
  import Sheet from "./Sheet.svelte";
  import { spelled } from "./mind/letters";
  import { replies } from "./replies";
  import { sentences, talk, type Start, type Turn } from "./talk.svelte";
  import { tongue } from "./tongue.svelte";
  import { view } from "./view.svelte";
  import { wish } from "./wish.svelte";

  let { turn, setting, from, last, high, swept, why, stack, writes, pales: fades, onwrote, onfollow, onsay, onredo }: { /** How high it is until its verse is there, if not as high as its line, px. */ high: number; /** How much higher the writing field stands for what is in it, px. */ stack: number; /** Something is being written to it. */ writes: boolean; /** Something else is being written in the place of its line, or of one before it. */ pales: boolean; /** One of the lines that might be said back is chosen. */ onsay: (chinese: string, english: string, by: HTMLElement) => void; /** The visitor would say it another way. */ onredo: () => void; /** How many neurons fired for its verse, or for the word that is pointed at. */ why: { many: number; of: "word" | "verse" } | null; turn: Turn; setting: { cell: readonly [number, number]; rows: number; most: number; snug: boolean; room: readonly [wide: number, high: number, tight: number]; small: boolean }; from: Start | null; last: boolean; /** The wind has taken all of it. */ swept: boolean; /** A verse has been written all the way. */ onwrote: () => void; /** Something is being written at its end. */ onfollow: () => void } = $props();

  const ids = $derived(turn.its.flatMap((knot) => knot.ids)), by = $derived(turn.its.flatMap((knot) => knot.by ?? []));
  /** Where it went on, once it had come to an end. */
  const adds = $derived(turn.its.flatMap((knot, n) => (n && knot.adds ? [turn.its.slice(0, n).reduce((sum, one) => sum + one.ids.length, 0)] : [])));
  /** The part of the verse that has just been written, if any has. */
  const fresh = $derived(talk.fresh && turn.its.some(({ id }) => id === talk.fresh!.knot) ? talk.fresh : null);
  const strokes = $derived(fresh && fresh.strokes.length <= ids.length && fresh.knot === turn.its.at(-1)?.id ? fresh.strokes : null);
  /** From which character on the wind has taken it. */
  const gone = $derived(view.gone?.turn === turn.you.id && ids.length ? view.gone.from : null), brings = $derived(view.brings?.turn === turn.you.id ? view.brings.glide : null);
  const said = $derived(sentences(ids));
  let heard = $state(untrack(() => ids.length));
  // Its line sets out from where it was written as soon as it is sent. When the answer comes the sheet is laid out for that, and the line
  // goes on to its place there from where it has got to.
  let section = $state<HTMLElement>(), sets = $state.raw<Start | null>(untrack(() => from));
  const sent = performance.now();
  $effect.pre(() => {
    void turn.its[0]?.id;
    untrack(() => {
      if (!section || !from) return;
      // (Those above it move up for that.)
      const above = tops();
      for (const name of [`${turn.you.id}`, `${turn.you.id} foot`]) above.delete(name);
      void tick().then(() => regroup(above));
      // (It may be tilted, as it is on its way.)
      const at = (one: HTMLElement, edge: number) => { const { left, top, width, height } = one.getBoundingClientRect(), { transform, fontSize } = getComputedStyle(one), { a, b } = new DOMMatrix(transform), off = one.offsetWidth * (0.5 - edge); return { x: left + width / 2 - a * off, y: top + height / 2 - b * off, size: parseFloat(fontSize) * Math.hypot(a, b), tilt: (Math.atan2(b, a) * 180) / Math.PI }; }, line = section.querySelector<HTMLElement>(".you .en > span");
      sets = { letters: [...section.querySelectorAll<HTMLElement>(".you .zi")].map((one) => at(one, 0.5)), line: line && at(line, 0), goes: Math.max(460, 980 - (performance.now() - sent)) };
    });
  });
  const siblings = $derived(turn.its.length ? talk.after(turn.its[0].up) : []), at = $derived(siblings.findIndex(({ id }) => id === turn.its[0]?.id));
  const done = $derived(heard >= ids.length && ids.length > 0 && gone === null), shares = $derived(view.more === "share" && view.shared === turn.you.id);
  let foot = $state<HTMLElement>(), row = $state<HTMLElement>();
  const off = $derived(!done || director.playing && last);
  $effect.pre(() => { if (off) untrack(() => { if (!view.loom) for (const one of [foot, row]) if (one && !one.classList.contains("off")) pales(one); }); });
  // Another line is answered now: what could be done with this one alone goes, and the rest closes up.
  let was = untrack(() => last);
  $effect.pre(() => {
    const now = last;
    untrack(() => {
      if (was && !now && !view.loom && section && !still()) { palesUnder(section); void tick().then(() => foot?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 420, delay: 160, easing: "ease-out", fill: "backwards" })); }
      was = now;
    });
  });
  $effect(() => { if (last) view.heard = ids.length ? heard / ids.length : 1; });
  /** What might be said back to the newest verse. */
  const offers = $derived(last && ids.length ? replies(talk.turns.map(({ you, its }) => ({ you: spelled(you.ids), its: spelled(its.flatMap((knot) => knot.ids)) }))) : []);
  // What can be pressed under it is there once all of it can be seen over the field, and not half behind that.
  $effect(() => {
    void offers;
    const seen = section?.closest(".talk"), all = [foot, ...(row?.children ?? [])].filter((one) => one !== undefined);
    if (!seen || !all.length) return;
    const watch = new IntersectionObserver((list) => { for (const { target, intersectionRatio } of list) target.classList.toggle("under", intersectionRatio < 0.98); }, { root: seen, rootMargin: `0px 0px -${(compact() ? 68 : 84) + 8 + stack}px`, threshold: 0.98 });
    for (const one of all) watch.observe(one);
    // (Nor can one be come to that there is no row for.)
    const fits = new ResizeObserver(() => { for (const one of row?.children ?? []) one.classList.toggle("spare", (one as HTMLElement).offsetTop - row!.offsetTop > row!.clientHeight - 20); });
    for (const one of row ? [row, ...row.children] : []) fits.observe(one);
    return () => { watch.disconnect(); fits.disconnect(); };
  });
  // (What it said pales, and isn't gone at once.)
  let told = $state.raw(untrack(() => why));
  $effect.pre(() => { if (why) told = why; });
  const tip = (says: string) => (matchMedia("(hover: hover)").matches ? says : undefined);
  function share() { if (shares) { view.more = null; return; } chosen.close(); wish.close(); view.shared = turn.you.id; view.more = "share"; }
  const read = $derived(chosen.spot?.turn === turn.you.id ? chosen.spot.at : null);
  /** Something else is written in the place of its verse, which goes with the wind. */
  function instead(does: () => unknown) { chosen.close(); wish.close(); director.finish(); void rewrite(turn.you.id, 0, does); }
  /** It goes on, and the page with it. */
  async function goOn() { chosen.close(); wish.close(); director.finish(); const were = tops(); await talk.answer(turn.its.at(-1)!.id, 1); await tick(); regroup(were); onfollow(); }
  function choose(i: number) { if (read === i) chosen.close(); else void chosen.read(turn.you.id, i); }
  /** (Not while its verse is still being written, and the flowers with it; and not what the pointer only passes on its way.) */
  let rests = 0;
  function point(letters: readonly number[] | null) { clearTimeout(rests); rests = window.setTimeout(() => { bloom.pointed = letters && done && !director.playing ? { turn: turn.you.id, letters } : null; }, 80); }
  $effect(() => () => { clearTimeout(rests); if (untrack(() => bloom.pointed?.turn) === turn.you.id) bloom.pointed = null; });
  // Another verse has a sheet of its own. What is on both goes from where it stood on the one to where it stands on the other. (A line that
  // has only just been sent does by itself.)
  const stood: Stood = new Map();
  $effect.pre(() => { void turn.its[0]?.id; untrack(() => { stood.clear(); const sheet = section?.querySelector<HTMLElement>(".sheet.across"); if (sheet && tongue.english && !from) for (const [key, at] of stands(sheet)) stood.set(key, at); }); });
  $effect(() => { if (tongue.english && careful.ready && said.length) void tongue.verse(said.map((one) => one.ids)); });
</script>

<section class="exchange" class:swept class:fades class:past={!last} style:min-height={high && !ids.length ? `${high}px` : undefined} data-turn={turn.you.id} bind:this={section}>
  {#key turn.its[0]?.id}
    {#if tongue.english}
      <Lines turn={turn.you.id} you={turn.you.ids} asked={turn.you.said} reads={turn.you.reads} its={ids} {by} {adds} {strokes} quick={fresh?.quick ?? false} {gone} {brings} {onredo} room={setting.room} small={setting.small} chosen={read} from={last && from ? sets : null} {stood} {onwrote} onheard={(n) => { heard = n; }} onchoose={choose} onpoint={point} />
    {:else}
      <Sheet you={turn.you.ids} its={ids} {by} {strokes} quick={fresh?.quick ?? false} {gone} {brings} {onredo} cell={setting.cell} rows={setting.rows} most={setting.most} snug={setting.snug} chosen={read} pointed={null} from={last && from ? sets : null} {onwrote} onheard={(n) => { heard = n; }} onchoose={choose} onpoint={point} />
    {/if}
  {/key}
  {#if last && !turn.its.length}
    {#if talk.failed}<p class="notice" role="status">{daughter.lost ? "Daughter couldn’t be loaded." : "It had no answer to that."} <button type="button" onclick={() => talk.answer(turn.you.id)}>{daughter.lost ? "Try again" : "Ask again"}</button></p>
    {:else if talk.thinking && !daughter.ready}<p class="notice" role="status">Daughter is still loading.</p>{/if}
  {/if}
  <div class="foot" class:off class:narrow={setting.room[0] < 560} bind:this={foot}>
    {#if last}<p class="why" class:none={!why} role="status" aria-hidden={!why}>{#if told}<span>{told.many} of 256 neurons fired</span>{#if told.of === "word"}<span>{" for this word"}</span>{/if}{/if}</p>{/if}
    {#if siblings.length > 1}
      <button type="button" class="by" aria-label="The answer before this one" disabled={at <= 0} onclick={() => instead(() => talk.look(siblings[at - 1].id))}>‹</button>
      <span><span class="rest">{"Answer "}</span>{at + 1} of {siblings.length}</span>
      <button type="button" class="by" aria-label="The answer after this one" disabled={at >= siblings.length - 1} onclick={() => instead(() => talk.look(siblings[at + 1].id))}>›</button>
    {/if}
    {#if turn.its.length}
      <button type="button" data-tip={tip("Another answer to the same line")} onclick={() => instead(() => talk.again(turn.its[0]))}>Ask again</button>
      {#if last}<button type="button" data-tip={tip("More of this answer")} onclick={goOn}>Go on</button>{/if}
      <button type="button" aria-expanded={shares} data-tip={tip("Copy it or save it as a picture")} onclick={share}>Share</button>
    {/if}
  </div>
  {#if offers.length}
    <div class="replies" class:off={off || writes} class:left={off} role="group" aria-label="You could say" bind:this={row}>
      {#each offers as [chinese, english], n (chinese)}<button type="button" style:--n={n} lang={tongue.english ? undefined : "zh-Hant"} onclick={(event) => onsay(chinese, english, event.currentTarget)}>{tongue.english ? english : chinese}</button>{/each}
    </div>
  {/if}
</section>
