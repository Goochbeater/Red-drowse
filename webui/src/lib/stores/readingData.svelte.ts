// What looking inside a word goes through on this device: the lens and unit files, about as large as the model. They come
// with it by themselves, beside the first chat, a few at a time and never while a reply is being written. Whoever left them
// out at the download, or removed them in Settings, is asked where one is needed (lib/ui/ReadingData.svelte). The runtime
// says how much is missing (`readingFiles`) and fetches it (`startPreparation("lens")`). A runtime whose files are all local
// has no `readingFiles`, and nothing is ever missing.
import { getHostedController, getRuntimeClient } from "../runtime/registry";
import { userFacingError } from "../runtime/userFacingError";
import { invalidateTokenReadoutCache } from "../runtime/tokenReadoutCache";
import { neuronsWanted, wantNeurons } from "../neuronFiles";
import { sessionState } from "./sessionState.svelte";

type State = "unknown" | "missing" | "running" | "here";
export const readingData: { state: State; /** Bytes still to come, of `total`. */ missing: number; total: number; /** Whether the model comes with a lens, by which a word can be steered: not yet known, yes or no. */ words: boolean | null; /** On the GPU, once the files are here: 0 to 1. */ loaded: number | null; waiting: boolean; error: string | null } =
  $state({ state: "unknown", missing: 0, total: 0, words: null, loaded: null, waiting: false, error: null });

let of: string | null = null, begun: string | null = null, timer: ReturnType<typeof setTimeout> | null = null;
const instruments = () => getRuntimeClient().instruments;
const variant = (): string | null => getHostedController()?.snapshot.modelVariantId ?? null;
/** Someone pays for what they download, and has said so to the browser. */
const metered = (): boolean => (navigator as Navigator & { connection?: { saveData?: boolean } }).connection?.saveData === true;

/** How much of it is here, in percent: never a hundred while something is still to come. */
export const readingPercent = (): string => {
  const { loaded, missing, total } = readingData, share = loaded ?? (total > 0 ? (total - missing) / total : 0);
  return `${Math.min(99, Math.max(0, Math.floor(share * 100)))}%`;
};

/** Whether the model has a lens, or may have one: some are published without. A word is steered by it, and followed back through it. */
export const hasLens = (): boolean => (sessionState.info?.instruments ?? []).some(({ family, source }) => family === "lens" && (source !== null || readingData.words !== false));

/** Whether what a reading needs has to be fetched first. */
export const readingDataMissing = (): boolean => readingData.state === "missing" || (readingData.state === "running" && readingData.missing > 0);

/** Asks what is missing, once a model (again after a fetch, or with `again`), and fetches it where it is wanted. */
export async function checkReadingData(again = false): Promise<void> {
  const model = sessionState.info?.model_id ?? null, read = instruments().readingFiles;
  if (model === null || (of === model && !again && readingData.state !== "unknown")) return;
  if (of !== model) { if (timer) clearTimeout(timer); timer = null; Object.assign(readingData, { state: "unknown", missing: 0, total: 0, words: null, loaded: null, waiting: false, error: null }); }
  of = model;
  if (!read) { readingData.state = "here"; return; }
  try {
    const { missingBytes, totalBytes, words } = await read.call(instruments());
    if (of !== model) return;
    readingData.missing = missingBytes; readingData.total = totalBytes; readingData.words = words;
    if (readingData.state !== "running") readingData.state = missingBytes > 0 ? "missing" : "here";
  } catch { if (of === model && readingData.state === "unknown") readingData.state = "here"; /* (What needs it says what went wrong itself.) */ }
  const own = variant();
  if (readingData.state === "missing" && begun !== model && own !== null && neuronsWanted(own) && navigator.onLine !== false && !metered()) await fetchReadingData();
}

/** Fetches what is missing, then puts it to use; the chat goes on meanwhile. */
export async function fetchReadingData(): Promise<void> {
  if (readingData.state === "running") return;
  const model = of, own = variant();
  begun = model;
  if (own !== null) wantNeurons(own, true);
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

/** They have been removed, or left out: nothing fetches them again until someone asks. */
export async function forgetReadingData(): Promise<void> {
  if (timer) clearTimeout(timer);
  timer = null; begun = of; readingData.state = "unknown"; readingData.loaded = null; readingData.waiting = false; readingData.error = null;
  await checkReadingData(true);
}
