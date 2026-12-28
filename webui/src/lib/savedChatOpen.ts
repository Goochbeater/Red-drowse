// Which chat is open: a saved one for the loaded model, or a new one. The one path for the chats
// panel, the saved-chats dialog, the thread's "Earlier" list and the menu.
import { restoreConversationSnapshot } from "./conversationWorkspace";
import { apiTree } from "./runtime/services";
import { genStatus } from "./stores/chat.svelte";
import { refreshLoomTree } from "./stores/loom.svelte";
import { clearNodeSelection, clearTreeFilter } from "./stores/loomUi.svelte";
import { conversationLibrary, flushConversationAutosave, savedConversationState } from "./stores/savedConversations.svelte";
import { resetSettings } from "./stores/settingsReset.svelte";

/** Save the current work, restore the chat's workspace, and make it the active saved chat. */
export async function openSavedChat(id: string): Promise<{ name: string }> {
  await flushConversationAutosave();
  const record = await conversationLibrary.get(id);
  await restoreConversationSnapshot(record.snapshot);
  Object.assign(savedConversationState, { activeId: record.id, activeName: record.name, avatarSeed: record.avatarSeed, accent: record.accent ?? "purple" });
  return { name: record.name };
}

/** An empty tree of its own. The one before is saved first, unless it is to go (`keep` false). */
export async function emptyTree(keep = true): Promise<void> {
  if (genStatus.active) throw new Error("Stop the current reply first.");
  if (keep) await flushConversationAutosave();
  await apiTree.reset();
  Object.assign(savedConversationState, { activeId: null, activeName: null, avatarSeed: null, accent: "purple" });
  await refreshLoomTree();
  clearNodeSelection();
  clearTreeFilter();
}

/** A new chat, with the settings the model was opened with. */
export async function startNewChat(keep = true): Promise<void> {
  await emptyTree(keep);
  await resetSettings(true);
}
