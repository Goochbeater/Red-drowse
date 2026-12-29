// Smooth word replacement, FLIP turn regrouping (with Safari scrollTop clamping),
// diff detection, and what a chat and its steering are called in Simple.

import type { LoomTreeJSON, TokenScore } from "../types";
import { parseUnit, unitTitle } from "../units";
import { reducedMotion } from "@stdlogits/logprob";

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
    const unitMatch = /^([+-]?\d+(?:\.\d+)?)\s+(L\d+\/\w+)$/.exec(p);
    if (unitMatch && parseUnit(unitMatch[2])) {
      const val = Number(unitMatch[1]);
      return `${unitTitle(unitMatch[2])} (${val >= 0 ? "+" : "−"}${Math.abs(val).toFixed(1)})`;
    }
    const silenced = /^!(L\d+\/\w+)$/.exec(p);
    if (silenced && parseUnit(silenced[1])) return `silenced ${unitTitle(silenced[1])}`;
    return p;
  });
  return parts.join(" · ");
}

/** Derive a concise chat title from the first user message in a loom tree. */
export function suggestedConversationName(tree: Pick<LoomTreeJSON, "nodes" | "root_id">): string | null {
  // Prefer the first user turn directly under root, else the first non-system turn with text.
  const firstUser =
    tree.nodes.find((node) => node.parent_id === tree.root_id && node.role === "user" && node.text.trim().length > 0) ??
    tree.nodes.find((node) => node.role === "user" && node.text.trim().length > 0) ??
    tree.nodes.find((node) => node.parent_id !== null && node.text.trim().length > 0);
  if (!firstUser) return null;
  return shortName(firstUser.text);
}
/** What a text is called that a model goes on with: its beginning, as far as one hand wrote it, or on until there is something to know it by. */
export function suggestedTextName(tree: Pick<LoomTreeJSON, "nodes" | "root_id" | "active_node_id">): string | null {
  const nodes = new Map(tree.nodes.map((node) => [node.id, node])), way: string[] = [];
  for (let at = nodes.get(tree.active_node_id ?? ""); at && at.id !== tree.root_id; at = nodes.get(at.parent_id ?? "")) if (at.role !== "system") way.unshift(at.text);
  let begins = "";
  for (const text of way) { if (begins.trim().length >= 24) break; begins += text; }
  return shortName(begins);
}
function shortName(text: string): string | null {
  const cleaned = text.replace(/\s+/g, " ").trim();
  if (!cleaned) return null;
  if (cleaned.length <= 52) return cleaned;
  const cut = cleaned.slice(0, 52);
  const space = cut.lastIndexOf(" ");
  return (space > 24 ? cut.slice(0, space) : cut).trimEnd();
}
