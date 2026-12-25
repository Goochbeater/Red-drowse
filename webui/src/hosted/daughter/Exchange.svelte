<script lang="ts">
  // One line put to Daughter and what it answered: the sheet they stand on, in English or as it was written, and what can be done
  // with the answer.
  import { tick, untrack } from "svelte";
  import { bloom } from "./bloom.svelte";
  import { careful } from "./careful.svelte";
  import { chosen } from "./chosen.svelte";
  import { daughter } from "./mind/client.svelte";
  import { director } from "./director.svelte";
  import { pales, regroup, rewrite, tops } from "./gust";
  import Lines from "./Lines.svelte";
  import Sheet from "./Sheet.svelte";
  import { sentences, talk, type Start, type Turn } from "./talk.svelte";
  import { tongue } from "./tongue.svelte";
  import { view } from "./view.svelte";
  import { wish } from "./wish.svelte";

  let { turn, setting, from, last, swept, why, onwrote, onfollow }: { /** How many neurons fired for its verse, or for the word that is pointed at. */ why: { many: number; of: "word" | "verse" } | null; turn: Turn; setting: { cell: readonly [number, number]; rows: number; most: number; snug: boolean; room: readonly [wide: number, high: number]; small: boolean }; from: Start | null; last: boolean; /** The wind has taken all of it. */ swept: boolean; /** A verse has been written all the way. */ onwrote: () => void; /** Something is being written at its end. */ onfollow: () => void } = $props();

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
      const at = (one: HTMLElement, edge: number) => { const { left, top, width, height } = one.getBoundingClientRect(); return { x: left + width * edge, y: top + height / 2, size: parseFloat(getComputedStyle(one).fontSize) * (one.offsetHeight ? height / one.offsetHeight : 1) }; }, line = section.querySelector<HTMLElement>(".you .en > span");
      sets = { letters: [...section.querySelectorAll<HTMLElement>(".you .zi")].map((one) => at(one, 0.5)), line: line && at(line, 0), goes: Math.max(460, 980 - (performance.now() - sent)) };
    });
  });
  const siblings = $derived(turn.its.length ? talk.after(turn.its[0].up) : []), at = $derived(siblings.findIndex(({ id }) => id === turn.its[0]?.id));
  const done = $derived(heard >= ids.length && ids.length > 0 && gone === null), shares = $derived(view.more === "share" && view.shared === turn.you.id);
  let foot = $state<HTMLElement>();
  const off = $derived(!done || director.playing && last);
  $effect.pre(() => { if (off) untrack(() => { if (foot && !view.loom && !foot.classList.contains("off")) pales(foot); }); });
  $effect(() => { if (last) view.heard = ids.length ? heard / ids.length : 1; });
  function share() { if (shares) { view.more = null; return; } chosen.close(); wish.close(); view.shared = turn.you.id; view.more = "share"; }
  const read = $derived(chosen.spot?.turn === turn.you.id ? chosen.spot.at : null);
  /** Something else is written in the place of its verse, which goes with the wind. */
  function instead(does: () => unknown) { chosen.close(); wish.close(); director.finish(); void rewrite(turn.you.id, 0, does); }
  /** It goes on, and the page with it. */
  async function goOn() { chosen.close(); wish.close(); director.finish(); const were = tops(); await talk.answer(turn.its.at(-1)!.id, 1); await tick(); regroup(were); onfollow(); }
  function choose(i: number) { if (read === i) chosen.close(); else void chosen.read(turn.you.id, i); }
  /** (Not while its verse is still being written, and the flowers with it.) */
  function point(letters: readonly number[] | null) { bloom.pointed = letters && done && !director.playing ? { turn: turn.you.id, letters } : null; }
  $effect(() => () => { if (untrack(() => bloom.pointed?.turn) === turn.you.id) bloom.pointed = null; });
  $effect(() => { if (tongue.english && careful.ready && said.length) void tongue.verse(said.map((one) => one.ids)); });
</script>

<section class="exchange" class:swept data-turn={turn.you.id} bind:this={section}>
  {#key turn.its[0]?.id}
    {#if tongue.english}
      <Lines turn={turn.you.id} you={turn.you.ids} asked={turn.you.said} reads={turn.you.reads} its={ids} {by} {adds} {strokes} quick={fresh?.quick ?? false} {gone} {brings} room={setting.room} small={setting.small} chosen={read} from={last && from ? sets : null} {onwrote} onheard={(n) => { heard = n; }} onchoose={choose} onpoint={point} />
    {:else}
      <Sheet you={turn.you.ids} its={ids} {by} {strokes} quick={fresh?.quick ?? false} {gone} {brings} cell={setting.cell} rows={setting.rows} most={setting.most} snug={setting.snug} chosen={read} pointed={null} from={last && from ? sets : null} {onwrote} onheard={(n) => { heard = n; }} onchoose={choose} onpoint={point} />
    {/if}
  {/key}
  {#if last && !turn.its.length}
    {#if talk.failed}<p class="notice" role="status">{daughter.lost ? "Daughter couldn’t be loaded." : "It had no answer to that."} <button type="button" onclick={() => talk.answer(turn.you.id)}>{daughter.lost ? "Try again" : "Ask again"}</button></p>
    {:else if talk.thinking && !daughter.ready}<p class="notice" role="status">Daughter is still loading.</p>{/if}
  {/if}
  <div class="foot" class:off bind:this={foot}>
    {#if last}<p class="why" role="status">{#if why}{why.many} of 256 neurons fired{why.of === "word" ? " for this word" : ""}{/if}</p>{/if}
    {#if siblings.length > 1}
      <button type="button" class="by" aria-label="The answer before this one" disabled={at <= 0} onclick={() => instead(() => talk.look(siblings[at - 1].id))}>‹</button>
      <span>{at + 1} of {siblings.length}</span>
      <button type="button" class="by" aria-label="The answer after this one" disabled={at >= siblings.length - 1} onclick={() => instead(() => talk.look(siblings[at + 1].id))}>›</button>
    {/if}
    {#if turn.its.length}
      <button type="button" onclick={() => instead(() => talk.again(turn.its[0]))}>Again</button>
      {#if last}<button type="button" onclick={goOn}>Go on</button>{/if}
      <button type="button" aria-expanded={shares} onclick={share}>Share</button>
    {/if}
  </div>
</section>
