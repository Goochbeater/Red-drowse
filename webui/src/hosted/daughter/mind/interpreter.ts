// A very small translator between Daughter's characters and English: a transformer of two million numbers, three layers to
// read a phrase and three to say it over in the other language, taught by the phrases that a Qwen3-8B translated
// (scripts/daughter/interpreter.py). It works a phrase at a time, in a few milliseconds, on the same kernel that Daughter does.
import { kernel, type Kernel } from "./kernel";

type Numbers = Float32Array<ArrayBuffer>;
interface About { pieces: string[]; width: number; heads: number; inner: number; layers: [reads: number, says: number]; long: number; letters: number }
/** What it has said so far, one of several ways at once. */
interface Way { ids: number[]; logp: number; place: number }

const WAYS = 4, MAGIC = "INTERPRT";

export class Interpreter {
  private k: Kernel;
  private at = 0;
  private of: Record<string, Numbers> = {};
  private about: About;
  private pieces = new Map<string, number>();
  private longest = 0;
  private wide: number;
  private each: number;
  private words: number;

  constructor(file: ArrayBuffer, plain = false) {
    const view = new DataView(file), told = view.getUint32(8, true);
    if (String.fromCharCode(...new Uint8Array(file, 0, 8)) !== MAGIC) throw new Error("The interpreter's weights did not arrive whole");
    const about = (this.about = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 12, told))) as About), { width, heads, inner, layers: [reads, says], long } = about;
    this.wide = width; this.each = width / heads; this.words = about.letters + about.pieces.length + 4;
    about.pieces.forEach((piece, i) => { this.pieces.set(piece, about.letters + i); this.longest = Math.max(this.longest, piece.length); });
    const attend = (name: string): [string, number, number][] => ["q", "k", "v", "o"].map((part) => [`${name}.${part}`, width, width]), block = (name: string, over: boolean): [string, number, number][] => [...attend(`${name}.own`), ...(over ? attend(`${name}.over`) : []), [`${name}.a`, inner, width], [`${name}.b`, width, inner]];
    const parts: [string, number, number][] = [["words", this.words, width], ["here", long, width], ["there", long, width], ...Array.from({ length: reads }, (_, n) => block(`enc.${n}`, false)).flat(), ...Array.from({ length: says }, (_, n) => block(`dec.${n}`, true)).flat()];
    const count = parts.reduce((sum, [, rows, across]) => sum + rows * across, 0), bytes = parts.reduce((sum, [, rows, across]) => sum + rows * (4 + across), 12 + told);
    if (file.byteLength !== bytes) throw new Error("The interpreter's weights did not arrive whole");
    // Its weights; what it has read, by layer; and what it has said, by layer, for each way and for the ways they come from.
    this.k = kernel((count + long * width * (4 + 2 * reads + 2 * says) + (WAYS * 2) * says * 2 * long * width + this.words + 8 * width + 4 * inner) * 4 + 65536, plain);
    let from = 12 + told;
    for (const [name, rows, across] of parts) {
      const scale = new Float32Array(file.slice(from, (from += rows * 4))), packed = new Int8Array(file, from, rows * across), into = (this.of[name] = this.room(rows * across));
      from += rows * across;
      for (let r = 0, n = 0; r < rows; r += 1) for (let i = 0; i < across; i += 1, n += 1) into[n] = packed[n] * scale[r];
    }
    const { of } = this;
    of.states = this.room(long * width); of.normed = this.room(long * width); of.next = this.room(long * width); of.seen = this.room(long * width);
    of.x = this.room(width); of.y = this.room(width); of.q = this.room(width); of.out = this.room(width); of.score = this.room(long); of.hidden = this.room(inner); of.logits = this.room(this.words);
    for (let n = 0; n < Math.max(reads, says); n += 1) { of[`rk${n}`] = this.room(long * width); of[`rv${n}`] = this.room(long * width); }
    for (let n = 0; n < says; n += 1) { of[`sk${n}`] = this.room(WAYS * long * width); of[`sv${n}`] = this.room(WAYS * long * width); }
  }
  private room(count: number): Numbers { const from = this.at; this.at += Math.ceil(count / 4) * 16; return new Float32Array(this.k.memory, from, count); }
  private read(m: Numbers, x: Numbers, out: Numbers, rows: number, wide: number) { this.k.read(m.byteOffset, x.byteOffset, out.byteOffset, rows, wide); }
  private norm(x: Numbers, out: Numbers) { let sum = 0; for (let i = 0; i < x.length; i += 1) sum += x[i] * x[i]; const by = 1 / Math.sqrt(sum / x.length + 1e-6); for (let i = 0; i < x.length; i += 1) out[i] = x[i] * by; }

  /** Keep what a place offers: each head's keys and values lie together, so that a head reads down its own. */
  private keep(name: string, x: Numbers, keys: Numbers, values: Numbers, base: number, t: number) {
    const { q, out } = this.of, { each, wide, about: { heads, long } } = this;
    this.read(this.of[`${name}.k`], x, q, wide, wide);
    this.read(this.of[`${name}.v`], x, out, wide, wide);
    for (let h = 0; h < heads; h += 1) { const to = base + (h * long + t) * each; keys.set(q.subarray(h * each, (h + 1) * each), to); values.set(out.subarray(h * each, (h + 1) * each), to); }
  }
  /** Look over the first `count` of what was kept, and add what is found to `into`. */
  private look(name: string, x: Numbers, keys: Numbers, values: Numbers, base: number, count: number, into: Numbers) {
    const { q, out, score, y } = this.of, { each, wide, k, about: { heads, long } } = this, by = 1 / Math.sqrt(each);
    this.read(this.of[`${name}.q`], x, q, wide, wide);
    out.fill(0);
    for (let h = 0; h < heads; h += 1) {
      const from = (base + h * long * each) * 4;
      k.read(keys.byteOffset + from, q.byteOffset + h * each * 4, score.byteOffset, count, each);
      let most = -Infinity, sum = 0;
      for (let i = 0; i < count; i += 1) most = Math.max(most, score[i]);
      for (let i = 0; i < count; i += 1) sum += score[i] = Math.exp((score[i] - most) * by);
      for (let i = 0; i < count; i += 1) score[i] /= sum;
      k.write(values.byteOffset + from, score.byteOffset, out.byteOffset + h * each * 4, count, each);
    }
    this.read(this.of[`${name}.o`], out, y, wide, wide);
    for (let i = 0; i < wide; i += 1) into[i] += y[i];
  }
  private think(name: string, x: Numbers) {
    const { hidden, out, y } = this.of;
    this.norm(x, out);
    this.read(this.of[`${name}.a`], out, hidden, hidden.length, this.wide);
    for (let i = 0; i < hidden.length; i += 1) if (hidden[i] < 0) hidden[i] = 0;
    this.read(this.of[`${name}.b`], hidden, y, this.wide, hidden.length);
    for (let i = 0; i < this.wide; i += 1) x[i] += y[i];
  }

  /** Cut English into the pieces it knows, the longest first. */
  cut(text: string): number[] {
    const out: number[] = [];
    for (const word of text.toLowerCase().replace(/[’‘]/g, "'").replace(/[.;:]+/g, ",").replace(/,\s*$/, "").match(/[a-z0-9']+|[,?!-]/g) ?? []) {
      const of = `▁${word}`;
      for (let i = 0; i < of.length;) {
        let k = Math.min(of.length, i + this.longest);
        while (k > i && !this.pieces.has(of.slice(i, k))) k -= 1;
        if (k > i) { out.push(this.pieces.get(of.slice(i, k))!); i = k; } else i += 1;
      }
    }
    return out;
  }
  private join(ids: number[]) { return ids.map((id) => this.about.pieces[id - this.about.letters]).join("").replaceAll("▁", " ").trim().replace(/\s+([,?!-])/g, "$1").replace(/-\s+/g, "-"); }

  /** A phrase of its characters in English; or some English in its characters, by number. */
  english(ids: readonly number[]) { return this.join(this.say(ids, false)); }
  chinese(text: string) { return this.say(this.cut(text), true); }

  private say(source: readonly number[], chinese: boolean): number[] {
    const { of, wide, words, about: { letters, long, layers: [reads, says] } } = this, to = words - 4 + (chinese ? 1 : 0), end = words - 2, ids = [to, ...source].slice(0, long), T = ids.length;
    if (T < 2) return [];
    const state = (m: Numbers, t: number) => m.subarray(t * wide, (t + 1) * wide) as Numbers;
    ids.forEach((id, t) => { const x = state(of.states, t), word = state(of.words, id), here = state(of.here, t); for (let i = 0; i < wide; i += 1) x[i] = word[i] + here[i]; });
    for (let n = 0; n < reads; n += 1) {
      const name = `enc.${n}`;
      for (let t = 0; t < T; t += 1) { this.norm(state(of.states, t), state(of.normed, t)); this.keep(`${name}.own`, state(of.normed, t), of.rk0, of.rv0, 0, t); }
      for (let t = 0; t < T; t += 1) this.look(`${name}.own`, state(of.normed, t), of.rk0, of.rv0, 0, T, state(of.states, t));
      for (let t = 0; t < T; t += 1) this.think(name, state(of.states, t));
    }
    for (let t = 0; t < T; t += 1) this.norm(state(of.states, t), state(of.seen, t));
    for (let n = 0; n < says; n += 1) for (let t = 0; t < T; t += 1) this.keep(`dec.${n}.over`, state(of.seen, t), of[`rk${n}`], of[`rv${n}`], 0, t);

    // It goes several ways at once, and keeps to those that come easiest.
    const size = long * wide, done: Way[] = [];
    let ways: Way[] = [{ ids: [to], logp: 0, place: 0 }];
    for (let t = 0; t < long - 1 && ways.length; t += 1) {
      const found: { way: Way; id: number; logp: number }[] = [];
      for (const way of ways) {
        const { x, out, logits } = of, word = state(of.words, way.ids[t]), there = state(of.there, t);
        for (let i = 0; i < wide; i += 1) x[i] = word[i] + there[i];
        for (let n = 0; n < says; n += 1) {
          const name = `dec.${n}`, base = way.place * size, normed = of.normed.subarray(0, wide) as Numbers;
          this.norm(x, normed);
          this.keep(`${name}.own`, normed, of[`sk${n}`], of[`sv${n}`], base, t);
          this.look(`${name}.own`, normed, of[`sk${n}`], of[`sv${n}`], base, t + 1, x);
          this.norm(x, normed);
          this.look(`${name}.over`, normed, of[`rk${n}`], of[`rv${n}`], 0, T, x);
          this.think(name, x);
        }
        this.norm(x, out);
        this.read(of.words, out, logits, words, wide);
        const fits = (id: number) => id === end || (chinese ? id > 1 && id < letters : id >= letters && id < words - 4);
        let most = -Infinity, sum = 0;
        for (let id = 0; id < words; id += 1) if (fits(id)) most = Math.max(most, logits[id]);
        for (let id = 0; id < words; id += 1) if (fits(id)) sum += Math.exp(logits[id] - most);
        const over = most + Math.log(sum);
        for (let id = 0; id < words; id += 1) if (fits(id) && logits[id] > most - 6) found.push({ way, id, logp: way.logp + logits[id] - over });
      }
      found.sort((a, b) => b.logp - a.logp);
      const next = found.slice(0, WAYS), free = new Set(Array.from({ length: WAYS }, (_, i) => i)), kept: Way[] = [];
      for (const { way, id, logp } of next) if (id === end) done.push({ ids: way.ids, logp: logp / Math.max(1, t) ** 0.7, place: -1 });
      const on = next.filter(({ id }) => id !== end);
      // The first to go on from a way takes its place; any other is given a copy of what it said.
      const owners = new Map<Way, number>();
      for (const one of on) if (!owners.has(one.way)) { owners.set(one.way, one.way.place); free.delete(one.way.place); }
      const taken = new Set<Way>();
      for (const { way, id, logp } of on) {
        let { place } = way;
        if (taken.has(way)) {
          place = free.values().next().value!;
          free.delete(place);
          for (let n = 0; n < says; n += 1) for (const part of [of[`sk${n}`], of[`sv${n}`]]) part.copyWithin(place * size, way.place * size, (way.place + 1) * size);
        }
        taken.add(way);
        kept.push({ ids: [...way.ids, id], logp, place });
      }
      ways = kept;
      if (done.length >= WAYS || done.length && ways.length && Math.max(...done.map(({ logp }) => logp)) > ways[0].logp / Math.max(1, t) ** 0.7 + 1.5) break;
    }
    return (done.sort((a, b) => b.logp - a.logp)[0] ?? ways[0])?.ids.slice(1) ?? [];
  }
}
