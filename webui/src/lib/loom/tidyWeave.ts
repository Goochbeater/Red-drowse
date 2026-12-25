// Reingold-Tilford contour-profile tidy layout directly over Drowse's authoritative loomTree.
// Adapted from Daughter's weave.ts (contour Reach profile with STEP = 14px, multi-rank fan-out
// for wide sibling groups, horizontal "across" layout on desktop / vertical "down" layout on
// upright phones) with zero duplicate tree state, passage folding for long replies, subtree
// collapsing, and first-differing-word annotations across siblings.

import type { LoomNodeJSON } from "../types";
import { firstDiffWordSplit } from "../simple/wordReplace";

export type LoomRun = "across" | "down";

export interface TidyNode {
  id: string;
  node: LoomNodeJSON;
  parentId: string | null;
  depth: number;
  order: number;
  siblingCount: number;
  onPath: boolean;
  starred: boolean;
  recipeTag: string | null;
  firstDiff: string | null;
  wordCount: number;
  isLong: boolean;
  /** Preview lines shown in close/mid LOD when folded. */
  previewHead: string;
  previewTail: string | null;
  meanLogprob: number | null;
  /** Number of hidden descendants if this subtree is collapsed. */
  hiddenCount: number;
  /** Card top-left corner and dimensions in world coordinates. */
  x: number;
  y: number;
  w: number;
  h: number;
  /** Thread entry/exit anchors and child fork point in world coordinates. */
  inX: number;
  inY: number;
  outX: number;
  outY: number;
  forkX: number | null;
  forkY: number | null;
  lead: number;
  kids: TidyNode[];
}

export interface TidyLayout {
  run: LoomRun;
  nodes: TidyNode[];
  byId: Map<string, TidyNode>;
  bounds: { minX: number; minY: number; maxX: number; maxY: number };
  maxDepth: number;
}

export interface TidyOptions {
  nodes: ReadonlyMap<string, LoomNodeJSON>;
  childrenOf: ReadonlyMap<string, readonly string[]>;
  rootId: string | null;
  activePath: readonly string[];
  run: LoomRun;
  collapsedIds?: ReadonlySet<string>;
  expandedLongIds?: ReadonlySet<string>;
  /** Max number of staggered ranks when a parent has many direct children. */
  ranks?: number;
}

const STEP = 14;
const BESIDE = 8;
const RANK_GAP = 32;

class Reach {
  private lo: number[] = [];
  private hi: number[] = [];

  cover(from: number, to: number, lo: number, hi: number): void {
    const start = Math.max(0, Math.floor(from / STEP));
    const end = Math.max(start, Math.ceil(to / STEP));
    for (let n = start; n <= end; n += 1) {
      this.lo[n] = this.lo[n] === undefined ? lo : Math.min(this.lo[n], lo);
      this.hi[n] = this.hi[n] === undefined ? hi : Math.max(this.hi[n], hi);
    }
  }

  past(other: Reach, room: number): number {
    let by = -Infinity;
    for (let n = 0; n < other.lo.length; n += 1) {
      const lo = other.lo[n];
      if (lo !== undefined && this.hi[n] !== undefined) {
        by = Math.max(by, this.hi[n] - lo + room);
      }
    }
    return by === -Infinity ? 0 : by;
  }

  take(other: Reach, by: number): void {
    for (let n = 0; n < other.lo.length; n += 1) {
      const lo = other.lo[n];
      const hi = other.hi[n];
      if (lo === undefined || hi === undefined) continue;
      this.lo[n] = this.lo[n] === undefined ? lo + by : Math.min(this.lo[n], lo + by);
      this.hi[n] = this.hi[n] === undefined ? hi + by : Math.max(this.hi[n], hi + by);
    }
  }
}

function summarizeText(text: string, expanded: boolean): {
  wordCount: number;
  isLong: boolean;
  previewHead: string;
  previewTail: string | null;
  approxLines: number;
} {
  const clean = text.replace(/\s+/g, " ").trim();
  if (!clean) {
    return { wordCount: 0, isLong: false, previewHead: "(empty)", previewTail: null, approxLines: 1 };
  }
  const words = clean.split(" ");
  const wordCount = words.length;
  const isLong = clean.length > 220;
  if (!isLong || expanded) {
    const approxLines = Math.min(expanded ? 14 : 5, Math.max(1, Math.ceil(clean.length / 36)));
    return { wordCount, isLong, previewHead: clean, previewTail: null, approxLines };
  }
  const head = words.slice(0, 22).join(" ");
  const tail = words.slice(-10).join(" ");
  return { wordCount, isLong: true, previewHead: head, previewTail: tail, approxLines: 4 };
}

function countDescendants(
  id: string,
  childrenOf: ReadonlyMap<string, readonly string[]>,
  nodes: ReadonlyMap<string, LoomNodeJSON>,
): number {
  let total = 0;
  const stack = [...(childrenOf.get(id) ?? [])];
  const seen = new Set<string>([id]);
  while (stack.length > 0) {
    const cur = stack.pop()!;
    if (seen.has(cur) || !nodes.has(cur)) continue;
    seen.add(cur);
    total += 1;
    const kids = childrenOf.get(cur);
    if (kids) stack.push(...kids);
  }
  return total;
}

function extractFirstDiffWord(text: string, refText: string): string | null {
  const split = firstDiffWordSplit(text.trim(), refText.trim());
  if (split.same || !split.restA.trim()) return null;
  const match = split.restA.trim().match(/^(\S+(?:\s+\S+)?)/);
  return match ? match[1] : null;
}

export function buildTidyLoom(options: TidyOptions): TidyLayout {
  const {
    nodes,
    childrenOf,
    rootId,
    activePath,
    run,
    collapsedIds = new Set<string>(),
    expandedLongIds = new Set<string>(),
    ranks = 3,
  } = options;
  const across = run === "across";
  const pathSet = new Set(activePath);
  const all: TidyNode[] = [];
  const byId = new Map<string, TidyNode>();

  if (!rootId || !nodes.has(rootId)) {
    return { run, nodes: [], byId, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, maxDepth: 0 };
  }

  // Skip the synthetic empty system root: start from its children if root is an empty system node.
  const rootNode = nodes.get(rootId)!;
  const skipRoot = rootNode.parent_id === null && rootNode.role === "system" && !rootNode.text.trim();
  const topIds = skipRoot ? (childrenOf.get(rootId) ?? []) : [rootId];

  const shape = new Map<TidyNode, { main: number; cross: number; from: number }>();
  let maxDepth = 0;

  function gather(id: string, parentId: string | null, depth: number, order: number, siblingCount: number, refSiblingText: string | null): TidyNode | null {
    const raw = nodes.get(id);
    if (!raw) return null;
    maxDepth = Math.max(maxDepth, depth);
    const collapsed = collapsedIds.has(id);
    const expanded = expandedLongIds.has(id);
    const summary = summarizeText(raw.text, expanded);
    const rawKids = (childrenOf.get(id) ?? []).filter((cid) => nodes.has(cid));
    const hiddenCount = collapsed ? countDescendants(id, childrenOf, nodes) : 0;

    // Card dimensions scaled cleanly to role & content.
    const w = across
      ? (raw.role === "user" ? Math.min(248, Math.max(150, summary.previewHead.length * 6.5 + 36)) : 272)
      : (raw.role === "user" ? 228 : 260);
    const headerH = raw.applied_steering?.trim() || raw.starred || refSiblingText ? 26 : 16;
    const bodyH = summary.approxLines * 19 + (summary.previewTail ? 24 : 0);
    const h = Math.max(54, Math.min(expanded ? 320 : 148, headerH + bodyH + 22));

    const recipeTag = raw.applied_steering?.trim() || raw.recipe?.steering?.trim() || null;
    const firstDiff = refSiblingText && order > 0 ? extractFirstDiffWord(raw.text, refSiblingText) : null;

    const item: TidyNode = {
      id,
      node: raw,
      parentId,
      depth,
      order,
      siblingCount,
      onPath: pathSet.has(id),
      starred: Boolean(raw.starred),
      recipeTag,
      firstDiff,
      wordCount: summary.wordCount,
      isLong: summary.isLong,
      previewHead: summary.previewHead,
      previewTail: summary.previewTail,
      meanLogprob: raw.mean_logprob ?? null,
      hiddenCount,
      x: 0,
      y: 0,
      w,
      h,
      inX: 0,
      inY: 0,
      outX: 0,
      outY: 0,
      forkX: null,
      forkY: null,
      lead: 0,
      kids: [],
    };
    all.push(item);
    byId.set(id, item);
    shape.set(item, { main: across ? w : h, cross: across ? h : w, from: 0 });

    if (!collapsed && rawKids.length > 0) {
      const firstKidText = rawKids.length > 1 ? (nodes.get(rawKids[0])?.text ?? null) : null;
      rawKids.forEach((cid, idx) => {
        const kid = gather(cid, id, depth + 1, idx, rawKids.length, firstKidText);
        if (kid) item.kids.push(kid);
      });
    }
    return item;
  }

  const firstTopText = topIds.length > 1 ? (nodes.get(topIds[0])?.text ?? null) : null;
  const roots: TidyNode[] = [];
  topIds.forEach((tid, idx) => {
    const r = gather(tid, null, 0, idx, topIds.length, firstTopText);
    if (r) roots.push(r);
  });
  if (roots.length === 0) {
    return { run, nodes: [], byId, bounds: { minX: 0, minY: 0, maxX: 0, maxY: 0 }, maxDepth: 0 };
  }

  const ranked = (count: number) => Math.max(1, Math.min(ranks, Math.ceil(count / BESIDE)));
  const spread = (count: number) =>
    across
      ? (count === 1 ? 52 : 64 + Math.min(140, count * 8))
      : (count === 1 ? 44 : 56 + Math.min(110, count * 7));

  // Pass 1: assign main-axis positions (with multi-rank staggering for wide sibling fan-outs).
  function layoutMain(kids: readonly TidyNode[], from: number): void {
    const deep = ranked(kids.length);
    const begins = [0];
    for (let r = 0; r < deep; r += 1) {
      const maxInRank = Math.max(
        0,
        ...kids.filter((_, idx) => idx % deep === r).map((k) => shape.get(k)!.main),
      );
      begins.push(begins[r] + maxInRank + RANK_GAP);
    }
    kids.forEach((kid, idx) => {
      kid.lead = begins[idx % deep];
    });
    const past = from + begins[deep] - RANK_GAP;
    for (const kid of kids) {
      const own = shape.get(kid)!;
      own.from = from + kid.lead;
      if (kid.kids.length > 0) {
        const nextBase = deep > 1 ? past : own.from + own.main;
        layoutMain(kid.kids, nextBase + spread(kid.kids.length));
      }
    }
  }

  // Pass 2: assign cross-axis offsets using Reingold-Tilford contour profiles.
  const aside = new Map<TidyNode, number>();
  const crossGap = across ? 18 : 22;

  function placeCross(item: TidyNode): Reach {
    const own = shape.get(item)!;
    const reach = new Reach();
    const half = own.cross / 2;
    if (item.kids.length > 0) {
      const merged = new Reach();
      const offsets: number[] = [];
      item.kids.forEach((kid, idx) => {
        const sub = placeCross(kid);
        const shift = idx === 0 ? 0 : merged.past(sub, crossGap);
        offsets.push(shift);
        merged.take(sub, shift);
      });
      const center = (offsets[0] + offsets[offsets.length - 1]) / 2;
      const delta = -center;
      item.kids.forEach((kid, idx) => aside.set(kid, offsets[idx] + delta));
      reach.take(merged, delta);
      const kidBegin = shape.get(item.kids[0])!.from - item.kids[0].lead;
      const gap = spread(item.kids.length);
      reach.cover(kidBegin - gap * 0.5, kidBegin, offsets[0] + delta, offsets[offsets.length - 1] + delta);
    }
    reach.cover(own.from, own.from + own.main, -half, half);
    if (item.lead > 0) {
      reach.cover(own.from - item.lead, own.from, -4, 4);
    }
    return reach;
  }

  layoutMain(roots, 0);
  const forestReach = new Reach();
  let activeRootCross = 0;
  roots.forEach((root, idx) => {
    const sub = placeCross(root);
    const shift = idx === 0 ? 0 : forestReach.past(sub, across ? 56 : 64);
    aside.set(root, shift);
    forestReach.take(sub, shift);
    if (root.onPath) activeRootCross = shift;
  });

  // Pass 3: resolve absolute (x, y) coordinates centered on the active root.
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;

  function commit(item: TidyNode, parentCross: number): void {
    const own = shape.get(item)!;
    const c = parentCross + (aside.get(item) ?? 0);
    if (across) {
      item.x = own.from;
      item.y = c - item.h / 2;
      item.inX = item.x;
      item.inY = c;
      item.outX = item.x + item.w;
      item.outY = c;
      if (item.kids.length > 0) {
        const firstKidStart = shape.get(item.kids[0])!.from - item.kids[0].lead;
        item.forkX = Math.max(item.outX + 12, firstKidStart - spread(item.kids.length) * 0.55);
        item.forkY = c;
      }
    } else {
      item.x = c - item.w / 2;
      item.y = own.from;
      item.inX = c;
      item.inY = item.y;
      item.outX = c;
      item.outY = item.y + item.h;
      if (item.kids.length > 0) {
        const firstKidStart = shape.get(item.kids[0])!.from - item.kids[0].lead;
        item.forkX = c;
        item.forkY = Math.max(item.outY + 12, firstKidStart - spread(item.kids.length) * 0.55);
      }
    }
    minX = Math.min(minX, item.x);
    minY = Math.min(minY, item.y);
    maxX = Math.max(maxX, item.x + item.w);
    maxY = Math.max(maxY, item.y + item.h);
    for (const kid of item.kids) commit(kid, c);
  }

  for (const root of roots) commit(root, -activeRootCross);

  return {
    run,
    nodes: all,
    byId,
    bounds: {
      minX: Number.isFinite(minX) ? minX : 0,
      minY: Number.isFinite(minY) ? minY : 0,
      maxX: Number.isFinite(maxX) ? maxX : 0,
      maxY: Number.isFinite(maxY) ? maxY : 0,
    },
    maxDepth,
  };
}
