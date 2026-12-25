// What is pressed on the chrysanthemum goes to its place in the verse by itself: its petal comes off the flower and carries it over, as a
// leaf goes on a breeze, and is gone as it comes down. For as long as it isn't known where that place is, it hovers by the flower.

/** How long it is on its way, in s of the verse it goes to. */
export const GLIDES = 0.92;

interface Place { x: number; y: number; size: number }
/** Where what is written in an element is seen: its middle, and how large it is. */
function seen(of: Element): Place {
  const range = document.createRange();
  range.selectNodeContents(of);
  const { left, top, width, height } = range.getBoundingClientRect();
  return { x: left + width / 2, y: top + height / 2, size: parseFloat(getComputedStyle(of).fontSize) };
}
const mix = (a: number, b: number, t: number) => a + (b - a) * t, step = (a: number, b: number, v: number) => { const t = Math.max(0, Math.min(1, (v - a) / (b - a))); return t * t * (3 - 2 * t); };
const bend = (a: number, b: number, c: number, d: number, t: number) => a * (1 - t) ** 3 + 3 * b * t * (1 - t) ** 2 + 3 * c * t * t * (1 - t) + d * t ** 3;

/** One thing that is written, which goes from one place to another: it is set as it will stand, and so is sharp when it is there. */
class Piece {
  /** From the middle of its box to that of what is written in it. */
  private off: { x: number; y: number };
  constructor(private of: HTMLElement, public from: Place, private own: number) { const box = of.getBoundingClientRect(), text = seen(of); this.off = { x: text.x - box.left - box.width / 2, y: text.y - box.top - box.height / 2 }; }
  put(x: number, y: number, size: number, turn: number, shows: number) {
    const by = size / this.own;
    this.of.style.opacity = shows.toFixed(3);
    this.of.style.transform = `translate(${(x - this.off.x).toFixed(2)}px, ${(y - this.off.y).toFixed(2)}px) translate(-50%, -50%) rotate(${turn.toFixed(2)}deg) scale(${by.toFixed(4)})`;
  }
}

export class Glide {
  private layer = document.createElement("div");
  private bed: SVGSVGElement;
  private began = performance.now();
  private frame = 0;
  private from: { word: Place | null; letter: Place; bed: { x: number; y: number; way: number; long: number; wide: number } };
  private parts: { said: Piece | null; becomes: Piece | null; letter: Piece } | null = null;
  private to: { word: Element | null; letter: Element } | null = null;
  /** How far it has been lifted when it sets out. */
  private up = 0;
  over = false;

  /** `button`: the note that was pressed, with where its petal lies on the page in its `data-petal`. */
  constructor(page: HTMLElement, private button: HTMLElement) {
    const word = button.querySelector("b"), letter = word ? button.querySelector("i")! : button.querySelector(".own-letter")!, room = button.parentElement!.getBoundingClientRect(), [x, y, way, long, wide] = button.dataset.petal!.split(" ").map(Number);
    this.from = { word: word && seen(word), letter: seen(letter), bed: { x: room.left + x, y: room.top + y, way, long, wide } };
    this.layer.className = "glide";
    this.layer.setAttribute("aria-hidden", "true");
    this.layer.innerHTML = `<svg viewBox="-50 -12 100 24" preserveAspectRatio="none"><path d="M-50 0C-38 -5 -20 -9.500 4 -10.500C26 -11.200 44 -7.500 50 -1.500C46 6 28 11.500 4 10.800C-18 10 -38 5 -50 0Z"/></svg>`;
    this.bed = this.layer.firstElementChild as SVGSVGElement;
    page.append(this.layer);
    // (Until it is known how it will be written there, it is written as it was on the flower.)
    this.parts = this.written(word?.textContent ?? null, letter.textContent!, null, null, null);
    this.hover();
  }

  private written(said: string | null, letter: string, to: Element | null, becomes: string | null, at: Element | null) {
    for (const old of [...this.layer.querySelectorAll("span")]) old.remove();
    const piece = (text: string, name: string, like: Element | null, from: Place) => {
      const of = document.createElement("span"), size = like ? parseFloat(getComputedStyle(like).fontSize) : from.size;
      of.className = name;
      of.textContent = text;
      if (name === "letter") of.lang = "zh-Hant"; else if (like) of.style.letterSpacing = getComputedStyle(like).letterSpacing;
      of.style.fontSize = `${size}px`;
      this.layer.append(of);
      return new Piece(of, from, size);
    };
    const same = said !== null && said === becomes, { word, letter: small } = this.from;
    return { said: said === null || same ? null : piece(said, "word", at ? at : null, word!), becomes: becomes === null ? null : piece(becomes, "word", at, word!), letter: piece(letter, "letter", to, small) };
  }

  private hover = () => {
    if (this.over || this.to) return;
    this.frame = requestAnimationFrame(this.hover);
    const age = (performance.now() - this.began) / 1000;
    this.up = step(0, 0.3, age);
    if (age > 6) this.end(); else this.lay(0);
  };

  /** Now it is known where it goes: to a word of the verse, or none, and to its character there. */
  lead(word: HTMLElement | null, letter: HTMLElement) {
    if (this.over) return;
    cancelAnimationFrame(this.frame);
    this.to = { word, letter };
    this.parts = this.written(this.button.querySelector("b")?.textContent ?? null, letter.textContent!.trim(), letter, word?.textContent ?? null, word);
    this.lay(0);
  }

  /** `t`: how far on its way it is. */
  at(t: number) { if (!this.over && this.to) this.lay(t); }

  private lay(t: number) {
    const { word, letter, bed } = this.from, { parts, to, up } = this, home = this.layer.getBoundingClientRect(), sway = Math.sin((performance.now() - this.began) / 260), age = Math.max(0, (performance.now() - this.began) / 1000 - 0.25);
    // (It rises slowly for as long as it has to wait for the English of its verse.)
    const risen = (26 * age * age) / (age + 0.4);
    // (It sets out slowly, and settles.)
    const go = (t: number) => (t <= 0 ? 0 : t >= 1 ? 1 : (1 - Math.cos(Math.PI * t ** 0.92)) / 2);
    const path = (from: Place, end: Place | null, t: number) => {
      const a = { x: from.x - home.left + 5 * up, y: from.y - home.top - 13 * up - risen }, lifted = 1 + 0.07 * up;
      if (!end) return { x: a.x, y: a.y + sway * 1.6 * up, size: from.size * lifted };
      const e = go(t), b = { x: end.x - home.left, y: end.y - home.top }, dx = b.x - a.x, dy = b.y - a.y, lift = 34 + 0.12 * Math.abs(dx) + 0.1 * Math.abs(dy);
      return { x: bend(a.x, a.x + dx * 0.12 + 14, b.x - dx * 0.26 + 10, b.x, e), y: bend(a.y, a.y - lift, b.y - lift * 0.9, b.y, e) + sway * 1.6 * up * (1 - step(0, 0.3, e)), size: mix(from.size * lifted, end.size, step(0.1, 0.95, e)) };
    };
    const e = go(t), turn = (Math.sin(e * Math.PI * 2.3) * 7.5 - 2) * Math.sin(Math.PI * Math.min(1, e * 1.02)) + sway * 1.1 * up * (1 - step(0, 0.3, e)), wording = word && parts ? path(word, to ? (to.word ? seen(to.word) : { ...seen(to.letter), y: seen(to.letter).y - 20, size: word.size }) : null, t) : null;
    if (parts) {
      const turns = parts.said && parts.becomes ? step(0.3, 0.62, e) : 0, melts = to && !to.word ? 1 - step(0.45, 0.85, e) : 1;
      if (wording) { parts.said?.put(wording.x, wording.y, wording.size, turn, (1 - turns) * melts); parts.becomes?.put(wording.x, wording.y, wording.size, turn, parts.said ? turns : 1); }
      const small = path(letter, to && seen(to.letter), word ? Math.max(0, t * 1.04 - 0.04) : t);
      parts.letter.put(small.x, small.y, small.size, word ? turn * 0.6 : turn, 1);
      // Its petal comes away from the flower and lies under what it carries.
      const under = wording ?? small, reached = step(0, 0.34, t), wide = wording ? Math.max(under.size * 1.9, (this.layer.querySelector<HTMLElement>("span.word")?.offsetWidth ?? 60) * (under.size / this.sizeOf()) * 1.16) : under.size * 2.1;
      const x = mix(bed.x - home.left, under.x, reached), y = mix(bed.y - home.top - risen, under.y + under.size * 0.16, reached), long = mix(bed.long, wide, reached), high = mix(bed.wide, under.size * 0.86, reached), way = mix((bed.way * 180) / Math.PI, Math.cos(bed.way) < 0 ? 180 : 0, reached) + turn * 1.6;
      this.bed.style.opacity = (step(0, 0.1, (performance.now() - this.began) / 1000) * (1 - step(0.72, 1, e))).toFixed(3);
      this.bed.style.transform = `translate(${x.toFixed(2)}px, ${y.toFixed(2)}px) translate(-50%, -50%) rotate(${way.toFixed(2)}deg) scale(${((long * (1 + 0.22 * step(0.7, 1, e))) / 100).toFixed(4)}, ${((high * (0.72 + 0.28 * Math.cos(e * 9))) / 24).toFixed(4)})`;
    }
  }
  private sizeOf() { const one = this.layer.querySelector<HTMLElement>("span.word"); return one ? parseFloat(one.style.fontSize) : 20; }

  end() { if (this.over) return; this.over = true; cancelAnimationFrame(this.frame); this.layer.remove(); }
  /** It wasn't written after all. */
  lose() { if (this.over || this.to) return; this.over = true; cancelAnimationFrame(this.frame); this.layer.animate([{ opacity: 1 }, { opacity: 0, translate: "-14px 26px" }], { duration: 420, easing: "ease-in", fill: "forwards" }).finished.finally(() => this.layer.remove()); }
}
