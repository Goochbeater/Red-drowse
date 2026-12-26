// What takes the place of a row's own buttons (a question, a field, colors) takes the focus with it: on the button that
// changes nothing (`data-safe`), if it has one. Once it is gone the focus is back on the row.
import { tick } from "svelte";

export function takes(node: HTMLElement): { destroy: () => void } {
  const row = node.closest("li");
  node.querySelector<HTMLElement>("[data-safe]")?.focus({ preventScroll: true });
  return {
    destroy() {
      if (document.activeElement !== document.body && !node.contains(document.activeElement)) return;
      void tick().then(() => { if (document.activeElement === document.body) row?.querySelector<HTMLElement>(".ends button")?.focus({ preventScroll: true }); });
    },
  };
}
