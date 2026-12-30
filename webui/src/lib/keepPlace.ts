// Whoever reads is at a place on the page. Where the window gets another width (a phone is turned, an iPhone unfolded, a
// window dragged), the text above breaks anew and that place is somewhere else, and no browser goes along. Here what was
// last read is remembered, and the page goes with it; it is the same one until someone scrolls, so turning back leads back.
// What looks after its own place (a chat while a word of it is read, or while it is written) says so by `data-own-place`.

type Spot = { path: { el: Element; part: number }[]; y: number } | "end";

/** Where on a page people read, as a part of its height, and where else to look when nothing stands there. */
const LINE = [0.4, 0.44, 0.36, 0.5, 0.3, 0.58, 0.22], ACROSS = [0.3, 0.5, 0.72];
/** So long after the last change of size things may still find their places, in ms. */
const SETTLES = 700;

const page = (): Element => document.scrollingElement ?? document.documentElement;
/** What of a scroller is seen: from where on the window, and how high. */
function seen(of: Element): { left: number; top: number; wide: number; high: number } {
  if (of === page()) return { left: 0, top: 0, wide: document.documentElement.clientWidth, high: innerHeight };
  const box = of.getBoundingClientRect();
  return { left: box.left, top: box.top, wide: of.clientWidth, high: of.clientHeight };
}

/** The passage at the line, with all that holds it, in case it is not there in the other layout. */
function spot(of: Element): Spot | null {
  if (of.scrollTop < 4) return null;
  if (of.scrollHeight - of.clientHeight - of.scrollTop < 4) return "end";
  const { left, top, wide, high } = seen(of);
  // (A line of text or a button is surer than what holds many of them: inside that, things may change places.)
  let best: Spot | null = null, least = Infinity;
  for (const line of LINE) for (const across of ACROSS) {
    const y = top + high * line, hit = document.elementFromPoint(left + wide * across, y);
    if (!hit || hit === of || !of.contains(hit)) continue;
    const path: { el: Element; part: number }[] = [];
    let still = false;
    for (let el: Element | null = hit; el && el !== of && el !== document.body; el = el.parentElement) {
      if (/fixed|sticky/.test(getComputedStyle(el).position)) { still = true; break; }
      const box = el.getBoundingClientRect();
      if (box.height > 0) path.push({ el, part: (y - box.top) / box.height });
    }
    if (still || !path.length) continue;
    const tall = path[0].el.getBoundingClientRect().height;
    if (tall < high * 0.25) return { path, y: line };
    if (tall < least) { least = tall; best = { path, y: line }; }
  }
  return best;
}

export function keepPlace(): () => void {
  const spots = new Map<Element, Spot | null>();
  let wide = innerWidth, until = 0, frame = 0, noted = 0, timers: number[] = [];

  const note = (of: Element): void => { if (performance.now() >= until) spots.set(of, spot(of)); };
  const noteAll = (): void => { noted = performance.now(); for (const of of spots.keys()) { if (of.isConnected) note(of); else spots.delete(of); } };
  /** Shortly after something was done, and once what it set off has come to rest; and now and then where it doesn't end (a reply is written). */
  const soon = (): void => { if (performance.now() - noted > 500) noteAll(); timers.forEach(clearTimeout); timers = [120, 800].map((ms) => window.setTimeout(noteAll, ms)); };

  const back = (): void => {
    for (const [of, one] of spots) {
      if (!one || !of.isConnected || of.hasAttribute("data-own-place")) continue;
      if (one === "end") { if (of.scrollHeight - of.clientHeight - of.scrollTop > 1) of.scrollTop = of.scrollHeight; continue; }
      // (Where someone is writing, the browser keeps the line they write on in sight.)
      if (document.activeElement?.matches("textarea, input, [contenteditable]") && of.contains(document.activeElement)) continue;
      const found = one.path.find(({ el }) => el.isConnected && el.getBoundingClientRect().height > 0);
      if (!found) continue;
      const box = found.el.getBoundingClientRect(), { top, high } = seen(of), off = box.top + found.part * box.height - (top + high * one.y);
      if (Math.abs(off) > 1) of.scrollTop += off;
    }
  };
  // (Parts that measure themselves are laid again after the window's own event, in the same picture: the page goes along at once.)
  const changes = new MutationObserver(back);
  const rest = (): void => { until = 0; cancelAnimationFrame(frame); frame = 0; changes.disconnect(); };
  const settle = (): void => { back(); if (performance.now() < until) frame = requestAnimationFrame(settle); else rest(); };

  const scrolled = (event: Event): void => {
    const of = event.target === document ? page() : event.target;
    if (!(of instanceof Element) || of.matches("textarea, input") || of.clientHeight < 240 && of !== page()) return;
    if (!spots.has(of)) spots.set(of, null);
    if (performance.now() >= until) soon();
  };
  const resized = (): void => {
    // (Only its width counts: a phone's address bar comes and goes while someone scrolls.)
    if (innerWidth === wide) return;
    wide = innerWidth;
    until = performance.now() + SETTLES;
    timers.forEach(clearTimeout);
    back();
    if (frame) return;
    frame = requestAnimationFrame(settle);
    changes.observe(document.body, { subtree: true, childList: true, attributes: true });
  };

  const options = { capture: true, passive: true } as const, by = ["wheel", "touchmove", "keydown"] as const, did = ["click", "keyup"] as const;
  addEventListener("scroll", scrolled, options);
  addEventListener("resize", resized, options);
  for (const type of by) addEventListener(type, rest, options);
  for (const type of did) addEventListener(type, soon, options);
  return () => {
    rest(); timers.forEach(clearTimeout);
    removeEventListener("scroll", scrolled, options);
    removeEventListener("resize", resized, options);
    for (const type of by) removeEventListener(type, rest, options);
    for (const type of did) removeEventListener(type, soon, options);
  };
}
