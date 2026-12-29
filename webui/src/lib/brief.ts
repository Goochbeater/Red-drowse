// Text that has to end somewhere ends where a phrase does.

/** Words nothing can end on. */
const DANGLING = /[\s,;:([“"'–—-]*\b(?:a|an|the|of|or|and|nor|in|on|at|to|by|for|from|with|within|without|into|as|like|such|that|which|than|about|after|before|between|being|is|are|its|their|when|where|around|ending|starting|beginning|used|related|especially|including|e\.g|i\.e|etc)$/i;
const tidy = (text: string): string => { let out = text.trim(); for (let was = ""; was !== out;) { was = out; out = out.replace(/[\s,;:([–—-]+$/, "").replace(DANGLING, ""); } return out; };
/** Whether every quote and bracket that is opened in it is closed. */
const closed = (text: string): boolean => (text.match(/"/g)?.length ?? 0) % 2 === 0 && (text.match(/“/g)?.length ?? 0) === (text.match(/”/g)?.length ?? 0) && (text.match(/\(/g)?.length ?? 0) === (text.match(/\)/g)?.length ?? 0);

/** A name that was cut off where it was written down ("problem terms (leetcode, shortest, Fibonacci…"), as far as it is whole: "problem terms (leetcode, shortest)". */
export function whole(text: string): string {
  const said = text.trim(), end = /\s*(?:…|\.{3})$/.exec(said);
  if (!end) return text;
  const cut = said.slice(0, end.index), open = cut.lastIndexOf("("), inside = open > cut.lastIndexOf(")"), last = Math.max(cut.lastIndexOf(", "), cut.lastIndexOf("; "));
  if (inside) {
    const items = cut.slice(open + 1, Math.max(open + 1, last)).trim(), before = cut.slice(0, open).trim();
    return items && closed(items) ? `${before} (${items})` : tidy(before) || said;
  }
  // (The last word may be half of one.)
  const phrase = last > 0 && closed(cut.slice(0, last)) ? tidy(cut.slice(0, last)) : "", words = tidy(cut.replace(/\s*\S+$/, ""));
  return (phrase && (phrase.length >= 0.5 * words.length || !closed(words)) ? phrase : words) || said;
}

/** Where a name can end before all of it is told: at what stands in brackets or after a comma first, then before a word that goes on from what was said. */
const PHRASES = /\s*\(|[,;:]\s|\s[–—]\s|\s(?=(?:e\.g\.|especially|such as|like|including)\s)/g, PARTS = /\s(?=(?:of|in|on|at|to|by|for|from|with|within|without|into|as|and|or|that|which|when|where|after|before|between|about|around|ending|starting|beginning|used|related)\s)/g;
/** What it does is not yet a name: what it does it to belongs with it. */
const BARE = /^(?:looks|fires|marks|carries|writes|copies|read)$/i;
/** As much of a name as there is room for, up to the end of a phrase. Null where not even its first one fits. */
export function brief(text: string, fits: number | ((text: string) => boolean)): string | null {
  const room = typeof fits === "number" ? (one: string) => one.length <= fits : fits, all = whole(text).trim();
  if (room(all)) return all;
  const [phrase, part] = [PHRASES, PARTS].map((ends) => {
    for (const { index } of [...all.matchAll(ends)].reverse()) { const some = tidy(all.slice(0, index)); if (some.length > 3 && !BARE.test(some) && closed(some) && room(some) && (/\s/.test(some) || !/^\s*(?:and|or)\s/i.test(all.slice(index)))) return some; }
    return null;
  });
  return phrase && part && phrase.length < 0.55 * part.length ? part : phrase ?? part;
}
