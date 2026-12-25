/** The page's parts stand one over another in a window that is held upright, and in one that isn't what is opened stands beside the
 * page's words. (daughter.css asks the same.) */
export const upright = () => matchMedia("(max-width: 539px), (max-width: 599px) and (min-height: 421px), (max-width: 859px) and (min-height: 521px)").matches;
/** A phone that lies on its side. Everywhere else the tree is over the page's words. */
export const lying = () => matchMedia("(min-width: 600px) and (max-height: 520px), (min-width: 540px) and (max-height: 420px)").matches;
/** How much of the page's width is a panel's while the loom is up, which goes on beside it. */
export const beside = (width: number) => (upright() ? 0 : Math.round(Math.min(440, width * 0.42)) + 24);
/** There is little room, whichever way it is held. */
export const compact = () => upright() || lying();
/** Two pages lie open side by side in the middle of a wide window, the page's words on the one and what is opened on the other: how wide
 * each is, and how far the first moves over for the second. Alone it stands in the middle, as wide as it will be then. */
export function pair(width: number, side: number) {
  const other = Math.round(Math.max(340, Math.min(500, width * 0.37))), apart = Math.round(Math.max(36, Math.min(64, width * 0.044))), own = Math.min(640, width - 2 * side - apart - other);
  return { own, other, apart, over: Math.round((apart + other) / 2) };
}
