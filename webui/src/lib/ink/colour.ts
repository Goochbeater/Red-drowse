// The ramp as the water draws it. Colour is depth (Logprob): violet at the first layer, cyan at the last, and brass to
// pale gold for a second kind of unit. On paper the lights are drawn a little fuller than the interface's own ramp, which
// is darkened there for text and marks; mixing toward black ink would only muddy them.

export type Rgb = readonly [number, number, number];

const toLinear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
const toSrgb = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);
const clamp = (v: number) => Math.max(0, Math.min(1, v));

function oklch(hex: string): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => toLinear(v / 255));
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return [0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s, Math.hypot(A, B), Math.atan2(B, A)];
}

function rgb([L, C, h]: readonly [number, number, number]): Rgb {
  const A = C * Math.cos(h);
  const B = C * Math.sin(h);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    clamp(toSrgb(clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s))),
    clamp(toSrgb(clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s))),
    clamp(toSrgb(clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s))),
  ];
}

const ENDS = {
  dark: { first: ["#a08bff", "#4fd8f5"], second: ["#d7a447", "#ecd564"], grey: "#8a93a6" },
  light: { first: ["#7a63f5", "#00aacd"], second: ["#c08c14", "#c9ab22"], grey: "#8b93a5" },
} as const;

/** How many stops of each ramp the shader is given. */
export const STOPS = 24;

function between(ends: readonly [string, string] | readonly string[], u: number): Rgb {
  const a = oklch(ends[0]);
  const b = oklch(ends[1]);
  let turn = b[2] - a[2];
  if (turn > Math.PI) turn -= 2 * Math.PI;
  if (turn < -Math.PI) turn += 2 * Math.PI;
  return rgb([a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + turn * u]);
}

/** The ramp's colour at a depth from 0 (the first layer) to 1 (the last). */
export function ramp(depth: number, dark: boolean, second = false): Rgb {
  const ends = ENDS[dark ? "dark" : "light"];
  return between(second ? ends.second : ends.first, clamp(depth));
}

export function css(colour: Rgb, alpha = 1): string {
  const [r, g, b] = colour.map((v) => Math.round(v * 255));
  return alpha >= 1 ? `rgb(${r} ${g} ${b})` : `rgb(${r} ${g} ${b} / ${alpha})`;
}

/** Both ramps' stops and the grey of what is not being looked at, for the shader. */
export function palette(dark: boolean): { stops: Float32Array; grey: Rgb } {
  const stops = new Float32Array(STOPS * 6);
  for (let i = 0; i < STOPS; i += 1) {
    stops.set(ramp(i / (STOPS - 1), dark), 3 * i);
    stops.set(ramp(i / (STOPS - 1), dark, true), 3 * (STOPS + i));
  }
  return { stops, grey: rgb(oklch(ENDS[dark ? "dark" : "light"].grey)) };
}
