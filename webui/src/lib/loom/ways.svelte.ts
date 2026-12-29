// Writing on from the loom: so many ways from one place, or from the end of every branch. Each way is asked for by itself
// and waits its turn, so any one of them can be stopped while the others go on being written.
import { chatLog, effectiveRawMode, genStatus } from "../stores/chat.svelte";
import { loomTree } from "../stores/loom.svelte";
import { cancelPendingAction, pendingActions } from "../stores/pending.svelte";
import { samplingState } from "../stores/sampling.svelte";
import { sendFork, sendGenerate, sendStop } from "../stores/ws.svelte";

const LABEL = "another way";
export type Long = "short" | "long" | "whole";
/** How many tokens each length is; the whole of an answer is as long as the chat allows. */
export const TOKENS: Record<Long, number> = { short: 40, long: 160, whole: Infinity };
/** As many as are ever asked for at once. */
export const MOST = 48;

/** Where a way begins: as an answer to something, or after a word that has been written. */
export type Start = { kind: "answer"; parent: string } | { kind: "on"; node: string; raw: number; token: number };

export const ways: { count: number; long: Long; /** How many were asked for, of which some may be written. */ asked: number } = $state({ count: 3, long: "short", asked: 0 });

/** What the loom has in hand, for whoever shows what can be done with it. */
export const held: { /** Where the passage in hand goes on from. */ from: Start | null; /** That is a word in the middle of it. */ part: boolean; /** The loom is seen whole, from far off. */ far: boolean; /** It is finished: another way is another answer. */ whole: boolean; asks: boolean; /** The ends of all the branches that can go on. */ ends: Start[]; /** Bring the new ways into sight. */ follow: (() => void) | null } = $state({ from: null, part: false, far: false, whole: false, asks: false, ends: [], follow: null });

export const waiting = (): number => pendingActions.queue.filter(({ label }) => label === LABEL).length;
/** Which of those asked for is being written, and of how many; null when none is. */
export function progress(): { at: number; of: number } | null {
  if (!ways.asked || !genStatus.active && !waiting()) return null;
  return { at: Math.max(1, ways.asked - waiting()), of: ways.asked };
}

export function write(starts: readonly Start[], count = ways.count, long = ways.long): void {
  const each = Math.max(1, Math.min(count, Math.floor(MOST / Math.max(1, starts.length)))), all = starts.slice(0, MOST), length = TOKENS[long];
  if (!all.length) return;
  if (!progress()) ways.asked = 0;
  ways.asked += all.length * each;
  held.follow?.();
  const raw = effectiveRawMode();
  for (const start of all) for (let i = 0; i < each; i += 1) {
    if (start.kind === "on") { void sendFork(start.node, start.raw, start.token, true, { label: LABEL, ...(Number.isFinite(length) ? { maxTokens: length } : {}) }); continue; }
    // (With one seed for all of them they would all be the same.)
    const had = (loomTree.children_of.get(start.parent)?.length ?? 0) + i;
    void sendGenerate({ parent_node_id: start.parent, append_same_role: false, generate_seat: "assistant", raw, label: LABEL, ...(Number.isFinite(length) ? { max_tokens: Math.min(length, samplingState.max_tokens) } : {}), ...(samplingState.seed !== null ? { seed: (samplingState.seed + had) & 0x7fffffff } : {}) });
  }
}

/** Go another way at a word: `token` in its place, and on from there. */
export function swap(node: string, raw: number, token: number): void {
  const length = TOKENS[ways.long];
  ways.asked = (progress() ? ways.asked : 0) + 1;
  held.follow?.();
  void sendFork(node, raw, token, false, { label: LABEL, ...(Number.isFinite(length) ? { maxTokens: length } : {}) });
}

/** Stop the one that is being written, or all of them. */
export function stop(all = false): void {
  if (all) { for (const { id, label } of [...pendingActions.queue]) if (label === LABEL) cancelPendingAction(id); ways.asked = 0; }
  sendStop();
}

/** What has been written so far of the answer that is being written. */
export function writing(): { id: string; tokens: NonNullable<(typeof chatLog.turns)[number]["tokens"]>; /** What it thought before. */ thoughts: NonNullable<(typeof chatLog.turns)[number]["tokens"]> } | null {
  if (!genStatus.active || chatLog.pendingIndex === null) return null;
  const turn = chatLog.turns[chatLog.pendingIndex];
  return turn?.nodeId ? { id: turn.nodeId, tokens: turn.tokens ?? [], thoughts: turn.thinkingTokens ?? [] } : null;
}
