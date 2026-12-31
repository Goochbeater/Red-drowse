// The colour schemes there are, and what the pictures of light take from the one the page has. The style sheet's side of
// each is in style/skins.css.

export type Skin = "cos" | "glitch" | "phosphor" | "drowse";

type Ramps = { first: readonly [string, string]; second: readonly [string, string]; grey: string };

export const SKINS: readonly { value: Skin; label: string; swatch: readonly [string, string] }[] = [
  { value: "cos", label: "Colour Out of Space", swatch: ["#ff3fd0", "#a86bff"] },
  { value: "glitch", label: "Glitch Red", swatch: ["#ff2a3d", "#22e0ff"] },
  { value: "phosphor", label: "Phosphor", swatch: ["#39ff88", "#d6ff3f"] },
  { value: "drowse", label: "Drowse Blue", swatch: ["#a08bff", "#4fd8f5"] },
];

export const RAMPS: Record<Skin, { dark: Ramps; light: Ramps }> = {
  // The magenta that isn't on the chart, going over into violet; what it has touched glows a sick green.
  cos: {
    dark: { first: ["#ff33c8", "#a55cff"], second: ["#43e8b0", "#c2ffd8"], grey: "#9b88aa" },
    light: { first: ["#e0149f", "#7b32e0"], second: ["#0f9e74", "#46b98c"], grey: "#98899f" },
  },
  // Red to ember, with the cyan a broken signal splits off.
  glitch: {
    dark: { first: ["#ff1e3c", "#ff8a3d"], second: ["#19d9ff", "#a9f4ff"], grey: "#a58c8c" },
    light: { first: ["#d5142c", "#dd6512"], second: ["#0889ac", "#2ab0cc"], grey: "#a08f8f" },
  },
  phosphor: {
    dark: { first: ["#22e57a", "#d6ff3f"], second: ["#3fd2ff", "#c4efff"], grey: "#8aa08f" },
    light: { first: ["#0f8a46", "#789400"], second: ["#0a7ea8", "#2ca3c4"], grey: "#8a998e" },
  },
  drowse: {
    dark: { first: ["#a08bff", "#4fd8f5"], second: ["#d7a447", "#ecd564"], grey: "#8a93a6" },
    light: { first: ["#7a63f5", "#00aacd"], second: ["#c08c14", "#c9ab22"], grey: "#8b93a5" },
  },
};

export const isSkin = (value: unknown): value is Skin => SKINS.some((skin) => skin.value === value);

/** The one the page has. (A worker or a prerendered page has no page to ask: the plain one.) */
export const skinNow = (): Skin => {
  const own = typeof document === "undefined" ? undefined : document.documentElement?.dataset?.skin;
  return isSkin(own) ? own : "drowse";
};

export const ramps = (dark: boolean): Ramps => RAMPS[skinNow()][dark ? "dark" : "light"];
