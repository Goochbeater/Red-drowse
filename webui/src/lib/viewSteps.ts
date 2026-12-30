// Which changes of the app's view are steps that the browser's Back undoes. Opening something is a step: a word's reading,
// a neuron, a panel, another of the views. Another word or neuron in the place of the one that is open isn't, or somebody
// who has looked at thirty words would have thirty steps to go back. Closing something isn't one either: its step then shows
// the same as the one before it, and Back passes over it.
import type { AppMode } from "./appMode";
import type { Side } from "./simple/field";
import type { Pressed, Spot } from "./simple/circuits.svelte";
import type { ReadingTab, SimpleSurface } from "./stores/mode.svelte";

export interface Stand {
  mode: AppMode;
  /** The Technical view's room and section, as its address has them. */
  room: string;
  surface: SimpleSurface;
  /** What stands beside the view or over it. */
  over: "word" | "steer" | "chats" | "share" | null;
  /** A dialog or the command palette is open. (Neither is opened again by going forward.) */
  dialog: boolean;
  /** The word that is read, or the answer that is shared: by its node, since the conversation may have changed. */
  word: { node: string | null; turn: number; token: number; channel: "response" | "thinking"; tab: ReadingTab } | null;
  share: string | null;
  focus: string | null;
  field: { side: Side; layer: number | null };
  unit: { id: string; pole: "+" | "-" | null } | null;
  circuit: { node: string | null; thinking: boolean; at: Spot | null; pressed: Pressed | null };
}

const place = ({ mode, room, surface }: Stand): string => (mode === "technical" ? `technical ${room}` : surface);
/** How much is open on top of the view itself. */
const depth = ({ mode, surface, over, dialog, field, unit, circuit }: Stand): number => {
  if (mode === "technical") return Number(dialog);
  return Number(dialog) + Number(over !== null) + (surface === "neurons" ? Number(field.layer !== null) + Number(unit !== null) : surface === "circuits" ? Number(circuit.at !== null || circuit.pressed !== null) : 0);
};
/** Whether the two show the same, as far as Back is concerned. */
export function alike(one: Stand, other: Stand): boolean {
  if (place(one) !== place(other) || depth(one) !== depth(other) || one.dialog !== other.dialog) return false;
  return one.mode === "technical" || (one.over === other.over && (one.surface !== "neurons" || (one.field.layer === other.field.layer && one.unit?.id === other.unit?.id)));
}
/** What a change from `was` to `now` does to the history: `before` is the step before `was`, where it is known. */
export function stepFor(was: Stand, now: Stand, before: Stand | null): "push" | "replace" {
  if (place(was) === place(now) && depth(now) <= depth(was)) return "replace";
  // (A dialog or the list of chats that somebody goes on from has done its work; and what has been closed leaves a step that
  // shows nothing of its own.)
  return was.dialog || (was.mode === "simple" && was.over === "chats") || (before !== null && alike(before, was)) ? "replace" : "push";
}

// ---- the steps in the browser's history ------------------------------------------------------------------------------

export interface Step { i: number; stand: Stand }
const KEY = "drowseView";
export const stepOf = (state: unknown): Step | null => (state as Record<string, Step> | null)?.[KEY] ?? null;
export const withStep = (state: unknown, step: Step): object => ({ ...(state as object | null), [KEY]: step });

/** Where the app that is open was opened, and where in its steps somebody is. */
export const steps = { first: 0, at: -1, open: false, leaving: false };
/** Before the app closes: back to the step it was opened at, so that none of its views is left behind the page that takes its place. */
export function leaveSteps(): Promise<void> {
  if (!steps.open || steps.at <= steps.first || !stepOf(history.state)) return Promise.resolve();
  steps.leaving = true;
  return new Promise((done) => {
    const left = (): void => { clearTimeout(late); removeEventListener("popstate", left); done(); }, late = setTimeout(left, 600);
    addEventListener("popstate", left);
    history.go(steps.first - steps.at);
  });
}
