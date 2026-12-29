<script lang="ts">
  // Passing an answer on: a picture of it, or its words.
  import { onMount } from "svelte";
  import { Icon, IconButton, fadeIn, fadeOut, paneIn } from "@stdlogits/logprob";
  import type { ChatTurn } from "../../lib/types";
  import { containTab, focusOpener, returnFocus } from "../../lib/focusTrap";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";
  import { formatSteeringSummary } from "../../lib/simple/wordReplace";
  import { modelName, modelShape } from "../../lib/simple/modelName";
  import { look } from "../../lib/look.svelte";
  import { night, onNight } from "../../lib/night";
  import { textOf, type Span } from "../../lib/writing/spans";
  import { drawCard, letGo } from "./shareCard";

  let { question, turn, spans = null, onclose }: { question: string; turn: ChatTurn; /** It is a text, and these are its stretches: the picture is of all of it. */ spans?: readonly Span[] | null; onclose: () => void } = $props();
  const text = $derived(spans ? textOf(spans) : turn.text);
  type Way = "picture" | "words" | "markdown";
  let host: HTMLElement, canvas: HTMLCanvasElement, ready = $state(false), shape = $state(0.8), done = $state<Way | null>(null), timer: ReturnType<typeof setTimeout> | undefined;
  const name = $derived(modelName(sessionState.info?.model_id)), steered = $derived(formatSteeringSummary(turn.appliedSteering) || null);
  const file = $derived(`drowse-${name.toLowerCase().replace(/[^a-z0-9.]+/g, "-")}.png`);
  const canCopy = typeof ClipboardItem !== "undefined" && Boolean(navigator.clipboard?.write);
  const canPass = typeof navigator.canShare === "function" && matchMedia("(pointer: coarse)").matches && navigator.canShare({ files: [new File([], "a.png", { type: "image/png" })] });

  onMount(() => {
    const opener = focusOpener(), draw = () => { drawCard(canvas, { question, answer: text, spans, model: name, steered, dark: night(), shape: modelShape(sessionState.info?.architecture) }); shape = canvas.width / canvas.height; ready = true; };
    void document.fonts.ready.then(draw);
    const themed = onNight(draw);
    host.focus({ preventScroll: true });
    const looked = look.heard(draw);
    return () => { looked(); themed(); clearTimeout(timer); letGo(); returnFocus(opener, null, host); };
  });

  const picture = () => new Promise<Blob>((resolve, reject) => canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error("no picture"))), "image/png"));
  function said(way: Way): void { done = way; clearTimeout(timer); timer = setTimeout(() => { done = null; }, 1800); }
  async function save(): Promise<void> {
    const url = URL.createObjectURL(await picture()), link = document.createElement("a");
    Object.assign(link, { href: url, download: file });
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 10_000);
  }
  async function pass(): Promise<void> { try { await navigator.share({ files: [new File([await picture()], file, { type: "image/png" })] }); } catch (error) { if ((error as Error).name !== "AbortError") pushToast("The picture could not be shared.", { kind: "error" }); } }
  async function copy(way: Way): Promise<void> {
    try {
      // (Safari wants the promise itself: by the time the picture is made, the press is over.)
      if (way === "picture") await navigator.clipboard.write([new ClipboardItem({ "image/png": picture() })]);
      else if (way === "words") await navigator.clipboard.writeText([question.trim(), steered && `[Steered: ${steered}]`, text.trim()].filter(Boolean).join("\n\n"));
      else await navigator.clipboard.writeText([question.trim() && `> ${question.trim().replace(/\n/g, "\n> ")}`, text.trim(), `*${name}${steered ? `, steered: ${steered}` : ""} (drowse.ai)*`].filter(Boolean).join("\n\n"));
      said(way);
    } catch { pushToast("That could not be copied.", { kind: "error" }); }
  }
</script>

<div class="behind" aria-hidden="true" onclick={onclose} in:fadeIn out:fadeOut></div>
<div bind:this={host} class="share" style:--shape={shape} data-catch role="dialog" aria-modal="true" aria-label={spans ? "Share this text" : "Share this answer"} tabindex="-1" onkeydown={(event) => containTab(event, host)} in:paneIn={{ duration: 260 }} out:fadeOut>
  <header><h2>{spans ? "Share this text" : "Share this answer"}</h2><IconButton icon="close" label="Close (Esc)" onclick={onclose} /></header>
  <div class="card"><canvas bind:this={canvas} class:ready aria-label={spans ? "A picture of the text" : "A picture of the question and the answer"}></canvas></div>
  <div class="ways">
    {#if canPass}<button type="button" class="first" onclick={() => void pass()}><Icon name="share" size={16} />Share picture</button>{:else}<button type="button" class="first" onclick={() => void save()}><span class="save"><Icon name="arrowUp" size={15} /></span>Save picture</button>{/if}
    {#if canCopy}<button type="button" onclick={() => void copy("picture")}><Icon name={done === "picture" ? "check" : "copy"} size={15} />Copy picture</button>{/if}
    <button type="button" onclick={() => void copy("words")}><Icon name={done === "words" ? "check" : "copy"} size={15} />Copy text</button>
    <button type="button" onclick={() => void copy("markdown")}><Icon name={done === "markdown" ? "check" : "copy"} size={15} />Copy Markdown</button>
    <span class="sr-only" role="status">{done ? "Copied" : ""}</span>
  </div>
</div>

<style>
  .behind { position: fixed; inset: 0; z-index: 60; background: color-mix(in oklab, var(--paper) 82%, transparent); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
  .share { position: fixed; inset: 50% auto auto 50%; z-index: 61; display: flex; flex-direction: column; gap: 14px; width: min(560px, 100vw - 32px, max(340px, (100dvh - 248px) * var(--shape) + 32px)); max-height: calc(100dvh - 48px); padding: 16px; border-radius: 32px; background: var(--sheet, color-mix(in oklab, var(--wash) 92%, transparent)); box-shadow: 0 0 0 1px var(--pane-edge), 0 40px 120px -40px rgb(0 0 0 / 0.5); translate: -50% -50%; outline: 0; }
  header { display: flex; align-items: center; justify-content: space-between; padding: 0 0 0 8px; }
  h2 { margin: 0; color: var(--ink); font: 600 24px/1.2 var(--display); letter-spacing: -0.012em; }
  .card { min-height: 0; overflow: auto; border-radius: 16px; background: var(--paper); scrollbar-width: none; }
  canvas { display: block; width: 100%; height: auto; opacity: 0; transition: opacity var(--settle) var(--ease); }
  canvas.ready { opacity: 1; }
  .ways { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 8px; }
  button { display: flex; align-items: center; justify-content: center; gap: 8px; height: 46px; padding: 0; border: 0; border-radius: 23px; background: var(--wash2); color: var(--ink); font: var(--type-control); cursor: pointer; transition: background-color var(--fast) var(--ease), scale var(--fast) var(--ease); }
  button:active { scale: 0.97; }
  @media (hover: hover) { .ways button:hover { background: color-mix(in oklab, var(--ink) 8%, var(--wash2)); } }
  .ways .first { background: var(--ink); color: var(--paper); }
  @media (hover: hover) { .ways .first:hover { background: color-mix(in oklab, var(--ink) 88%, var(--paper)); } }
  .save { display: grid; rotate: 180deg; }
  @media (min-width: 640px) and (max-height: 620px) { .share { width: min(680px, 100vw - 32px); } .ways { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
</style>
