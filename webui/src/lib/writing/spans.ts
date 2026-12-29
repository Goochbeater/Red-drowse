// A text that someone and the model write together, as stretches by one hand each. The model's stretches keep the tokens
// they were written in for as long as nothing before them changes: a reading of a word is only true after the words it was
// written after. An edit therefore leaves everything before it as it was, and what stands behind it is the same words
// without readings.
import type { GraftPiece } from "../runtime/contracts";
import type { ChatTurn, TokenScore } from "../types";

export interface Span {
  by: "you" | "model";
  text: string;
  /** The tokens it was written in, where they can be read. */
  tokens: readonly TokenScore[] | null;
  /** The turn it is of, and that turn's node, while it begins where that does. */
  turn: number | null;
  node: string | null;
}

const said = (tokens: readonly TokenScore[]): string => { let text = ""; for (const token of tokens) text += token.text; return text; };
export const textOf = (spans: readonly Span[]): string => { let text = ""; for (const span of spans) text += span.text; return text; };

const made = new WeakMap<ChatTurn, { tokens: ChatTurn["tokens"]; many: number; span: Span }>();
/** The turns of a text that is kept, a stretch each. (One that is as it was is the same one again. What the app itself says between them isn't of the text.) */
export function written(turns: readonly ChatTurn[]): Span[] {
  return turns.flatMap((turn, i) => {
    if (turn.role !== "assistant" && turn.role !== "user") return [];
    const text = turn.text ?? "", { tokens } = turn, many = tokens?.length ?? 0, had = made.get(turn), node = turn.nodeId ?? null;
    if (had && had.tokens === tokens && had.many === many && had.span.text === text && had.span.turn === i && had.span.node === node) return had.span;
    const span: Span = { by: turn.role === "assistant" ? "model" : "you", text, tokens: turn.role === "assistant" && turn.generated !== false && many && said(tokens!) === text ? tokens!.slice() : null, turn: i, node };
    made.set(turn, { tokens, many, span });
    return span;
  });
}

const high = (text: string, at: number): boolean => at > 0 && /[\uD800-\uDBFF]/.test(text[at - 1]);
/** What was changed between two texts: from where to where in the old one, and what stands there now. */
export function changed(was: string, now: string): { from: number; to: number; put: string } {
  const most = Math.min(was.length, now.length);
  let from = 0, end = 0;
  while (from < most && was[from] === now[from]) from += 1;
  if (high(was, from)) from -= 1;
  while (end < most - from && was[was.length - 1 - end] === now[now.length - 1 - end]) end += 1;
  if (end && high(was, was.length - end)) end -= 1;
  return { from, to: was.length - end, put: now.slice(from, now.length - end) };
}

/** Put a stretch after the others: into the last one where that is by the same hand and neither can be read. */
function add(spans: Span[], span: Span): void {
  if (!span.text) return;
  const last = spans.at(-1);
  if (last && last.by === span.by && !last.tokens && !span.tokens) spans[spans.length - 1] = { ...last, text: last.text + span.text };
  else spans.push(span);
}

/** Where one stretch or token ends and the next begins. */
function edges(spans: readonly Span[]): Set<number> {
  const out = new Set<number>([0]);
  let at = 0;
  for (const { text, tokens } of spans) { let own = at; for (const token of tokens ?? []) out.add(own += token.text.length); out.add(at += text.length); }
  return out;
}
/** The same change, told as one between two tokens where it can be: " red" was put before " moon", and not "red " into it. */
function between(spans: readonly Span[], was: string, change: ReturnType<typeof changed>): ReturnType<typeof changed> {
  const { from, to, put } = change;
  if (put && to > from) return change;
  const at = edges(spans), all = put || was.slice(from, to);
  for (let back = 0; back <= Math.min(all.length, from, 64) && was.slice(from - back, from) === all.slice(all.length - back); back += 1) if (at.has(from - back)) return { from: from - back, to: to - back, put: put && all.slice(all.length - back) + all.slice(0, all.length - back) };
  return change;
}

/** The stretches once `now` stands where `was` stood. */
export function rewritten(spans: readonly Span[], was: string, now: string): Span[] {
  const { from, to, put } = between(spans, was, changed(was, now)), out: Span[] = [], yours = (text: string): Span => ({ by: "you", text, tokens: null, turn: null, node: null });
  let at = 0;
  for (const span of spans) {
    const begins = at, ends = at += span.text.length;
    if (ends <= from) { out.push(span); continue; }
    if (begins >= from) break;
    // (A token that was cut into is no longer the model's: what is left of it goes with what was put there.)
    if (span.tokens) {
      let n = 0, stop = begins;
      while (n < span.tokens.length && stop + span.tokens[n].text.length <= from) stop += span.tokens[n++].text.length;
      if (n) out.push({ ...span, tokens: span.tokens.slice(0, n), text: span.text.slice(0, stop - begins) });
      add(out, yours(span.text.slice(stop - begins, from - begins)));
    } else out.push({ ...span, text: span.text.slice(0, from - begins) });
    break;
  }
  add(out, yours(put));
  at = 0;
  for (const span of spans) {
    const begins = at, ends = at += span.text.length;
    if (ends > to) add(out, { by: span.by, text: span.text.slice(Math.max(0, to - begins)), tokens: null, turn: null, node: null });
  }
  return out;
}

/** What has to be done to the tree for the text to be kept as it stands. */
export type Keep =
  | { do: "nothing" }
  /** All of it is there already, ending here. */
  | { do: "go"; to: string }
  /** What was typed last goes on being typed. */
  | { do: "edit"; node: string; text: string }
  | { do: "graft"; under: string; pieces: GraftPiece[] };

/** `kept`: the text as it is in the tree. `loose`: nothing goes on from this node, and nobody but the one who types has written it. */
export function keeping(spans: readonly Span[], kept: readonly Span[], root: string, loose: (node: string) => boolean): Keep {
  let i = 0, under = root;
  while (i < spans.length && i < kept.length && spans[i].node && spans[i].node === kept[i].node && spans[i].text === kept[i].text) { under = spans[i].node!; i += 1; }
  const rest = spans.slice(i);
  if (!rest.length) return i === kept.length ? { do: "nothing" } : { do: "go", to: under };
  const [first] = rest, own = i === kept.length - 1 ? kept[i].node : null;
  if (own && rest.length === 1 && first.by === "you" && loose(own)) return { do: "edit", node: own, text: first.text };
  return { do: "graft", under, pieces: rest.map((span, n): GraftPiece => (n === 0 && span.tokens && span.node ? { of: span.node, tokens: span.tokens.length } : { role: span.by === "you" ? "user" : "assistant", text: span.text })) };
}

/** Where the model goes on: after the last word. (Its own next word brings the space before it, and with one there already it can't find it.) */
export const ready = (text: string): string => text.replace(/[ \t]+$/, "");
