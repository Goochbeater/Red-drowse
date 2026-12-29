// How an answer came about, as a map: its words side by side, and over each the model's layers, the first at the bottom. A
// word is a stream that goes up through them. Beside it, each where its layer is, stand the neurons that pushed for it. What
// one gave goes along with the stream from there on and is as wide, all the way, as its share: what the model worked out at
// this word joins from the right, what attention brought from an earlier one from the left, along a thread from that word.
// Free of stores and components, so that it can be tested by itself. Up is less, as on the page.
import { brief } from "../brief";
import type { Circuit, CircuitNode } from "../circuit";
import { bezier, clamp, type Point } from "../river/courses";

/** How wide the stream of a word is at its end, in px: all that raised it over an average one. */
export const FULL = 17;
/** The narrowest a stream may be and still be seen. */
const LEAST = 1.2;
/** Less than this share of a word isn't drawn by itself. */
export const TOLD = 0.045;
/** Between the last layer and the word, and between the first and what was read. */
export const HEAD = 46, FOOT = 26;
const SIZE = 11.5, GAP = 9, NEAR = 46;
/** How wide the name beside a mark is at most, where nothing else is asked for. */
const NAMED = 196;
/** Two of the lens's words over each other are at least this far apart. */
const APART = 25;

/** What the shares of a word are taken of: how far it stands above an average word. An unlikely one stands hardly above it, or under it, and then it is all that raised it: no part of a word is more than the whole of it. */
export function wholeOf(trace: Pick<Circuit, "box" | "nodes" | "links"> | null | undefined): number {
  if (!trace) return 1;
  let raised = 0, most = 1e-6;
  for (const node of trace.nodes) { raised += Math.max(0, node.direct); most = Math.max(most, Math.abs(node.flow), ...looksOf(node).map(({ flow }) => flow)); }
  for (const { flow } of trace.links) most = Math.max(most, Math.abs(flow));
  return Math.max(most, raised, trace.box.above);
}

/** What the lens read at a layer: the first of those at which it was this word. */
export interface Box { layer: number; id: number; text: string; p: number }
export interface Column { /** Where in the text: what is read there, and the word that was written from it. */ position: number; read: string; word: string; id: number; trace: Circuit | null; boxes: readonly Box[] }
/** The question's own words, where they stand in its bubble. */
export interface Asked { words: readonly { position: number; x: number; y: number; w: number }[]; w: number; h: number }
/** The box that is open, with what led to it. (`layer` null: the word itself.) */
export interface Open { position: number; layer: number | null; id: number | null; text: string; trace: Circuit | null }
export interface Measures { word: (text: string) => number; read: (text: string) => number; box: (text: string) => number; name: (text: string) => number }

export interface Stand { key: string; node: CircuitNode; x: number; y: number; size: number; side: -1 | 1; /** Of all that raised the word. */ share: number; /** It held the word back. */ against: boolean; name: { x: number; y: number; w: number; text: string } | null }
export interface Thread { key: string; kind: "trunk" | "past" | "strand" | "look" | "link"; points: readonly Point[]; half: number; from: number; to: number; gold: { from: number; to: number; deep: number } | null; /** The stands it belongs to; none for a word's own stream. */ of: readonly string[]; /** The word it is of, and the one it comes from (-1: from the question). */ position: number; since: number; share: number }
export interface Bead extends Box { key: string; position: number; x: number; y: number; w: number; open: boolean }
export interface Laid {
  columns: readonly { position: number; x: number; left: number; right: number }[];
  stands: readonly Stand[]; threads: readonly Thread[]; beads: readonly Bead[];
  /** Where the bubble's corner is. */
  asked: { x: number; y: number } | null;
  left: number; right: number; top: number; bottom: number;
}

export const standKey = (node: { unit: string; position: number }): string => `${node.unit}@${node.position}`;
/** Up the side of a stream: from one place to another over it, upright at both ends. */
export function rises(a: Point, b: Point, bend = 0.5): Point[] { const h = b[1] - a[1]; return bezier(a, [a[0], a[1] + h * bend], [b[0], b[1] - h * bend], b, 18); }

export interface MapInput { columns: readonly Column[]; asked: Asked | null; open: Open | null; layers: number; /** How high a layer is, in px. */ row: number; measure: Measures; /** What a unit is called, where that is to be told. */ name: (node: CircuitNode) => string; /** Units told of beside a word, and named beside an open one. */ most?: number; named?: number; /** How wide a name may be, in px. */ wide?: number; /** How far the question stands from the first word, in px. */ apart?: number }

export function layMap({ columns, asked, open, layers, row, measure, name, most = 5, named = 5, wide: broad = NAMED, apart = 40 }: MapInput): Laid {
  const top = -layers * row, y = (layer: number): number => -(layer + 0.5) * row, depth = (layer: number): number => layer / Math.max(1, layers - 1);
  // Rows: 0 is what is read, 1 to `layers` the layers, the last two the word.
  const rows = layers + 3, rowsOf = (from: number, to: number): [number, number] => [clamp(Math.floor(-from / row) + 1, 0, rows - 1), clamp(Math.floor(-to / row) + 1, 0, rows - 1)];
  const deep = open?.trace ?? null, shut = open !== null;

  interface Draft { column: Column; left: number[]; right: number[]; trunk: number; end: number; own: boolean; lanes: { node: CircuitNode; share: number; off: number; wide: number; side: -1 | 1 }[]; stands: { node: CircuitNode; share: number; side: -1 | 1; dx: number; y: number; against: boolean; name: { dx: number; w: number; text: string } | null }[]; beads: Box[] }
  const drafts = columns.map((column): Draft => {
    const own = open?.position === column.position, box = own ? open : null, trace = own ? deep ?? (open!.layer === null ? column.trace : null) : shut ? null : column.trace;
    const above = wholeOf(trace), end = box && box.layer !== null ? y(box.layer) + 10 : top - HEAD + 15;
    const told = (trace?.nodes ?? []).filter(({ position, direct }) => position === column.position && direct / above >= TOLD).sort((a, b) => b.direct - a.direct).slice(0, own ? 14 : most);
    const lanes = told.map((node) => ({ node, share: node.direct / above, side: (node.kind === "mlp" ? 1 : -1) as -1 | 1, wide: Math.max(LEAST, (FULL * node.direct) / above), off: 0 }));
    const rest = trace ? clamp(1 - lanes.reduce((sum, { share }) => sum + share, 0), 0.1, 1) : 1, trunk = trace ? Math.max(LEAST, FULL * rest) : FULL * (shut && !own ? 0.2 : 0.5);
    // One that joins higher up runs further out: none crosses another.
    for (const side of [-1, 1] as const) { let out = trunk / 2; for (const lane of lanes.filter((one) => one.side === side).sort((a, b) => a.node.layer - b.node.layer || b.share - a.share)) { lane.off = side * (out + lane.wide / 2); out += lane.wide; } }
    const left = new Array<number>(rows).fill(trunk / 2 + 5), right = new Array<number>(rows).fill(trunk / 2 + 5);
    for (const { node, side, off, wide } of lanes) for (let r = node.layer + 1; r < rows; r += 1) { const list = side < 0 ? left : right; list[r] = Math.max(list[r], Math.abs(off) + wide / 2 + 5); }
    // (Room for what most words have, so that nothing moves over once it is there.)
    if (!shut) for (let r = Math.round(layers * 0.62); r <= layers; r += 1) { left[r] = Math.max(left[r], 14); right[r] = Math.max(right[r], 14); }
    const take = (from: number, to: number, l: number, r: number): void => { const [a, b] = rowsOf(from, to); for (let i = a; i <= b; i += 1) { left[i] = Math.max(left[i], l); right[i] = Math.max(right[i], r); } };
    const word = measure.word(column.word) / 2 + 9, read = measure.read(column.read) / 2 + 7;
    take(top - HEAD + 14, top - HEAD - 14, word, word);
    take(FOOT + 8, FOOT - 8, read, read);
    // (The one that is open comes first, then the one the lens was surest of: what stands too near to it is left out.)
    const beads: Box[] = box && box.layer !== null ? [{ layer: box.layer, id: box.id ?? -1, text: box.text, p: 1 }] : [];
    for (const one of [...column.boxes].sort((a, b) => b.p - a.p)) if (beads.every(({ layer }) => Math.abs(layer - one.layer) * row >= APART) && y(one.layer) - top > 4) beads.push(one);
    for (const bead of beads) { const half = measure.box(bead.text) / 2 + 3; take(y(bead.layer) + 9, y(bead.layer) - 9, half, half); }
    return { column, left, right, trunk, end, own, lanes, stands: [], beads };
  });

  // What stands beside them: an open box has all that led to it, wherever that is; otherwise each word has its own.
  const at = new Map(drafts.map((draft) => [draft.column.position, draft])), far: CircuitNode[] = [];
  for (const draft of drafts) for (const { node, share, side } of draft.lanes) draft.stands.push({ node, share, side, dx: 0, y: y(node.layer), against: false, name: null });
  if (open && deep) {
    const above = wholeOf(deep), seen = new Set(drafts.flatMap(({ stands }) => stands.map(({ node }) => standKey(node))));
    for (const node of deep.nodes) {
      if (seen.has(standKey(node))) continue;
      const draft = at.get(node.position), against = node.flow < 0, share = Math.abs(node.flow) / above;
      if (share < (against ? TOLD : TOLD * 0.5)) continue;
      if (draft) draft.stands.push({ node, share, side: node.kind === "mlp" ? 1 : -1, dx: 0, y: y(node.layer), against, name: null }); else if (!against) far.push(node);
    }
  }
  const sizeOf = (share: number): number => clamp(SIZE * (0.78 + 1.5 * Math.sqrt(share) * 0.6), 9, 17);
  for (const draft of drafts) {
    // (In each row the strongest is named, and stands last: its name lies beyond all of them.)
    const strongest = shut ? draft.stands.filter((one) => !one.against && !draft.stands.some((other) => other !== one && !other.against && other.side === one.side && other.node.layer === one.node.layer && (other.share > one.share || (other.share === one.share && other.node.index < one.node.index)))) : [];
    const naming = new Set(strongest.sort((a, b) => b.share - a.share).slice(0, draft.own ? named : 1));
    for (const side of [-1, 1] as const) { const stood: { at: number; y: number; half: number }[] = []; for (const stand of draft.stands.filter((one) => one.side === side).sort((a, b) => a.node.layer - b.node.layer || Number(naming.has(a)) - Number(naming.has(b)) || b.share - a.share)) {
      const list = side < 0 ? draft.left : draft.right, r = stand.node.layer + 1, half = sizeOf(stand.share) / 2;
      // (Where a layer is less high than they are, those of the next one stand a little further out.)
      let at = list[r] + 7 + half;
      for (let hit = true; hit;) { hit = false; for (const one of stood) if (Math.abs(one.y - stand.y) < one.half + half + 1 && Math.abs(one.at - at) < one.half + half + 3.5) { at = one.at + one.half + half + 4; hit = true; } }
      stood.push({ at, y: stand.y, half });
      stand.dx = side * at;
      list[r] = at + half + 4;
      // (Its name lies over what has stepped back beside it: nothing has to make way.)
      if (naming.has(stand)) { const text = brief(name(stand.node), (some) => measure.name(some) <= broad), w = text === null ? 0 : measure.name(text); stand.name = text === null ? null : { dx: stand.dx + side * (half + 5 + (side < 0 ? w : 0)), w, text }; }
    } }
  }

  // Side by side, as near as what stands in each layer lets them.
  const xs: number[] = [];
  drafts.forEach((draft, i) => { const before = drafts[i - 1]; xs.push(before ? xs[i - 1] + Math.max(NEAR, ...before.right.map((own, r) => own + draft.left[r] + GAP)) : 0); });
  const x = new Map(drafts.map(({ column }, i) => [column.position, xs[i]]));

  // The question stands at their feet, to the left.
  let corner: { x: number; y: number } | null = null;
  const words = new Map<number, Point>(), over = new Map<number, number>();
  if (asked && drafts.length) {
    const bottom = FOOT + 8, [a, b] = rowsOf(bottom, bottom - asked.h), clear = Math.max(...drafts[0].left.slice(a, b + 1));
    corner = { x: -clear - apart - asked.w, y: bottom - asked.h };
    for (const own of asked.words) { words.set(own.position, [corner.x + own.x + own.w / 2, corner.y + own.y]); over.set(own.position, own.w); }
  }

  const stands: Stand[] = [], threads: Thread[] = [], beads: Bead[] = [], placed = new Map<string, Stand>();
  const put = (stand: Stand): void => { stands.push(stand); placed.set(stand.key, stand); };
  drafts.forEach((draft, i) => {
    for (const { node, share, side, dx, y: height, against, name: own } of draft.stands) put({ key: standKey(node), node, share, side, against, x: xs[i] + dx, y: height, size: sizeOf(share), name: own ? { x: xs[i] + own.dx, y: height, w: own.w, text: own.text } : null });
    for (const bead of draft.beads) { const w = measure.box(bead.text); beads.push({ ...bead, key: `${draft.column.position}:${bead.layer}`, position: draft.column.position, x: xs[i] - w / 2, y: y(bead.layer), w, open: draft.own && open!.layer === bead.layer }); }
  });
  if (deep) {
    // Over a word of the question they stand in its own column, as high as their layer is.
    const taken: Point[] = [];
    for (const node of far) {
      const word = words.get(node.position);
      if (!word) continue;
      const share = node.flow / wholeOf(deep), size = sizeOf(share), height = Math.min(y(node.layer), corner!.y - 14);
      let own = word[0];
      while (taken.some(([tx, ty]) => Math.abs(tx - own) < 18 && Math.abs(ty - height) < 16)) own += 19;
      taken.push([own, height]);
      put({ key: standKey(node), node, share, side: 1, against: false, x: own, y: height, size, name: null });
    }
  }

  const goldOf = (node: CircuitNode): number => depth(node.layer), START = FOOT - 12;
  drafts.forEach((draft, i) => {
    const cx = xs[i], position = draft.column.position, whole = top - HEAD + 15;
    threads.push({ key: `t:${position}`, kind: "trunk", points: [[cx, START], [cx, draft.end]], half: draft.trunk / 2, from: 0, to: clamp(-draft.end / -top), gold: null, of: [], position, since: position, share: 1 });
    if (draft.end > whole + 1) threads.push({ key: `p:${position}`, kind: "past", points: [[cx, draft.end - 20], [cx, whole]], half: FULL * 0.22, from: clamp(-draft.end / -top), to: 1, gold: null, of: [], position, since: position, share: 0 });
    for (const { node, off, wide } of draft.lanes) {
      const stand = placed.get(standKey(node))!, lane = cx + off, reach = Math.min(stand.y - draft.end, clamp(Math.abs(stand.x - lane) * 1.3, row * 1.2, row * 3.2)), joins = stand.y - reach;
      threads.push({ key: `s:${stand.key}`, kind: "strand", points: [...rises([stand.x, stand.y], [lane, joins]), [lane, draft.end]], half: wide / 2, from: depth(node.layer), to: 1, gold: node.fitted ? { from: 1, to: 0.3, deep: goldOf(node) } : null, of: [stand.key], position, since: position, share: node.direct });
    }
  });

  // What an attention neuron carries comes from the word it read; and what made a neuron fire, from the ones before it.
  const wholes = new Map<number, number>(), all = deep ? wholeOf(deep) : 0;
  const above = ({ node: { position } }: Stand): number => { let own = all || wholes.get(position); if (!own) wholes.set(position, (own = wholeOf(at.get(position)?.column.trace))); return own; };
  const across = (a: Point, stand: Stand): Point[] => {
    const b: Point = [stand.x, stand.y], d = b[0] - a[0], up = a[1] - b[1];
    // From far below it goes up first, as long as the word's own stream does, and then over; from beside it hangs a little on its way, the more the further that is.
    if (up > row * 3) { const turn = b[1] + clamp(d * 0.36, row * 1.8, Math.min(up, row * 9)); return [...(a[1] - turn > 2 ? [a] : []), ...bezier([a[0], turn], [a[0], b[1] + (turn - b[1]) * 0.2], [b[0] - Math.max(16, d * 0.6), b[1]], b, 34)]; }
    const sag = Math.min(46, 7 + d * 0.035);
    return bezier(a, [a[0] + d * 0.28, a[1] + sag], [b[0] - d * 0.3, b[1] + sag], b, 34);
  };
  /** Side by side up a stream that several go up in. */
  const lanes = new Map<number, number>(), lane = (position: number, wide: number): number => { const own = lanes.get(position) ?? 0; lanes.set(position, own + 1); return (own % 2 ? 1 : -1) * Math.ceil(own / 2) * (wide + 1.6); };
  const told = new Map<string, number>();
  if (deep) for (const { from, to, flow } of deep.links) {
    if (to < 0) continue;
    const a = placed.get(standKey(deep.nodes[from])), b = placed.get(standKey(deep.nodes[to])), share = Math.abs(flow) / all;
    if (!a || !b || flow <= 0 || share < TOLD * 0.35) continue;
    const near = a.node.position === b.node.position;
    if (!near) told.set(`${b.key}<${a.node.position}`, (told.get(`${b.key}<${a.node.position}`) ?? 0) + flow);
    threads.push({ key: `l:${a.key}>${b.key}`, kind: "link", points: near ? rises([a.x, a.y], [b.x, b.y]) : across([a.x, a.y], b), half: Math.max(LEAST, FULL * share) / 2, from: depth(a.node.layer), to: depth(b.node.layer), gold: a.node.fitted || b.node.fitted ? { from: a.node.fitted ? 2 : -1, to: b.node.fitted ? 2 : -1, deep: goldOf(b.node.fitted ? b.node : a.node) } : null, of: [a.key, b.key], position: b.node.position, since: x.has(a.node.position) ? a.node.position : -1, share: flow });
  }
  // (Before one of them is open only the word each read most.)
  for (const stand of stands) if (!stand.against) for (const { position, flow } of shut ? looksOf(stand.node) : looksOf(stand.node).slice(0, 1)) {
    const rest = flow - (told.get(`${stand.key}<${position}`) ?? 0), share = rest / above(stand), column = x.get(position), word = words.get(position);
    if (share < TOLD * 0.5 || (column === undefined && !word)) continue;
    // (Of a word that is open it is told from the word that was read on: up its stream, and across.)
    const from: Point = column === undefined ? [word![0] + lane(position, FULL * share), word![1]] : shut ? [column + lane(position, FULL * share), START] : [column, stand.y + row * 0.9];
    // (Those two ways don't turn into each other, for a line would swing across the words between: one goes out as the other comes.)
    threads.push({ key: `k:${stand.key}<${position}${shut || column === undefined ? "" : "~"}`, kind: "look", points: across(from, stand), half: Math.max(LEAST, FULL * share) / 2, from: depth(Math.max(0, stand.node.layer - 1)), to: depth(stand.node.layer), gold: stand.node.fitted ? { from: 0, to: 3.2, deep: goldOf(stand.node) } : null, of: [stand.key], position: stand.node.position, since: column !== undefined ? position : -1, share: rest });
  }

  // Where two names would lie over each other, or one over a mark or a box, only the stronger one's is told.
  const boxes = [...stands.map(({ key, x: cx, y: cy, size }) => ({ key, left: cx - size / 2 - 2, right: cx + size / 2 + 2, y: cy })), ...beads.filter(({ position }) => position === open?.position).map(({ key, x: left, y: cy, w }) => ({ key, left, right: left + w, y: cy }))], told_: typeof boxes = [];
  for (const stand of [...stands].sort((a, b) => b.share - a.share)) {
    if (!stand.name) continue;
    const own = { key: stand.key, left: stand.name.x - 1, right: stand.name.x + stand.name.w + 1, y: stand.y }, hits = (one: (typeof boxes)[number]): boolean => one.key !== own.key && one.left < own.right && one.right > own.left && Math.abs(one.y - own.y) < 17;
    if (boxes.some(hits) || told_.some(hits)) stand.name = null; else told_.push(own);
  }

  const edge = (draft: Draft | undefined, side: "left" | "right"): number => (draft ? Math.max(...draft[side]) : 0);
  return {
    columns: drafts.map((draft, i) => ({ position: draft.column.position, x: xs[i], left: xs[i] - Math.max(...draft.left), right: xs[i] + Math.max(...draft.right) })),
    stands, threads, beads, asked: corner,
    left: corner ? corner.x : -edge(drafts[0], "left"), right: (xs.at(-1) ?? 0) + edge(drafts.at(-1), "right"), top: top - HEAD - 16, bottom: FOOT + 14,
  };
}

/** What a unit read of each earlier word, with all its looks at that word taken together, most first. */
export function looksOf(node: Pick<CircuitNode, "looks">): { position: number; flow: number; weight: number }[] {
  const all = new Map<number, { position: number; flow: number; weight: number }>();
  for (const { position, flow, weight } of node.looks) { const own = all.get(position); if (own) { own.flow += flow; own.weight += weight; } else all.set(position, { position, flow, weight }); }
  return [...all.values()].sort((a, b) => b.flow - a.flow);
}

/** The boxes of a word at which the lens came to another word and was sure of it: the first layer of each. The one it ends with isn't told again. */
export function turns(cells: readonly Box[], written: number, { sure = 0.3, most = 3, least = 0.3 } = {}): Box[] {
  const runs: { box: Box; last: number }[] = [];
  for (const cell of cells) { const own = runs.at(-1); if (own && own.box.id === cell.id) { own.last = cell.layer; if (cell.p > own.box.p) own.box = { ...own.box, p: cell.p }; } else runs.push({ box: { ...cell }, last: cell.layer }); }
  const from = (cells.length ? cells[cells.length - 1].layer : 0) * least, words = runs.filter(({ box }) => box.p >= sure && box.layer >= from && /[\p{L}\p{N}]/u.test(box.text));
  // (The same word again after another isn't told again.)
  const once = words.filter(({ box }, i) => words.findIndex((one) => one.box.id === box.id) === i), strongest = [...once].sort((a, b) => (b.box.id === written ? 1 : 0) - (a.box.id === written ? 1 : 0) || b.box.p * (1 + b.last - b.box.layer) - a.box.p * (1 + a.last - a.box.layer)).slice(0, most);
  return once.filter((one) => strongest.includes(one)).map(({ box }) => box);
}

export interface Main extends Pick<CircuitNode, "unit" | "kind" | "layer" | "index" | "pole" | "fitted" | "facts" | "looks"> { /** Of all that raised the answer's words. */ share: number; words: readonly { position: number; share: number }[] }
/** The units that did most over all the words traced so far. */
export function mains(columns: readonly Column[], most = 12): Main[] {
  const all = new Map<string, { main: Main & { words: { position: number; share: number }[] } }>();
  let traced = 0;
  for (const { trace, position } of columns) {
    if (!trace) continue;
    traced += 1;
    const above = wholeOf(trace);
    for (const node of trace.nodes) {
      const share = node.direct / above, key = `${node.unit}${node.pole ?? ""}`;
      if (share < TOLD * 0.6) continue;
      const own = all.get(key) ?? { main: { unit: node.unit, kind: node.kind, layer: node.layer, index: node.index, pole: node.pole, fitted: node.fitted, facts: null, looks: [], share: 0, words: [] } };
      own.main.share += share;
      own.main.facts ??= node.facts;
      if (!own.main.words.length || share > Math.max(...own.main.words.map((one) => one.share))) own.main.looks = node.looks;
      own.main.words.push({ position, share });
      all.set(key, own);
    }
  }
  return [...all.values()].map(({ main }) => ({ ...main, share: main.share / Math.max(1, traced), words: [...main.words].sort((a, b) => b.share - a.share) })).sort((a, b) => b.share - a.share).slice(0, most);
}
