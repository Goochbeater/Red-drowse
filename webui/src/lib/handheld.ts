/** A phone or a tablet, where the page shares the little memory there is with the model. (An iPad says that it is a Mac, and no Mac has a touch screen.) */
export const handheld = (): boolean => typeof navigator !== "undefined" &&
  (/iPhone|iPad|iPod|Android|Mobile/i.test(navigator.userAgent) || (/Mac/i.test(navigator.platform) && navigator.maxTouchPoints > 1));

/** The most of a prompt a phone's graphics processor is given at once. Its driver gives up on a job that runs for seconds, and
 *  the page loses the device with it: a long prompt goes in more, smaller pieces there, which changes no number. */
const HANDHELD_PREFILL = 128;
export const prefillChunkFor = (locked: number | null, small: boolean = handheld()): number | null => (small ? Math.min(locked ?? HANDHELD_PREFILL, HANDHELD_PREFILL) : locked);
