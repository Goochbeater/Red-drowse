// From the homepage into the app, as one page becoming the other. The app's first page has been put over this one, and shows
// nothing yet. The name goes to its small place in the corner; the lights leave the water, from where the button was pressed
// outward, and draw together into the model's stream (lib/river/given); and where the name stood, the model's own writes
// itself. The rest of the app's page comes when that is done, its buttons too: the pressed one just goes out with its page.
import { reducedMotion } from "@stdlogits/logprob";
import { sheet } from "../../lib/ink/change";
import { pictures } from "../../lib/river/stage.svelte";
import type { Given } from "../../lib/river/given";
import { between as along, Name, placeOf, soft } from "../ui/name";

/** The picture at the top of the homepage. */
export interface Hand { /** All its lights, if it is made of any, and how it comes on under them. */ lights(): Pick<Given, "lights" | "flow"> | null; /** It goes out, in so many ms. */ out(ms: number): void; /** It is going to be asked for its lights soon. */ ready?(): void }
export interface Home { /** All of the page. */ shell: HTMLElement; name: HTMLElement; button: HTMLElement; header: Element | null; hand: () => Hand | null }

/** In ms: how long the name still stands; how long everything waits, at most, for the app's page and its light to be there (that is work, and nothing is on its way while it is done: it would stop short); by when the name is in the corner; how long the lights are on their way; when the model's name is written, and in how long; when the rest comes; and after how long it is said that the page isn't there yet. */
export const TIMES = { stands: 110, waits: 480, name: 1300, lights: 1600, writes: 600, writing: 740, rest: 940, patient: 2600 };
/** What of the app's page comes last, in this order. */
const LATER = ".who .line, .slot .row > *, .slot .note, .slot .write, .slot .state, .slot .ask, .down, .door-top nav, .door-top .end > *";

const between = (u: number, a: number, b: number) => Math.max(0, Math.min(1, (u - a) / (b - a)));
/** (Hidden until its turn, or a part that fades in by itself when it is put in would be seen before that.) */
const comes = (one: Element, delay: number) => one.animate([{ opacity: 0, translate: "0 8px", visibility: "hidden" }, { opacity: 1, translate: "none", visibility: "visible" }], { duration: 460, delay, easing: "cubic-bezier(.2,.6,.2,1)", fill: "backwards" });
const goes = (one: Element) => one.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease-out", fill: "forwards" });

/** `app`: what both pages are mounted in. It is over when nothing of the homepage is seen any more. */
export function cross({ name, button, header, hand }: Home, app: HTMLElement): Promise<void> {
  if (reducedMotion()) return Promise.resolve();
  const pressed = performance.now(), at = button.getBoundingClientRect(), middle = { x: at.left + at.width / 2, y: at.top + at.height / 2 }, T = TIMES;
  const mark = () => app.querySelector<HTMLElement>(".dw-top .dw-mark");
  if (header) goes(header);

  // The lights are asked for as the model's stream is laid, and the water goes out as the stream's own picture of them comes.
  let given = false;
  const out = (ms: number) => { given = true; hand()?.out(ms); };
  pictures.goOn(() => {
    const lights = hand()?.lights();
    if (!lights) return null;
    app.querySelector(".arrival canvas")?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 240 });
    out(240);
    return { ...lights, seconds: T.lights / 1000, call: { ...middle, far: Math.hypot(Math.max(middle.x, innerWidth - middle.x), innerHeight * 1.16 - middle.y), bow: 0 } };
  });

  // Until it is in the corner the name is drawn by itself (../ui/name), and no other one is seen, whichever page of the app is put in meanwhile.
  const own = placeOf(name), drawn = new Name(), root = document.documentElement;
  if (own) drawn.stand(own);
  drawn.el.style.opacity = "0";
  root.dataset.nameGoes = "";
  let to: ReturnType<typeof placeOf> = null, landed = false;
  /** The page's own comes over it, and then it goes: at no moment is there less than all of a letter. */
  const land = () => { landed = true; delete root.dataset.nameGoes; mark()?.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 160 }); setTimeout(() => drawn.gone(), 170); };

  return new Promise((done) => {
    // All of it sets out at one moment. The times are told from `stands` before that; `there` is when the app's page came, if that was later.
    let off = false, waits = false, began = pressed, page: Element | null = null, there = 0, title: HTMLElement | null = null;
    const held: Animation[] = [], told = new WeakSet<Element>(), later = (one: Element, at: number) => { if (told.has(one)) return; told.add(one); const own = comes(one, Math.max(0, at - (off ? performance.now() - began : T.stands))); if (!off) { own.pause(); held.push(own); } };
    const rest = () => [...app.querySelectorAll(LATER)].forEach((one, i) => { if (!waits || !one.closest(".door-top .end")) later(one, T.rest + 50 * i); });
    /** The app's page has just been put in, and has not been seen. */
    const arrive = () => {
      page = app.querySelector(".arrival") ?? app.querySelector(".home-shell, .app-shell"); if (!page) return;
      if (off) there = performance.now() - began;
      if (!page.matches(".arrival")) { later(page.querySelector("main") ?? page, 420); [...app.querySelectorAll(".door-top nav, .door-top .end > *")].forEach((one, i) => later(one, T.rest + 40 * i)); out(700); return; }
      rest();
      title = page.querySelector<HTMLElement>(".who h1"); if (title) title.style.opacity = "0";
    };
    // (A page that is only waiting says so when that has gone on for a while, softly; what its header has then, the next one's has at once.)
    const hide = () => {
      const parts = [...app.querySelectorAll<HTMLElement>(".entry-loading h1, .entry-loading .door-top .end")], late = performance.now() - pressed >= T.patient;
      if (late && !waits && parts.length) { waits = true; for (const one of parts) { one.style.opacity = ""; one.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: "ease-out" }); } }
      else if (!waits) for (const one of parts) one.style.opacity = "0";
    };
    const put = new MutationObserver(() => { if (page) { if (page.matches(".arrival")) rest(); return; } hide(); arrive(); }); put.observe(app, { childList: true, subtree: true });
    hide(); arrive();

    // (It has been said by now what the model's name is, and what stood there before: neither is to be seen until it is written here.)
    const unsaid = () => { if (title) sheet.land(title.querySelector<HTMLElement>("span") ?? title); };
    const step = (now: number) => {
      const since = now - pressed;
      const come = between(since, 0, T.stands);
      drawn.el.style.opacity = `${come}`;
      if (come === 1) name.style.visibility = "hidden";
      if (!off) {
        if (since < T.stands || (since < T.waits && !(page && (given || !hand())))) { hide(); unsaid(); requestAnimationFrame(step); return; }
        off = true; began = now - T.stands; goes(button); for (const one of held) one.play();
      }
      const t = now - began;
      if (!landed) { const small = mark(); to = (small && placeOf(small)) ?? to; if (own && to) drawn.stand(along(own, to, soft((t - T.stands) / (T.name - T.stands)))); if (t >= T.name && small) land(); }
      if (!page) { hide(); requestAnimationFrame(step); return; }
      if (!given && t - there > 260) { pictures.goOn(null); out(500); }
      if (title && t < Math.max(T.writes, there + 200)) unsaid();
      else if (title) { title.style.opacity = ""; const word = title.querySelector<HTMLElement>("span") ?? title; sheet.set(word, { host: title, takes: T.writing / 1000, heat: [0, 1, 1] }); title = null; }
      if (t < Math.max(T.name, there + T.lights) + 60) requestAnimationFrame(step); else { put.disconnect(); if (!landed) land(); done(); }
    };
    requestAnimationFrame(step);
  });
}
