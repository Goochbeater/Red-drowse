// What looking inside a word needs on this device: the lens and unit files an install leaves for later. The runtime says how
// much of it is missing (`readingFiles`) and fetches it beside the chat (`startPreparation("lens")`). Nothing fetches it
// unasked: until it is here, what needs it shows the offer (lib/ui/ReadingData.svelte). A runtime whose files are all local
// has no `readingFiles`, and nothing is ever missing.
import { getRuntimeClient } from "../runtime/registry";
import { userFacingError } from "../runtime/userFacingError";
import { invalidateTokenReadoutCache } from "../runtime/tokenReadoutCache";
import { sessionState } from "./session.svelte";

type State = "unknown" | "missing" | "running" | "here";
export const readingData: { state: State; /** Bytes still to come, of `total`. */ missing: number; total: number; /** On the GPU, once the files are here: 0 to 1. */ loaded: number | null; waiting: boolean; error: string | null } =
  $state({ state: "unknown", missing: 0, total: 0, loaded: null, waiting: false, error: null });

let of: string | null = null, timer: ReturnType<typeof setTimeout> | null = null;
const instruments = () => getRuntimeClient().instruments;

/** Whether what a reading needs has to be fetched first. */
export const readingDataMissing = (): boolean => readingData.state === "missing" || (readingData.state === "running" && readingData.missing > 0);

/** Asks what is missing, once a model (again after a fetch, or with `again`). */
export async function checkReadingData(again = false): Promise<void> {
  const model = sessionState.info?.model_id ?? null, read = instruments().readingFiles;
  if (model === null || (of === model && !again && readingData.state !== "unknown")) return;
  if (of !== model) { if (timer) clearTimeout(timer); timer = null; Object.assign(readingData, { state: "unknown", missing: 0, total: 0, loaded: null, waiting: false, error: null }); }
  of = model;
  if (!read) { readingData.state = "here"; return; }
  try {
    const { missingBytes, totalBytes } = await read.call(instruments());
    if (of !== model) return;
    readingData.missing = missingBytes; readingData.total = totalBytes;
    if (readingData.state !== "running") readingData.state = missingBytes > 0 ? "missing" : "here";
  } catch { if (of === model && readingData.state === "unknown") readingData.state = "here"; /* (What needs it says what went wrong itself.) */ }
}

/** Fetches what is missing, then puts it to use; the chat goes on meanwhile. */
export async function fetchReadingData(): Promise<void> {
  if (readingData.state === "running") return;
  const model = of;
  readingData.state = "running"; readingData.error = null; readingData.loaded = null;
  try { await instruments().startPreparation("lens", { operation: "fetch" }); }
  catch (error) { readingData.state = "missing"; readingData.error = userFacingError(error, "The download could not start. Try again."); return; }
  const look = async (): Promise<void> => {
    timer = null;
    if (of !== model) return;
    try {
      const { state, progress, message, error } = await instruments().preparationStatus("lens");
      if (of !== model) return;
      if (progress?.unit === "bytes" && progress.total) { readingData.total = progress.total; readingData.missing = Math.max(0, progress.total - (progress.current ?? 0)); }
      else if (progress?.unit === "matrices" && progress.total) { readingData.missing = 0; readingData.loaded = (progress.current ?? 0) / progress.total; }
      readingData.waiting = message === "Waiting for the model to be free";
      if (state === "running") { timer = setTimeout(() => void look(), 400); return; }
      if (error) readingData.error = userFacingError(new Error(error), "The download stopped. It goes on from where it was.");
    } catch (error) { readingData.error = userFacingError(error, "The download stopped. It goes on from where it was."); }
    readingData.state = "unknown"; readingData.waiting = false; readingData.loaded = null;
    await checkReadingData(true);
    if (!readingDataMissing()) invalidateTokenReadoutCache("lens");
  };
  void look();
}

/** Stops the fetch; what has come stays. */
export async function pauseReadingData(): Promise<void> {
  try { await instruments().cancelPreparation("lens"); } catch { /* (It had ended.) */ }
}
