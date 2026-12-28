// Thousands of numbers on their way to their next places, all at one pace. What is drawn in light and what is written
// about it are sent there together, and so they stay together, however often they are sent elsewhere on the way. (The
// spring is that of Logprob's `Soft`.)
export interface Going { at: Float32Array; to: Float32Array; speed: Float32Array }

export function going(to: ArrayLike<number>, from: ArrayLike<number> = to): Going { return { at: Float32Array.from(from), to: Float32Array.from(to), speed: new Float32Array(to.length) }; }

/** One step for all of them; whether any is still on its way. `takes`: about how long the whole way is, in s. */
export function step(all: Iterable<Going>, dt: number, takes: number): boolean {
  const stiff = 2 / takes, x = stiff * dt, slow = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
  let on = false;
  for (const { at, to, speed } of all) for (let i = 0; i < at.length; i += 1) {
    const away = at[i] - to[i];
    if (away === 0 && speed[i] === 0) continue;
    const push = (speed[i] + stiff * away) * dt, v = (speed[i] - stiff * push) * slow, next = (away + push) * slow;
    if (Math.abs(next) < 0.02 && Math.abs(v) < 0.4) { at[i] = to[i]; speed[i] = 0; } else { at[i] = to[i] + next; speed[i] = v; on = true; }
  }
  return on;
}
/** All of them are where they were going. */
export function arrive(all: Iterable<Going>): void { for (const { at, to, speed } of all) { at.set(to); speed.fill(0); } }
