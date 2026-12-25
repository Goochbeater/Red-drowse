// When each character of a verse arrives, once it is being written.
import { ends } from "./mind/letters";

const CADENCE = 0.112, REST = 0.17;
/** From `at` seconds on, one after another, with a rest at the end of a sentence. The first few come a little apart, as a hand
 * finds its pace. (`quick`: a verse that is only gone over again.) */
export function paced(ids: readonly number[], at: number, quick = false): number[] {
  const beat = quick ? 0.03 : CADENCE;
  return ids.map((id, i) => { const lands = at; at += beat * (i < 3 && !quick ? 1.7 : 1) + (ends(id) && !quick ? REST : 0); return lands; });
}

/** What has been played, by what was seen as it was written: a verse is played once, on whichever sheet it is seen first. */
export const played = new WeakSet<object>();
