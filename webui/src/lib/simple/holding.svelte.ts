// A finger held on the model: the glass opens under it, over the neuron that is there, and goes where the finger goes. A
// press that doesn't last says how it is done.
import { UnitLabels } from "../../drawers/token/labels.svelte";
import { near, stands, telling, within } from "./explore";
import type { Lens, Spot } from "../river/stage.svelte";
import { clamp } from "../river/courses";

export interface Found { unit: string; layer: number; index: number; pole: "+" | "-"; x: number; y: number }

export class Holding {
  /** Someone is holding it. */
  on = $state(false);
  found = $state<Found | null>(null);
  /** Where a press was that didn't last. */
  hint = $state<{ x: number; y: number } | null>(null);
  /** The last press was on the model at all. */
  near = false;
  touch = $state(false);
  labels = new UnitLabels();
  #at: Float32Array = new Float32Array(8);
  #layers = 1;
  #each = 1;
  r = $state(60);
  #id: number | null = null;
  #from = { x: 0, y: 0 };
  #timer: ReturnType<typeof setTimeout> | null = null;
  #ask: ReturnType<typeof setTimeout> | null = null;
  #fade: ReturnType<typeof setTimeout> | null = null;
  #place = { x: 0, y: 0 };
  #layer = -1;

  /** `patient`: how long until a press is one that holds, in ms. */
  constructor(readonly able: boolean, private readonly patient = 240) {}

  /** The way the model lies on the page now. */
  lies(at: Float32Array, layers: number, each: number, r: number): void { this.#at = at; this.#layers = layers; this.#each = each; this.r = r; }

  readonly glass = $derived<Lens | null>(this.on && this.found ? { x: this.found.x, y: this.found.y, r: this.r, strength: 5 } : null);
  readonly marks = $derived<Spot[]>(this.on && this.found ? [{ key: this.found.unit, x: this.found.x, y: this.found.y, size: clamp(this.r * 0.09, 4, 8), kind: 0, depth: this.found.layer / Math.max(1, this.#layers - 1), light: 2.2 }] : []);

  down(x: number, y: number, touch: boolean, id: number): void {
    this.near = this.able && within(this.#at, x, y, touch ? 34 : 22);
    if (!this.near) return;
    this.cancel();
    this.touch = touch;
    this.#id = id;
    this.#from = { x, y };
    this.#place = { x, y };
    this.hint = null;
    if (!this.patient) { this.on = true; this.#find(); return; }
    this.#timer = setTimeout(() => { this.#timer = null; this.on = true; this.#find(); navigator.vibrate?.(8); }, this.patient);
  }
  move(x: number, y: number, id: number): void {
    if (id !== this.#id) return;
    this.#place = { x, y };
    if (this.on) { this.#find(); return; }
    // (A finger that sets off at once is already looking.)
    if (this.#timer !== null && Math.hypot(x - this.#from.x, y - this.#from.y) > 9) { clearTimeout(this.#timer); this.#timer = null; this.on = true; this.#find(); }
  }
  /** Let go of: the neuron that was there, if it had been held. */
  up(id: number): Found | null {
    if (id !== this.#id) return null;
    const found = this.on ? this.found : null;
    if (!this.on && this.near) { this.hint = { ...this.#from }; if (this.#fade) clearTimeout(this.#fade); this.#fade = setTimeout(() => { this.hint = null; }, 2600); }
    this.cancel();
    return found;
  }
  left(): void { if (!this.on) this.cancel(); }
  cancel(): void {
    if (this.#timer !== null) clearTimeout(this.#timer);
    if (this.#ask !== null) clearTimeout(this.#ask);
    this.#timer = this.#ask = null;
    this.#id = null;
    this.on = false;
  }
  stop(): void { this.cancel(); if (this.#fade) clearTimeout(this.#fade); }

  #find(): void {
    // (Under a finger nobody sees anything: the glass stands above it.)
    const { x } = this.#place, y = this.#place.y - (this.touch ? this.r * 0.9 : 0), { layer, list } = near(this.#at, this.#layers, this.#each, x, y);
    const choose = () => {
      // (One that has a name already is not given up for another that has one, too.)
      if (this.on && this.found?.layer === layer && list.slice(0, 8).includes(this.found.index) && this.labels.label(this.found.unit, "mlp", "+")) return;
      const index = telling(this.labels, layer, list), place = stands(this.#at, this.#layers, layer, index);
      if (this.found?.layer === layer && this.found.index === index && this.found.x === place.x) return;
      this.found = { unit: `L${layer}/n${index}`, layer, index, pole: "+", ...place };
    };
    choose();
    // The labels of a layer come all at once, so they are asked for where the glass stays a moment.
    if (this.#ask !== null) clearTimeout(this.#ask);
    this.#ask = setTimeout(async () => { this.labels.want(list.map((index) => ({ unit: `L${layer}/n${index}` }))); await new Promise((done) => setTimeout(done, 90)); if (this.on && layer === this.#layer) choose(); }, layer === this.#layer ? 0 : 120);
    this.#layer = layer;
  }
}
