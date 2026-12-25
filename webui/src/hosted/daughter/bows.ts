// The red ribbons on the tree. People tie one to a branch with a wish on it, and leave it to the wind; here each is on a neuron
// that the visitor holds open or shut while Daughter writes. They are drawn over the tree, on a canvas of their own.

/** One that is tied: where the knot is on the screen, how large the flower is that it is tied to, how long it is, and how much of it is
 * seen. */
export interface Bow { n: number; x: number; y: number; r: number; long: number; shown: number }
interface Worn extends Bow { grown: number; gone: number; own: number }

const PIECES = 13;
/** Each side of the cloth, and its edge in the light, by day and by night. */
const CLOTH = { day: ["#b63d2c", "#8a2a1f", "#cf6149"], night: ["#cf5f49", "#8c3a2e", "#e98d77"] } as const;

export class Bows {
  readonly canvas = document.createElement("canvas");
  private ctx = this.canvas.getContext("2d")!;
  private worn = new Map<number, Worn>();
  private wet: [number, number, number, number] | null = null;
  private dpr = 1;

  constructor() { this.canvas.className = "daughter-stage daughter-bows"; this.canvas.setAttribute("aria-hidden", "true"); }
  resize(width: number, height: number) {
    this.dpr = Math.min(2, devicePixelRatio || 1);
    Object.assign(this.canvas, { width: Math.round(width * this.dpr), height: Math.round(height * this.dpr) });
    Object.assign(this.canvas.style, { width: `${width}px`, height: `${height}px` });
    this.wet = null;
  }
  /** There is nothing on the tree, and nothing on its way down from it. */
  get bare() { return !this.worn.size && !this.wet; }

  draw(bows: readonly Bow[], time: number, dt: number, wind: number, night: number) {
    const { ctx, worn, wet } = this;
    if (wet) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(...wet); this.wet = null; }
    const on = new Set<number>();
    for (const bow of bows) {
      on.add(bow.n);
      const had = worn.get(bow.n);
      if (had) Object.assign(had, bow, { gone: 0 }); else worn.set(bow.n, { ...bow, grown: 0, gone: 0, own: (bow.n * 0.618) % 1 });
    }
    if (!worn.size) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const bow of worn.values()) {
      if (on.has(bow.n)) bow.grown = Math.min(1, bow.grown + dt / 0.9); else bow.gone += dt / 1.1;
      if (bow.gone >= 1) { worn.delete(bow.n); continue; }
      const long = this.tie(bow, time, wind, night), reach = long * 0.6 + bow.r;
      left = Math.min(left, bow.x - reach); right = Math.max(right, bow.x + reach);
      top = Math.min(top, bow.y - bow.r * 2); bottom = Math.max(bottom, bow.y + long * 1.2 + bow.gone ** 2 * 170);
    }
    if (left < right) this.wet = [Math.floor((left - 6) * this.dpr), Math.floor((top - 6) * this.dpr), Math.ceil((right - left + 12) * this.dpr), Math.ceil((bottom - top + 12) * this.dpr)];
  }

  private tie({ x, y, r, long: full, shown, grown, gone, own }: Worn, time: number, wind: number, night: number) {
    const { ctx } = this, [front, back, edge] = CLOTH[night > 0.5 ? "night" : "day"], half = Math.max(1.7, Math.min(5.4, r * 0.24));
    // It runs out from the knot as it is tied, a little past its length and back.
    const out = 1 - (1 - grown) ** 3, long = full * out, t = time * (0.8 + wind * 0.5) + own * 40, blown = (0.05 + wind * 0.13) * Math.min(1, 150 / full), drop = gone ** 2 * 170, side = Math.sin(gone * 5 + own * 6) * 16 * gone;
    ctx.save();
    ctx.translate(x + side, y + drop);
    ctx.rotate(gone * (own - 0.5) * 1.6);
    ctx.globalAlpha = Math.min(1, grown * 5) * (1 - gone) ** 0.7 * shown;
    ctx.lineJoin = "round";
    for (const k of [-1, 1]) {
      const length = long * (k < 0 ? 1 : 0.8), phase = own * 9 + k * 1.7;
      const at = (s: number): [number, number] => [k * half * (0.7 + 1.9 * s) + length * s * (blown * Math.sin(t * 1.1 + phase - s * 2.1) + blown * 0.45 * Math.sin(t * 2.3 + phase * 2 - s * 4.4) * s), length * s * (1 - 0.06 * s * Math.abs(Math.sin(t * 1.1 + phase)))];
      let [px, py] = at(0), wide = half * 0.45;
      let nx = 1, ny = 0;
      for (let i = 1; i <= PIECES; i += 1) {
        const s = i / PIECES, [qx, qy] = at(s), run = Math.hypot(qx - px, qy - py) || 1, mx = (qy - py) / run, my = -(qx - px) / run;
        // The cloth turns over as it hangs: one side of it is in shade.
        const turn = Math.cos(phase + s * 4.2 + Math.sin(t * 0.7 + phase) * 0.9 * s), next = half * (0.45 + 0.55 * Math.min(1, s * 5)) * (0.34 + 0.66 * Math.abs(turn));
        ctx.beginPath();
        ctx.moveTo(px + nx * wide, py + ny * wide);
        ctx.lineTo(qx + mx * next, qy + my * next);
        // (Its ends are cut to a swallow's tail.)
        if (i === PIECES) ctx.lineTo(qx - (qx - px) * 0.9, qy - (qy - py) * 0.9);
        ctx.lineTo(qx - mx * next, qy - my * next);
        ctx.lineTo(px - nx * wide, py - ny * wide);
        ctx.closePath();
        ctx.fillStyle = turn > 0 ? front : back;
        ctx.fill();
        // (Filled over its own seam, which would show.)
        ctx.strokeStyle = ctx.fillStyle;
        ctx.lineWidth = 0.6;
        ctx.stroke();
        if (turn > 0.55 && half > 2.4) { ctx.beginPath(); ctx.moveTo(px + nx * wide * 0.72, py + ny * wide * 0.72); ctx.lineTo(qx + mx * next * 0.72, qy + my * next * 0.72); ctx.strokeStyle = edge; ctx.lineWidth = 0.8; ctx.stroke(); }
        [px, py, nx, ny, wide] = [qx, qy, mx, my, next];
      }
    }
    // The bow, which draws tight.
    const loop = half * (1.9 - 0.5 * out) * Math.min(1, grown * 3), lift = Math.sin(t * 0.9) * 0.08;
    for (const k of [-1, 1]) {
      ctx.save();
      ctx.scale(k, 1);
      ctx.rotate(-0.42 + lift * k);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.bezierCurveTo(loop * 0.8, -loop * 1.1, loop * 2.1, -loop * 0.9, loop * 2, 0);
      ctx.bezierCurveTo(loop * 1.9, loop * 0.7, loop * 0.8, loop * 0.7, 0, 0);
      ctx.fillStyle = front;
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(loop * 0.5, -loop * 0.05);
      ctx.bezierCurveTo(loop * 0.9, -loop * 0.5, loop * 1.6, -loop * 0.45, loop * 1.6, 0);
      ctx.bezierCurveTo(loop * 1.5, loop * 0.3, loop * 0.9, loop * 0.3, loop * 0.5, -loop * 0.05);
      ctx.fillStyle = back;
      ctx.fill();
      ctx.restore();
    }
    ctx.beginPath();
    ctx.ellipse(0, 0, half * 0.8, half * 0.72, 0, 0, Math.PI * 2);
    ctx.fillStyle = edge;
    ctx.fill();
    ctx.restore();
    return full;
  }
}
