// From the homepage into the app, as one page becoming the other. The app's first page has been put over this one, and shows
// nothing yet. The name goes to its small place in the corner; the lights leave the water, from where the button was pressed
// outward, and draw together into the model's stream (lib/river/given); the pressed button goes to where the next one is; and
// where the name stood, the model's own writes itself. The rest of the app's page comes when that is done.
import { reducedMotion } from "@stdlogits/logprob";
import { sheet } from "@stdlogits/drowse/webui/lib/ink/change";
import { pictures } from "@stdlogits/drowse/webui/lib/river/stage.svelte";
import type { Given } from "@stdlogits/drowse/webui/lib/river/given";

/** The picture at the top of the homepage. */
export interface Hand { /** All its lights, if it is made of any, and how it comes on under them. */ lights(): Pick<Given, "lights" | "flow"> | null; /** How much of the name's letters are drawn by it, from 1 to 0: the rest is the page's. */ letters(much: number): void; /** It goes out, in so many ms. */ out(ms: number): void; /** It is going to be asked for its lights soon. */ ready?(): void }
export interface Home { /** All of the page. */ shell: HTMLElement; name: HTMLElement; button: HTMLElement; header: Element | null; hand: () => Hand | null }

/** In ms: how long the name still stands; how long everything waits, at most, for the app's page and its light to be there (that is work, and nothing is on its way while it is done: it would stop short); by when the name is in the corner; how long the button and the lights are on their way; when the model's name is written, and in how long; when the rest comes; and how long nothing is said of a page that isn't there yet. */
export const TIMES = { stands: 110, waits: 480, name: 1300, button: 880, lights: 1600, writes: 600, writing: 740, rest: 940, patient: 900 };
/** What of the app's page comes last, in this order. */
const LATER = ".who .line, .slot .row > :not(.go), .slot .note, .slot .write, .slot .state, .slot .ask, .down, .door-top nav, .door-top .end > *";

/** Soft at both ends, and longer about arriving than about leaving. */
const ease = (u: number) => { const x = Math.max(0, Math.min(1, u)) ** 0.8; return x * x * x * (x * (6 * x - 15) + 10); };
const between = (u: number, a: number, b: number) => Math.max(0, Math.min(1, (u - a) / (b - a)));
const letters = (el: Element) => { const own = document.createRange(); own.selectNodeContents(el); return own.getBoundingClientRect(); };
const comes = (one: Element, delay: number) => one.animate([{ opacity: 0, translate: "0 8px" }, { opacity: 1, translate: "none" }], { duration: 460, delay, easing: "cubic-bezier(.2,.6,.2,1)", fill: "backwards" });
const goes = (one: Element) => one.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, easing: "ease-out", fill: "forwards" });

/** `app`: what both pages are mounted in. It is over when nothing of the homepage is seen any more. */
export function cross({ name, button, header, hand }: Home, app: HTMLElement): Promise<void> {
  if (reducedMotion()) return Promise.resolve();
  const pressed = performance.now(), at = button.getBoundingClientRect(), middle = { x: at.left + at.width / 2, y: at.top + at.height / 2 }, T = TIMES;
  const mark = () => app.querySelector<HTMLElement>(".door-top .dw-mark");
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

  // The name grows smaller evenly, toward where it is going, and its letters are drawn anew at every size.
  const own = letters(name), whole = Number.parseFloat(getComputedStyle(name).fontSize);
  Object.assign(name.style, { display: "inline-block", transformOrigin: "0 0" });
  const box = name.getBoundingClientRect();
  const shrink = (u: number, small: HTMLElement) => {
    const to = letters(small), k = Number.parseFloat(getComputedStyle(small).fontSize) / whole, s = k ** u, x = (to.left - own.left * k) / (1 - k), y = (to.top - own.top * k) / (1 - k);
    name.style.transform = `translate(${(x - box.left) * (1 - s)}px, ${(y - box.top) * (1 - s)}px) scale(${s})`;
  };

  return new Promise((done) => {
    // All of it sets out at one moment. The times are told from `stands` before that; `there` is when the app's page came, if that was later.
    let off = false, began = pressed, page: Element | null = null, there = 0, pill: HTMLElement | null = null, go: HTMLElement | null = null, title: HTMLElement | null = null;
    const held: Animation[] = [], later = (one: Element, at: number) => { const own = comes(one, Math.max(0, at - (off ? there : T.stands))); if (!off) { own.pause(); held.push(own); } };
    /** The app's page has just been put in, and has not been seen. */
    const arrive = () => {
      page = app.querySelector(".arrival") ?? app.querySelector(".home-shell, .app-shell"); if (!page) return;
      if (off) there = performance.now() - began;
      if (!page.matches(".arrival")) { later(page.querySelector("main") ?? page, 420); [...app.querySelectorAll(".door-top nav, .door-top .end > *")].forEach((one, i) => later(one, T.rest + 40 * i)); out(700); goes(button); return; }
      [...app.querySelectorAll(LATER)].forEach((one, i) => later(one, T.rest + 50 * i));
      title = page.querySelector<HTMLElement>(".who h1"); if (title) title.style.opacity = "0";
      go = page.querySelector<HTMLElement>(".slot .go"); if (!go) { goes(button); return; }
      // The button is, on its way, as large as the way it has gone, and what it says turns over into the second one's words.
      const says = (one: HTMLElement) => { const b = document.createElement("span"), { font, gap } = getComputedStyle(one); Object.assign(b.style, { font, gap, gridArea: "1 / 1", display: "inline-flex", alignItems: "center", whiteSpace: "nowrap" }); b.append(...[...one.childNodes].map((node) => { const own = node.cloneNode(true); if (node instanceof HTMLElement) { const { font, opacity } = getComputedStyle(node); Object.assign((own as HTMLElement).style, { font, opacity }); } return own; })); return b; };
      pill = document.createElement("div"); pill.setAttribute("aria-hidden", "true"); pill.append(says(button), says(go));
      Object.assign(pill.style, { position: "fixed", left: `${at.left}px`, top: `${at.top}px`, width: `${at.width}px`, height: `${at.height}px`, zIndex: "3", display: "grid", placeItems: "center", overflow: "hidden", borderRadius: "999px", background: getComputedStyle(button).backgroundColor, color: "var(--paper)", pointerEvents: "none", transition: "background-color 0.3s" });
      (pill.lastElementChild as HTMLElement).style.opacity = "0"; app.append(pill); go.style.visibility = button.style.visibility = "hidden";
      const own = pill; requestAnimationFrame(() => { own.style.backgroundColor = "var(--ink)"; });
    };
    const hide = () => { const small = mark(), early = performance.now() - pressed < T.patient; if (small) small.style.visibility = "hidden"; for (const one of app.querySelectorAll<HTMLElement>(".entry-loading h1, .entry-loading .door-top .end, .entry-loading .door-top nav")) one.style.opacity = early ? "0" : ""; };
    const put = new MutationObserver(() => { if (page) return; hide(); arrive(); }); put.observe(app, { childList: true, subtree: true });
    hide(); arrive();

    // (It has been said by now what the model's name is, and what stood there before: neither is to be seen until it is written here.)
    const unsaid = () => { if (title) sheet.land(title.querySelector<HTMLElement>("span") ?? title); };
    const step = (now: number) => {
      const since = now - pressed;
      hand()?.letters(1 - between(since, 0, T.stands));
      if (!off) {
        if (since < T.stands || (since < T.waits && !(page && (given || !hand())))) { hide(); unsaid(); requestAnimationFrame(step); return; }
        off = true; began = now - T.stands; for (const one of held) one.play();
      }
      const t = now - began, small = mark();
      if (small && t < T.name) { small.style.visibility = "hidden"; shrink(ease((t - T.stands) / (T.name - T.stands)), small); } else if (small) { small.style.visibility = ""; name.style.visibility = "hidden"; }
      if (!page) { hide(); requestAnimationFrame(step); return; }
      if (!given && t - there > 260) { pictures.goOn(null); out(500); }
      if (pill && go) {
        const u = ease((t - there) / T.button), to = go.getBoundingClientRect(), mix = (a: number, b: number) => a + (b - a) * u, [first, second] = pill.children as unknown as HTMLElement[];
        for (const side of ["left", "top", "width", "height"] as const) pill.style[side] = `${mix(at[side], to[side])}px`;
        // (What it says goes up with it, and what it says next comes up after.)
        const turn = between(u, 0.04, 0.84), far = to.height * 0.64;
        first.style.opacity = String(1 - between(turn, 0.28, 0.74)); second.style.opacity = String(between(turn, 0.26, 0.72));
        first.style.translate = `0 ${-far * turn}px`; second.style.translate = `0 ${far * (1 - turn)}px`;
        if (t - there >= T.button) { go.style.visibility = ""; pill.remove(); pill = null; }
      }
      if (title && t < Math.max(T.writes, there + 200)) unsaid();
      else if (title) { title.style.opacity = ""; const word = title.querySelector<HTMLElement>("span") ?? title; sheet.set(word, { host: title, takes: T.writing / 1000, heat: [0, 1, 1] }); title = null; }
      if (t < Math.max(T.name, there + T.lights) + 60) requestAnimationFrame(step); else { put.disconnect(); done(); }
    };
    requestAnimationFrame(step);
  });
}
