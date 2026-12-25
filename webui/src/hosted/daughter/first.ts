// What /daughter's document shows until its script is there: its paper (as `--paper`, for the browser's own bar has that colour too,
// ui/themeColor.svelte.ts), and if that takes a moment, a few petals coming down on the wind as the page's own do. (The build puts it
// into the document, vite.hosted.config.ts, and Root.svelte lets it go.)
import { KINDS } from "./kinds";

const PETAL = "M4 27C3 15 11 5 22 4c2 2 4 1 7 1 1 4 0 6 1 8-1 11-11 18-26 14z";
/** Where each comes from, how large it is, how long it falls and from when, in s; and what kind it is. */
const PETALS = [
  { left: 74, size: 22, falls: 8.2, after: 0.6, kind: 0 },
  { left: 91, size: 17, falls: 9.6, after: 1.1, kind: 2 },
  { left: 58, size: 19, falls: 8.8, after: 1.9, kind: 3 },
  { left: 83, size: 15, falls: 10.4, after: 2.9, kind: 4 },
  { left: 67, size: 24, falls: 9.1, after: 4.1, kind: 5 },
];
export const firstPaper = `<style id="daughter-paper">html{--paper:#f8f6f0!important}html[data-theme=dark]{--paper:#1b1f2c!important}@media (prefers-color-scheme:dark){html:not([data-theme]){--paper:#1b1f2c!important}}html,body{background:var(--paper)!important}</style>`;
export const firstPetals = `<div id="daughter-first" aria-hidden="true"><style>#daughter-first{position:fixed;inset:0;z-index:60;overflow:hidden;pointer-events:none;transition:opacity 1s}#daughter-first.goes{opacity:0}#daughter-first svg{position:absolute;top:-40px;animation:daughter-falls linear infinite backwards,daughter-sways 1.7s ease-in-out infinite alternate}@keyframes daughter-falls{to{translate:-46vw 112vh;rotate:-320deg}}@keyframes daughter-sways{from{transform:translate(-13px,-3px)}to{transform:translate(13px,3px)}}@media (prefers-reduced-motion:reduce){#daughter-first{display:none}}</style>${PETALS.map(({ left, size, falls, after, kind }, n) => `<svg viewBox="0 0 34 34" width="${size}" height="${size}" style="left:${left}%;animation-duration:${falls}s,${1.5 + n * 0.23}s;animation-delay:${after}s,-${n * 0.7}s"><defs><radialGradient id="daughter-petal-${n}" cx=".2" cy=".85" r="1">${KINDS[kind].pigment.map((tone, k) => `<stop offset="${k / 2}" stop-color="${tone}"/>`).join("")}</radialGradient></defs><path d="${PETAL}" fill="url(#daughter-petal-${n})"/></svg>`).join("")}</div>`;
