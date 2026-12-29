import { ConversationLibrary } from "../conversationLibrary";
import type { ConversationAccent } from "../conversationLibrary";
import { CONVERSATION_SAMPLING_KEYS } from "../conversationSnapshot";
import { requestPersistentStorage } from "../runtime/storagePersistence";

export const conversationLibrary = new ConversationLibrary({
  samplingKeys: CONVERSATION_SAMPLING_KEYS,
});

export const savedConversationState: {
  activeId: string | null;
  activeName: string | null;
  avatarSeed: string | null;
  accent: ConversationAccent;
  status: "idle" | "pending" | "saving" | "saved" | "error";
  error: string | null;
} = $state({
  activeId: null,
  activeName: null,
  avatarSeed: null,
  accent: "purple",
  status: "idle",
  error: null,
});

let flushHandler: (() => Promise<void>) | null = null;
let holdHandler: (() => Promise<() => void>) | null = null;
const libraryListeners = new Set<() => void | Promise<void>>();

export async function notifyConversationLibraryChanged(): Promise<void> {
  await Promise.all([...libraryListeners].map(listener => listener()));
}

export function onConversationLibraryChanged(listener: () => void | Promise<void>): () => void {
  libraryListeners.add(listener);
  return () => libraryListeners.delete(listener);
}

/** ``hold`` stops saving the chat that is open, once what is being written is written, and gives back a way to go on. */
export function registerConversationAutosave(handler: () => Promise<void>, hold: () => Promise<() => void>): () => void {
  flushHandler = handler;
  holdHandler = hold;
  return () => { if (flushHandler === handler) flushHandler = null; if (holdHandler === hold) holdHandler = null; };
}

/** What is being typed belongs to what is saved, but isn't in the loom yet: it is put there first. */
let typedHandler: (() => Promise<void>) | null = null;
export function registerTyped(handler: () => Promise<void>): void { typedHandler = handler; }

export async function flushConversationAutosave(): Promise<void> {
  await typedHandler?.();
  await flushHandler?.();
}

/** Deletes every chat in this browser once ``rest`` (models, settings) is gone. The open chat saves itself when it closes, which
 *  would bring it back, so its saving stops first; it goes on if ``rest`` fails, and nothing of the chats is touched then. */
export async function deleteAllConversations(rest: () => Promise<void>): Promise<void> {
  const resume = await holdHandler?.();
  try { await rest(); } catch (error) { resume?.(); throw error; }
  await conversationLibrary.deleteAll();
  Object.assign(savedConversationState, { activeId: null, activeName: null, avatarSeed: null, accent: "purple", status: "idle", error: null });
  await notifyConversationLibraryChanged();
}

export async function requestPersistentConversationStorage(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  return requestPersistentStorage(navigator.storage);
}
