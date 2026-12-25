<script lang="ts">
  // Frosted share dialog: renders a clean Logprob PNG card (depth-ramp accent rule, model name,
  // prompt, reply, steering summary, drowse.ai mark) and offers Download PNG, Copy text, and
  // Copy Markdown.
  import { onMount } from "svelte";
  import { Icon, IconButton, Pane, fadeIn, fadeOut, paneIn } from "@stdlogits/logprob";
  import type { ChatTurn } from "../../lib/types";
  import { containTab, focusOpener, returnFocus, tabStops } from "../../lib/focusTrap";
  import { sessionState } from "../../lib/stores/session.svelte";
  import { pushToast } from "../../lib/stores/toasts.svelte";

  let {
    promptText,
    turn,
    onclose,
  }: {
    promptText: string;
    turn: ChatTurn;
    onclose: () => void;
  } = $props();

  let dialogEl: HTMLElement | null = $state(null);
  let canvasEl: HTMLCanvasElement | null = $state(null);
  let copiedKind = $state<"text" | "md" | null>(null);

  const modelName = $derived((sessionState.info?.model_id ?? "Model").split("/").at(-1) ?? "Model");
  const steeringSummary = $derived(turn.appliedSteering?.trim() || null);

  function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): string[] {
    const out: string[] = [];
    for (const paragraph of text.split(/\n/)) {
      const words = paragraph.trim().split(/\s+/).filter(Boolean);
      if (words.length === 0) {
        if (out.length > 0 && out.length < maxLines) out.push("");
        continue;
      }
      let line = words[0];
      for (let i = 1; i < words.length; i += 1) {
        const candidate = `${line} ${words[i]}`;
        if (ctx.measureText(candidate).width <= maxWidth) {
          line = candidate;
        } else {
          out.push(line);
          line = words[i];
          if (out.length >= maxLines) break;
        }
      }
      if (out.length < maxLines) out.push(line);
      if (out.length >= maxLines) break;
    }
    if (out.length === maxLines && text.length > out.join(" ").length + 8) {
      out[maxLines - 1] = `${out[maxLines - 1].replace(/[.,;:\s]+$/, "")}…`;
    }
    return out;
  }

  function drawCard(): void {
    if (!canvasEl) return;
    const ctx = canvasEl.getContext("2d");
    if (!ctx) return;

    const style = getComputedStyle(document.documentElement);
    const paper = style.getPropertyValue("--paper").trim() || "#fafafa";
    const wash = style.getPropertyValue("--wash").trim() || "#f0f0f2";
    const ink = style.getPropertyValue("--ink").trim() || "#111113";
    const ink2 = style.getPropertyValue("--ink2").trim() || "#4a4a52";
    const ink3 = style.getPropertyValue("--ink3").trim() || "#73737c";
    const deep = style.getPropertyValue("--deep").trim() || "#6e4bc4";
    const late = style.getPropertyValue("--late").trim() || "#1f8ea6";

    const W = 1200;
    const padX = 72;
    const contentW = W - padX * 2;
    const displayFont = `"Wix Madefor Display", system-ui, sans-serif`;
    const textFont = `"Wix Madefor Text", system-ui, sans-serif`;

    // Measure first so the card height fits comfortably.
    ctx.font = `500 24px ${textFont}`;
    const promptLines = promptText.trim() ? wrapLines(ctx, promptText.trim(), contentW - 44, 4) : [];
    ctx.font = `400 26px ${textFont}`;
    const replyLines = wrapLines(ctx, turn.text.trim(), contentW, 14);

    const promptBlockH = promptLines.length > 0 ? promptLines.length * 34 + 36 : 0;
    const steerH = steeringSummary ? 42 : 0;
    const replyH = Math.max(1, replyLines.length) * 40;
    const H = Math.max(460, Math.min(920, 140 + promptBlockH + steerH + replyH + 110));

    const dpr = 2;
    canvasEl.width = W * dpr;
    canvasEl.height = H * dpr;
    ctx.scale(dpr, dpr);

    // Paper background
    ctx.fillStyle = paper;
    ctx.fillRect(0, 0, W, H);

    // Top Logprob depth-ramp accent rule
    const grad = ctx.createLinearGradient(0, 0, W, 0);
    grad.addColorStop(0, deep);
    grad.addColorStop(1, late);
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, W, 6);

    // Header
    ctx.fillStyle = ink;
    ctx.font = `600 28px ${displayFont}`;
    ctx.fillText("drowse", padX, 66);

    ctx.fillStyle = ink3;
    ctx.font = `400 20px ${textFont}`;
    const modelW = ctx.measureText(modelName).width;
    ctx.fillText(modelName, W - padX - modelW, 64);

    let y = 112;

    // Prompt pill block
    if (promptLines.length > 0) {
      const boxH = promptLines.length * 34 + 28;
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.roundRect(padX, y, contentW, boxH, 16);
      ctx.fill();

      ctx.fillStyle = ink2;
      ctx.font = `500 22px ${textFont}`;
      promptLines.forEach((line, i) => {
        ctx.fillText(line, padX + 22, y + 34 + i * 34);
      });
      y += boxH + 26;
    }

    // Steering line
    if (steeringSummary) {
      ctx.fillStyle = ink3;
      ctx.font = `500 18px ${textFont}`;
      ctx.fillText(`Steered: ${steeringSummary}`, padX, y + 18);
      y += 40;
    }

    // Reply body
    ctx.fillStyle = ink;
    ctx.font = `400 26px ${textFont}`;
    replyLines.forEach((line, i) => {
      ctx.fillText(line, padX, y + 28 + i * 40);
    });

    // Footer
    ctx.fillStyle = ink3;
    ctx.font = `400 18px ${textFont}`;
    ctx.fillText("drowse.ai", padX, H - 36);
  }

  onMount(() => {
    const opener = focusOpener();
    drawCard();
    if (dialogEl) (tabStops(dialogEl)[0] ?? dialogEl).focus({ preventScroll: true });
    return () => {
      returnFocus(opener, null, dialogEl);
    };
  });

  function downloadPng(): void {
    if (!canvasEl) return;
    const link = document.createElement("a");
    link.download = `drowse-${modelName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.png`;
    link.href = canvasEl.toDataURL("image/png");
    link.click();
    pushToast("Saved share card as PNG.", { kind: "info" });
  }

  async function copyPlain(): Promise<void> {
    const parts: string[] = [];
    if (promptText.trim()) parts.push(promptText.trim());
    if (steeringSummary) parts.push(`[Steered: ${steeringSummary}]`);
    parts.push(turn.text.trim());
    try {
      await navigator.clipboard.writeText(parts.join("\n\n"));
      copiedKind = "text";
      setTimeout(() => { if (copiedKind === "text") copiedKind = null; }, 1600);
    } catch {
      pushToast("Could not copy to the clipboard.", { kind: "error" });
    }
  }

  async function copyMarkdown(): Promise<void> {
    const parts: string[] = [];
    if (promptText.trim()) parts.push(`> ${promptText.trim().replace(/\n/g, "\n> ")}`);
    parts.push(turn.text.trim());
    const meta = steeringSummary ? `${modelName} · Steered: ${steeringSummary}` : modelName;
    parts.push(`*${meta} (drowse.ai)*`);
    try {
      await navigator.clipboard.writeText(parts.join("\n\n"));
      copiedKind = "md";
      setTimeout(() => { if (copiedKind === "md") copiedKind = null; }, 1600);
    } catch {
      pushToast("Could not copy Markdown.", { kind: "error" });
    }
  }
</script>

<div class="share-scrim" aria-hidden="true" onclick={onclose} in:fadeIn out:fadeOut></div>
<div
  bind:this={dialogEl}
  class="share-host"
  role="dialog"
  aria-modal="true"
  aria-label="Share reply"
  tabindex="-1"
  onkeydown={(e) => {
    if (e.key === "Escape") { e.preventDefault(); onclose(); return; }
    if (dialogEl) containTab(e, dialogEl);
  }}
  in:paneIn={{ duration: 240 }}
  out:fadeOut
>
  <Pane class="share-pane">
    <header class="share-head">
      <h2>Share</h2>
      <IconButton icon="close" label="Close share dialog" onclick={onclose} />
    </header>

    <div class="preview">
      <canvas bind:this={canvasEl}></canvas>
    </div>

    <div class="actions">
      <button type="button" class="primary" onclick={downloadPng}>
        <Icon name="share" size={15} />
        <span>Download PNG</span>
      </button>
      <button type="button" class="secondary" onclick={copyPlain}>
        <Icon name={copiedKind === "text" ? "check" : "copy"} size={15} />
        <span>{copiedKind === "text" ? "Copied" : "Copy text"}</span>
      </button>
      <button type="button" class="secondary" onclick={copyMarkdown}>
        <Icon name={copiedKind === "md" ? "check" : "copy"} size={15} />
        <span>{copiedKind === "md" ? "Copied" : "Copy Markdown"}</span>
      </button>
    </div>
  </Pane>
</div>

<style>
  .share-scrim {
    position: fixed;
    inset: 0;
    z-index: 60;
    background: color-mix(in oklab, var(--wash2) 78%, transparent);
    -webkit-backdrop-filter: blur(8px);
    backdrop-filter: blur(8px);
  }
  .share-host {
    position: fixed;
    inset: 50% auto auto 50%;
    translate: -50% -50%;
    z-index: 61;
    width: min(580px, calc(100vw - var(--s5) * 2));
    max-height: calc(100dvh - var(--s6) * 2);
  }
  .share-host:focus { outline: none; }
  .share-host :global(.share-pane) {
    display: grid;
    gap: var(--s3);
    padding: var(--s4);
    max-height: calc(100dvh - var(--s6) * 2);
    overflow-y: auto;
  }
  .share-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
  }
  h2 {
    margin: 0;
    color: var(--ink);
    font: var(--type-heading);
    letter-spacing: -0.02em;
  }
  .preview {
    border-radius: var(--r-in, var(--r-row));
    overflow: hidden;
    background: var(--wash);
  }
  canvas {
    display: block;
    width: 100%;
    height: auto;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    gap: var(--s2);
  }
  .primary, .secondary {
    display: inline-flex;
    align-items: center;
    gap: var(--s2);
    height: 40px;
    padding: 0 var(--s4);
    border: 0;
    border-radius: var(--r-pill);
    font: var(--type-control);
    cursor: pointer;
    transition: opacity var(--fast) var(--ease), background-color var(--fast) var(--ease), scale var(--fast) var(--ease);
  }
  .primary {
    background: var(--ink);
    color: var(--paper);
  }
  .primary:hover { opacity: 0.88; }
  .secondary {
    background: var(--wash);
    color: var(--ink);
  }
  .secondary:hover { background: var(--wash2); }
  .primary:active, .secondary:active { scale: 0.97; }
</style>
