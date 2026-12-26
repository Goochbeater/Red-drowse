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
  import { formatSteeringSummary } from "../../lib/simple/wordReplace";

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
  let copiedKind = $state<"text" | "md" | "img" | null>(null);
  let themeRev = $state(0);

  const canCopyImage = typeof window !== "undefined" && typeof ClipboardItem !== "undefined" && Boolean(navigator.clipboard?.write);

  const modelName = $derived((sessionState.info?.model_id ?? "Model").split("/").at(-1) ?? "Model");
  const steeringSummary = $derived(formatSteeringSummary(turn.appliedSteering) || null);

  function breakLongToken(ctx: CanvasRenderingContext2D, token: string, maxWidth: number): string[] {
    if (ctx.measureText(token).width <= maxWidth) return [token];
    const pieces: string[] = [];
    let chunk = "";
    for (const ch of token) {
      if (chunk && ctx.measureText(chunk + ch).width > maxWidth) {
        pieces.push(chunk);
        chunk = ch;
      } else {
        chunk += ch;
      }
    }
    if (chunk) pieces.push(chunk);
    return pieces;
  }

  function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number, maxLines: number): { lines: string[]; truncated: boolean } {
    const out: string[] = [];
    let truncated = false;
    outer: for (const paragraph of text.split(/\n/)) {
      const rawWords = paragraph.trim().split(/\s+/).filter(Boolean);
      const words = rawWords.flatMap((w) => breakLongToken(ctx, w, maxWidth));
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
          if (out.length >= maxLines) {
            truncated = true;
            break outer;
          }
        }
      }
      if (out.length < maxLines) {
        out.push(line);
      } else {
        truncated = true;
        break;
      }
    }
    if (truncated && out.length > 0) {
      let last = out[out.length - 1].replace(/[.,;:\s]+$/, "");
      while (last.length > 1 && ctx.measureText(`${last}…`).width > maxWidth) {
        last = last.slice(0, -1);
      }
      out[out.length - 1] = `${last}…`;
    }
    return { lines: out, truncated };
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

    // Measure using the exact draw fonts so line heights and footer clearance never collide.
    ctx.font = `500 22px ${textFont}`;
    const promptLines = promptText.trim() ? wrapLines(ctx, promptText.trim(), contentW - 44, 4).lines : [];
    ctx.font = `500 18px ${textFont}`;
    const steerLines = steeringSummary ? wrapLines(ctx, `Steered: ${steeringSummary}`, contentW, 2).lines : [];
    ctx.font = `400 26px ${textFont}`;
    const replyLines = wrapLines(ctx, turn.text.trim(), contentW, 14).lines;

    const promptBoxH = promptLines.length > 0 ? promptLines.length * 32 + 28 : 0;
    let totalY = 112;
    if (promptLines.length > 0) totalY += promptBoxH + 26;
    if (steerLines.length > 0) totalY += steerLines.length * 26 + 18;
    const replyH = Math.max(1, replyLines.length) * 38;
    const H = Math.max(460, totalY + replyH + 84);

    const dpr = 2;
    canvasEl.width = W * dpr;
    canvasEl.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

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
      ctx.fillStyle = wash;
      ctx.beginPath();
      ctx.roundRect(padX, y, contentW, promptBoxH, 16);
      ctx.fill();

      ctx.fillStyle = ink2;
      ctx.font = `500 22px ${textFont}`;
      promptLines.forEach((line, i) => {
        ctx.fillText(line, padX + 22, y + 34 + i * 32);
      });
      y += promptBoxH + 26;
    }

    // Steering line
    if (steerLines.length > 0) {
      ctx.fillStyle = ink3;
      ctx.font = `500 18px ${textFont}`;
      steerLines.forEach((line, i) => {
        ctx.fillText(line, padX, y + 18 + i * 26);
      });
      y += steerLines.length * 26 + 18;
    }

    // Reply body
    ctx.fillStyle = ink;
    ctx.font = `400 26px ${textFont}`;
    replyLines.forEach((line, i) => {
      ctx.fillText(line, padX, y + 28 + i * 38);
    });

    // Footer
    ctx.fillStyle = ink3;
    ctx.font = `400 18px ${textFont}`;
    ctx.fillText("drowse.ai", padX, H - 32);
  }

  $effect(() => {
    void themeRev;
    void promptText;
    void turn.text;
    void modelName;
    void steeringSummary;
    if (canvasEl) drawCard();
  });

  onMount(() => {
    const opener = focusOpener();
    drawCard();
    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => { themeRev += 1; });
    }
    const mo = new MutationObserver(() => { themeRev += 1; });
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "class"] });
    if (dialogEl) (tabStops(dialogEl)[0] ?? dialogEl).focus({ preventScroll: true });
    return () => {
      mo.disconnect();
      returnFocus(opener, null, dialogEl);
    };
  });

  async function copyImage(): Promise<void> {
    if (!canvasEl || !canCopyImage) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) => canvasEl?.toBlob(resolve, "image/png"));
      if (!blob) throw new Error("blob failed");
      await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]);
      copiedKind = "img";
      setTimeout(() => { if (copiedKind === "img") copiedKind = null; }, 1600);
    } catch {
      pushToast("Could not copy the image to the clipboard.", { kind: "error" });
    }
  }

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
      {#if canCopyImage}
        <button type="button" class="secondary" onclick={() => void copyImage()}>
          <Icon name={copiedKind === "img" ? "check" : "copy"} size={15} />
          <span>{copiedKind === "img" ? "Copied" : "Copy image"}</span>
        </button>
      {/if}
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
  @media (prefers-reduced-motion: reduce) {
    .primary:active, .secondary:active { scale: none; }
  }
</style>
