// A picture lies in the page, and what scrolls the page takes it along: its lights are carried on the canvas and stay where
// they are on it. Only where the picture has moved by itself (a panel has opened beside it) do they have to be told how far,
// to go on from where they were seen. Here the two are told apart.

type Pair = readonly [x: number, y: number];

/** What can scroll an element, from the inside out. */
export function scrollersOf(el: Element): Element[] {
  const out: Element[] = [];
  for (let one: Element | null = el; one && one !== document.documentElement; one = one.parentElement) {
    const { position, overflowX, overflowY } = getComputedStyle(one);
    if (one !== el && one !== document.body && /auto|scroll|hidden/.test(`${overflowX} ${overflowY}`)) out.push(one);
    if (position === "fixed") return out;
  }
  if (document.scrollingElement) out.push(document.scrollingElement);
  return out;
}
/** How far all of them have been scrolled. */
export const scrolledBy = (all: readonly Element[]): Pair => [all.reduce((sum, one) => sum + one.scrollLeft, 0), all.reduce((sum, one) => sum + one.scrollTop, 0)];

/** So much of a way along one axis was the scroll's doing: no more than there was, and none of a way the other way. (What sticks to the window, or is held in place while something is put in above it, has been scrolled without having moved.) */
const share = (went: number, scrolled: number): number => (went * scrolled >= 0 ? 0 : Math.sign(went) * Math.min(Math.abs(went), Math.abs(scrolled)));
/** Of the way from one place on the screen to another, what scrolling did. */
export const byScroll = (from: Pair, to: Pair, before: Pair, now: Pair): Pair => [share(to[0] - from[0], now[0] - before[0]), share(to[1] - from[1], now[1] - before[1])];
