// Where the words of a petal can stand: inside its own edge as the screen has it, and clear of the petals that lie over it.
export interface Box { l: number; t: number; r: number; b: number }
/** An edge that goes round (x, y, x, y ...), and what it covers. */
export interface Edged { edge: Float64Array; box: Box }
/** Places along what is written. */
export type Places = readonly (readonly [number, number])[];
/** How far words stay from their own petal's edge, and from that of another that lies over it. */
const KEEP = 5, CLEAR = 7;
/** How much smaller they are drawn to stay on a petal that bends away, at the most; and to find room beside another. */
const LEAST = 0.7, SMALLER = [1, 0.9, 0.8];

export function within(edge: Float64Array, { l, t, r, b }: Box, x: number, y: number) {
  if (x < l || x > r || y < t || y > b) return false;
  let inside = false;
  for (let i = 0, j = edge.length - 2; i < edge.length; j = i, i += 2) if (edge[i + 1] > y !== edge[j + 1] > y && x < ((edge[j] - edge[i]) * (y - edge[i + 1])) / (edge[j + 1] - edge[i + 1]) + edge[i]) inside = !inside;
  return inside;
}
/** What it takes, to the left and right, up and down, for a place to be so far inside an edge, or outside it: added where it is more. */
function push({ edge, box }: Edged, px: number, py: number, by: number, inside: boolean, takes: [number, number, number, number]) {
  if (!inside && (px < box.l - by || px > box.r + by || py < box.t - by || py > box.b + by)) return;
  let near = Infinity, nx = 0, ny = 0;
  for (let i = 0, j = edge.length - 2; i < edge.length; j = i, i += 2) {
    const ax = edge[j], ay = edge[j + 1], ex = edge[i] - ax, ey = edge[i + 1] - ay, u = Math.max(0, Math.min(1, ((px - ax) * ex + (py - ay) * ey) / (ex * ex + ey * ey || 1))), dx = ax + u * ex - px, dy = ay + u * ey - py, off = dx * dx + dy * dy;
    if (off < near) { near = off; nx = dx; ny = dy; }
  }
  const off = Math.sqrt(near), right = within(edge, box, px, py) === inside, much = right ? by - off : off + by;
  if (much <= 0 || off < 1e-6) return;
  const mx = (nx / off) * (right ? -much : much), my = (ny / off) * (right ? -much : much);
  takes[0] = Math.max(takes[0], -mx); takes[1] = Math.max(takes[1], mx); takes[2] = Math.max(takes[2], -my); takes[3] = Math.max(takes[3], my);
}
/** The same for all of what is written, so far over and down from where it is: to be clear of these, and inside its own edge. */
function takes(there: Places, over: readonly Edged[], dx: number, dy: number, own?: Edged) {
  const all: [number, number, number, number] = [0, 0, 0, 0];
  for (const [px, py] of there) { for (const one of over) push(one, px + dx, py + dy, CLEAR, false, all); if (own) push(own, px + dx, py + dy, KEEP, true, all); }
  return all;
}
/** How words are kept on a petal that bends out from under them as it is turned: how far they go over and down, and how much smaller
 * they are drawn. (They are about x, y.) */
export function kept(own: Edged, x: number, y: number, there: Places): [number, number, number] {
  const { edge } = own, [l, r, t, b] = takes(there, [], 0, 0, own);
  if (!l && !r && !t && !b) return [0, 0, 1];
  const dx = r - l, dy = b - t, cx = x + dx, cy = y + dy;
  let small = 1;
  for (const [px, py] of there) {
    // How far out along the way to it the edge is.
    const vx = px - x, vy = py - y, long = Math.hypot(vx, vy) || 1;
    for (let i = 0, j = edge.length - 2; i < edge.length; j = i, i += 2) {
      const ax = edge[j] - cx, ay = edge[j + 1] - cy, ex = edge[i] - edge[j], ey = edge[i + 1] - edge[j + 1], det = vx * ey - vy * ex, at = (ax * ey - ay * ex) / det, on = (ax * vy - ay * vx) / det;
      if (det && at > 0 && on >= 0 && on <= 1) small = Math.min(small, at - KEEP / long);
    }
  }
  return [dx, dy, Math.max(LEAST, small)];
}
/** Where they go, how far over and down and how much smaller, to be clear of petals that lie over them, if their own has the room and it
 * is no farther than `most`; or null. */
export function stepAside(own: Edged, over: readonly Edged[], x: number, y: number, there: Places, most: number): readonly [number, number, number] | null {
  for (const small of SMALLER) {
    const at = small < 1 ? there.map(([px, py]) => [x + (px - x) * small, y + (py - y) * small] as const) : there;
    let dx = 0, dy = 0;
    for (let n = 0; n < 9 && Math.hypot(dx, dy) <= most; n += 1) {
      const [l, r, t, b] = takes(at, over, dx, dy, own);
      if (Math.max(l, r, t, b) < 2) return [dx, dy, small];
      dx += r - l; dy += b - t;
    }
  }
  return null;
}
/** Whether any of what is written lies under one of these, so far over and down from where it is. */
export const hidden = (over: readonly Edged[], there: Places, x: number, y: number) => there.some(([px, py]) => over.some(({ edge, box }) => within(edge, box, px + x, py + y)));
/** Whether all of it is some way off from them. */
export const isClear = (over: readonly Edged[], there: Places) => !takes(there, over, 0, 0).some(Boolean);
/** What is seen of a petal whose words go over the edge of the screen by no more than this: there is room for them on that. */
export const OVER = 46;
export function shown(own: Edged, there: Places, { l, t, r, b }: Box, much: number): Edged {
  let past = 0;
  for (const [x, y] of there) past = Math.max(past, l - x, x - r, t - y, y - b);
  if (!past || past > much) return own;
  const { edge, box } = own;
  return { edge: edge.map((at, i) => (i % 2 ? Math.max(t, Math.min(b, at)) : Math.max(l, Math.min(r, at)))), box: { l: Math.max(l, box.l), t: Math.max(t, box.t), r: Math.min(r, box.r), b: Math.min(b, box.b) } };
}
