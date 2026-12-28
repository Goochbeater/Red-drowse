// The lines over the lens grid that show what led to a box, store-free. A unit stands at the right end of the cell it
// fired in, and the cell's words and numbers make room for it. What it gave goes up along that end beside what others gave, as wide as its share of the
// box's logit, and what attention brought comes across just under the row of the neuron that fetched it, from the column
// it was read in. Only the strongest are drawn, for a cell has room for a few marks beside its word.
import type { Circuit, CircuitNode } from "./circuit";
import { looksOf } from "./simple/circuitMap";

export interface Frame {
  col: number;
  row: number;
  /** The row a layer stands in, from the top. */
  rowOf: (layer: number) => number;
  /** How wide a mark is, in px. */
  mark: number;
  /** How wide a line is that is all of it, in px. */
  full: number;
}
/** A place on the grid, and the layer whose color a line has there; gold where a synthetic neuron stands. */
export interface End { x: number; y: number; layer: number; gold: boolean }
export interface Strand { key: string; /** The units whose doing it is. */ of: readonly string[]; path: string; wide: number; from: End; to: End; against: boolean }
export interface Stand { key: string; node: CircuitNode; x: number; y: number; against: boolean }

export const unitKey = ({ unit, position }: Pick<CircuitNode, "unit" | "position">): string => `${unit}@${position}`;
/** The thinnest line, the room between two, and the marks a cell has room for. */
const LEAST = 0.8, GAP = 0.2, BESIDE = 3;

/** The first room of `wide` that no other line has over the same stretch. */
function room(taken: { from: number; to: number; at: number; wide: number }[], from: number, to: number, wide: number): number {
  let at = 0;
  for (const other of taken.filter((one) => one.from < to && one.to > from).sort((a, b) => a.at - b.at)) if (at + wide + GAP > other.at && at < other.at + other.wide + GAP) at = other.at + other.wide + GAP;
  taken.push({ from, to, at, wide });
  return at;
}

/** `most`: units drawn, of those that gave `least` of it or more; `also`: one that is drawn whatever it gave. */
export function traceOver({ box, nodes, links }: Circuit, { col, row, rowOf, mark, full }: Frame, { least = 0.02, most = 14, also = null }: { least?: number; most?: number; also?: string | null } = {}): { strands: Strand[]; stands: Stand[] } {
  const all = Math.max(Math.abs(box.above), ...nodes.map(({ flow }) => Math.abs(flow)), 1e-6), wide = (flow: number): number => Math.max(LEAST, Math.min(1, Math.abs(flow) / all) * full);
  const edge = (position: number): number => (position + 1) * col - 2 - mark / 2, middle = (layer: number): number => (rowOf(layer) + 0.5) * row, under = (layer: number): number => (rowOf(layer) + 1) * row - 0.5;
  const cells = new Map<string, number>(), stands: (Stand | null)[] = nodes.map(() => null);
  let many = 0;
  for (const i of nodes.map((_, i) => i).sort((a, b) => Math.abs(nodes[b].flow) - Math.abs(nodes[a].flow))) {
    const node = nodes[i], key = unitKey(node), cell = `${node.position}|${rowOf(node.layer)}`, before = cells.get(cell) ?? 0;
    if (key !== also && (many >= most || before >= BESIDE || Math.abs(node.flow) / all < least)) continue;
    many += 1; cells.set(cell, before + 1);
    stands[i] = { key, node, x: edge(node.position) - before * (mark + 1), y: middle(node.layer), against: node.flow < 0 };
  }
  const strands: Strand[] = [];

  // ---- up along a column's edge: to the box, to another unit there, or to where attention read it for a word farther on
  const ups = links.flatMap(({ from, to, flow }) => {
    const own = stands[from], other = to < 0 ? null : stands[to];
    if (!own || (to >= 0 && !other) || (to >= 0 && Math.abs(flow) / all < least * 0.75)) return [];
    const here = other ? other.node.position === own.node.position : box.position === own.node.position, end = other ? (here ? other.y : under(other.node.layer)) : middle(box.layer);
    return (!other && !here) || own.y - end < 1 ? [] : [{ own, other, end, wide: wide(flow), flow, layer: other?.node.layer ?? box.layer }];
  });
  const lanes = new Map<number, typeof ups>();
  for (const up of ups) lanes.set(up.own.node.position, [...(lanes.get(up.own.node.position) ?? []), up]);
  for (const [position, list] of lanes) {
    const taken: Parameters<typeof room>[0] = [], placed = list.sort((a, b) => a.end - b.end || b.own.y - a.own.y).map((up) => ({ up, at: room(taken, up.end, up.own.y, up.wide) })), total = Math.max(...taken.map(({ at, wide: own }) => at + own));
    for (const { up: { own, other, end, wide: thick, flow, layer }, at } of placed) {
      const x = edge(position) + at + thick / 2 - total / 2, turn = Math.min(5, x - own.x);
      strands.push({
        key: `${own.key}>${other?.key ?? ""}`, of: other ? [own.key, other.key] : [own.key], wide: thick, against: flow < 0,
        path: turn > 1 ? `M${own.x.toFixed(1)} ${own.y.toFixed(1)}H${(x - turn).toFixed(1)}Q${x.toFixed(1)} ${own.y.toFixed(1)} ${x.toFixed(1)} ${(own.y - turn).toFixed(1)}V${end.toFixed(1)}` : `M${x.toFixed(1)} ${own.y.toFixed(1)}V${end.toFixed(1)}`,
        from: { x, y: own.y, layer: own.node.layer, gold: own.node.fitted }, to: { x, y: end, layer, gold: false },
      });
    }
  }

  // ---- across, from the word that was read to the unit that read it
  const rows = new Map<number, Parameters<typeof room>[0]>();
  for (const own of stands) {
    if (!own || own.node.kind === "mlp") continue;
    for (const { position, flow } of looksOf(own.node)) {
      if (position >= own.node.position || Math.abs(flow) / all < least / 2) continue;
      const line = rowOf(own.node.layer), taken = rows.get(line) ?? [], thick = wide(flow), x = edge(position), y = under(own.node.layer) + thick / 2 + room(taken, x, own.x, thick), turn = Math.min(4, col / 4);
      rows.set(line, taken);
      const fed = ups.filter(({ own: { node }, other }) => other === own && node.position === position).map(({ own: { key } }) => key), layer = Math.max(0, own.node.layer - 1);
      strands.push({
        key: `${own.key}<${position}`, of: [own.key, ...fed], wide: thick, against: flow < 0,
        path: `M${x.toFixed(1)} ${(y + turn).toFixed(1)}Q${x.toFixed(1)} ${y.toFixed(1)} ${(x + turn).toFixed(1)} ${y.toFixed(1)}H${(own.x - turn * 2.5).toFixed(1)}C${(own.x - turn).toFixed(1)} ${y.toFixed(1)} ${(own.x - turn).toFixed(1)} ${own.y.toFixed(1)} ${own.x.toFixed(1)} ${own.y.toFixed(1)}`,
        from: { x, y, layer, gold: false }, to: { x: own.x, y, layer: own.node.layer, gold: own.node.fitted },
      });
    }
  }
  return { strands, stands: stands.filter((one) => one !== null) };
}

export const cellKey = (position: number, line: number): string => `${position}|${line}`;
/** The room the marks and the lines beside them take at the right end of each cell, in px. */
export function roomOver({ strands, stands }: { strands: readonly Strand[]; stands: readonly Stand[] }, { col, row, rowOf, mark }: Frame): Map<string, number> {
  const rooms = new Map<string, number>(), many = new Map<string, number>(), take = (key: string, px: number): void => { rooms.set(key, Math.max(rooms.get(key) ?? 0, px)); };
  for (const { from, to } of strands) if (from.x === to.x) for (let line = Math.floor(to.y / row); line <= Math.floor(from.y / row); line += 1) take(cellKey(Math.floor(from.x / col), line), mark + 3);
  for (const { node: { position, layer } } of stands) { const key = cellKey(position, rowOf(layer)), count = (many.get(key) ?? 0) + 1; many.set(key, count); take(key, count * (mark + 1) + 3); }
  return rooms;
}
