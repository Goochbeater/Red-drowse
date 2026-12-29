<script lang="ts">
  import { MorphText, Segmented, fadeOut, fadeIn } from "@stdlogits/logprob";
  import DemoReply from "./DemoReply.svelte";
  import Dial from "../../panels/simple/Dial.svelte";
  import RecordedTokenText from "./RecordedTokenText.svelte";
  import recording from "../data/neighbor-example.json";
  import { view } from "./door.svelte";

  let mode = $state<"steering" | "prediction">("steering");
  let setting = $state(3);
  let coloring = $state<"surprisal" | "probability">("surprisal");
  const promptPreview = recording.prompt.split(" Write your reply")[0];
  const options: { value: "steering" | "prediction"; label: string }[] = [{ value: "steering", label: "Steer" }, { value: "prediction", label: "Inspect" }];
  const colorOptions: { value: "surprisal" | "probability"; label: string }[] = [{ value: "surprisal", label: "Surprisal" }, { value: "probability", label: "Probability" }];
  const run = $derived(recording.runs[setting]);
  const tokens = $derived(run.tokens.filter(token => token.text.length > 0));
  // At negative strengths the recorded replies stay close to the unsteered one, so the ends
  // describe the direction of the influence rather than promising a detached reply.
  const directionLabel = (alpha: number) => alpha === 0 ? "Unsteered" : alpha < 0 ? "Less welcoming" : "More welcoming";
  const valueText = $derived(`${directionLabel(run.alpha)}, strength ${run.alpha.toFixed(2)}`);
  const modelNames: Record<string, string> = { "gemma3-4b-instruct": "Gemma 3 4B" };
  // (By hand: making a formatter for this one date held a phone up while the page was opening.)
  const [year, month, day] = recording.recordedAt.split(/\D/).map(Number), recordedOn = `${["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"][month - 1]} ${day}, ${year}`;
  const provenance = `Recorded with ${modelNames[recording.modelId] ?? recording.modelId} in the Drowse browser runtime on ${recordedOn} · seed ${recording.sampling.seed} · temperature ${recording.sampling.temperature}. Real output, not edited.`;
  let announcement = $state("");
  // Announce once when a new setting is committed, not on every drag tick: drowse's Slider fires
  // change for a keyboard step and at the end of a drag that moved it.
  function announce() {
    announcement = `${valueText}. Reply: ${run.text.trim()}`;
  }

  function fitContent(node: HTMLElement) {
    const panel = node.parentElement!;
    const measure = () => { panel.style.height = `${node.getBoundingClientRect().height}px`; };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    return { destroy() { observer.disconnect(); } };
  }

</script>

<section class="capability-demo" aria-label="Recorded Drowse example">
  <div class="demo-content" use:fitContent>
  <header>
    <p class="context" data-catch>{promptPreview}</p>
    <Segmented {options} value={mode} onchange={value => mode = value} label="Example capability" />
  </header>
  <div class="mode-stage">
  {#key mode}
  <div class="mode-content" in:fadeIn out:fadeOut>
    {#if mode === "steering"}
      <div class="said">
        <!-- As tall as the longest of them, so that nothing under it moves. -->
        {#each recording.runs as { alpha, text } (alpha)}<p class="result room" aria-hidden="true">{text.trim()}</p>{/each}
        <p class="result"><DemoReply text={run.text} /></p>
      </div>
    {:else}
      <div class="inspect-toolbar">
        <p class="inspect-hint">Hover or click a token to inspect.</p>
        <Segmented options={colorOptions} value={coloring} onchange={value => coloring = value} label="Token coloring" />
      </div>
      <div class="result token-text">
        <RecordedTokenText {tokens} layout="inline" {coloring} />
      </div>
    {/if}
  </div>
  {/key}
  </div>
    <div class="alpha">
      <span>Welcoming influence</span>
      <span class="strength"><MorphText text={`${directionLabel(run.alpha)} · Strength (α) ${run.alpha.toFixed(2)}`} />{#if run.expression && view.mode === "technical"}<code class="expression" data-catch>{run.expression}</code>{/if}</span>
    </div>
    <div class="slider-field" onchange={announce}>
      <Dial value={run.alpha} min={recording.runs[0].alpha} max={recording.runs.at(-1)!.alpha} step={0.05} start={0.1} ends={["Less welcoming", "More welcoming"]} name="Welcoming influence" amount={run.alpha.toFixed(2)} snug
        onset={(alpha) => { setting = recording.runs.reduce((best, own, i) => Math.abs(own.alpha - alpha) < Math.abs(recording.runs[best].alpha - alpha) ? i : best, 0); }} />
    </div>
    <p class="sr-only" aria-live="polite">{announcement}</p>
  <p class="provenance">{provenance}</p>
  </div>
</section>

<style>
  /* A recorded run of the browser runtime: steer the reply with the slider, or inspect its tokens. */
  .capability-demo { min-width: 0; color: var(--ink2); font: 500 17px/26px var(--text); transition: height var(--glide) var(--ease); }
  .demo-content { display: flow-root; }
  .mode-stage { position: relative; display: grid; }
  .mode-stage > .mode-content { grid-area: 1 / 1; }
  .mode-content { display: flow-root; min-width: 0; }
  header { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 14px 24px; margin-bottom: clamp(22px, 3.4vh, 40px); }
  .context { max-width: 34em; margin: 0; padding: 11px 18px; border-radius: 22px; border-bottom-left-radius: 7px; background: color-mix(in oklab, var(--tint) 13%, var(--wash)); color: var(--ink); text-wrap: pretty; }
  .said { display: grid; }
  .said > .result { grid-area: 1 / 1; }
  .room { visibility: hidden; }
  .result { max-width: 30em; margin: 0; color: var(--ink); font: 500 clamp(23px, 2.7vw, 42px)/1.34 var(--display); letter-spacing: -0.014em; text-wrap: pretty; overflow-wrap: anywhere; }
  .alpha { display: flex; justify-content: space-between; gap: 16px; font-variant-numeric: tabular-nums; -webkit-user-select: none; user-select: none; }
  .alpha { flex-wrap: wrap; align-items: baseline; row-gap: 4px; margin: clamp(26px, 4vh, 44px) 0 10px; color: var(--ink); font: 600 16px/24px var(--text); }
  .alpha > span { min-width: 0; max-width: 100%; overflow-wrap: anywhere; }
  .alpha :global(.morph-paint) { overflow: visible; }
  .inspect-hint { margin-top: 4px; color: var(--ink3); font: var(--type-small); -webkit-user-select: none; user-select: none; }
  .strength { display: inline-flex; flex-wrap: wrap; align-items: baseline; justify-content: end; gap: 4px 10px; }
  .expression { padding: 0 8px; border-radius: var(--r-chip); background: var(--wash); color: var(--ink); font: var(--type-meta); overflow-wrap: anywhere; }
  .provenance { max-width: 60em; margin-top: 26px; color: var(--ink3); font: var(--type-small); text-wrap: pretty; }
  .inspect-toolbar { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 8px; }
  .token-text { margin-top: 14px; font: 500 clamp(20px, 1.9vw, 28px)/1.6 var(--text); letter-spacing: 0; }
  /* On a phone the way between them has the width, and their names stand under its ends. */
  @media (max-width: 560px) {
    .slider-field :global(.dial.snug) { grid-template-columns: 1fr 1fr; height: auto; }
    .slider-field :global(.way) { grid-area: 1 / 1 / 2 / 3; margin: 0 9px; }
    .slider-field :global(.dial > button) { grid-row: 2; text-align: left; }
    .slider-field :global(.dial > button:last-child) { text-align: right; }
  }
  @media (max-width: 720px) { header :global(.seg) { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); width: 100%; } }
</style>
