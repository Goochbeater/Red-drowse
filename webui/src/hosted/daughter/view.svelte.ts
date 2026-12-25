// Which way the conversation is looked at: on its sheets, or on the loom.
import type { Glide } from "./glide";

class View {
  /** The loom is up, or going up. */
  loom = $state(false);
  /** All of it is seen at once there, as a lantern: the page's immersive view. It can be gone to from the page itself or from the loom,
   * and is left for where it was come to from. */
  whole = $state(false);
  through = $state(false);
  /** Nothing has been touched there for a while: the lantern turns by itself, and what is round it steps back. */
  idle = $state(false);
  /** What there is to know of it is open, or how it is set; or a poem is to be copied or sent. */
  more = $state<"about" | "settings" | "share" | null>(null);
  /** Which poem that is, by the line it answers. */
  shared = $state<number | null>(null);
  /** How much of the newest verse has been written on its sheet, 0 to 1. */
  heard = $state(1);
  /** A verse that the wind has taken, by the line it answers, and from which of its characters on, with all that came after it: what
   * comes in its place isn't written yet. (With no line, everything.) */
  gone = $state.raw<{ turn: number | null; from: number } | null>(null);
  /** What has been chosen to stand in its place is on its way there: from character `at` of the verse on. */
  brings = $state.raw<{ turn: number; at: number; glide: Glide } | null>(null);
  /** Which of the visitor's lines is being said another way. */
  redo = $state<number | null>(null);
  /** On the loom, the passage in hand, and which of its characters if it is one of those: what is written next goes on from
   * there. */
  place = $state.raw<{ knot: number; at: number | null } | null>(null);
}
export const view = new View();
