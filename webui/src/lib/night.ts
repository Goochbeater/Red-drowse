// Whether the page is dark, as its style sheet decides it: by what was chosen, else by what the system has.
const system = () => matchMedia("(prefers-color-scheme: dark)");
export const night = (): boolean => { const chosen = document.documentElement.dataset.theme; return chosen ? chosen === "dark" : system().matches; };

/** Be told whenever that may have changed, or the colour scheme (which the pictures are drawn in). */
export function onNight(tell: () => void): () => void {
  const chosen = new MutationObserver(tell), own = system();
  chosen.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme", "data-skin"] });
  own.addEventListener("change", tell);
  return () => { chosen.disconnect(); own.removeEventListener("change", tell); };
}
