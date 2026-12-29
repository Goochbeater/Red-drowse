import type { ChatTurn, LoomNodeJSON } from "../types";
import { firstDiffWordSplit } from "./wordReplace";

export interface Held { options: { value: string; label: string }[]; said: string; parts: number | null }
/** What two answers held against each other have in common, and the token at which this one leaves the other. */
export function heldAgainst(turn: ChatTurn | null | undefined, pair: { plain: string; steered: string } | null, nodes: ReadonlyMap<string, LoomNodeJSON>): Held | null {
  if (!pair || !turn?.nodeId || (turn.nodeId !== pair.plain && turn.nodeId !== pair.steered)) return null;
  const plain = nodes.get(pair.plain), steered = nodes.get(pair.steered);
  if (!plain || !steered) return null;
  const { prefix, same } = firstDiffWordSplit(plain.text, steered.text), words = prefix.trim() ? prefix.trim().split(/\s+/).length : 0;
  let parts: number | null = null, sum = 0;
  if (!same) for (const [i, { text }] of (turn.tokens ?? []).entries()) { sum += text.length; if (sum > prefix.length && text.trim()) { parts = i; break; } }
  return { options: [{ value: pair.plain, label: "As it is" }, { value: pair.steered, label: "Steered" }], parts, said: same ? "Word for word the same: this change did nothing here." : words ? `The same for ${words} ${words === 1 ? "word" : "words"}. Then they part.` : "They part at the first word." };
}
