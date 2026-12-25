// Between Chinese and English by two of Mozilla's models, the ones in Firefox Translations (MPL 2.0), cut down to what Daughter's
// page needs of them (scripts/daughter/translator.py): from its characters to English, which was trained further on what a larger
// model made of its own verses (scripts/daughter/student.py), and from English to nothing but its characters. They run on the
// kernel that Daughter runs on. Six layers read a sentence with attention;
// four say it over in the other language, each remembering what it has said in a simple recurrent unit, as Marian's do.
import { kernel, type Kernel } from "./kernel";

type Numbers = Float32Array<ArrayBuffer>;
/** A translation, and for each of its words the characters of the sentence that it was made from, with how much each had to do with
 * it (0 to 1), the first the most. */
export interface Said { text: string; from: [at: number, share: number][][] }
/** A matrix kept in bytes: where it begins, how many rows of how many it has, and what one of its bytes is worth. */
interface Bytes { at: number; rows: number; wide: number; by: number }
interface About {
  /** The pieces that what is read is cut into, with how likely each is; and those that its translation is put together from. */
  from: string[]; likely: number[]; to: string[];
  /** How many of `to` are written as they are. Those after stand for a word that Daughter lacks, and are written as the nearest
   * one it has. */
  own: number;
  width: number; heads: number; inner: number; reads: number; says: number;
  /** Every part of the file in turn: its name, its rows, their width, and what a byte is worth, or nought for plain numbers. */
  parts: [name: string, rows: number, wide: number, by: number][];
}

const MAGIC = "TRANSLAT", LONG = 96, END = 0, UNKNOWN = 1;

export class Translator {
  private k: Kernel;
  private at = 0;
  private bytes: Record<string, Bytes> = {};
  private of: Record<string, Numbers> = {};
  private about: About;
  private pieces = new Map<string, number>();
  private longest = 1;
  private least = 0;
  /** For each piece that is read, the ones that may come of it: from `starts[n]` to `starts[n + 1]` in `words`. Into Daughter's
   * characters any may, and there is no such list. */
  private starts: Uint32Array;
  private words: Uint16Array;
  private whole: Int16Array;
  private sums: Int32Array;
  private which: Int32Array;
  private each: number;

  constructor(file: ArrayBuffer, plain = false) {
    const view = new DataView(file), told = view.getUint32(8, true);
    if (String.fromCharCode(...new Uint8Array(file, 0, 8)) !== MAGIC) throw new Error("The translator's weights did not arrive whole");
    const about = (this.about = JSON.parse(new TextDecoder().decode(new Uint8Array(file, 12, told))) as About), { width, heads, inner, reads, says, from, likely } = about;
    this.each = width / heads;
    from.forEach((piece, n) => { this.pieces.set(piece, n); this.longest = Math.max(this.longest, piece.length); });
    this.least = Math.min(...likely) - 10;
    const size = ([, rows, wide, by]: About["parts"][number]) => rows * wide * (by ? 1 : 4), held = about.parts.reduce((sum, part) => sum + size(part) + 16, 0);
    if (file.byteLength !== about.parts.reduce((sum, part) => sum + size(part), 12 + told)) throw new Error("The translator's weights did not arrive whole");
    this.k = kernel(held + (LONG * width * (4 + 2 * says) + 12 * width + 8 * inner + about.to.length) * 4 + 65536, plain);
    let here = 12 + told;
    for (const part of about.parts) {
      const [name, rows, wide, by] = part;
      if (by) { this.bytes[name] = { at: this.at, rows, wide, by }; new Uint8Array(this.k.memory, this.at).set(new Uint8Array(file, here, rows * wide)); this.at += Math.ceil((rows * wide) / 16) * 16; }
      else if (name === "starts" || name === "words") { /* read below: they are no weights */ }
      else this.room(name, rows * wide).set(new Float32Array(file.slice(here, here + rows * wide * 4)));
      here += size(part);
    }
    const { starts, words } = this.lists(file, 12 + told);
    this.starts = starts; this.words = words;
    for (const name of ["x", "y", "q", "out", "gate"]) this.room(name, width);
    this.room("hidden", inner); this.room("score", LONG); this.room("logits", about.to.length);
    this.room("states", LONG * width); this.room("next", LONG * width); this.room("k", LONG * width); this.room("v", LONG * width);
    for (let n = 1; n <= says; n += 1) { this.room(`k${n}`, LONG * width); this.room(`v${n}`, LONG * width); }
    this.whole = new Int16Array(this.k.memory, this.take(inner * 2), inner);
    this.sums = new Int32Array(this.k.memory, this.take(width * 4), width);
    this.tells = `say${says}.over`;
    this.which = new Int32Array(this.k.memory, this.take(inner * 6 + 12), Math.floor(inner * 1.5) + 3);
  }
  private lists(file: ArrayBuffer, here: number) {
    let starts = new Uint32Array(0), words = new Uint16Array(0);
    for (const [name, rows, wide, by] of this.about.parts) {
      const size = rows * wide * (by ? 1 : 4);
      if (name === "starts") starts = new Uint32Array(file.slice(here, here + size));
      if (name === "words") words = new Uint16Array(file.slice(here, here + size));
      here += size;
    }
    return { starts, words };
  }
  private take(bytes: number) { const from = this.at; this.at += Math.ceil(bytes / 16) * 16; return from; }
  private room(name: string, count: number): Numbers { return (this.of[name] = new Float32Array(this.k.memory, this.take(count * 4), count)); }

  /** Put `x` into whole numbers, and give what one of them is worth. */
  private count(x: Numbers) {
    const { whole } = this;
    let most = 1e-9;
    for (let i = 0; i < x.length; i += 1) { const a = Math.abs(x[i]); if (a > most) most = a; }
    const by = 32767 / most;
    for (let i = 0; i < x.length; i += 1) whole[i] = Math.round(x[i] * by);
    return 1 / by;
  }
  /** A matrix of bytes and what is added to it, times what has been counted last. */
  private turn(name: string, worth: number, out: Numbers) {
    const m = this.bytes[`${name}.w`], plus = this.of[`${name}.b`];
    this.k.tell(m.at, this.whole.byteOffset, out.byteOffset, m.rows, m.wide, m.by * worth);
    if (plus) for (let i = 0; i < m.rows; i += 1) out[i] += plus[i];
  }
  /** Add `y` to `x`, and bring it back to one size. */
  private settle(name: string, x: Numbers, y: Numbers) {
    const wide = x.length, scale = this.of[`${name}.scale`], shift = this.of[`${name}.shift`];
    let sum = 0, square = 0;
    for (let i = 0; i < wide; i += 1) sum += x[i] += y[i];
    const mean = sum / wide;
    for (let i = 0; i < wide; i += 1) { const a = x[i] - mean; square += a * a; }
    const by = 1 / Math.sqrt(square / wide + 1e-9);
    for (let i = 0; i < wide; i += 1) x[i] = (x[i] - mean) * by * scale[i] + shift[i];
  }

  /** Keep what a place offers to those that look at it: each head's keys and values lie together. */
  private keep(name: string, x: Numbers, keys: Numbers, values: Numbers, t: number) {
    const { q, out } = this.of, { each, about: { heads } } = this, worth = this.count(x);
    this.turn(`${name}.k`, worth, q);
    this.turn(`${name}.v`, worth, out);
    for (let h = 0; h < heads; h += 1) for (let i = 0, a = (h * LONG + t) * each, b = h * each; i < each; i += 1) { keys[a + i] = q[b + i]; values[a + i] = out[b + i]; }
  }
  private look(name: string, x: Numbers, keys: Numbers, values: Numbers, T: number) {
    const { q, out, score, y } = this.of, { each, k, about: { heads } } = this, by = 1 / Math.sqrt(each);
    this.turn(`${name}.q`, this.count(x), q);
    out.fill(0);
    const { near } = this;
    for (let h = 0; h < heads; h += 1) {
      const from = h * LONG * each * 4;
      k.read(keys.byteOffset + from, q.byteOffset + h * each * 4, score.byteOffset, T, each);
      let most = -Infinity, sum = 0;
      for (let t = 0; t < T; t += 1) if (score[t] > most) most = score[t];
      for (let t = 0; t < T; t += 1) sum += score[t] = Math.exp((score[t] - most) * by);
      for (let t = 0; t < T; t += 1) score[t] /= sum;
      // (Of the last layer's heads, the first was taught to look at what each word is a translation of.)
      if (!h && near && name === this.tells) for (let t = 0; t < T; t += 1) near[t] = score[t];
      k.write(values.byteOffset + from, score.byteOffset, out.byteOffset + h * each * 4, T, each);
    }
    this.turn(`${name}.o`, this.count(out), y);
    this.settle(name, x, y);
  }
  private think(name: string, x: Numbers) {
    const { hidden, y } = this.of, { which, sums, k } = this, back = this.bytes[`${name}.back.w`], plus = this.of[`${name}.back.b`];
    this.turn(`${name}.on`, this.count(x), hidden);
    // Most of its units are quiet at any one time, and only the others' rows are added up.
    let most = 0, all = 0, n = 0;
    for (let i = 0; i < hidden.length; i += 1) if (hidden[i] > 0) { all += hidden[i]; if (hidden[i] > most) most = hidden[i]; }
    if (most) {
      const by = Math.min(32767 / most, 1.6e7 / all);
      for (let i = 0, odd = false; i < hidden.length; i += 1) {
        const share = hidden[i] > 0 ? Math.round(hidden[i] * by) : 0;
        if (!share) continue;
        if (odd) { which[n - 2] = back.at + i * back.wide; which[n - 1] |= share << 16; } else { which[n] = which[n + 1] = back.at + i * back.wide; which[n + 2] = share; n += 3; }
        odd = !odd;
      }
      sums.fill(0);
      k.tally(which.byteOffset, sums.byteOffset, n / 3, back.wide);
      for (let i = 0; i < y.length; i += 1) y[i] = sums[i] * (back.by / by) + plus[i];
    } else y.set(plus);
    this.settle(name, x, y);
  }

  /** Where the first head of the last layer that says it over puts what it looked at, while that is wanted. */
  private near: Float32Array | null = null;
  private tells: string;

  /** Cut a sentence into the likeliest run of pieces; `spans` gets where each begins and ends in it. */
  private cut(text: string, spans?: [number, number][]): number[] {
    const { pieces } = this, of = `▁${text.replaceAll("？", "?").replaceAll("！", "!").replaceAll("，", ",").replaceAll("＊", "*").replace(/[‘’]/g, "'").replace(/[“”]/g, '"').trim().replace(/\s+/g, "▁")}`;
    const best = new Float64Array(of.length + 1).fill(-Infinity), from = new Int32Array(of.length + 1), as: number[][] = [[]];
    best[0] = 0;
    for (let i = 0; i < of.length; i += 1) {
      if (best[i] === -Infinity) continue;
      let alone = false;
      for (let k = i + 1; k <= Math.min(of.length, i + this.longest); k += 1) {
        const n = pieces.get(of.slice(i, k));
        if (n === undefined) continue;
        if (k === i + 1) alone = true;
        const score = best[i] + this.about.likely[n];
        if (score > best[k]) { best[k] = score; from[k] = i; as[k] = [n]; }
      }
      // A character it has no piece for is spelled out by its bytes, where it has those.
      if (!alone && best[i] + this.least > best[i + 1]) { best[i + 1] = best[i] + this.least; from[i + 1] = i; as[i + 1] = pieces.has("<0xE4>") ? Array.from(new TextEncoder().encode(of[i]), (byte) => pieces.get(`<0x${byte.toString(16).toUpperCase().padStart(2, "0")}>`) ?? UNKNOWN) : [UNKNOWN]; }
    }
    const out: number[] = [];
    // (The first character of `of` stands before the sentence.)
    for (let k = of.length; k > 0; k = from[k]) { out.unshift(...as[k]); spans?.unshift(...as[k].map((): [number, number] => [Math.max(0, from[k] - 1), k - 1])); }
    return out;
  }
  private word(name: "here" | "there", n: number, t: number, x: Numbers) {
    const m = this.bytes[name], half = x.length / 2, row = new Int8Array(this.k.memory, m.at + n * m.wide, m.wide), by = m.by * Math.sqrt(x.length);
    for (let i = 0; i < half; i += 1) { const a = t * Math.exp((-i * Math.log(10000)) / (half - 1)); x[i] = (n < 0 ? 0 : row[i] * by) + Math.sin(a); x[half + i] = (n < 0 ? 0 : row[half + i] * by) + Math.cos(a); }
  }

  /** Read a sentence; gives its pieces. */
  private read(text: string, spans?: [number, number][]) {
    const { of, about: { width, reads, says } } = this, ids = [...this.cut(text, spans), END].slice(0, LONG), T = ids.length, state = (m: Numbers, t: number) => m.subarray(t * width, (t + 1) * width) as Numbers;
    ids.forEach((id, t) => this.word("here", id, t, state(of.states, t)));
    for (let n = 1; n <= reads; n += 1) {
      for (let t = 0; t < T; t += 1) this.keep(`read${n}.own`, state(of.states, t), of.k, of.v, t);
      for (let t = 0; t < T; t += 1) this.look(`read${n}.own`, state(of.states, t), of.k, of.v, T);
      for (let t = 0; t < T; t += 1) this.think(`read${n}.think`, state(of.states, t));
    }
    for (let n = 1; n <= says; n += 1) for (let t = 0; t < T; t += 1) this.keep(`say${n}.over`, state(of.states, t), of[`k${n}`], of[`v${n}`], t);
    return ids;
  }
  /** One step of saying it over: after `word`, in place `t`. Leaves in `x` what the next word is chosen by. */
  private step(word: number, t: number, cells: Float32Array[], T: number) {
    const { x, y, gate } = this.of, { of, about: { width, says } } = this;
    this.word("there", word, t, x);
    for (let n = 1; n <= says; n += 1) {
      const cell = cells[n - 1], worth = this.count(x);
      this.turn(`say${n}.gate`, worth, gate);
      this.turn(`say${n}.cell`, worth, y);
      for (let i = 0; i < width; i += 1) { const g = 1 / (1 + Math.exp(-gate[i])); cell[i] = g * cell[i] + (1 - g) * y[i]; y[i] = cell[i] > 0 ? cell[i] : 0; }
      this.settle(`say${n}.own`, x, y);
      this.look(`say${n}.over`, x, of[`k${n}`], of[`v${n}`], T);
      this.think(`say${n}.think`, x);
    }
    return this.count(x) * this.bytes.there.by;
  }

  /** One sentence in the other language, going `ways` ways at once: the ones that come easiest, the easiest first. `bare` leaves
   * out the words that would stand for others. */
  all(text: string, ways = 1, bare = false): (Said & { score: number })[] {
    const spans: [number, number][] = [], { of, about: { width, says, to } } = this, ids = this.read(text, spans), T = ids.length;
    if (T < 2) return [];
    // What may come of these pieces.
    const may = new Set<number>([END]), any = !this.words.length;
    for (const id of any ? [] : ids) for (let i = this.starts[id]; i < this.starts[id + 1]; i += 1) may.add(this.words[i]);
    const words = any ? Uint16Array.from({ length: bare ? this.about.own : to.length }, (_, n) => n) : Uint16Array.from(may), there = this.bytes.there, plus = of.last, logits = new Float64Array(words.length);
    interface Way { said: number[]; logp: number; cells: Float32Array[]; looked: Float32Array[] }
    let going: Way[] = [{ said: [], logp: 0, cells: Array.from({ length: says }, () => new Float32Array(width)), looked: [] }];
    const done: { said: number[]; score: number; looked: Float32Array[] }[] = [];
    for (let t = 0; t < Math.min(LONG, T * 2.5 + 1) && going.length; t += 1) {
      const found: { way: Way; word: number; logp: number }[] = [];
      for (const way of going) {
        this.near = new Float32Array(T);
        way.looked = [...way.looked, this.near];
        const worth = this.step(t ? way.said[t - 1] : -1, t, way.cells, T);
        let most = -Infinity, sum = 0;
        if (any) this.k.tell(there.at, this.whole.byteOffset, of.logits.byteOffset, there.rows, width, worth);
        for (let i = 0; i < words.length; i += 1) {
          if (!any) this.k.tell(there.at + words[i] * width, this.whole.byteOffset, of.logits.byteOffset, 1, width, worth);
          logits[i] = of.logits[any ? i : 0] + plus[words[i]];
          if (logits[i] > most) most = logits[i];
        }
        for (let i = 0; i < words.length; i += 1) sum += Math.exp(logits[i] - most);
        for (let i = 0; i < words.length; i += 1) if (ways === 1 ? logits[i] === most : logits[i] > most - 8) found.push({ way, word: words[i], logp: way.logp + logits[i] - most - Math.log(sum) });
      }
      found.sort((a, b) => b.logp - a.logp);
      const next: Way[] = [];
      for (const { way, word, logp } of found) {
        if (next.length >= ways) break;
        if (word === END) done.push({ said: way.said, looked: way.looked, score: logp / (t + 1) }); else next.push({ said: [...way.said, word], logp, looked: way.looked, cells: ways === 1 ? way.cells : way.cells.map((cell) => cell.slice()) });
      }
      if (done.length >= ways || ways === 1 && done.length) break;
      going = next;
    }
    this.near = null;
    if (!done.length) done.push(...going.slice(0, 1).map(({ said, looked, logp }) => ({ said, looked, score: logp / said.length })));
    return done.sort((a, b) => b.score - a.score).map(({ said, score, looked }) => ({ text: said.map((n) => to[n]).join("").replaceAll("▁", " ").trim(), score, from: this.origins(said, looked, spans, text) }));
  }
  /** Which characters of the sentence each word was made from, by where it was looking while it was put together. A word that is there
   * for the English alone (the, a) looks at what stands before the sentence, and so at little else. */
  private origins(said: number[], looked: Float32Array[], spans: [number, number][], text: string): Said["from"] {
    const { about: { to } } = this, letters = [...text], out: Said["from"] = [];
    let sum: Float32Array | null = null, all = 0;
    const put = () => {
      if (!sum) return;
      const most = Math.max(...sum);
      out.push([...sum].map((much, at): [number, number] => [at, much / all]).filter(([at]) => most > all * 0.06 && sum![at] > most * 0.34).sort((a, b) => b[1] - a[1]));
    };
    said.forEach((n, k) => {
      if (to[n].startsWith("▁") || !k) { put(); sum = new Float32Array(letters.length); all = 1e-9; }
      if (!/[\p{L}\p{N}]/u.test(to[n])) return;
      all += 1;
      looked[k].forEach((much, t) => { const [a, b] = spans[t] ?? [0, 0]; for (let i = a; i < b; i += 1) if (/[^\s，。？！,?!]/.test(letters[i] ?? " ")) sum![i] += much / (b - a); });
    });
    put();
    return out;
  }
  say(text: string, ways = 1): Said { return this.all(text, ways)[0] ?? { text: "", from: [] }; }

  /** How readily it would say each of some sentences as `line`: for each, the mean over the line's pieces of the log of their chance. */
  fits(line: string, sentences: string[]): number[] {
    const { about: { width, says, to, own } } = this, { there } = this.bytes, plus = this.of.last;
    this.known ??= new Map(to.slice(0, own).map((piece, n) => [piece, n]));
    const said: number[] = [], of = `▁${line.trim().replace(/[‘’]/g, "'").replace(/\s+/g, "▁")}`;
    for (let i = 0; i < of.length;) { let k = Math.min(of.length, i + 16); while (k > i && !this.known.has(of.slice(i, k))) k -= 1; if (k > i) { said.push(this.known.get(of.slice(i, k))!); i = k; } else i += 1; }
    said.push(END);
    return sentences.map((sentence) => {
      const T = this.read(sentence).length, cells = Array.from({ length: says }, () => new Float32Array(width));
      let sum = 0;
      said.forEach((word, t) => {
        this.k.tell(there.at, this.whole.byteOffset, this.of.logits.byteOffset, there.rows, width, this.step(t ? said[t - 1] : -1, t, cells, T));
        const { logits } = this.of;
        let most = -Infinity, all = 0;
        for (let n = 0; n < logits.length; n += 1) { logits[n] += plus[n]; if (logits[n] > most) most = logits[n]; }
        for (let n = 0; n < logits.length; n += 1) all += Math.exp(logits[n] - most);
        sum += logits[word] - most - Math.log(all);
      });
      return sum / said.length;
    });
  }
  private known: Map<string, number> | null = null;
}
