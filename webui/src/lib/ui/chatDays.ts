// Chats under the day they were last talked in, or begun: today, yesterday, this week, and then month by month.
import type { SavedConversationSummary } from "../conversationLibrary";

export interface Day { name: string; list: SavedConversationSummary[] }
/** `chats` come in the order they are shown in; `at` is the time that counts. */
export function chatDays(chats: SavedConversationSummary[], at: (chat: SavedConversationSummary) => number, now = Date.now()): Day[] {
  const today = new Date(now), out: Day[] = [];
  today.setHours(0, 0, 0, 0);
  for (const chat of chats) {
    const date = new Date(at(chat)), ago = Math.ceil((today.getTime() - date.getTime()) / 86_400_000);
    const day = ago <= 0 ? "Today" : ago === 1 ? "Yesterday" : ago < 7 ? "This week" : date.toLocaleDateString("en-US", { month: "long", ...(date.getFullYear() === today.getFullYear() ? {} : { year: "numeric" }) });
    if (out.at(-1)?.name !== day) out.push({ name: day, list: [] });
    out.at(-1)!.list.push(chat);
  }
  return out;
}
