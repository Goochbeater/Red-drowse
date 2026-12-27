// How far something has come, drawn in the light of the pictures: a line of dust at rest, and a thread of lights that has
// reached so far along it. Lights run up the thread to its front; the dust just ahead of it stirs, and is taken in. When
// all of it is here, one bright wave goes through the thread.
import { css, ramp, type Rgb } from "../river/colour";

const TAU = Math.PI * 2;
const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const step = (a: number, b: number, v: number) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
/** The same numbers every time, so that a bar keeps its dust when its size changes. */
const seeded = (seed: number) => () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };

interface Mote { u: number; dy: number; r: number; seed: number; lit: number }
interface Light { phase: number; pace: number; off: number; r: number; seed: number }

export interface LightBar { show(share: number | null): void; size(width: number, height: number): void; night(dark: boolean): void; stop(): void }

export function lightBar(canvas: HTMLCanvasElement, { still, dark: first }: { /** Nothing moves by itself. */ still: boolean; dark: boolean }): LightBar {
  const pen = canvas.getContext("2d")!;
  let w = 0, h = 0, dark = first, share: number | null = 0, front = 0, speed = 0, clock = 0, last = 0, frame = 0, wave = -1, known = 0, glow = sprite();
  let dust: Mote[] = [], lights: Light[] = [];

  function sprite(): HTMLCanvasElement {
    const own = document.createElement("canvas"); own.width = own.height = 64;
    const ink = own.getContext("2d")!, fade = ink.createRadialGradient(32, 32, 0, 32, 32, 32);
    fade.addColorStop(0, "rgb(255 255 255 / 1)"); fade.addColorStop(0.18, "rgb(255 255 255 / 0.62)"); fade.addColorStop(0.45, "rgb(255 255 255 / 0.17)"); fade.addColorStop(1, "rgb(255 255 255 / 0)");
    ink.fillStyle = fade; ink.fillRect(0, 0, 64, 64);
    return own;
  }
  /** The glow in a colour, a few of them along the ramp. */
  let tinted: HTMLCanvasElement[] = [];
  function tint(): void {
    tinted = Array.from({ length: 12 }, (_, i) => {
      const own = document.createElement("canvas"); own.width = own.height = 64;
      const ink = own.getContext("2d")!; ink.drawImage(glow, 0, 0); ink.globalCompositeOperation = "source-in"; ink.fillStyle = css(ramp(i / 11, dark)); ink.fillRect(0, 0, 64, 64);
      return own;
    });
  }
  const colour = (u: number): Rgb => ramp(clamp(u), dark);
  const bright = ([r, g, b]: Rgb, much: number): Rgb => (dark ? [r + (1 - r) * much, g + (1 - g) * much, b + (1 - b) * much] : [r * (1 - much * 0.25), g * (1 - much * 0.25), b * (1 - much * 0.12)]);

  function lay(): void {
    const any = seeded(7), many = Math.round(w / 5.5), run = Math.round(Math.min(260, w / 2.6));
    dust = Array.from({ length: many }, (_, i) => ({ u: (i + 0.15 + any() * 0.7) / many, dy: (any() + any() + any() - 1.5) * h * 0.16, r: 0.55 + any() * any() * 0.75, seed: any() * TAU, lit: 0 }));
    lights = Array.from({ length: run }, () => ({ phase: any(), pace: 0.55 + any() * 0.9, off: any() + any() + any() - 1.5, r: 0.5 + any() ** 3 * 1.35, seed: any() * TAU }));
  }

  function draw(): void {
    const mid = h / 2, x = 3 + front * (w - 6), t = clock, waving = wave >= 0 ? wave * (w + 160) - 80 : -999;
    pen.clearRect(0, 0, w, h);
    pen.globalCompositeOperation = "source-over";
    const rest = dark ? "138 147 166" : "120 128 148";
    // The dust that is still to be taken in.
    for (const mote of dust) {
      const at = 3 + mote.u * (w - 6), ahead = at - x, taken = known * step(8, -10, ahead); mote.lit = taken;
      if (taken >= 0.995) continue;
      const near = known * Math.exp(-Math.max(0, ahead) / 16) * (still ? 0 : 1), pull = near * 7;
      pen.globalAlpha = (1 - taken) * (0.3 + 0.16 * Math.sin(t * 0.9 + mote.seed) * (still ? 0 : 1) + near * 0.5);
      pen.fillStyle = near > 0.06 ? css(colour(front)) : `rgb(${rest})`;
      pen.beginPath(); pen.arc(at - pull, mid + mote.dy * (1 - near * 0.55), mote.r * (1 + near * 0.5), 0, TAU); pen.fill();
    }
    if (known < 0.02 && share !== null) return;
    pen.globalCompositeOperation = dark ? "lighter" : "source-over";
    const reach = share === null ? w - 3 : x, sway = (at: number) => (still ? 0 : (Math.sin(at * 0.021 - t * 1.5) * 0.6 + Math.sin(at * 0.047 - t * 2.3 + 1.7) * 0.4) * h * 0.06 * step(0, 60, at) * step(0, 46, reach - at));
    // The thread itself, over a breath of its own light.
    if (reach > 5 && share !== null) {
      const along = pen.createLinearGradient(3, 0, w - 3, 0);
      for (let i = 0; i <= 6; i += 1) along.addColorStop(i / 6, css(colour(i / 6)));
      const line = new Path2D(); line.moveTo(3, mid);
      for (let at = 9; at < reach; at += 6) line.lineTo(at, mid + sway(at));
      line.lineTo(reach, mid + sway(reach));
      pen.strokeStyle = along; pen.lineCap = "round"; pen.lineJoin = "round";
      for (const [wide, much] of dark ? [[h * 0.5, 0.06], [h * 0.28, 0.1], [4.5, 0.2], [1.7, 0.95]] : [[h * 0.42, 0.05], [h * 0.22, 0.08], [4.2, 0.16], [1.7, 0.92]]) { pen.globalAlpha = much; pen.lineWidth = wide; pen.stroke(line); }
    }
    // Nobody knows how far it is: a streak of the thread goes by, and again.
    if (share === null && !still) {
      const at = (((t * 0.34 + 0.5) % 1) + 1) % 1, streak = pen.createLinearGradient(3, 0, w - 3, 0);
      for (let i = 0; i <= 24; i += 1) { const u = i / 24, off = u - at, much = Math.exp(-((off < 0 ? off / 0.2 : off / 0.07) ** 2)), [r, g, b] = colour(u); streak.addColorStop(u, `rgb(${Math.round(r * 255)} ${Math.round(g * 255)} ${Math.round(b * 255)} / ${much.toFixed(3)})`); }
      const line = new Path2D(); line.moveTo(3, mid);
      for (let on = 9; on < w - 3; on += 6) line.lineTo(on, mid + sway(on));
      line.lineTo(w - 3, mid + sway(w - 3));
      pen.strokeStyle = streak; pen.lineCap = "round"; pen.lineJoin = "round";
      const ends = step(0, 0.1, at) * step(1, 0.9, at);
      for (const [wide, much] of dark ? [[h * 0.5, 0.08], [h * 0.28, 0.12], [4.5, 0.24], [1.6, 0.9]] : [[h * 0.42, 0.06], [h * 0.22, 0.1], [4.2, 0.18], [1.6, 0.85]]) { pen.globalAlpha = much * ends; pen.lineWidth = wide; pen.stroke(line); }
    }
    // What runs along it.
    const pulse = (at: number) => (wave >= 0 ? Math.exp(-(((at - waving) / 34) ** 2)) : 0);
    for (const one of lights) {
      const run = still ? one.phase : (one.phase + (t * one.pace * 46) / Math.max(120, reach)) % 1, at = 3 + run * (reach - 3);
      if (share !== null && reach < 6) break;
      const seek = share === null ? Math.exp(-(((((run - t * 0.34) % 1) + 1) % 1 - 0.5) ** 2) / 0.018) : 1;
      const gather = 1 - 0.75 * step(70, 0, reach - at) * (share === null ? 0 : 1), y = mid + sway(at) + one.off * h * 0.13 * gather;
      const wink = still ? 0.8 : 0.62 + 0.38 * Math.sin(t * (1.6 + one.pace) + one.seed), own = pulse(at), much = clamp(wink * step(0, 14, at) * (share === null ? 0.12 + 0.88 * seek : 1) + own);
      const u = at / w, size = one.r * (1 + own * 0.7), halo = tinted[Math.round(clamp(u) * 11)];
      if (one.r > 1.05 || own > 0.2) { pen.globalAlpha = much * (dark ? 0.5 : 0.34); const wide = size * 7; pen.drawImage(halo, at - wide / 2, y - wide / 2, wide, wide); }
      pen.globalAlpha = much * (dark ? 0.95 : 0.9); pen.fillStyle = css(bright(colour(u), clamp((one.r - 0.8) * 0.75) + own * 0.4));
      pen.beginPath(); pen.arc(at, y, size, 0, TAU); pen.fill();
    }
    // Its front.
    if (share !== null && front < 0.999 && known > 0.02) {
      const y = mid + sway(reach), beat = still ? 0.7 : 0.7 + 0.3 * Math.sin(t * 3.1), wide = h * (0.95 + clamp(speed * 5) * 0.55 + beat * 0.12), halo = tinted[Math.round(front * 11)];
      pen.globalAlpha = known * (dark ? 0.85 : 0.6); pen.drawImage(halo, reach - wide / 2, y - wide / 2, wide, wide);
      pen.globalAlpha = known; pen.fillStyle = css(bright(colour(front), dark ? 0.72 : 0.1)); pen.beginPath(); pen.arc(reach, y, 2.3, 0, TAU); pen.fill();
    }
    pen.globalAlpha = 1;
  }

  function tick(now: number): void {
    const dt = Math.min(0.05, (now - last) / 1000); last = now; clock += dt;
    const aim = share ?? front, was = front;
    front += (aim - front) * (1 - Math.exp(-dt / 0.42)); if (Math.abs(aim - front) < 0.0004) front = aim;
    speed += ((front - was) / Math.max(dt, 0.001) - speed) * (1 - Math.exp(-dt / 0.3));
    known += ((share !== null && share > 0.0005 ? 1 : share === null ? 0 : known) - known) * (1 - Math.exp(-dt / 0.35));
    if (share === 1 && front > 0.985 && wave < 0) wave = 0;
    if (wave >= 0 && wave < 1) wave = Math.min(1, wave + dt / 0.9);
    draw();
    frame = requestAnimationFrame(tick);
  }
  const paint = () => { if (still && w) { front = share ?? 0; known = share === null || share > 0 ? 1 : 0; draw(); } };
  tint();
  if (!still) { last = performance.now(); frame = requestAnimationFrame(tick); }
  return {
    show(next) { if (next !== null && share !== null && next < share - 0.2) { front = next; wave = -1; } share = next === null ? null : clamp(next); if (share !== 1) wave = -1; paint(); },
    size(width, height) {
      const dense = Math.min(2, devicePixelRatio || 1);
      if (width === w && height === h) return;
      w = width; h = height; canvas.width = Math.round(w * dense); canvas.height = Math.round(h * dense); pen.setTransform(dense, 0, 0, dense, 0, 0);
      lay(); if (still) paint(); else draw();
    },
    night(next) { dark = next; tint(); paint(); },
    stop() { cancelAnimationFrame(frame); },
  };
}
