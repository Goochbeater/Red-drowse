// The loaded session as the page knows it (session.svelte.ts fills it). A module of its own: Settings reads it before a
// model is open, when there is no runtime for session.svelte.ts to load with.
import type { SessionInfo } from "../types";

export interface SessionState {
  /** Loaded.  Set by ``refreshSession``; null while bootstrapping. */
  info: SessionInfo | null;
  /** Last refresh timestamp (ms since epoch).  Used by panels to gate
   * spinners against stale-but-valid data. */
  lastRefresh: number | null;
  /** Last fetch error, if any; cleared on next successful refresh. */
  error: string | null;
}

export const sessionState: SessionState = $state({
  info: null,
  lastRefresh: null,
  error: null,
});
