// How the loom's map is looked at. The page's text is laid on it by a CSS transform and its streams through a matrix,
// worked out from the same few numbers.
import { Soft } from "@stdlogits/logprob";
import type { Point } from "../river/courses";

export interface Look { /** The place on the map that is looked at. */ x: number; y: number; zoom: number; /** Where on the screen that place is. */ fx: number; fy: number }
const AT = { x: 0, y: 1, zoom: 2, fx: 3, fy: 4 } as const;
export const LEAST = 0.012, MOST = 1.7;

export class Camera {
  private soft = new Soft([0, 0, 0, 0, 0], 0.42);
  private going = false;
  /** A push that was let go of, in px a second. */
  private push: [number, number] = [0, 0];
  /** Where it may look: the nearest place to one that is asked for, and whether it may not even be pulled past it sideways. */
  keep: ((x: number, y: number, zoom: number) => readonly [x: number, y: number, fixed: boolean]) | null = null;

  get now(): Look { return this.read(this.soft.at); }
  get aim(): Look { return this.read(this.soft.to); }
  private read(v: number[]): Look { return { x: v[AT.x], y: v[AT.y], zoom: Math.exp(v[AT.zoom]), fx: v[AT.fx], fy: v[AT.fy] }; }

  /** Look there, by and by. */
  go(to: Partial<Look>, takes = 0.42): void {
    const v = [...this.soft.to];
    for (const key of Object.keys(to) as (keyof Look)[]) v[AT[key]] = key === "zoom" ? Math.log(Math.max(LEAST, Math.min(MOST, to.zoom!))) : to[key]!;
    this.soft.aim(v, takes);
    this.push = [0, 0];
    this.going = true;
  }
  /** Look there at once. */
  set(to: Partial<Look>): void {
    const v = [...this.soft.at];
    for (const key of Object.keys(to) as (keyof Look)[]) v[AT[key]] = key === "zoom" ? Math.log(Math.max(LEAST, Math.min(MOST, to.zoom!))) : to[key]!;
    this.soft.snap(v);
    this.push = [0, 0];
  }
  /** The ground itself lies elsewhere now: what is looked at stays where it is on the screen, on its way too. */
  along(dx: number, dy = 0): void { for (const v of [this.soft.at, this.soft.to]) { v[AT.x] += dx; v[AT.y] += dy; } }
  /** Be there now. */
  arrive(): void { this.soft.snap([...this.soft.to]); this.push = [0, 0]; }
  /** Take hold of the ground at one place on the screen and put it at another; `by` how much nearer. */
  pull(from: Point, to: Point, by = 1): void {
    const held = this.ground(from[0], from[1]), zoom = Math.max(LEAST, Math.min(MOST, this.now.zoom * by)), [ox, oy] = this.past();
    this.set({ zoom });
    const under = this.ground(to[0], to[1]), { x, y } = this.now, dx = held[0] - under[0], dy = held[1] - under[1];
    // (Pulled past its edge it gives way less and less.)
    const to_ = { x: x + dx * (ox * dx > 0 ? 0.35 : 1), y: y + dy * (oy * dy > 0 ? 0.35 : 1) }, kept = this.keep?.(to_.x, to_.y, zoom);
    this.set(kept?.[2] ? { ...to_, x: kept[0] } : to_);
  }
  private past(): Point { const { x, y, zoom } = this.now, kept = this.keep?.(x, y, zoom); return kept ? [x - kept[0], y - kept[1]] : [0, 0]; }
  /** Let go of: what was pulled past its edge goes back to it. */
  back(): boolean {
    const [ox, oy] = this.past(), { x, y, zoom } = this.now;
    if (Math.hypot(ox, oy) * zoom < 0.5) return false;
    this.go({ x: x - ox, y: y - oy }, 0.3);
    return true;
  }
  /** Let go of it while it is moving: it runs on a little. */
  fling(vx: number, vy: number): void { this.push = [vx, vy]; }
  hold(): void { this.push = [0, 0]; this.soft.snap(this.soft.at); this.going = false; }

  step(dt: number): boolean {
    const [vx, vy] = this.push, speed = Math.hypot(vx, vy);
    if (speed > 12) {
      const { fx, fy } = this.now, [ox, oy] = this.past(), less = Math.exp(-dt / (Math.hypot(ox, oy) * this.now.zoom > 1 ? 0.06 : 0.3));
      this.pull([fx, fy], [fx + vx * dt, fy + vy * dt]);
      this.push = [vx * less, vy * less];
      return true;
    }
    if (speed > 0) { this.push = [0, 0]; if (this.back()) return true; }
    this.going = this.soft.step(dt);
    return this.going;
  }

  /** Where a place on the map is on the screen. */
  screen(x: number, y: number): Point { const { x: tx, y: ty, zoom, fx, fy } = this.now; return [fx + (x - tx) * zoom, fy + (y - ty) * zoom]; }
  /** What place on the map is at a place on the screen. */
  ground(px: number, py: number): Point { const { x, y, zoom, fx, fy } = this.now; return [x + (px - fx) / zoom, y + (py - fy) / zoom]; }
  /** The same for the streams: a matrix by columns. */
  view(): Float32Array { const { x, y, zoom, fx, fy } = this.now; return new Float32Array([zoom, 0, 0, 0, zoom, 0, fx - x * zoom, fy - y * zoom, 1]); }
  /** And for the page. */
  css(): string { const { x, y, zoom, fx, fy } = this.now; return `translate(${fx - x * zoom}px, ${fy - y * zoom}px) scale(${zoom})`; }
}
