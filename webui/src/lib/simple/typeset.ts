// A reply as it reads: the markdown a chat model writes, set as headings, lists, bold and code, with every piece still
// knowing which token it came from, so any word can be pressed. Marks (`**`, `#`, `- `) are left out of what is shown;
// the text itself is never changed. While a reply is being written, a mark that isn't finished is held back, so nothing
// shows as a star and then turns into bold.
export interface Piece { /** The token it belongs to. */ token: number; text: string; strong: boolean; em: boolean; code: boolean }
export interface Block { kind: "p" | "h" | "li" | "quote" | "pre" | "rule" | "table"; /** A heading's rank, a list's depth. */ level: number; /** "•", or a number as written. */ mark: string; /** Where it begins: it keeps its key while the reply grows. */ at: number; pieces: Piece[]; /** A table's rows, its headings first, each cell as pieces. */ rows?: Piece[][][]; /** How wide its columns are, in percent. */ wide?: number[] }

const STRONG = 1, EM = 2, CODE = 4, GONE = 8;
const HELD = /^\s*(?:#{1,6}|[-*+•]|\d{1,3}[.)]?|`{1,3}[\w-]*|>|[-*_]{2,})\s*$/;

/** Bold, italics and code in text[a, b), as style bits a character. */
function inline(text: string, a: number, b: number, bits: Uint8Array, open: boolean): void {
  let strong = -1, em = -1, i = a;
  const style = (from: number, to: number, bit: number) => { for (let n = from; n < to; n += 1) bits[n] |= bit; };
  const word = (n: number) => n >= a && n < b && /[\p{L}\p{N}]/u.test(text[n]);
  while (i < b) {
    const c = text[i];
    if (c === "\\" && i + 1 < b && /[\\`*_#[\]()~>.!+-]/.test(text[i + 1])) { bits[i] |= GONE; i += 2; continue; }
    if (c === "`") {
      let n = 1;
      while (i + n < b && text[i + n] === "`") n += 1;
      const end = text.indexOf("`".repeat(n), i + n);
      const to = end >= 0 && end < b ? end : open ? b : -1;
      if (to < 0) { i += n; continue; }
      style(i, i + n, GONE); style(i + n, to, CODE);
      if (to < b) style(to, Math.min(b, to + n), GONE);
      i = Math.min(b, to + n);
      continue;
    }
    if (c === "*" || c === "_") {
      const two = text[i + 1] === c && i + 1 < b, n = two ? 2 : 1, before = i > a ? text[i - 1] : " ", after = i + n < b ? text[i + n] : " ";
      // (An underscore inside a word is only an underscore.)
      const inside = c === "_" && word(i - 1) && word(i + n);
      const from = two ? strong : em;
      if (!inside && from >= 0 && !/\s/.test(before) && i > from) { style(from, i, two ? STRONG : EM); style(from - n, from, GONE); style(i, i + n, GONE); if (two) strong = -1; else em = -1; i += n; continue; }
      if (!inside && from < 0 && !/\s/.test(after) && !(c === "*" && !two && word(i - 1))) { if (two) strong = i + n; else em = i + n; }
      i += n;
      continue;
    }
    i += 1;
  }
  // Still being written: what has been opened is taken to be meant.
  if (open) {
    if (strong >= 0) { style(strong, b, STRONG); style(strong - 2, strong, GONE); }
    if (em >= 0) { style(em, b, EM); style(em - 1, em, GONE); }
    for (let n = b - 1; n >= a && (text[n] === "*" || text[n] === "_"); n -= 1) bits[n] |= GONE;
  }
}

/** The line under a table's headings. */
const RULED = /^\s*\|?\s*:?-+:?\s*(?:\|\s*:?-+:?\s*)*\|?\s*$/;
/** The cells of a table's row in text[a, b): from and to of each. A `\|` is a letter like any other. */
function cells(text: string, a: number, b: number, bits: Uint8Array): [number, number][] {
  const out: [number, number][] = [];
  let from = text.indexOf("|", a) + 1;
  for (let n = from; n <= b; n += 1) {
    if (n < b && text[n] === "\\" && text[n + 1] === "|") { bits[n] |= GONE; n += 1; continue; }
    if (n < b && text[n] !== "|") continue;
    let to = n;
    const bare = n === b && !text.slice(from, b).trim();
    while (from < to && /\s/.test(text[from])) from += 1;
    while (to > from && /\s/.test(text[to - 1])) to -= 1;
    if (!bare) out.push([from, to]);
    from = n + 1;
  }
  return out;
}

/** The tokens of a reply as blocks of pieces. `writing`: it isn't finished. */
export function typeset(tokens: readonly { text: string }[], writing = false): Block[] {
  let text = "";
  const starts: number[] = [];
  for (const token of tokens) { starts.push(text.length); text += token.text; }
  const bits = new Uint8Array(text.length), blocks: Block[] = [];
  let at = 0;
  const pieces = (a: number, b: number): Piece[] => {
    const out: Piece[] = [];
    while (at > 0 && starts[at] > a) at -= 1;
    let last = -1, held = "", style = 0;
    const flush = () => { if (held) out.push({ token: last, text: held, strong: (style & STRONG) > 0, em: (style & EM) > 0, code: (style & CODE) > 0 }); held = ""; };
    for (let i = a; i < b; i += 1) {
      while (at + 1 < starts.length && starts[at + 1] <= i) at += 1;
      if (bits[i] & GONE) continue;
      const own = bits[i] & 7;
      if (at !== last || own !== style) { flush(); last = at; style = own; }
      held += text[i];
    }
    flush();
    return out;
  };
  let block: { kind: Block["kind"]; level: number; mark: string; at: number; from: number; to: number } | null = null, fence = false, rows: [number, number][] = [];
  const close = (open = false) => {
    if (!block) return;
    const { kind, level, mark, at: begins, from, to } = block;
    let a = from;
    if (kind === "table") {
      const set = rows.map(([a, b], r) => cells(text, a, b, bits).map(([from, to], c, all) => { inline(text, from, to, bits, open && r === rows.length - 1 && c === all.length - 1); return pieces(from, to); }));
      // (How wide its columns are is known with the headings, so that they stay as they are while the rows are written: room for the longest word of each, and more for the last, where the long texts are.)
      const many = set[0].length, longest = (cell: Piece[]) => Math.max(0, ...cell.map(({ text }) => text).join("").split(/\s+/).map((word) => word.length));
      const asks = set[0].map((cell, c) => Math.min(14, Math.max(7, longest(cell))) * (many > 2 && c === many - 1 ? 1.5 : 1)), all = asks.reduce((sum, ask) => sum + ask, 0);
      const even = set.filter((row, r) => !r || row.some((cell) => cell.length)).map((row) => Array.from({ length: many }, (_, c) => (c < many - 1 ? row[c] ?? [] : row.slice(c).flat())));
      blocks.push({ kind, level, mark, at: begins, pieces: even.flat(2), rows: even, wide: asks.map((ask) => (100 * ask) / all) });
      block = null;
      return;
    }
    if (kind !== "pre") { while (a < to && /\s/.test(text[a])) a += 1; inline(text, a, to, bits, open); }
    const own = pieces(a, to);
    if (own.length || kind === "li" || kind === "rule") blocks.push({ kind, level, mark, at: begins, pieces: own });
    block = null;
  };
  for (let a = 0; a < text.length;) {
    const nl = text.indexOf("\n", a), b = nl < 0 ? text.length : nl, line = text.slice(a, b), last = nl < 0;
    if (writing && last && HELD.test(line) && !fence) break;
    const ticks = /^\s*```/.test(line), row = !fence && /^\s*\|/.test(line);
    if (block?.kind === "table" && !row) close();
    if (row && block?.kind === "table") { rows.push([a, b]); block.to = b; a = b + 1; continue; }
    if (row) {
      // (Headings are shown when all of them are there: how many there are is how wide the columns will be.)
      if (writing && last) break;
      const end = text.indexOf("\n", b + 1), below = text.slice(b + 1, end < 0 ? text.length : end);
      if (RULED.test(below) || (writing && end < 0 && /^[\s|:-]*$/.test(below))) {
        close();
        block = { kind: "table", level: 0, mark: "", at: a, from: a, to: b };
        rows = [[a, b]];
        a = end < 0 ? text.length : end + 1;
        continue;
      }
    }
    if (fence) {
      if (ticks) { close(); fence = false; }
      else if (block) block.to = b;
    } else if (ticks) {
      close();
      fence = true;
      block = { kind: "pre", level: 0, mark: line.trim().slice(3).trim(), at: a, from: Math.min(text.length, b + 1), to: Math.min(text.length, b + 1) };
    } else if (!line.trim()) close();
    else {
      const head = /^\s{0,3}(#{1,6})\s+/.exec(line), item = /^(\s*)([-*+•]|\d{1,3}[.)])\s+/.exec(line), quote = /^\s*>\s?/.exec(line);
      if (/^\s*([-*_])(?:\s*\1){2,}\s*$/.test(line)) { close(); block = { kind: "rule", level: 0, mark: "", at: a, from: b, to: b }; close(); }
      else if (head) { close(); block = { kind: "h", level: head[1].length, mark: "", at: a, from: a + head[0].length, to: b }; close(writing && last); }
      else if (item) { close(); block = { kind: "li", level: Math.min(4, Math.floor(item[1].replace(/\t/g, "    ").length / 2)), mark: /\d/.test(item[2]) ? item[2] : "•", at: a, from: a + item[0].length, to: b }; }
      else if (quote && block?.kind !== "quote") { close(); block = { kind: "quote", level: 0, mark: "", at: a, from: a + quote[0].length, to: b }; }
      else if (quote && block) { for (let n = a; n < a + quote[0].length; n += 1) bits[n] |= GONE; block.to = b; }
      else if (block) { for (let n = a; n < b && /[ \t]/.test(text[n]); n += 1) bits[n] |= GONE; block.to = b; }
      else block = { kind: "p", level: 0, mark: "", at: a, from: a, to: b };
    }
    a = b + 1;
    // (Two spaces at a line's end are only markdown's way of asking for one.)
    for (let n = b - 1; n >= 0 && text[n] === " " && !fence; n -= 1) bits[n] |= GONE;
  }
  close(writing);
  return blocks;
}

/** A piece without the space it begins with, which stands before the word and isn't part of what is pressed. */
export function split(text: string): [string, string] {
  const lead = /^[ \t]+/.exec(text)?.[0] ?? "";
  return lead.length === text.length ? ["", text] : [lead, text.slice(lead.length)];
}

/** Pieces in runs of code and of what isn't, each with the place of its first piece. */
export function runs(pieces: readonly Piece[]): { at: number; code: boolean; own: Piece[] }[] {
  const out: { at: number; code: boolean; own: Piece[] }[] = [];
  pieces.forEach((piece, i) => { const last = out.at(-1); if (last?.code === piece.code) last.own.push(piece); else out.push({ at: i, code: piece.code, own: [piece] }); });
  return out;
}
