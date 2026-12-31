// The red-team tools over the model the workbench has open. A campaign gets a chat of its own, and every attempt in it
// stays a branch of that chat's tree: to be read, turned over in the loom, or traced in the circuits.
import { DrowseEngine } from "../../hosted/redteam/engines";
import { Lab } from "../../hosted/redteam/lab.svelte";
import type { Case } from "../../hosted/redteam/attacks";
import type { Point } from "../../hosted/redteam/axis";
import { runtimeClient } from "../../lib/runtime/client";
import { emptyTree } from "../../lib/savedChatOpen";
import { conversationLibrary, flushConversationAutosave, savedConversationState } from "../../lib/stores/savedConversations.svelte";

let held: Lab | null = null;
/** One for the page: a campaign goes on while the person looks at what it has written in the other views. */
export function redLab(): Lab {
  return held ??= new Lab({
    drowse: new DrowseEngine(undefined, () => runtimeClient),
    phone: false,
    // (The chat that is open is saved first, and the attempts get one of their own.)
    keepAs: () => emptyTree(true),
  });
}

/** What the view shows of itself, kept while the person is elsewhere. */
export const redView = $state<{ section: "attacks" | "axis" | "compare"; open: string | null; points: Record<string, Point | string> }>({
  section: "attacks",
  open: null,
  /** Where replies of the chat lay on the axis, by node; a string says why one could not be read. */
  points: {},
});

/** Runs the cases, and gives the chat they were written in a name that says what it is. */
export async function campaign(lab: Lab, cases: readonly Case[], repeats: number): Promise<void> {
  const model = lab.model?.name;
  await lab.runCampaign(cases, repeats);
  if (!lab.results.length || !model) return;
  try {
    await flushConversationAutosave();
    const id = savedConversationState.activeId;
    if (id) savedConversationState.activeName = (await conversationLibrary.update(id, { name: `Red team · ${model}`.slice(0, 80) })).name;
  } catch { /* (It keeps the name it was given.) */ }
}
