<script lang="ts">
  // One word, read four ways: what else could have stood there, when the model settled on it, what inside pushed for it,
  // and which earlier words it looked at. It stands beside the chat, or comes up as a sheet on a phone. The four pictures
  // are made of the same lights, which go from one to the next. ← and → step along the reply.
  import { onDestroy, onMount } from "svelte";
  import { IconButton, Segmented, fadeIn } from "@stdlogits/logprob";
  import type { ChatTurn, TokenScore } from "../../lib/types";
  import { replayIndex } from "../../lib/tokenRows";
  import { effectiveRawMode, genStatus } from "../../lib/stores/chat.svelte";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { closeWordReading, openWordReading, simpleUi, type ReadingTab } from "../../lib/stores/mode.svelte";
  import { formatTokenDisplay } from "../../lib/simple/wordReplace";
  import { WordData } from "../../lib/simple/reading.svelte";
  import { options, percent, stretches, type Look, type Option } from "../../lib/simple/word";
  import type { Place } from "../../lib/simple/place";
  import { sheet } from "../../lib/ink/change";
  import { checkReadingData, readingData, readingDataMissing } from "../../lib/stores/readingData.svelte";
  import ReadingData from "../../lib/ui/ReadingData.svelte";
  import River from "../../lib/river/River.svelte";
  import type { Scene } from "../../lib/river/stage.svelte";
  import Beside from "../simple/Beside.svelte";
  import Instead from "./Instead.svelte";
  import Layers from "./Layers.svelte";
  import Neurons from "./Neurons.svelte";
  import Attention from "./Attention.svelte";

  let { turn, turnIdx, tokenIdx, channel = "response", place, stands, onpick, onwrite, onover, onlook, ontry }: {
    turn: ChatTurn;
    turnIdx: number;
    tokenIdx: number;
    channel?: "response" | "thinking";
    place: Place;
    /** Whether a word of the reply is on the page, to step to. */
    stands: (turnIdx: number, channel: "response" | "thinking", token: number) => boolean;
    onpick: (option: Option) => void;
    onwrite: (text: string) => void;
    /** Another word is being looked at, or no longer. */
    onover?: (option: Option | null) => void;
    /** The earlier words that are being looked at, rows of the model's context, and how many rows came before the reply. */
    onlook?: (looks: { list: readonly Look[]; depth: number; context: readonly string[]; before: number } | null) => void;
    ontry: () => void;
  } = $props();

  const TABS: { value: ReadingTab; label: string }[] = [{ value: "instead", label: "Instead" }, { value: "layers", label: "Layers" }, { value: "neurons", label: "Neurons" }, { value: "attention", label: "Attention" }];
  const data = new WordData();

  // (While another way is being written up to this place, what was read here stays.)
  let last: { tokens: readonly TokenScore[]; at: number; node: string | null } | null = null;
  const here = $derived.by(() => {
    const list = (channel === "thinking" ? turn.thinkingTokens : turn.tokens) ?? [];
    return last && genStatus.active && tokenIdx >= list.length ? last : (last = { tokens: list, at: Math.max(0, Math.min(list.length - 1, tokenIdx)), node: turn.nodeId ?? null });
  });
  const tokens = $derived(here.tokens), at = $derived(here.at), node = $derived(here.node);
  const token = $derived<TokenScore | null>(tokens[at] ?? null);
  const raw = $derived(token ? replayIndex(token) : null);
  const key = $derived(node && raw !== null ? `${node}:${raw}` : null);
  const tab = $derived(simpleUi.readingTab);
  /** The files a look inside goes through are still to fetch: the offer stands where the picture would. */
  const needs = $derived(readingDataMissing());
  onMount(() => void checkReadingData());
  /** The reading that is up is this word's, not the last one's still standing in for it. */
  const own = $derived(data.of === key ? data.anatomy : null);
  const word = $derived(formatTokenDisplay(token?.text ?? ""));
  const odds = $derived(token ? options(token, own, place.narrow ? 6 : 7) : null);
  const chosen = $derived(odds?.list.find((option) => option.chosen) ?? null);
  /** No lens was fitted for this model, or this part of it has no statistics: there is nothing to draw. */
  const lensless = $derived(data.rungs.length > 0 && !data.rungs.some(({ top, read }) => top.length > 0 || read.length > 0));
  const settled = $derived(data.rungs.length && !lensless ? stretches(data.rungs, token?.text ?? "").settled : null);

  /** What was written up to this word. */
  const before = $derived(tokens.slice(Math.max(0, at - 24), at).map(({ text }) => text).join(""));
  let scene = $state<Scene | null>(null), guess = $state<string | null>(null);
  const edge = $derived(place.narrow ? { left: 18, top: 14, right: 18, bottom: 14 } : { left: 30, top: 24, right: 26, bottom: 20 });

  $effect(() => {
    if (!turn.nodeId || raw === null || genStatus.active || readingData.state === "unknown" || needs) return;
    // (Only the odds that were kept with the word are needed for "Instead"; the rest is read when it is asked for, or while someone looks.)
    if (tab !== "instead" || !token?.odds?.length) data.want(turn.nodeId, raw, effectiveRawMode(), token?.tokenId ?? null);
  });
  onDestroy(() => data.stop());

  function step(by: number): void {
    for (let to = at + by; to >= 0 && to < tokens.length; to += by) if (tokens[to].text.trim() && stands(turnIdx, channel, to)) { openWordReading(turnIdx, to, { channel, tab, step: true }); return; }
  }
  function keys(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || /^(INPUT|TEXTAREA|SELECT)$/.test((event.target as Element).tagName ?? "")) return;
    if (event.key === "ArrowRight" || event.key === "ArrowLeft") { event.preventDefault(); step(event.key === "ArrowRight" ? 1 : -1); }
  }

  /** One line on the smallest phone, too: nothing under it moves from one view to the next. */
  const said = $derived.by(() => {
    if (tab === "layers" && lensless) return "There is no lens to read this model's layers with yet.";
    if (tab === "neurons" && own && !own.units.length) return "Neurons and heads can't be read in this model yet.";
    if (tab === "layers") return settled !== null ? `It settled on this at layer ${settled}.` : data.rungs.length ? "Undecided up to the last layer." : "Where it settled on this word.";
    if (tab === "neurons") return "What pushed for it, and against it.";
    if (tab === "attention") return "Which earlier words it looked at.";
    if (!chosen) return "What else could have stood here.";
    return "Press another word to go that way.";
  });
</script>

<svelte:window onkeydown={keys} />

<Beside {place} label="Reading of “{word.trim()}”" onclose={closeWordReading}>
  {#snippet head()}
    <div class="top">
      <h2 aria-live="polite" aria-label={word.trim() || "This word"}><span use:sheet.says={(guess !== null ? formatTokenDisplay(guess).trim() || formatTokenDisplay(guess) : word.trim()) || word}></span></h2>
      <div class="ends"><IconButton icon="left" label="The word before (←)" disabled={at === 0} onclick={() => step(-1)} /><IconButton icon="right" label="The word after (→)" disabled={at >= tokens.length - 1} onclick={() => step(1)} /><IconButton icon="close" label="Close (Esc)" onclick={closeWordReading} /></div>
    </div>
    <p>{said}</p>
    <div class="tabs" class:full={place.narrow}><Segmented label="Ways to read this word" options={TABS} value={tab} onchange={(value) => { simpleUi.readingTab = value; }} /></div>
  {/snippet}
  {#snippet picture(w, h)}
    <River bind:scene {edge} />
    {#if tab === "instead" && odds}
      <div class="view" in:fadeIn={{ duration: 160 }}><Instead {w} {h} narrow={place.narrow} {scene} {before} list={odds.list} rest={odds.rest} whole={odds.whole} still={!turn.nodeId || token?.rawIndex == null} {onpick} {onwrite} {onover} /></div>
    {:else if tab !== "instead" && needs}
      <div class="view need" in:fadeIn={{ duration: 160 }}><ReadingData /></div>
    {:else if tab === "layers"}
      <div class="view" in:fadeIn={{ duration: 160 }}><Layers {w} {h} narrow={place.narrow} {scene} rungs={lensless ? [] : data.rungs} word={token?.text ?? ""} {settled} waiting={data.loading} onlayer={(text) => { guess = text; }} />{#if data.error && !data.rungs.length}<p class="error">{data.error}</p>{/if}</div>
    {:else if tab === "neurons"}
      <div class="view" in:fadeIn={{ duration: 160 }}><Neurons {w} {h} narrow={place.narrow} {scene} {data} anatomy={data.anatomy} layers={sessionState.info?.architecture?.layers ?? 24} word={word.trim()} onlit={() => { if (turn.nodeId && raw !== null) void data.light(turn.nodeId, raw); }} {ontry} /></div>
    {:else if tab === "attention"}
      <div class="view" in:fadeIn={{ duration: 160 }}><Attention {w} {h} narrow={place.narrow} {scene} {data} anatomy={own ?? data.anatomy} word={word.trim() || word} onlook={(list, depth) => { const from = own ?? data.anatomy; onlook?.(list && from ? { list, depth, context: from.context ?? [], before: from.token.prompt_length ?? 0 } : null); }} /></div>
    {/if}
  {/snippet}
</Beside>

<style>
  .tabs { margin-top: 10px; }
  .full { margin: 8px 8px 0 -4px; }
  .full :global(.seg) { display: flex; }
  .full :global(.seg button) { flex: 1; padding: 0 4px; }
  .view { position: absolute; inset: 0; }
  .need { display: grid; align-content: center; padding: 0 26px 12%; }
  .error { margin: 0; color: var(--ink2); font: var(--type-body); }
</style>
