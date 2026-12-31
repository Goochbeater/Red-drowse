// Shared view mode (Simple | Technical) and Simple overlay state on one single conversation,
// steering recipe, and selection.
//
// Newcomers start in Simple; people with existing saved chats start in Technical with a quiet,
// dismissible note pointing to Simple. The choice persists in localStorage under `drowse.mode`,
// and `?view=simple` or `?view=technical` overrides it for the visit without clobbering the
// stored preference. Entering Simple pauses live per-token lens/SAE readouts so replies stream at
// full speed, restoring them when returning to Technical.

import type { Side } from "../simple/field";
import { apiInstruments } from "../runtime/services";
import { lensState, saeState } from "./instruments.svelte";
import { safeLocalStorageGet, safeLocalStorageSet } from "./persistence.svelte";
import { clearSelection, select, selection } from "./selection.svelte";
import { conversationLibrary } from "./savedConversations.svelte";
import { sessionState } from "./session.svelte";
import { goto, route } from "./rooms.svelte";
import { handover } from "../handover.svelte";

import type { Pressed, Spot } from "../simple/circuits.svelte";
import { keepMode, keptMode, type AppMode } from "../appMode";
export type { AppMode };
export type SimpleSurface = "chat" | "loom" | "neurons" | "circuits" | "red" | "immersive";
export type ReadingTab = "instead" | "layers" | "neurons" | "attention";

export interface SimpleReadingSpot {
  turnIdx: number;
  tokenIdx: number;
  channel: "response" | "thinking";
}

const NOTE_DISMISSED_KEY = "drowse.mode.noteDismissed";

export const viewMode: {
  mode: AppMode;
  surface: SimpleSurface;
  /** Quiet note shown once to existing Technical users pointing them to Simple. */
  migratedNote: boolean;
  initialized: boolean;
} = $state({
  mode: "simple",
  surface: "chat",
  migratedNote: false,
  initialized: false,
});

export const simpleUi: {
  reading: SimpleReadingSpot | null;
  readingTab: ReadingTab;
  steerOpen: boolean;
  chatsOpen: boolean;
  shareTurnIdx: number | null;
  editingNodeId: string | null;
  /** Two answers to one question held against each other, by node: without the steering, and with it. */
  versus: { plain: string; steered: string } | null;
  loomFocusNodeId: string | null;
  /** The neuron or head that is open among the neurons, and which of its two sides. */
  unit: { id: string; pole: "+" | "-" | null } | null;
  /** Which neurons the field shows, and the layer that is open by itself; null: all of them side by side. */
  field: { side: Side; layer: number | null };
  /** Among the circuits: which answer (else the last), or what it thought before it; the word or the box of the lens that is open; and one that was pressed elsewhere, on its way there. */
  circuit: { node: string | null; thinking: boolean; at: Spot | null; pressed: Pressed | null };
} = $state({
  reading: null,
  readingTab: "instead",
  steerOpen: false,
  chatsOpen: false,
  shareTurnIdx: null,
  editingNodeId: null,
  versus: null,
  loomFocusNodeId: null,
  unit: null,
  field: { side: "mlp", layer: null },
  circuit: { node: null, thinking: false, at: null, pressed: null },
});

/** Remember whether Technical had live per-token lens/SAE readouts on before pausing for Simple. */
let savedTechnicalLive: { lens: boolean; sae: boolean } | null = null;
let liveSyncSerial = 0;

function readUrlMode(): AppMode | null {
  if (typeof window === "undefined") return null;
  try {
    const params = new URLSearchParams(window.location.search);
    const raw = params.get("view")?.trim().toLowerCase();
    if (raw === "simple" || raw === "technical") return raw;
    if (params.has("layoutFixture") || params.has("fixture")) return "technical";
  } catch {
    // Ignore malformed search strings.
  }
  return null;
}

/** The view as far as it can be told at once, before there is a session, so that the other one isn't drawn first. */
export function recallAppMode(): void { viewMode.mode = readUrlMode() ?? keptMode() ?? viewMode.mode; }

/** Decide initial mode once the session and saved conversation library are reachable. */
export async function initAppMode(): Promise<void> {
  const fromUrl = readUrlMode();
  if (fromUrl !== null) {
    viewMode.mode = fromUrl;
    viewMode.migratedNote = false;
    viewMode.initialized = true;
    await syncLiveReadoutsForMode(fromUrl);
    return;
  }
  const stored = keptMode();
  if (stored !== null) {
    viewMode.mode = stored;
    viewMode.migratedNote = false;
    viewMode.initialized = true;
    await syncLiveReadoutsForMode(stored);
    return;
  }
  // No explicit preference yet: returning users with existing saved chats stay in Technical with a
  // quiet note pointing to Simple; newcomers open in Simple and remember that choice across reloads
  // so autosaving their first chat never flips them out of Simple.
  let hasSavedChats = false;
  try {
    hasSavedChats = await conversationLibrary.hasAny();
  } catch {
    hasSavedChats = false;
  }
  const isFixtureModel = (sessionState.info?.model_id ?? "").toLowerCase().includes("fixture");
  const returningTechnical = hasSavedChats || isFixtureModel;
  const initial: AppMode = returningTechnical ? "technical" : "simple";
  viewMode.mode = initial;
  viewMode.migratedNote = hasSavedChats && !isFixtureModel && safeLocalStorageGet(NOTE_DISMISSED_KEY) !== "1";
  if (!isFixtureModel) keepMode(initial);
  viewMode.initialized = true;
  await syncLiveReadoutsForMode(initial);
}

export function dismissMigratedNote(): void {
  viewMode.migratedNote = false;
  safeLocalStorageSet(NOTE_DISMISSED_KEY, "1");
}

/** Switch between Simple and Technical on the exact same conversation, steering, and selection. */
export function setAppMode(next: AppMode): void {
  if (viewMode.mode === next && viewMode.initialized) return;
  handover.along();
  viewMode.mode = next;
  viewMode.initialized = true;
  if (next === "simple") {
    viewMode.migratedNote = false;
    if (route.room !== "workbench") goto("workbench");
    // Mirror any active token selection into Simple's Word Reading panel.
    if (selection.current.kind === "token") {
      const p = selection.current.params as { turnIdx?: number; tokenIdx?: number; channel?: string } | null;
      if (typeof p?.turnIdx === "number" && typeof p?.tokenIdx === "number") {
        simpleUi.reading = {
          turnIdx: p.turnIdx,
          tokenIdx: p.tokenIdx,
          channel: p.channel === "thinking" ? "thinking" : "response",
        };
      }
    }
  } else {
    viewMode.surface = "chat";
    simpleUi.steerOpen = false;
    simpleUi.chatsOpen = false;
    simpleUi.shareTurnIdx = null;
  }
  keepMode(next);
  void syncLiveReadoutsForMode(next);
}

/** Pause expensive per-token live lens/SAE readouts in Simple for full decode speed; restore in Technical. */
async function syncLiveReadoutsForMode(mode: AppMode): Promise<void> {
  if (!sessionState.info) return;
  const serial = ++liveSyncSerial;
  if (mode === "simple") {
    const lensWasOn = lensState.layers !== null;
    const saeWasOn = saeState.live;
    if (savedTechnicalLive === null && (lensWasOn || saeWasOn)) {
      savedTechnicalLive = { lens: lensWasOn, sae: saeWasOn };
    }
    if (lensWasOn) {
      try {
        const out = await apiInstruments.setLive("lens", { enabled: false });
        if (serial === liveSyncSerial && !out.enabled) {
          lensState.layers = null;
        }
      } catch {
        // Family may not support live toggle on this runtime.
      }
    }
    if (saeWasOn) {
      try {
        const out = await apiInstruments.setLive("sae", { enabled: false });
        if (serial === liveSyncSerial && !out.enabled) {
          saeState.live = false;
        }
      } catch {
        // Ignore if unavailable.
      }
    }
  } else if (savedTechnicalLive !== null) {
    const restore = savedTechnicalLive;
    savedTechnicalLive = null;
    if (restore.lens && lensState.layers === null) {
      try {
        const out = await apiInstruments.setLive("lens", { enabled: true });
        if (serial === liveSyncSerial && out.enabled && "layers" in out) {
          lensState.layers = out.layers ?? [];
        }
      } catch {
        // Leave off if the pack changed.
      }
    }
    if (restore.sae && !saeState.live) {
      try {
        const out = await apiInstruments.setLive("sae", { enabled: true });
        if (serial === liveSyncSerial) saeState.live = out.enabled;
      } catch {
        // Leave off if the pack changed.
      }
    }
  }
}

export function setSimpleSurface(surface: SimpleSurface): void {
  viewMode.surface = surface;
  simpleUi.chatsOpen = false;
  simpleUi.shareTurnIdx = null;
  if (surface !== "chat") {
    simpleUi.steerOpen = false;
    simpleUi.editingNodeId = null;
    closeWordReading();
  }
}

/** Among the neurons, at one of them; null: at all of them. */
export function openNeuron(id: string | null, pole: "+" | "-" | null = null): void {
  simpleUi.unit = id === null ? null : { id, pole };
  setSimpleSurface("neurons");
}

/** What led to a word of an answer, or to what the lens read on its way; without one, the whole answer. */
export function openCircuit(node: string | null, { thinking = false, at = null, pressed = null }: { thinking?: boolean; at?: Spot | null; pressed?: Pressed | null } = {}): void {
  simpleUi.circuit = { node, thinking, at, pressed };
  setSimpleSurface("circuits");
}

export function openWordReading(
  turnIdx: number,
  tokenIdx: number,
  options: { channel?: "response" | "thinking"; tab?: ReadingTab; step?: boolean } = {},
): void {
  const channel = options.channel ?? "response";
  const wasOpen = simpleUi.reading !== null;
  simpleUi.reading = { turnIdx, tokenIdx, channel };
  if (options.tab) simpleUi.readingTab = options.tab;
  else if (!wasOpen) simpleUi.readingTab = "instead";
  simpleUi.steerOpen = false;
  simpleUi.chatsOpen = false;
  select({ kind: "token", params: { turnIdx, tokenIdx, channel } }, { step: options.step });
}

export function closeWordReading(): void {
  simpleUi.reading = null;
  if (selection.current.kind === "token") clearSelection();
}
