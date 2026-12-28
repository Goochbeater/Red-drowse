// One thing on a page becomes another: a button opens out into a field, a field closes about what was written in it. On the
// way there is one body, which has the place, the size, the roundness and the color of the first and then of the second,
// wherever that one is by then. What the two of them say goes and comes in it, or goes along where it is the same. The
// light of a button that opens out into a field draws together into the field's caret.
import { reducedMotion } from "@stdlogits/logprob";
import { pictures } from "@stdlogits/drowse/webui/lib/river/stage.svelte";

interface Box { left: number; top: number; width: number; height: number }
/** Something in it: a copy, how far its left edge is from the left, the middle or the right (`by`: 0, 0.5, 1) of what it is in, and its top from the middle. */
interface Part { el: HTMLElement; by: 0 | 0.5 | 1; x: number; y: number; size: number; /** How far its letters lie below its top. */ over: number; /** What both of them have, and goes along. */ stays?: boolean }
/** How something looks, to be gone on from when it is no longer there. */
export interface Look { box: Box; round: number; /** Its lower right corner, where that is rounded otherwise. */ corner?: number; color: string; parts: Part[]; /** Its rim, if it has one. */ rim?: string; /** The glass it is, with the river's light on it, as it was seen last. */ glass?: HTMLCanvasElement | null; /** Where one begins to write in it: how far from its left, and how high. */ caret?: readonly [x: number, high: number] }

const between = (u: number, a: number, b: number) => Math.max(0, Math.min(1, (u - a) / (b - a)));
const soft = (x: number) => x * x * x * (x * (6 * x - 15) + 10);
const boxOf = (el: Element | Range): Box => { const { left, top, width, height } = el.getBoundingClientRect(); return { left, top, width, height }; };
const px = (value: string) => Number.parseFloat(value) || 0;

/** A copy of an element as it stands there, or of words in its letters. */
function part(el: HTMLElement, own: Box, box: Box, by: Part["by"], text?: string): Part {
  const copy = text === undefined ? el.cloneNode(true) as HTMLElement : document.createElement("span"), look = getComputedStyle(el), { font, letterSpacing, color, backgroundColor, borderRadius } = look;
  if (text !== undefined) copy.textContent = text;
  // (Where it is copied to nothing gives it its looks.)
  else { const inner = el.querySelectorAll<HTMLElement>("*"); copy.querySelectorAll<HTMLElement>("*").forEach((one, i) => { const { font: own, opacity } = getComputedStyle(inner[i]); if (one instanceof HTMLElement) Object.assign(one.style, { font: own, opacity }); }); }
  Object.assign(copy.style, { font, letterSpacing, color, position: "absolute", left: "0", top: "0", margin: "0", whiteSpace: "pre", transformOrigin: "0 0", ...(text === undefined ? { boxSizing: "border-box", width: `${own.width}px`, height: `${own.height}px`, display: "grid", placeItems: "center", padding: "0", border: "0", backgroundColor, borderRadius } : {}) });
  // (A line is higher than its letters, and the browser rounds how far they lie below its top: so that is measured.)
  let over = 0;
  if (text !== undefined) { const still = document.createElement("div"); Object.assign(still.style, { position: "fixed", left: "0", top: "0", visibility: "hidden" }); still.append(copy); document.body.append(still); over = (wordsOf(copy).getClientRects()[0]?.top ?? 0) - copy.getBoundingClientRect().top; still.remove(); }
  return { el: copy, by, x: own.left - box.left - by * box.width, y: own.top - box.top - box.height / 2, size: px(look.fontSize), over };
}
const wordsOf = (el: Element): Range => { const own = document.createRange(); own.selectNodeContents(el); return own; };

/** A button, and what is on it. */
export function lookOfButton(el: HTMLElement): Look {
  const box = boxOf(el), { borderTopLeftRadius, backgroundColor } = getComputedStyle(el), says = boxOf(wordsOf(el)), own = part(el, says, box, 0.5);
  Object.assign(own.el.style, { display: "inline-flex", alignItems: "center", gap: getComputedStyle(el).gap, width: "auto", backgroundColor: "transparent" });
  return { box, round: px(borderTopLeftRadius), color: backgroundColor, parts: [own] };
}
/** A field: what is written in it, or what it asks for, and the button at its end. (What paints it is a layer of its own, or the picture it stands in: what is `left` takes that along.) */
export function lookOfField(form: HTMLElement, left = false): Look {
  const box = boxOf(form), field = form.querySelector("textarea")!, send = form.querySelector<HTMLElement>(".send"), at = boxOf(field), look = getComputedStyle(field), written = field.value.trim() !== "";
  const text = part(field, { left: at.left + px(look.paddingLeft), top: at.top + px(look.paddingTop), width: 0, height: 0 }, box, 0, written ? field.value : field.placeholder);
  if (written) text.stays = true; else text.el.style.color = "var(--ink3)";
  return { box, round: px(getComputedStyle(form).borderTopLeftRadius) || 28, color: "var(--pane-bg)", rim: getComputedStyle(form).getPropertyValue("--pane-edge").trim() || "var(--pane-edge)", glass: left ? pictures.glassOf(form) : null, ...(written ? {} : { caret: [at.left + px(look.paddingLeft) - box.left, px(look.fontSize) * 1.3] as const }), parts: send ? [text, part(send, boxOf(send), box, 1)] : [text] };
}
/** What was said, in its bubble. */
export function lookOfWords(el: HTMLElement): Look {
  const box = boxOf(el), says = boxOf(wordsOf(el)), { borderTopLeftRadius, borderBottomRightRadius, backgroundColor } = getComputedStyle(el), text = part(el, says, box, 0, el.textContent ?? "");
  // (A range is as high as its letters are.)
  text.el.style.whiteSpace = "pre-wrap"; text.el.style.width = `${says.width + 1}px`; text.stays = true; text.y -= text.over;
  return { box, round: px(borderTopLeftRadius), corner: px(borderBottomRightRadius), color: backgroundColor, parts: [text] };
}

/** What is on its way to an element, and can be told that the element has given way to another in the same place. */
const going = new WeakMap<HTMLElement, (next: HTMLElement) => void>();
/** `next` stands for `to` from now on. */
export const goesOn = (to: HTMLElement, next: HTMLElement): void => going.get(to)?.(next);

/** `holder`: what the body is put in, over all that is there. `asleep`: the second one can't be used before it is there. `then`: it is. */
export function become(from: Look, to: HTMLElement, last: Look, { takes = 620, holder, asleep = false, writes = false, then }: { takes?: number; holder: HTMLElement; asleep?: boolean; /** It is going to be written in at once. */ writes?: boolean; then?: () => void }): void {
  if (reducedMotion() || !from.box.width || !last.box.width) { then?.(); return; }
  const body = document.createElement("div"), began = performance.now(), hidden = new Set([to]), stays = last.parts.find(({ stays }) => stays);
  body.setAttribute("aria-hidden", "true");
  Object.assign(body.style, { position: "fixed", zIndex: "44", overflow: "hidden", pointerEvents: "none", boxSizing: "border-box" });
  // (What the button was painted with: it covers all of the body at first.)
  const light = last.caret ? document.createElement("i") : null; if (light) { Object.assign(light.style, { position: "absolute", left: "0", top: "0" }); body.append(light); }
  // (The glass of a field goes along as it was last seen, and what light is on it goes out on the way.)
  const shine = from.glass ?? null; if (shine) { Object.assign(shine.style, { left: "0", bottom: "0" }); body.append(shine); }
  const goes = from.parts.map((one) => ({ one, to: one.stays ? stays : undefined })), comes = last.parts.filter((one) => !(one === stays && goes.some(({ to }) => to)));
  body.append(...goes.map(({ one }) => one.el), ...comes.map(({ el }) => el));
  let now = to;
  going.set(to, (next) => { now = next; hidden.add(next); next.style.opacity = "0"; });
  to.style.opacity = "0"; if (asleep) to.inert = true;
  holder.append(body);
  const step = (time: number) => {
    const u = between((time - began) / takes, 0, 1), v = soft(u ** 0.86), b = now.isConnected ? boxOf(now) : last.box, mix = (p: number, q: number) => p + (q - p) * v, w = mix(from.box.width, b.width), h = mix(from.box.height, b.height), corner = (own: number) => `${Math.min(h / 2, mix(Math.min(from.round, from.box.height / 2), own))}px`, round = corner(last.round);
    Object.assign(body.style, { left: `${mix(from.box.left, b.left)}px`, top: `${mix(from.box.top, b.top)}px`, width: `${w}px`, height: `${h}px`, borderRadius: `${round} ${round} ${corner(last.corner ?? last.round)} ${round}`, backgroundColor: light ? last.color : `color-mix(in oklab, ${last.color} ${100 * between(v, 0, stays ? 1 : 0.55)}%, ${from.color})`, boxShadow: last.rim || from.rim ? `inset 0 0 0 1px color-mix(in srgb, ${last.rim ?? from.rim} ${100 * (last.rim ? (from.rim ? 1 : v) : 1 - v)}%, transparent)` : "" });
    if (shine) shine.style.opacity = String(1 - soft(between(u, 0, 0.42)));
    if (light) { const k = soft(between(u, 0.04, 0.9) ** 0.7), lean = (p: number, q: number) => p + (q - p) * k, high = lean(h, last.caret![1]); Object.assign(light.style, { width: `${lean(w, 1.5)}px`, height: `${high}px`, transform: `translate(${lean(0, last.caret![0] - 0.5)}px, ${(h - high) / 2}px)`, borderRadius: `${Math.min(high / 2, lean(h / 2, 1))}px`, background: `color-mix(in oklab, var(--ink) ${100 * k}%, ${from.color})`, opacity: String(writes ? 1 : 1 - between(v, 0.7, 1)) }); }
    const put = ({ el }: Part, x: number, y: number, much: number, scale = 1) => { el.style.transform = `translate(${x}px, ${y + h / 2}px) scale(${scale})`; el.style.opacity = String(much); };
    // (What goes along is the first one's copy: its letters go to where the letters of the second lie.)
    for (const { one, to } of goes) { const k = to ? mix(1, to.size / one.size) : 1; put(one, mix(one.by * w + one.x, to ? to.by * w + to.x : one.by * w + one.x), to ? mix(one.y + one.over, to.y + to.over) - one.over * k : one.y, to ? 1 : 1 - between(v, 0.02, 0.32), k); }
    for (const one of comes) put(one, one.by * w + one.x, one.y, between(v, 0.45, 0.9));
    if (u < 1 && body.isConnected) { requestAnimationFrame(step); return; }
    for (const one of hidden) one.style.opacity = "";
    if (asleep) to.inert = false;
    going.delete(to); body.remove();
    if (to.isConnected) then?.();
  };
  step(began); requestAnimationFrame(step);
}

/** What leaves the page goes out where it stood. */
export function leaves(all: Iterable<Element>, holder: HTMLElement, takes = 170): void {
  if (reducedMotion()) return;
  for (const one of all) {
    // (What nobody has seen doesn't go.)
    const box = boxOf(one); if (!box.width || !(one.checkVisibility?.({ opacityProperty: true, visibilityProperty: true }) ?? true)) continue;
    const copy = one.cloneNode(true) as HTMLElement, { font, letterSpacing, color, backgroundColor, borderRadius, textAlign, textWrap, padding } = getComputedStyle(one); copy.setAttribute("aria-hidden", "true"); copy.inert = true;
    Object.assign(copy.style, { font, letterSpacing, color, backgroundColor, borderRadius, textAlign, textWrap, padding, zIndex: "43", position: "fixed", left: `${box.left}px`, top: `${box.top}px`, width: `${box.width}px`, height: `${box.height}px`, margin: "0", boxSizing: "border-box", pointerEvents: "none" });
    holder.append(copy);
    copy.animate([{ opacity: 1 }, { opacity: 0 }], { duration: takes, easing: "ease-out", fill: "forwards" }).finished.finally(() => copy.remove());
  }
}
