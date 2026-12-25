// Responsive geometry for the Simple view, adapted from Daughter's zero-reflow pair layout.
// Alone, the reading column sits centered at the exact width it will keep when Word Reading
// opens beside it; opening Reading only translates the column left so no line re-wraps.

export const UPRIGHT_QUERY =
  "(max-width: 539px), (max-width: 599px) and (min-height: 421px), (max-width: 859px) and (min-height: 521px)";
export const LYING_QUERY =
  "(min-width: 600px) and (max-height: 520px), (min-width: 540px) and (max-height: 420px)";

export function isUpright(width?: number, height?: number): boolean {
  if (typeof width === "number" && typeof height === "number") {
    return width <= 539 || (width <= 599 && height >= 421) || (width <= 859 && height >= 521);
  }
  if (typeof window === "undefined") return false;
  return window.matchMedia(UPRIGHT_QUERY).matches;
}

export function isLying(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia(LYING_QUERY).matches;
}

export function isCompact(): boolean {
  return isUpright() || isLying();
}

export function reducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Width of the floating Reading panel when opened over the Tidy Loom. */
export function loomReadingWidth(viewportWidth: number): number {
  return isUpright() ? 0 : Math.round(Math.min(440, viewportWidth * 0.42)) + 24;
}

/** Zero-reflow side-by-side layout for desktop and landscape tablets:
 *  `own`: chat column width (fixed whether Reading is open or closed).
 *  `other`: Reading panel width.
 *  `apart`: breathing gap between them.
 *  `over`: horizontal shift applied to the chat column when Reading opens. */
export function pairLayout(width: number, sidePadding: number): {
  own: number;
  other: number;
  apart: number;
  over: number;
} {
  const other = Math.round(Math.max(340, Math.min(500, width * 0.37)));
  const apart = Math.round(Math.max(32, Math.min(56, width * 0.04)));
  const own = Math.max(300, Math.min(640, width - 2 * sidePadding - apart - other));
  return { own, other, apart, over: Math.round((apart + other) / 2) };
}
