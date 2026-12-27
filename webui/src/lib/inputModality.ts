const FIELD = 'textarea, input:not([type="range"], [type="checkbox"], [type="radio"]), [contenteditable="true"]';

export function initializeInputModality() {
  const root = document.documentElement;
  const pointer = () => { root.dataset.inputModality = "pointer"; };
  const keyboard = (event: KeyboardEvent) => {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // (Writing in a field that was pressed is no going about by keys.)
    if (event.key !== "Tab" && event.key !== "Escape" && event.target instanceof Element && event.target.matches(FIELD)) return;
    root.dataset.inputModality = "keyboard";
  };
  document.addEventListener("pointerdown", pointer, true);
  document.addEventListener("keydown", keyboard, true);
}
