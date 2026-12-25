// Daughter itself: two layers, each of two heads and 128 neurons, and a third way of writing, which copies a character
// that is already on the page. It takes in one character at a time and says how likely every character is to be the next,
// and, asked, how it came to that: what its R lenses read half way through, which neurons wrote for a character, and where
// it looked. Any of its neurons can be tied: held open or shut while it writes. Its numbers are those of the published model
// (scripts/daughter/check.mjs holds it to them).
import { kernel, type Kernel } from "./kernel";

export const WIDTH = 128, SIZE = 384, SPAN = 128, LAYERS = 2, HEADS = 2, NEURONS = 128;
/** Its neurons by number: layer 0's 128 and layer 1's; and then those of its attention, 128 to a head. */
export const BLOSSOMS = LAYERS * NEURONS, ALL = BLOSSOMS + LAYERS * HEADS * WIDTH;
const HALF = WIDTH / 2, SCALE = 1 / Math.sqrt(WIDTH), LOOKERS = LAYERS * HEADS + 1, COPIER = LOOKERS - 1;

/** Where its mind can be read on the way to a character: as the last one is taken in, after each layer's heads and after
 * each layer's neurons. */
export const DEPTHS = 5;

/** The matrices, in the order the file has them (scripts/daughter/weights.py), and how many rows each is. */
const PARTS: readonly (readonly [name: string, rows: number])[] = [
  ["embed", SIZE], ["unembed", SIZE],
  ...[0, 1].flatMap((layer) => [...[0, 1].flatMap((head) => ["q", "k", "v", "o"].map((part) => [`${layer}.${head}.${part}`, WIDTH] as const)), [`${layer}.reads`, NEURONS] as const, [`${layer}.writes`, NEURONS] as const]),
  ["copy.q", WIDTH], ["copy.k", WIDTH], ["lens.mid0", WIDTH], ["lens.out0", WIDTH], ["lens.mid1", WIDTH],
];
/** The same for its attention neurons, which come after it in a file of their own: what each is read by, and what it writes. */
const LEAVES: typeof PARTS = [0, 1, 2, 3].flatMap((n) => [[`${n >> 1}.${n & 1}.filters`, WIDTH], [`${n >> 1}.${n & 1}.leaves`, WIDTH]] as const);
const [MAGIC, ATTENDED] = ["DAUGHTER", "ATTENDED"];
const count = (parts: typeof PARTS) => parts.reduce((sum, [, rows]) => sum + rows * WIDTH, 0), bytes = (loose: number, parts: typeof PARTS) => MAGIC.length + loose * 4 + parts.reduce((sum, [, rows]) => sum + rows * (4 + WIDTH * 2), 0);
export const BYTES = bytes(SIZE, PARTS), LEAF_BYTES = bytes(ALL - BLOSSOMS, LEAVES);

/** A neuron that is held while it writes: `hold` is the share of its own firing that is kept from it (1 shuts it), and `push`
 * what is added at every character, in its own measure. */
export interface Tie { n: number; hold: number; push: number }

/** How far each looker's score for a character falls with how far back it stands: the first head of a layer sees little
 * but the last one or two, the second further, and the copier furthest. */
const FALLS = [[0, 2.5], [0, 0.7], [0.7, 0.45]].map(([level, slope]) => Float32Array.from({ length: SPAN }, (_, back) => level - slope * Math.log1p(Math.abs(back - 1))));

/** A stretch of the kernel's memory. */
type Numbers = Float32Array<ArrayBuffer>;

export class Mind {
  /** How likely each character is to come next. */
  readonly p = new Float32Array(SIZE);
  /** What it holds: the characters it has taken in, and how many. */
  readonly ids = new Uint16Array(SPAN);
  length = 0;
  /** How hard each neuron fired on the last one, by layer; and how hard it would have, were it not tied. */
  readonly act: Numbers[];
  readonly own = Array.from({ length: LAYERS }, () => new Float32Array(NEURONS));
  /** Where each head looked from it, and, last, how much of the next character it would copy from each place. */
  readonly looks = Array.from({ length: LOOKERS }, () => new Float32Array(SPAN));

  private k: Kernel;
  private top = 64;
  private of: Record<string, Numbers> = {};
  private bias: Float32Array;
  private keys: Numbers[];
  private values: Numbers[];
  /** Half of each key is the key of the character before, so the last one's is kept for the next. */
  private before = Array.from({ length: LOOKERS }, () => new Float32Array(HALF));
  private x: Numbers;
  private h: Numbers;
  private q: Numbers;
  private key: Numbers;
  private v: Numbers;
  private score: Numbers;
  private logits: Numbers;
  private added = [new Float32Array(WIDTH), new Float32Array(WIDTH)];
  /** What it carried at each depth, for the last character. */
  private states = Array.from({ length: DEPTHS }, () => new Float32Array(WIDTH));
  /** What each neuron but layer 1's writes, as the end of the model will read it. */
  private carried: Numbers;
  /** What each head had gathered for the last character, and what its neurons fire at with nothing gathered. */
  private gathered: Numbers[];
  private rests: Float32Array | null = null;
  private ties: readonly Tie[] = [];

  constructor(file: ArrayBuffer, plain = false) {
    this.k = kernel((count(PARTS) + count(LEAVES) + LOOKERS * SPAN * WIDTH * 2 + 48 * WIDTH * 4 + ALL * WIDTH) * 4 + 65536, plain);
    this.bias = this.unpack(file, MAGIC, SIZE, PARTS);
    const each = (many: number, size: number) => Array.from({ length: many }, () => this.room(size));
    this.keys = each(LOOKERS, SPAN * WIDTH);
    this.values = each(LOOKERS - 1, SPAN * WIDTH);
    [this.x, this.h, this.q, this.key, this.v] = each(5, WIDTH);
    this.gathered = each(LOOKERS - 1, WIDTH);
    this.act = each(LAYERS, NEURONS);
    this.score = this.room(SPAN);
    this.logits = this.room(SIZE);
    this.carried = this.room(ALL * WIDTH);
    this.carry("lens.out0", "0.writes", 0);
  }
  /** Take in its attention neurons, which it can do without. */
  leaf(file: ArrayBuffer) {
    this.rests = this.unpack(file, ATTENDED, ALL - BLOSSOMS, LEAVES);
    for (let n = 0; n < LOOKERS - 1; n += 1) this.carry(n < HEADS ? "lens.mid0" : "lens.mid1", `${n >> 1}.${n & 1}.leaves`, BLOSSOMS + n * WIDTH);
  }
  private carry(lens: string, writes: string, from: number) {
    for (let n = 0; n < NEURONS; n += 1) this.read(lens, this.of[writes].subarray(n * WIDTH, (n + 1) * WIDTH) as Numbers, this.carried.subarray((from + n) * WIDTH, (from + n + 1) * WIDTH) as Numbers, WIDTH);
  }
  /** Lay out a file's matrices. Gives back the loose numbers it opens with. */
  private unpack(file: ArrayBuffer, magic: string, loose: number, parts: typeof PARTS) {
    if (file.byteLength !== bytes(loose, parts) || String.fromCharCode(...new Uint8Array(file, 0, magic.length)) !== magic) throw new Error("Daughter's weights did not arrive whole");
    let at = magic.length;
    const first = new Float32Array(file.slice(at, (at += loose * 4)));
    for (const [name, rows] of parts) {
      const scale = new Float32Array(file.slice(at, (at += rows * 4))), whole = new Int16Array(file, at, rows * WIDTH), into = (this.of[name] = this.room(rows * WIDTH));
      at += whole.byteLength;
      for (let n = 0; n < whole.length; n += 1) into[n] = whole[n] * scale[n >> 7];
    }
    return first;
  }

  /** Tie these neurons, and no others, from here on. */
  tie(ties: readonly Tie[]) {
    const [now, next] = [this.ties, ties].map((list) => JSON.stringify(list));
    if (now === next) return;
    this.ties = ties;
    // (What it holds was taken in under the others.)
    this.rewind(0);
  }
  private rewind(to: number) {
    // The half of a key that waits for the next character is in the row of the one that came next.
    if (to < this.length) for (let n = 0; n < LOOKERS; n += 1) this.before[n].set(this.keys[n].subarray(to * WIDTH, to * WIDTH + HALF));
    if (!to) for (const half of this.before) half.fill(0);
    this.length = Math.min(this.length, to);
  }

  private room(count: number): Numbers {
    const made = new Float32Array(this.k.memory, this.top, count);
    this.top += Math.ceil(count / 16) * 64;
    if (this.top > this.k.memory.byteLength) throw new Error("Daughter's memory is too small");
    return made;
  }
  private read(name: string, x: Numbers, out: Numbers, rows: number) { this.k.read(this.of[name].byteOffset, x.byteOffset, out.byteOffset, rows, WIDTH); }
  /** What a state is read as: scaled to the size that every part of the model expects. Says by how much. */
  private level(x: Float32Array) {
    let sum = 0;
    for (let i = 0; i < WIDTH; i += 1) sum += x[i] * x[i];
    const by = 1 / Math.sqrt(sum / WIDTH + 1e-6);
    for (let i = 0; i < WIDTH; i += 1) this.h[i] = x[i] * by;
    return by;
  }
  /** A looker's score for every character so far; the highest is given back. */
  private seek(n: number, t: number) {
    const { q, key, score } = this, name = n === COPIER ? "copy" : `${n >> 1}.${n & 1}`, keys = this.keys[n], before = this.before[n], falls = FALLS[n === COPIER ? 2 : n & 1], at = t * WIDTH;
    this.read(`${name}.q`, this.h, q, WIDTH);
    this.read(`${name}.k`, this.h, key, WIDTH);
    for (let i = 0; i < HALF; i += 1) { keys[at + i] = before[i]; before[i] = key[i]; keys[at + HALF + i] = key[HALF + i]; }
    this.k.read(keys.byteOffset, q.byteOffset, score.byteOffset, t + 1, WIDTH);
    let most = -Infinity;
    for (let j = 0; j <= t; j += 1) { const s = (score[j] = score[j] * SCALE + falls[t - j]); if (s > most) most = s; }
    return most;
  }

  /** Take in one character. */
  step(id: number) {
    const { x, h, v, score, logits, p, states, added, ties } = this, t = this.length;
    if (t >= SPAN) throw new Error("Daughter holds no more than 128 characters");
    this.ids[t] = id;
    x.set(this.of.embed.subarray(id * WIDTH, (id + 1) * WIDTH));
    states[0].set(x);
    for (let layer = 0; layer < LAYERS; layer += 1) {
      this.level(x);
      for (let head = 0; head < HEADS; head += 1) {
        const n = layer * HEADS + head, most = this.seek(n, t), values = this.values[n], look = this.looks[n];
        this.read(`${layer}.${head}.v`, h, v, WIDTH);
        values.set(v, t * WIDTH);
        let sum = 0;
        for (let j = 0; j <= t; j += 1) sum += (score[j] = Math.exp(score[j] - most));
        for (let j = 0; j <= t; j += 1) look[j] = score[j] /= sum;
        v.fill(0);
        this.k.write(values.byteOffset, score.byteOffset, v.byteOffset, t + 1, WIDTH);
        this.gathered[n].set(v);
        this.read(`${layer}.${head}.o`, v, this.q, WIDTH);
        const add = added[head], first = BLOSSOMS + n * WIDTH;
        add.set(this.q);
        for (const tie of ties) if (tie.n >= first && tie.n < first + WIDTH) {
          const own = tie.n - first, by = tie.push - tie.hold * this.fired(n, own), leaves = this.of[`${layer}.${head}.leaves`];
          for (let i = 0; i < WIDTH; i += 1) add[i] += by * leaves[own * WIDTH + i];
        }
      }
      // (Both heads read the same thing, and write once both have.)
      for (let i = 0; i < WIDTH; i += 1) x[i] += added[0][i] + added[1][i];
      states[layer * 2 + 1].set(x);
      this.level(x);
      const act = this.act[layer];
      this.read(`${layer}.reads`, h, act, NEURONS);
      for (let n = 0; n < NEURONS; n += 1) if (act[n] < 0) act[n] = 0;
      this.own[layer].set(act);
      for (const { n, hold, push } of ties) if (n >> 7 === layer) act[n & 127] = act[n & 127] * (1 - hold) + push;
      this.k.write(this.of[`${layer}.writes`].byteOffset, act.byteOffset, x.byteOffset, NEURONS, WIDTH);
      states[layer * 2 + 2].set(x);
    }
    this.level(x);
    this.read("unembed", h, logits, SIZE);
    let most = this.seek(COPIER, t), sum = 0;
    for (let c = 0; c < SIZE; c += 1) { const s = (logits[c] += this.bias[c]); if (s > most) most = s; }
    for (let c = 0; c < SIZE; c += 1) sum += p[c] = Math.exp(logits[c] - most);
    for (let j = 0; j <= t; j += 1) sum += score[j] = Math.exp(score[j] - most);
    for (let c = 0; c < SIZE; c += 1) p[c] /= sum;
    const copies = this.looks[COPIER];
    for (let j = 0; j <= t; j += 1) p[this.ids[j]] += copies[j] = score[j] / sum;
    this.length += 1;
    return p;
  }

  /** Hold just these characters, at least one and no more than 128. What it already holds of them it doesn't take in again. */
  hold(ids: ArrayLike<number>, from = 0, to = ids.length) {
    const count = to - from;
    let same = 0;
    while (same < this.length && same < count - 1 && this.ids[same] === ids[from + same]) same += 1;
    this.rewind(same);
    for (let i = from + same; i < to; i += 1) this.step(ids[i]);
    return this.p;
  }

  /** What it had in mind at some depth of the last step, as if it had to write then: a score for each character, which can
   * be ranked but not compared with another depth's. */
  lens(depth: number, out: Float32Array = new Float32Array(SIZE)) {
    const state = this.states[depth];
    if (depth === 0 || depth === DEPTHS - 1) this.level(state);
    else {
      this.v.set(state);
      this.read(["", "lens.mid0", "lens.out0", "lens.mid1"][depth], this.v, this.q, WIDTH);
      this.level(this.q);
    }
    this.read("unembed", this.h, this.logits, SIZE);
    for (let c = 0; c < SIZE; c += 1) out[c] = this.logits[c] + this.bias[c];
    return out;
  }

  /** How hard a neuron would have fired for the last character by itself. */
  alone(n: number) { return n < BLOSSOMS ? this.own[n >> 7][n & 127] : this.fired((n - BLOSSOMS) >> 7, n & 127); }
  /** What neuron `i` of a head fired at for the last character. */
  private fired(head: number, i: number) {
    const filters = this.of[`${head >> 1}.${head & 1}.filters`], gathered = this.gathered[head];
    let sum = -this.rests![head * WIDTH + i];
    for (let k = 0; k < WIDTH; k += 1) sum += filters[i * WIDTH + k] * gathered[k];
    return sum;
  }
  /** What every neuron fired at for the last character (those of its attention only once they are here). */
  firing(out: Float32Array = new Float32Array(ALL), among = ALL) {
    out.set(this.act[0]);
    out.set(this.act[1], NEURONS);
    if (this.rests && among > BLOSSOMS) for (let head = 0; head < LOOKERS - 1; head += 1) {
      this.read(`${head >> 1}.${head & 1}.filters`, this.gathered[head], this.q, WIDTH);
      for (let i = 0; i < WIDTH; i += 1) out[BLOSSOMS + head * WIDTH + i] = this.q[i] - this.rests[head * WIDTH + i];
    }
    return out;
  }
  /** About how much each neuron did for a character's being next: what it added to that character's score over what it
   * added to the rest, had everything after it been a straight line. `without` says it exactly, one neuron at a time. */
  credit(id: number, fired = this.firing(), out: Float32Array = new Float32Array(ALL), among = ALL) {
    const { v, q, p, of: { unembed } } = this, own = id * WIDTH;
    this.logits.set(p);
    v.fill(0);
    this.k.write(unembed.byteOffset, this.logits.byteOffset, v.byteOffset, SIZE, WIDTH);
    for (let i = 0; i < WIDTH; i += 1) v[i] = unembed[own + i] - v[i];
    const by = this.level(this.states[DEPTHS - 1]);
    for (let at = 0; at < (this.rests ? among : BLOSSOMS); at += WIDTH) {
      this.k.read((at === NEURONS ? this.of["1.writes"].byteOffset : this.carried.byteOffset + at * WIDTH * 4), v.byteOffset, q.byteOffset, WIDTH, WIDTH);
      for (let n = 0; n < WIDTH; n += 1) out[at + n] = fired[at + n] * q[n] * by;
    }
    return out;
  }
  /** How likely a character would have been to come next had each of these neurons not fired for it. */
  without(id: number, neurons: readonly number[]) {
    const { ties } = this, last = this.ids[this.length - 1], out = neurons.map((n) => {
      this.rewind(this.length - 1);
      this.ties = [...ties.filter((tie) => tie.n !== n), { n, hold: 1, push: 0 }];
      return this.step(last)[id];
    });
    this.rewind(this.length - 1);
    this.ties = ties;
    this.step(last);
    return out;
  }

  /** How much of a character's chance came from copying one that is on the page. */
  copied(id: number) {
    let sum = 0;
    for (let j = 0; j < this.length; j += 1) if (this.ids[j] === id) sum += this.looks[COPIER][j];
    return sum / this.p[id];
  }
}

/** Where its memory of a text begins when it comes to write character `at`. It holds 128; when it is full it lets go of the
 * first half and reads the other again, as OpenAI's sampler does. */
export const since = (at: number) => (at > SPAN ? (SPAN / 2) * Math.ceil((at - SPAN) / (SPAN / 2)) : 0);
