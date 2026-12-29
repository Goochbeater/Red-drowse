<script lang="ts">
  // The homepage's first picture, behind the name and the button: the sea at night (./sea.ts). It is laid out by where the
  // two stand on the page, moves only while it is looked at, and does less where a device can't keep up. With minimal
  // graphics, and wherever it can't be drawn, it is a few plain lines.
  import { untrack } from "svelte";
  import { reducedMotion } from "@stdlogits/logprob";
  import { look } from "../../lib/look.svelte";
  import { night, onNight } from "../../lib/night";
  import { ramp, type Rgb } from "../../lib/river/colour";
  import type { Hand } from "./crossing";
  import { Sea, type Eye } from "./sea";
  import { dull, ground, panes, standsOver } from "../../lib/river/panes";
  import { bright, dim, glows } from "../../lib/river/shed";

  let { host, name, base, button, onhand }: { /** What it fills. */ host: HTMLElement; /** The name, the foot of its letters, and the button. */ name: HTMLElement; base: HTMLElement; button: HTMLElement; /** For whoever goes on from this picture. */ onhand: (hand: Hand | null) => void } = $props();
  let canvas: HTMLCanvasElement | null = $state(null);
  /** What a device is given, best first: how many lights, and px of the canvas to one of the page's. */
  const GRADES = [{ lights: 1, dpr: 2 }, { lights: 0.6, dpr: 1.5 }, { lights: 0.4, dpr: 1.25 }, { lights: 0.25, dpr: 1 }];
  /** How many px its picture has at most, however large the window; and how long one is seen at least, in ms: the water is slow, and what a fast screen has over is for scrolling. */
  const MOST = 4_000_000, SEEN = 11;
  /** The same while the page is scrolled, and for how long after that: what comes up under the water is drawn too then, and the scrolling is to stay smooth. */
  const PASSED = 28, AFTER = 160;
  /** How fast the water comes on. */
  const SPEED = 1.15;
  /** How long its light takes to come on, in ms. */
  const DAWN = 2200;
  /** Every neuron of Gemma 3 1B; on a phone every one of GPT-2's. */
  const LARGE = 26 * 6912, SMALL = 12 * 3072;

  const rgb = (text: string): Rgb => { const pen = new OffscreenCanvas(1, 1).getContext("2d")!; pen.fillStyle = text; pen.fillRect(0, 0, 1, 1); const [r, g, b] = pen.getImageData(0, 0, 1, 1).data; return [r / 255, g / 255, b / 255]; };

  function lines(on: HTMLCanvasElement, w: number, h: number, horizon: number): void {
    const dpr = Math.min(3, devicePixelRatio || 1), pen = on.getContext("2d"), dark = night(); if (!pen) return; on.width = Math.round(w * dpr); on.height = Math.round(h * dpr); pen.scale(dpr, dpr); pen.clearRect(0, 0, w, h);
    const rows = 13, css = ([r, g, b]: Rgb, a: number) => `rgb(${r * 255} ${g * 255} ${b * 255} / ${a})`;
    for (let i = 0; i < rows; i += 1) { const u = i / (rows - 1), y = horizon + (h - horizon - 30) * u ** 1.9, high = 1 + 15 * u, long = 90 + 420 * u; pen.beginPath(); for (let x = -10; x <= w + 10; x += 6) pen.lineTo(x, y + high * (Math.sin(x / long * 6.283 + i * 1.7) * 0.6 + Math.sin(x / long * 2.9 + i * 0.6) * 0.4)); pen.strokeStyle = css(ramp(u, dark), 0.75); pen.lineWidth = 1.25 + 1.1 * u; pen.stroke(); }
  }

  // (Another choice of graphics gets a canvas of its own.)
  $effect(() => { const on = canvas; if (on) return untrack(() => run(on)); });

  function run(canvas_: HTMLCanvasElement): () => void {
    let sea: Sea | null = null, eye: Eye = { horizon: 1, lens: 1, high: 4, along: 0 }, box = { w: 1, h: 1 }, grade = 0, frame = 0, last = 0, risen = 0, seen = true, along = 0, clock = 40, late: number[] = [], uneven = 0, stop = false, scrolled = -1e4;
    const still = reducedMotion();
    const small = matchMedia("(max-width: 820px), (pointer: coarse)").matches;
    const style = () => { const own = getComputedStyle(name); return { font: `${own.fontWeight} ${own.fontSize} ${own.fontFamily}`, spacing: own.letterSpacing === "normal" ? "0px" : own.letterSpacing }; };
    const colours = () => { if (!sea) return; const dark = night(), own = getComputedStyle(document.documentElement); sea.colours = { night: dark, paper: rgb(own.getPropertyValue("--paper")), ink: rgb(own.getPropertyValue("--ink")), deep: ramp(0, dark), late: ramp(1, dark), star: dark ? [0.9, 0.97, 1] : [1, 1, 1] }; };
    const lay = () => {
      const from = host.getBoundingClientRect(), at = canvas_.getBoundingClientRect(), n = name.getBoundingClientRect(), foot = base.getBoundingClientRect().bottom - from.top, b = button.getBoundingClientRect();
      box = { w: canvas_.clientWidth, h: canvas_.clientHeight }; if (box.w < 2 || box.h < 2) return; void at;
      eye = { horizon: b.bottom - from.top + Math.max(22, from.height * (small ? 0.075 : 0.05)), lens: Math.max(box.w * 0.8, from.height * 0.95), high: 4, along };
      if (!sea) { lines(canvas_, box.w, box.h, eye.horizon); return; }
      const give = GRADES[grade]; sea.count = Math.round((small ? SMALL : LARGE) * give.lights);
      sea.resize(box.w, box.h, Math.min(give.dpr, devicePixelRatio || 1, Math.max(1, Math.sqrt(MOST / (box.w * box.h)))));
      sea.stand({ text: name.textContent!.trim(), ...style(), x: n.left - from.left, base: foot, button: { x: b.left - from.left, y: b.top - from.top, w: b.width, h: b.height, r: b.height / 2 } });
      wake();
    };
    // (Behind Daughter's page it rests.)
    const app = host.closest("#app"), away = () => app?.hasAttribute("data-under") === true;
    const back = new MutationObserver(() => { if (away()) { dull(lamp); dim(lamp); } else { shines(); wake(); } }); if (app) back.observe(app, { attributes: true, attributeFilter: ["data-under"] });
    const step = (now: number) => {
      frame = 0; if (stop || !sea || !seen || document.hidden || away()) return;
      const passing = !goes && now - scrolled < AFTER;
      if (last && now - last < (passing ? PASSED : SEEN)) { frame = requestAnimationFrame(step); return; }
      const dt = last ? Math.min(0.05, (now - last) / 1000) : 0.016; if (last && !passing) weigh(now - last); last = now; clock += dt; along += dt * SPEED;
      // (By the time that has been drawn: a frame that took long doesn't cut it short.)
      if (risen < DAWN) { risen += 1000 * dt; const u = Math.min(1, risen / DAWN); sea.dawn = u * (2 - u); shines(); }
      if (goes) { const gone = Math.min(1, (now - left) / goes); sea.shown = 1 - gone; sea.mirrors = [1 - gone, 1 - gone]; }
      // (What stood in it goes with it, as it was: whatever comes next takes it from there.)
      if (!goes) { if (panes.size) { const all = canvas_.getBoundingClientRect(); sea.slabs = standsOver(lamp, sea, all, all.top + (eye.horizon + box.h) / 2, now, dt).slabs; if (sea.slabs.length) sea.ground = ground(); } else sea.slabs = []; }
      sea.draw(clock, { ...eye, along }, fade()); if (sea.shown > 0) frame = requestAnimationFrame(step); else dull(lamp);
    };
    // What stands about the water is lit by it: far off in the colors of the last layers, near by in those of the first.
    const shines = () => {
      if (!sea || goes || !seen || away()) return;
      const dark = night(), places: Parameters<typeof bright>[0][number][] = [], high = Math.max(1, box.h - eye.horizon);
      for (let i = 0; i < 6; i += 1) for (let x = 40; x < box.w; x += 80) { const u = (i + 0.5) / 6; places.push({ x, y: eye.horizon + u * high, size: (80 * high) / 6, color: ramp(u, dark), much: 0.12 * sea.dawn * Math.sin(Math.PI * Math.min(1, u + 0.12)) }); }
      glows(lamp, canvas_, bright(places, 16, dark), 16);
    };
    // (Glass that stands over it is drawn by it.)
    const lamp = { wake: () => wake(), stir: (x: number, y: number, much: number) => { const at = canvas_.getBoundingClientRect(); sea?.drop(x - at.left, y - at.top, 0.3 * much, { ...eye, along }, clock); } };
    const fade = () => Math.min(140, box.h * 0.115);
    const wake = () => { if (!sea || stop) return; if (still) { sea.draw(clock, eye, fade()); return; } if (!frame && seen && !document.hidden && !away()) { last = 0; frame = requestAnimationFrame(step); } };
    const weigh = (ms: number) => { late.push(ms); if (late.length < 45) return; const middle = late.sort((a, b) => a - b)[22], often = late[33] > 24 && late[33] > middle * 1.5; late = []; uneven = often ? uneven + 1 : 0; if ((middle > 25 || uneven > 1) && grade < GRADES.length - 1) { grade += 1; uneven = 0; lay(); } };
    // (A canvas light was refused on, as it would be drawn on the processor, takes no lines either.)
    const afresh = () => { const other = canvas_.cloneNode() as HTMLCanvasElement; view.unobserve(canvas_); canvas_.replaceWith(other); canvas_ = other; view.observe(canvas_); };
    const start = () => {
      if (!look.plain) try { sea = new Sea(canvas_); if (sea.able) sea.letter = 0; else { sea = null; afresh(); } } catch (error) { console.warn("[sea] could not start", error); sea = null; }
      if (sea && !still) { risen = 0; sea.dawn = 0; } else if (!sea && !still) canvas_.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 700, easing: "ease-out" });
      colours(); lay();
    };
    // Rings where it is touched, and along the way of a pointer over it.
    let from: { x: number; y: number; at: number } | null = null, left = 0, goes = 0;
    onhand({
      ready() { sea?.ready(clock, { ...eye, along }); },
      lights() { if (!sea) return null; const at = canvas_.getBoundingClientRect(), lights = sea.lights(clock, { ...eye, along }); for (let i = 0; i < lights.length; i += 8) { lights[i] += at.left; lights[i + 1] += at.top; } return { lights, flow: { x: at.left + box.w / 2, y: at.top + eye.horizon, much: SPEED / (eye.lens * eye.high) } }; },
      out(ms) { if (sea) { left = performance.now(); goes = ms; dim(lamp); wake(); } else canvas_.animate([{ opacity: 1 }, { opacity: 0 }], { duration: ms, fill: "forwards" }); },
    });
    const over = (event: PointerEvent) => { if (!sea || still) return; const own = host.getBoundingClientRect(), x = event.clientX - own.left, y = event.clientY - own.top, now = performance.now(); if (from && Math.hypot(x - from.x, y - from.y) < 46) return; if (from && now - from.at < 60) return; const fast = from ? Math.min(1, Math.hypot(x - from.x, y - from.y) / 160) : 0.3; from = { x, y, at: now }; if (event.pointerType === "mouse") sea.drop(x, y, 0.1 + 0.1 * fast, { ...eye, along }, clock); };
    const down = (event: PointerEvent) => { if (!sea || still) return; const own = host.getBoundingClientRect(); sea.drop(event.clientX - own.left, event.clientY - own.top, 0.42, { ...eye, along }, clock); };
    let ended = false; void document.fonts.ready.then(() => document.fonts.load(style().font, "drowse")).catch(() => undefined).then(() => { if (!ended) start(); });
    const sized = new ResizeObserver(() => { if (sea || look.plain) lay(); if (sea && seen && !still && !away()) sea.draw(clock, { ...eye, along }, fade()); }), themed = onNight(() => { colours(); shines(); if (!sea) lay(); else wake(); }), view = new IntersectionObserver(([one]) => { seen = one.isIntersecting; if (seen) { shines(); wake(); } else { dull(lamp); dim(lamp); } });
    sized.observe(host); view.observe(canvas_); document.addEventListener("visibilitychange", wake); host.addEventListener("pointermove", over, { passive: true }); host.addEventListener("pointerdown", down, { passive: true });
    const come = (event: PageTransitionEvent) => { if (event.persisted) wake(); };
    addEventListener("pageshow", come);
    const scrolls = () => { scrolled = performance.now(); };
    addEventListener("scroll", scrolls, { passive: true });
    // (A phone takes away what a page draws with while it sleeps, and gives it back.)
    const lost = (event: Event) => { event.preventDefault(); if (stop) return; sea = null; }, found = () => { if (!stop) start(); }; canvas_.addEventListener("webglcontextlost", lost); canvas_.addEventListener("webglcontextrestored", found);
    return () => { onhand(null); ended = true; stop = true; dull(lamp); dim(lamp); removeEventListener("pageshow", come); removeEventListener("scroll", scrolls); cancelAnimationFrame(frame); sized.disconnect(); back.disconnect(); themed(); view.disconnect(); document.removeEventListener("visibilitychange", wake); host.removeEventListener("pointermove", over); host.removeEventListener("pointerdown", down); sea?.dispose(); canvas_.remove(); };
  }
</script>

{#key look.plain}<canvas bind:this={canvas} aria-hidden="true"></canvas>{/key}

<style>
  canvas { position: absolute; inset: 0 0 auto; width: 100%; height: calc(100% + var(--under, 0px)); pointer-events: none; }
</style>
