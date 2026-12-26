// Smooth word replacement, FLIP turn regrouping (with Safari scrollTop clamping),
// diff detection, and deterministic prompt/title helpers for Simple mode.

import type { LoomTreeJSON, TokenScore } from "../types";
import { reducedMotion } from "./layout";

export const OPENING_PROMPTS: readonly string[] = [
  "Why does ice float on water?",
  "Write a four-line poem about a lighthouse.",
  "Explain why the sky turns red at sunset.",
  "Continue this story: The train stopped in the middle of the bridge.",
];

export const BASE_OPENING_PROMPTS: readonly string[] = [
  "The lighthouse keeper climbed the stairs and noticed that",
  "In 1928, a biologist returned to his laboratory and found",
  "When water freezes, its molecules arrange themselves into",
  "The train slowed to a halt halfway across the bridge because",
];

/** Capture each turn element's top coordinate before a branch/edit mutation. */
export function captureTurnTops(container: HTMLElement | null): Map<string, number> {
  const map = new Map<string, number>();
  if (!container) return map;
  for (const el of container.querySelectorAll<HTMLElement>("[data-turn-key]")) {
    const key = el.dataset.turnKey;
    if (key) map.set(key, el.getBoundingClientRect().top);
  }
  return map;
}

const activeRegroups = new Map<string, Animation>();

/** FLIP-animate turns to their new vertical positions after a branch swap or edit.
 *  Clamps `scrollEl.scrollTop` BEFORE measuring post-layout rects so Safari never jumps a frame
 *  when a shorter reply shrinks scrollHeight. */
export function regroupTurns(
  scrollEl: HTMLElement | null,
  before: ReadonlyMap<string, number>,
  delayMs = 0,
): void {
  if (!scrollEl || before.size === 0 || reducedMotion()) return;
  const maxScroll = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
  if (scrollEl.scrollTop > maxScroll) scrollEl.scrollTop = maxScroll;
  for (const [key, anim] of activeRegroups) {
    if (before.has(key)) {
      anim.cancel();
      activeRegroups.delete(key);
    }
  }
  for (const el of scrollEl.querySelectorAll<HTMLElement>("[data-turn-key]")) {
    const key = el.dataset.turnKey;
    if (!key) continue;
    const prevTop = before.get(key);
    if (prevTop === undefined) continue;
    const dy = prevTop - el.getBoundingClientRect().top;
    if (Math.abs(dy) <= 0.5) continue;
    const anim = el.animate(
      [{ transform: `translateY(${dy}px)` }, { transform: "none" }],
      {
        duration: 420,
        delay: delayMs,
        easing: "cubic-bezier(0.2, 0, 0, 1)",
        fill: "backwards",
      },
    );
    activeRegroups.set(key, anim);
    void anim.finished.finally(() => {
      if (activeRegroups.get(key) === anim) activeRegroups.delete(key);
    });
  }
}

/** Glide a chosen alternative word from the Reading panel onto its target word slot in the reply. */
export function glideReplacementWord(
  fromEl: HTMLElement | null,
  toEl: HTMLElement | null,
  label: string,
  targetShiftX = 0,
): void {
  if (!fromEl || !toEl || reducedMotion()) return;
  const from = fromEl.getBoundingClientRect();
  const to = toEl.getBoundingClientRect();
  if (!from.width || !to.width) return;
  const ghost = document.createElement("span");
  ghost.textContent = label;
  ghost.setAttribute("aria-hidden", "true");
  const computed = getComputedStyle(toEl);
  Object.assign(ghost.style, {
    position: "fixed",
    left: `${from.left}px`,
    top: `${from.top}px`,
    zIndex: "90",
    pointerEvents: "none",
    font: computed.font,
    color: computed.color,
    whiteSpace: "pre",
    willChange: "transform, opacity",
  });
  document.body.appendChild(ghost);
  const dx = to.left + targetShiftX - from.left;
  const dy = to.top - from.top;
  const anim = ghost.animate(
    [
      { transform: "translate(0px, 0px) scale(0.96)", opacity: 0.95 },
      { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: 1, offset: 0.78 },
      { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: 0 },
    ],
    { duration: 360, easing: "cubic-bezier(0.2, 0, 0, 1)", fill: "forwards" },
  );
  void anim.finished.finally(() => ghost.remove());
}

/** First token index where two token streams diverge, or -1 if identical. */
export function firstDiffTokenIndex(
  a: readonly TokenScore[] | undefined,
  b: readonly TokenScore[] | undefined,
): number {
  if (!a || !b) return -1;
  const len = Math.min(a.length, b.length);
  for (let i = 0; i < len; i += 1) {
    if (a[i].tokenId !== undefined && b[i].tokenId !== undefined) {
      if (a[i].tokenId !== b[i].tokenId) return i;
    } else if (a[i].text !== b[i].text) {
      return i;
    }
  }
  return a.length === b.length ? -1 : len;
}

/** First character index where two plain texts diverge, or -1 if identical. */
export function firstDiffWordSplit(a: string, b: string): { prefix: string; restA: string; restB: string; same: boolean } {
  if (a === b) return { prefix: a, restA: "", restB: "", same: true };
  const wordsA = a.split(/(\s+)/);
  const wordsB = b.split(/(\s+)/);
  let i = 0;
  const n = Math.min(wordsA.length, wordsB.length);
  while (i < n && wordsA[i] === wordsB[i]) i += 1;
  return {
    prefix: wordsA.slice(0, i).join(""),
    restA: wordsA.slice(i).join(""),
    restB: wordsB.slice(i).join(""),
    same: false,
  };
}

/** Format a token's visible label cleanly (preserving leading/trailing space cues when isolated). */
export function formatTokenDisplay(text: string): string {
  if (text === "") return "∅";
  if (/^\s+$/.test(text)) {
    if (text === "\n") return "↵";
    if (text === "\n\n") return "↵↵";
    if (text === "\t") return "⇥";
    return "·".repeat(Math.min(4, text.length));
  }
  return text.replace(/\n/g, "↵").replace(/\t/g, "⇥");
}

/** Three calm, deterministic follow-up prompts based on the latest reply. */
export function suggestedFollowUps(replyText: string, promptText: string): string[] {
  const combined = `${promptText} ${replyText}`.toLowerCase();
  if (/\b(poem|verse|stanza|haiku|story|bridge|lighthouse|night|sea|moon)\b/.test(combined)) {
    return [
      "Rewrite it in a quieter, sparser voice.",
      "Continue with four more lines.",
      "Tell the same scene from another perspective.",
    ];
  }
  if (/\b(why|explain|water|ice|sky|sunset|physics|science|how|molecule|light)\b/.test(combined)) {
    return [
      "Give a concrete everyday example.",
      "Explain it in two short sentences.",
      "What is a common misconception about this?",
    ];
  }
  if (/\b(code|function|python|algorithm|bug|data|model|neuron)\b/.test(combined)) {
    return [
      "Walk through a small example step by step.",
      "What edge cases should I watch for?",
      "Summarize the main idea in plain language.",
    ];
  }
  return [
    "Say that more briefly.",
    "Give a concrete example.",
    "Explain the part that matters most.",
  ];
}

/** Format a steering recipe string into plain, readable phrases for Simple mode headers and Share cards. */
export function formatSteeringSummary(raw: string | null | undefined): string {
  const trimmed = (raw ?? "").trim();
  if (!trimmed) return "";
  const parts = trimmed.split(/\s*\+\s*/).map((part) => {
    const p = part.trim();
    const conceptMatch = /^([+-]?\d+(?:\.\d+)?)\s+(?:[a-z0-9_-]+\/)?([^%\s]+)%([^\s@]+)(?:@\S+)?$/i.exec(p);
    if (conceptMatch) {
      const val = Number(conceptMatch[1]);
      const sign = val >= 0 ? "+" : "−";
      return `${conceptMatch[3].replaceAll("_", " ")} (${sign}${Math.abs(val).toFixed(2)})`;
    }
    const unitMatch = /^([+-]?\d+(?:\.\d+)?)\s+(L\d+)\/(mlp|ov|qk|Q|V)(\d+)$/i.exec(p);
    if (unitMatch) {
      const val = Number(unitMatch[1]);
      const sign = val >= 0 ? "+" : "−";
      const sp = /^[A-Z]/.test(unitMatch[3]) ? "" : " ";
      return `${unitMatch[2]}${sp}${unitMatch[3]}${unitMatch[4]} (${sign}${Math.abs(val).toFixed(1)})`;
    }
    const ablateMatch = /^ablate\s+(L\d+)\/(mlp|ov|qk|Q|V)(\d+)$/i.exec(p);
    if (ablateMatch) {
      const sp = /^[A-Z]/.test(ablateMatch[2]) ? "" : " ";
      return `silenced ${ablateMatch[1]}${sp}${ablateMatch[2]}${ablateMatch[3]}`;
    }
    return p;
  });
  return parts.join(" · ");
}

/** Derive a concise chat title from the first user message in a loom tree. */
export function suggestedConversationName(tree: Pick<LoomTreeJSON, "nodes" | "root_id">): string | null {
  const byId = new Map(tree.nodes.map((node) => [node.id, node]));
  // Prefer the first user turn directly under root, else the first non-system turn with text.
  const firstUser =
    tree.nodes.find((node) => node.parent_id === tree.root_id && node.role === "user" && node.text.trim().length > 0) ??
    tree.nodes.find((node) => node.role === "user" && node.text.trim().length > 0) ??
    tree.nodes.find((node) => node.parent_id !== null && node.text.trim().length > 0);
  if (!firstUser) return null;
  const cleaned = firstUser.text.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  if (cleaned.length <= 52) return cleaned;
  const cut = cleaned.slice(0, 52);
  const space = cut.lastIndexOf(" ");
  return (space > 24 ? cut.slice(0, space) : cut).trimEnd();
  void byId;
}
