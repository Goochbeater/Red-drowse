// The picture of an answer to pass on: what was asked, what was said, and under it the model it came from, drawn as the
// app draws it: a light for each of its neurons, from its first layer to its last.
import { look } from "../../lib/look.svelte";
import { across } from "../../lib/river/courses";
import { River, type Course } from "../../lib/river/engine";
import type { Span } from "../../lib/writing/spans";

export interface Card { question: string; answer: string; /** A text of two hands: whose each stretch is. */ spans?: readonly Span[] | null; model: string; steered: string | null; dark: boolean; shape: { layers: number; units: readonly [number, number, number] } }
/** As wide as a phone shows it, so that it can be read there; and how much of its foot the lights take. */
const W = 1080, PAD = 72, FOOT = 236;
const DISPLAY = '"Wix Madefor Display", system-ui, sans-serif', TEXT = '"Wix Madefor Text", system-ui, sans-serif';

const unmarked = (text: string) => text.replace(/^[ \t]*\|?[ \t:|-]*-[ \t:-]*\|[ \t:|-]*(?:\n|$)/gm, "").replace(/^[ \t]*\|(.*?)\|?[ \t]*$/gm, (_, row: string) => row.split("|").map((cell) => cell.trim()).filter(Boolean).join(" · ")).replace(/\*\*(.+?)\*\*/g, "$1").replace(/^#{1,6}\s+/gm, "").replace(/^\s*[-*]\s+/gm, "• ").replace(/`([^`]+)`/g, "$1").replace(/^-{3,}$/gm, "").replace(/\n{3,}/g, "\n\n").trim();

/** Lines no wider than `wide`, at most `most` of them; the last says so when something is left out. */
function wrap(ctx: CanvasRenderingContext2D, text: string, wide: number, most: number): string[] {
  const out: string[] = [], fits = (line: string) => ctx.measureText(line).width <= wide;
  for (const paragraph of text.split("\n")) {
    let line = "";
    if (!paragraph.trim()) { if (out.length && out.at(-1) !== "") out.push(""); continue; }
    for (let word of paragraph.trim().split(/\s+/)) {
      while (!fits(word)) { let n = word.length - 1; while (n > 1 && !fits(word.slice(0, n))) n -= 1; if (line) out.push(line); line = ""; out.push(word.slice(0, n)); word = word.slice(n); }
      if (line && !fits(`${line} ${word}`)) { out.push(line); line = word; } else line = line ? `${line} ${word}` : word;
    }
    out.push(line);
  }
  if (out.length <= most) return out;
  let last = out[most - 1].replace(/[\s.,;:]+$/, "");
  while (last && !fits(`${last}…`)) last = last.slice(0, -1).trimEnd();
  return [...out.slice(0, most - 1), `${last}…`];
}

/** A line of `said`, each stretch in its own color, and every letter where the whole line would set it. */
function hands(ctx: CanvasRenderingContext2D, lines: readonly string[], spans: readonly Span[], draw: (line: number, text: string, x: number, model: boolean) => void): void {
  const whole = spans.map(({ text }) => text).join(""), ends: { to: number; model: boolean }[] = [];
  let sum = 0, at = 0;
  for (const { by, text } of spans) ends.push({ to: sum += text.length, model: by === "model" });
  lines.forEach((line, n) => {
    let from = 0, own: boolean | null = null;
    const cut = (to: number) => { if (own !== null && to > from) { const part = line.slice(from, to); draw(n, part, ctx.measureText(line.slice(0, to)).width - ctx.measureText(part).width, own); } from = to; };
    for (let i = 0; i < line.length; i += 1) {
      if (line[i] === " " || line[i] === "…") continue;
      while (at < whole.length && whole[at] !== line[i]) at += 1;
      const model = ends.find(({ to }) => at < to)?.model ?? false;
      at += 1;
      if (model !== own) { cut(i); own = model; }
    }
    cut(line.length);
  });
}

const bed = (): Course => ({ key: "river", units: true, lights: 0, gather: 1, at: across({ left: -60, right: W + 60, top: 52, bottom: FOOT - 34 }, 27) });
let light: { river: River; key: string } | null = null;
/** The model's river along the foot of the card, or null where there is nothing to draw light with. */
function river({ shape, dark }: Card): HTMLCanvasElement | null {
  const key = `${shape.layers}:${shape.units.join()}:${dark}`;
  if (light?.key === key) return light.river.canvas;
  try {
    const own = light?.river ?? new River(document.createElement("canvas"));
    if (!own.able) return null;
    own.resize(W, FOOT, 2);
    own.night(dark);
    own.take(shape, 200_000);
    own.blur = 1.6;
    own.run([bed()], { seconds: 0.01 });
    for (let i = 0; i < 24; i += 1) own.draw(0.5);
    light = { river: own, key };
    return own.canvas;
  } catch { return null; }
}
/** (Its canvas is let go with the sheet that showed it.) */
export function letGo(): void { light?.river.dispose(); light = null; }

export function drawCard(canvas: HTMLCanvasElement, card: Card): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  const style = getComputedStyle(document.documentElement), tone = (name: string) => style.getPropertyValue(name).trim();
  const face = { ask: `500 33px ${TEXT}`, say: `400 36px ${TEXT}` };
  ctx.font = face.ask;
  const asked = card.question.trim() ? wrap(ctx, card.question.trim(), 720, 5) : [], askW = Math.max(0, ...asked.map((line) => ctx.measureText(line).width));
  ctx.font = face.say;
  const said = wrap(ctx, card.spans ? card.answer.trim() : unmarked(card.answer), W - 2 * PAD, 18);
  // (With plain lines chosen, the words are all of it.)
  const own = look.plain ? null : river(card), low = own ? FOOT : 44;
  const askH = asked.length ? asked.length * 46 + 44 : 0, sayH = said.reduce((sum, line) => sum + (line ? 55 : 28), 0), H = Math.max(own ? 900 : 640, PAD + askH + (askH ? 52 : 0) + sayH + 56 + (card.steered ? 84 : 48) + low + (own ? 18 : 0));
  canvas.width = 2 * W;
  canvas.height = 2 * H;
  ctx.setTransform(2, 0, 0, 2, 0, 0);
  ctx.fillStyle = tone("--paper") || (card.dark ? "#0c0d12" : "#fff");
  ctx.fillRect(0, 0, W, H);

  if (own) {
    ctx.drawImage(own, 0, H - FOOT, W, FOOT);
    // (Its uppermost lights go out by and by: the card's edge of them isn't seen.)
    const veil = ctx.createLinearGradient(0, H - FOOT, 0, H - FOOT + 54), paper = tone("--paper") || (card.dark ? "#0c0d12" : "#ffffff");
    veil.addColorStop(0, paper); veil.addColorStop(1, `${paper}00`);
    ctx.fillStyle = veil; ctx.fillRect(0, H - FOOT, W, 54);
  }

  let y = PAD;
  ctx.textBaseline = "alphabetic";
  if (asked.length) {
    const wide = askW + 56;
    ctx.fillStyle = `color-mix(in oklab, ${tone("--tint") || "#6f8cff"} 20%, ${tone("--paper") || "#fff"})`;
    ctx.beginPath();
    ctx.roundRect(W - PAD - wide, y, wide, askH, [28, 28, 8, 28]);
    ctx.fill();
    ctx.fillStyle = tone("--ink");
    ctx.font = face.ask;
    asked.forEach((line, i) => ctx.fillText(line, W - PAD - wide + 28, y + 55 + i * 46));
    y += askH + 52;
  }
  ctx.fillStyle = tone("--ink");
  ctx.font = face.say;
  if (card.spans) {
    const ink = tone("--ink"), model = `color-mix(in oklab, ${tone("--tint") || "#6f8cff"} 62%, ${ink || "#000"})`, tops: number[] = [];
    for (const line of said) { tops.push(y); y += line ? 55 : 28; }
    hands(ctx, said, card.spans, (line, text, x, own) => { ctx.fillStyle = own ? model : ink; ctx.fillText(text, PAD + x, tops[line] + 37); });
    ctx.fillStyle = ink;
  } else for (const line of said) { if (line) ctx.fillText(line, PAD, y + 37); y += line ? 55 : 28; }

  // (Whose words they are stands clear over the lights.)
  const foot = H - low - (own ? 26 : 8);
  ctx.font = `600 36px ${DISPLAY}`;
  ctx.fillText(card.model, PAD, card.steered ? foot - 38 : foot);
  ctx.font = `500 27px ${TEXT}`;
  ctx.fillStyle = tone("--ink2");
  if (card.steered) ctx.fillText(wrap(ctx, `Steered: ${card.steered}`, W - 2 * PAD - 180, 1)[0], PAD, foot);
  ctx.textAlign = "right";
  ctx.fillText("drowse.ai", W - PAD, foot);
  ctx.textAlign = "left";
}
