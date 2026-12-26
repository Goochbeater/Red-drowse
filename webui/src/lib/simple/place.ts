// Where everything stands in the Simple view, in the window's own px, worked out from its size alone. The column of the
// chat keeps one width whether a reading is open beside it or not: no line of it breaks anew when it moves over.

export interface Place {
  /** One column at a time, and readings come up from below. */
  narrow: boolean;
  /** The window, and how much of its top the header takes. */
  w: number; h: number; top: number;
  /** The chat's column: its width, and its left edge alone and beside a reading. */
  own: number; alone: number; beside: number;
  /** The reading: beside the chat, or a sheet. */
  read: { left: number; top: number; right: number; bottom: number };
}

const between = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export function place(w: number, h: number, top: number): Place {
  const narrow = w < 860 || (w < 940 && h > w);
  const side = w < 480 ? 16 : w < 860 ? 24 : 32;
  if (narrow) {
    const own = Math.min(680, w - 2 * side), left = Math.round((w - own) / 2);
    // A phone on its side has no height to give: its sheet takes nearly all of it.
    const sheet = h < 480 ? Math.max(200, h - top * 0.4) : Math.min(h - top - 84, Math.max(400, h * 0.62));
    return { narrow, w, h, top, own, alone: left, beside: left, read: { left: w > 700 ? Math.round((w - 660) / 2) : 0, right: w > 700 ? Math.round((w + 660) / 2) : w, top: Math.round(h - sheet), bottom: h } };
  }
  const apart = between(w * 0.045, 36, 76), reading = between(w * 0.44, 380, 720), own = Math.round(between(w - 2 * side - apart - reading, 430, 672));
  const alone = Math.round((w - own) / 2), both = own + apart + Math.min(reading, w - 2 * side - apart - own);
  const beside = Math.round(Math.max(side, (w - both) / 2)), left = beside + own + apart;
  return { narrow, w, h, top, own, alone, beside, read: { left, right: Math.round(beside + both), top: top + 4, bottom: h - 20 } };
}
