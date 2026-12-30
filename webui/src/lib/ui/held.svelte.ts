// What is told of something that was chosen changes once, and whole: it goes on being about the one before until there is as
// much to say of the next one, or until that has taken a moment.
import { untrack } from "svelte";

/** `next`: what was chosen. `ready`: whether all there is to say of it is here. */
export function held<T>(next: () => T, ready: () => boolean, most = 260): { readonly now: T } {
  let now = $state.raw(untrack(next));
  $effect(() => {
    const to = next();
    if (to === untrack(() => now)) return;
    if (ready()) { now = to; return; }
    const timer = setTimeout(() => { now = to; }, most);
    return () => clearTimeout(timer);
  });
  return { get now() { return now; } };
}
