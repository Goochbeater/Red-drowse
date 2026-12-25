// How a verse is set: down its columns, and from right to left, a sentence to a column where there is room.
import { BREAK, LETTERS, ends, isMark } from "./mind/letters";

/** Where a character stands: which of its verse's it is, its column from the right, and how far down. */
interface Cell { i: number; col: number; row: number }

/** A sentence that is longer than a column goes over to the next at a comma, if it takes no more of them so. */
function halves(phrase: number[], ids: readonly number[], rows: number): number[][] {
  const { length } = phrase, takes = (many: number) => Math.ceil(many / rows);
  if (length <= rows) return [phrase];
  const at = phrase.map((_, k) => k + 1).filter((k) => LETTERS[ids[phrase[k - 1]]] === "，" && k < length && takes(k) + takes(length - k) <= takes(length)).sort((a, b) => Math.abs(a - length / 2) - Math.abs(b - length / 2))[0];
  return at ? [phrase.slice(0, at), phrase.slice(at)] : [phrase];
}

/** Set characters in columns of `rows`, in no more than `most` columns if they can be. */
export function columns(ids: readonly number[], rows: number, most: number): { cells: Cell[]; count: number } {
  const phrases: number[][] = [[]];
  ids.forEach((id, i) => { if (id !== BREAK) phrases.at(-1)!.push(i); if (ends(id) && phrases.at(-1)!.length) phrases.push([]); });
  // (Two marks together end one sentence.)
  const said = phrases.filter((phrase) => phrase.length).flatMap((phrase) => halves(phrase, ids, rows)), apart = said.reduce((sum, phrase) => sum + Math.ceil(phrase.length / rows), 0);
  const cells: Cell[] = [];
  let col = 0, row = 0;
  for (const phrase of said) {
    if (row && (apart <= most || row + phrase.length > rows)) { col += 1; row = 0; }
    phrase.forEach((i, k) => {
      const blank = LETTERS[ids[i]] === " ", next = phrase[k + 1];
      // A mark never stands at the head of a column: the character before it goes over with it. Nor does a blank stand there.
      if (row === rows || row && row === rows - 1 && !isMark(ids[i]) && next !== undefined && isMark(ids[next]) && !blank && LETTERS[ids[next]] !== " ") { col += 1; row = 0; }
      if (blank && !row) return;
      cells.push({ i, col, row });
      row += 1;
    });
  }
  return { cells, count: cells.length ? col + 1 : 0 };
}
