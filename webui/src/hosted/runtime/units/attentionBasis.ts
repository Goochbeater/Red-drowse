// The attention neurons of a layer that has none of its own. A softmax head compares a query with a key and passes a
// value on, and all three can be turned any way without changing what it does: no direction in them is a unit by itself.
// So one basis is fitted for each (independent component analysis of the head's keys, queries and output, as Neuron Lens
// fits them) and shipped as a file a layer. With filters `W` and their inverse `A`,
//
//     x = mu + sum_c A[:, c] (W (x - mu))_c        for every x,
//
// whatever the fit is worth: taken together the channels are the vector, so a head's score is exactly the sum over pairs
// of a query's and a key's channels, and its output exactly the sum over the output's.
//
// The filters are stored in units of each coordinate's spread, in half precision (`w[c, i] = W[c, i] std[i]`), the
// output's inverse beside them (`a[i, c] = A[i, c] / std[i]`: what a channel writes is wanted of every head at once). The
// inverses of the keys' and queries' filters are taken here, of the heads that are looked at.

/** One side's channels over a layer's heads. A channel's number is `head * headDim + c`; a table of poles holds every
 *  `+` pole, then every `-` one. */
export interface AttentionSide {
  readonly heads: number;
  readonly headDim: number;
  /** `[heads, headDim]` */
  readonly mu: Float32Array;
  readonly std: Float32Array;
  /** `[heads * headDim, headDim]`, half floats: channel by coordinate. */
  readonly w: Uint16Array;
  /** `[heads * headDim, headDim]`, half floats: coordinate by channel; the output's alone. */
  readonly a: Uint16Array | null;
  /** How surely another half of the text finds the channel again, `[channels]` of 255. */
  readonly steady: Uint8Array;
  /** Excess kurtosis: how far from ordinary noise. */
  readonly tails: Float32Array;
  /** `[2 * channels]`: its strongest firings, in spreads, and how often it goes past three. */
  readonly top: Float32Array;
  readonly often: Float32Array;
  /** `[2 * channels, 5]` token ids (-1: none): where it fires hardest, and the words at the other end. */
  readonly fires: Int32Array;
  readonly ends: Int32Array;
  /** How much of the firing those five words hold, of 255. */
  readonly focus: Uint8Array;
  readonly aim: Uint8Array;
  /** How alike the words of a list are, of 100: more so than that many of a hundred lists put together at random. */
  readonly firesAlike: Uint8Array;
  readonly endsAlike: Uint8Array;
}

export interface AttentionLayer {
  readonly layer: number;
  readonly heads: number;
  readonly keyHeads: number;
  readonly headDim: number;
  readonly k: AttentionSide;
  readonly q: AttentionSide;
  /** Null where a gate already gives the output neurons of its own. */
  readonly o: AttentionSide | null;
}

export type AttentionSideName = "k" | "q" | "o";

/** What the neurons of a layer's own queries and keys were seen with on the same text, on one side: where they ask (`q`), or
 *  where they are found (`k`). They are the model's own channels, so there is nothing to fit. `[2 * channels]` each. A QK
 *  neuron is a channel of both, and its words at the other end are those of the other side. Behind a map of the model's own a
 *  query neuron and a key neuron each have such words by themselves (`ends`): those the map makes the most of for it. */
export interface MatchSide {
  readonly channels: number;
  /** Its strongest firings, over what each channel of its head would have if all were alike. */
  readonly top: Float32Array;
  readonly fires: Int32Array;
  readonly focus: Uint8Array;
  readonly firesAlike: Uint8Array;
  readonly ends?: Int32Array;
  readonly aim?: Uint8Array;
  readonly endsAlike?: Uint8Array;
}

export interface MatchLayer {
  readonly layer: number;
  readonly q: MatchSide;
  readonly k: MatchSide;
}

const NAMED = 5;

let half: Float32Array | null = null;
/** Every half float, by its bits. */
function halves(): Float32Array {
  if (half !== null) return half;
  half = new Float32Array(65536);
  for (let bits = 0; bits < 65536; bits += 1) {
    const sign = bits & 0x8000 ? -1 : 1, exponent = (bits >>> 10) & 31, fraction = bits & 1023;
    half[bits] = sign * (exponent === 0 ? fraction * 2 ** -24 : exponent === 31 ? (fraction ? NaN : Infinity) : (1 + fraction / 1024) * 2 ** (exponent - 15));
  }
  return half;
}

function invalid(detail: string): Error {
  return Object.assign(new Error(`An attention layer file is damaged: ${detail}`), { code: "ATTENTION_PACK_INVALID", status: 409, recoverable: true });
}

/** A layer file's tensors by name, as views on its bytes. */
function tensorsOf(bytes: ArrayBuffer) {
  const size = bytes.byteLength < 8 ? 0 : new DataView(bytes).getUint32(0, true), base = 8 + size;
  if (size === 0 || base > bytes.byteLength || base % 8 !== 0) throw invalid("its header");
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, size))) as Record<string, { dtype: string; shape: number[]; data_offsets: [number, number] }>;
  const view = <T>(name: string, dtype: string, wanted: number[], width: number, make: (offset: number, length: number) => T): T => {
    const entry = header[name], count = wanted.reduce((a, b) => a * b, 1);
    if (!entry || entry.dtype !== dtype || entry.shape.join() !== wanted.join() || entry.data_offsets[1] - entry.data_offsets[0] !== count * width || base + entry.data_offsets[1] > bytes.byteLength) throw invalid(name);
    return make(base + entry.data_offsets[0], count);
  };
  return { header, view, wide: (values: Uint16Array) => { const table = halves(); return Float32Array.from(values, (bits) => table[bits]); } };
}

/** `channels` of the queries. (The keys can have fewer: several heads may read the same.) */
export function readMatchLayer(bytes: ArrayBuffer, layer: number, channels: number): MatchLayer {
  const { header, view, wide } = tensorsOf(bytes);
  const side = (name: "q" | "k", own: number): MatchSide => {
    if (!Number.isSafeInteger(own) || own < 1 || channels % own !== 0) throw invalid(name);
    const u8 = (what: string) => view(`${name}.${what}`, "U8", [2 * own], 1, (at, n) => new Uint8Array(bytes, at, n));
    const words = (what: string) => view(`${name}.${what}`, "I32", [2 * own, NAMED], 4, (at, n) => new Int32Array(bytes, at, n));
    return {
      channels: own, top: wide(view(`${name}.top`, "F16", [2 * own], 2, (at, n) => new Uint16Array(bytes, at, n))),
      fires: words("fires"), focus: u8("focus"), firesAlike: u8("fires_alike"),
      ...(header[`${name}.ends`] ? { ends: words("ends"), aim: u8("aim"), endsAlike: u8("ends_alike") } : {}),
    };
  };
  return { layer, q: side("q", channels), k: side("k", (header["k.top"]?.shape[0] ?? 0) / 2) };
}

export function readAttentionLayer(
  bytes: ArrayBuffer,
  layer: number,
  shape: { readonly heads: number; readonly keyHeads: number; readonly headDim: number },
): AttentionLayer {
  const { header, view, wide } = tensorsOf(bytes), { heads: H, keyHeads: G, headDim: d } = shape;
  const side = (name: AttentionSideName, heads: number): AttentionSide => {
    const channels = heads * d;
    const f32 = (what: string) => view(`${name}.${what}`, "F32", [heads, d], 4, (at, n) => new Float32Array(bytes, at, n));
    const f16 = (what: string, wanted: number[]) => view(`${name}.${what}`, "F16", wanted, 2, (at, n) => new Uint16Array(bytes, at, n));
    const i32 = (what: string) => view(`${name}.${what}`, "I32", [2 * channels, NAMED], 4, (at, n) => new Int32Array(bytes, at, n));
    const u8 = (what: string, wanted: number[]) => view(`${name}.${what}`, "U8", wanted, 1, (at, n) => new Uint8Array(bytes, at, n));
    return {
      heads, headDim: d, mu: f32("mu"), std: f32("std"), w: f16("w", [channels, d]), a: header[`${name}.a`] ? f16("a", [channels, d]) : null,
      steady: u8("steady", [channels]), tails: wide(f16("tails", [channels])), top: wide(f16("top", [2 * channels])), often: wide(f16("often", [2 * channels])),
      fires: i32("fires"), ends: i32("ends"), focus: u8("focus", [2 * channels]), aim: u8("aim", [2 * channels]),
      firesAlike: u8("fires_alike", [2 * channels]), endsAlike: u8("ends_alike", [2 * channels]),
    };
  };
  return { layer, heads: H, keyHeads: G, headDim: d, k: side("k", G), q: side("q", H), o: header["o.w"] ? side("o", H) : null };
}

/** `W (x - mu)`: how hard each of a head's channels fires on `x[at ...]`. */
export function firing(side: AttentionSide, head: number, x: ArrayLike<number>, at = 0): Float32Array {
  const { headDim: d, mu, std, w } = side, table = halves(), off = head * d, out = new Float32Array(d), told = new Float64Array(d);
  for (let i = 0; i < d; i += 1) told[i] = (x[at + i] - mu[off + i]) / std[off + i];
  for (let c = 0; c < d; c += 1) {
    const row = (off + c) * d;
    let sum = 0;
    for (let i = 0; i < d; i += 1) sum += table[w[row + i]] * told[i];
    out[c] = sum;
  }
  return out;
}

/** `firing` on `rows` vectors at once (`x` and what comes back are `[rows, headDim]`): the head's filters are unpacked once. */
export function firingRows(side: AttentionSide, head: number, x: Float32Array, rows: number): Float32Array {
  const { headDim: d, mu, std, w } = side, table = halves(), off = head * d, out = new Float32Array(rows * d), told = new Float32Array(rows * d), read = new Float32Array(d);
  for (let r = 0; r < rows; r += 1) for (let i = 0; i < d; i += 1) told[r * d + i] = (x[r * d + i] - mu[off + i]) / std[off + i];
  for (let c = 0; c < d; c += 1) {
    for (let i = 0, row = (off + c) * d; i < d; i += 1) read[i] = table[w[row + i]];
    for (let r = 0, at = 0; r < rows; r += 1, at += d) {
      let sum = 0, i = 0;
      for (; i + 3 < d; i += 4) sum += read[i] * told[at + i] + read[i + 1] * told[at + i + 1] + read[i + 2] * told[at + i + 2] + read[i + 3] * told[at + i + 3];
      for (; i < d; i += 1) sum += read[i] * told[at + i];
      out[at + c] = sum;
    }
  }
  return out;
}

/** `Aᵀ b`: how far each of a head's output channels carries along `b[at ...]`, for a side whose inverse is shipped. */
export function carrying(side: AttentionSide, head: number, b: ArrayLike<number>, at = 0): Float32Array {
  const { headDim: d, std, a } = side, table = halves(), off = head * d, out = new Float32Array(d);
  if (a === null) return basisOf(side, head).carrying(b, at);
  for (let i = 0; i < d; i += 1) {
    const by = b[at + i] * std[off + i], row = (off + i) * d;
    if (by !== 0) for (let c = 0; c < d; c += 1) out[c] += by * table[a[row + c]];
  }
  return out;
}

/** What one channel reads of its head's vector: `filterOf(side, channel) . (x - mu)` is how hard it fires. */
export function filterOf({ headDim: d, std, w }: AttentionSide, channel: number): Float32Array {
  const table = halves(), off = channel - (channel % d);
  return Float32Array.from({ length: d }, (_, i) => table[w[channel * d + i]] / std[off + i]);
}

/** `A[:, channel]`: what a spread of one channel adds to that vector. */
export function patternOf(side: AttentionSide, channel: number): Float32Array {
  const { headDim: d, std, a } = side, table = halves(), c = channel % d, off = channel - c;
  if (a === null) return basisOf(side, off / d).pattern(c);
  return Float32Array.from({ length: d }, (_, i) => table[a[(off + i) * d + c]] * std[off + i]);
}

/** A head's basis, with its filters' inverse at hand. */
export interface HeadBasis {
  /** `Aᵀ b` */
  carrying(b: ArrayLike<number>, at?: number): Float32Array;
  /** `A[:, channel]`: what one channel adds. */
  pattern(channel: number): Float32Array;
}

const bases = new WeakMap<AttentionSide, Map<number, HeadBasis>>();

/** (The factors of the heads that were looked at are kept with their layer's file.) */
export function basisOf(side: AttentionSide, head: number): HeadBasis {
  let own = bases.get(side);
  if (own === undefined) bases.set(side, own = new Map());
  let basis = own.get(head);
  if (basis === undefined) own.set(head, basis = factored(side, head));
  return basis;
}

/** `P w = L U`, by rows, with partial pivoting; the two solves a reading needs go through it. */
function factored(side: AttentionSide, head: number): HeadBasis {
  const { headDim: d, std, w } = side, table = halves(), off = head * d;
  const m = new Float64Array(d * d), order = Int32Array.from({ length: d }, (_, i) => i);
  for (let i = 0; i < d * d; i += 1) m[i] = table[w[off * d + i]];
  for (let k = 0; k < d; k += 1) {
    let best = k;
    for (let r = k + 1; r < d; r += 1) if (Math.abs(m[r * d + k]) > Math.abs(m[best * d + k])) best = r;
    if (m[best * d + k] === 0) throw invalid("a head's filters have no inverse");
    if (best !== k) {
      for (let c = 0; c < d; c += 1) { const held = m[k * d + c]; m[k * d + c] = m[best * d + c]; m[best * d + c] = held; }
      const held = order[k]; order[k] = order[best]; order[best] = held;
    }
    const pivot = 1 / m[k * d + k], from = k * d;
    for (let r = k + 1; r < d; r += 1) {
      const row = r * d, by = m[row + k] * pivot;
      m[row + k] = by;
      if (by !== 0) for (let c = k + 1; c < d; c += 1) m[row + c] -= by * m[from + c];
    }
  }
  return {
    carrying(b, at = 0) {
      // wᵀ y = std * b: Uᵀ z = std * b, Lᵀ x = z, y = Pᵀ x.
      const z = new Float64Array(d), out = new Float32Array(d);
      for (let i = 0; i < d; i += 1) z[i] = b[at + i] * std[off + i];
      for (let i = 0; i < d; i += 1) {
        const value = z[i] /= m[i * d + i];
        if (value !== 0) for (let c = i + 1; c < d; c += 1) z[c] -= value * m[i * d + c];
      }
      for (let i = d - 1; i > 0; i -= 1) {
        const value = z[i];
        if (value !== 0) for (let c = 0; c < i; c += 1) z[c] -= value * m[i * d + c];
      }
      for (let i = 0; i < d; i += 1) out[order[i]] = z[i];
      return out;
    },
    pattern(channel) {
      // w y = e: L z = P e, U y = z; the pattern is std * y.
      const y = new Float64Array(d), out = new Float32Array(d);
      for (let i = 0; i < d; i += 1) {
        let value = order[i] === channel ? 1 : 0;
        const row = i * d;
        for (let c = 0; c < i; c += 1) value -= m[row + c] * y[c];
        y[i] = value;
      }
      for (let i = d - 1; i >= 0; i -= 1) {
        const row = i * d;
        let value = y[i];
        for (let c = i + 1; c < d; c += 1) value -= m[row + c] * y[c];
        y[i] = value / m[row + i];
      }
      for (let i = 0; i < d; i += 1) out[i] = y[i] * std[off + i];
      return out;
    },
  };
}

/** What a channel was measured to do on the fitting text, at the pole it fired with. */
export interface ChannelFacts {
  /** Token ids. */
  readonly fires: number[];
  readonly ends: number[];
  /** 0 to 1. */
  readonly focus: number;
  readonly aim: number;
  readonly firesAlike: number;
  readonly endsAlike: number;
  /** (1 and 0 for a channel that is the model's own.) */
  readonly steady: number;
  readonly tails: number;
  readonly top: number;
  readonly often: number;
}

export function channelFacts(side: AttentionSide, channel: number, pole: "+" | "-"): ChannelFacts {
  const row = channel + (pole === "+" ? 0 : side.heads * side.headDim);
  const ids = (table: Int32Array) => Array.from(table.subarray(row * NAMED, (row + 1) * NAMED)).filter((id) => id >= 0);
  return {
    fires: ids(side.fires), ends: ids(side.ends), focus: side.focus[row] / 255, aim: side.aim[row] / 255, firesAlike: side.firesAlike[row] / 100, endsAlike: side.endsAlike[row] / 100,
    steady: side.steady[channel] / 255, tails: side.tails[channel], top: side.top[row], often: side.often[row],
  };
}

/** The same of a QK neuron, seen from one of its sides: the words at the other end are the ones its other side fires on. */
export function matchFacts(match: MatchLayer, side: "q" | "k", channel: number, pole: "+" | "-"): ChannelFacts {
  const own = match[side], far = match[side === "q" ? "k" : "q"], row = channel + (pole === "+" ? 0 : own.channels);
  const ids = (table: Int32Array) => Array.from(table.subarray(row * NAMED, (row + 1) * NAMED)).filter((id) => id >= 0);
  return {
    fires: ids(own.fires), ends: ids(own.ends ?? far.fires), focus: own.focus[row] / 255, aim: (own.aim ?? far.focus)[row] / 255, firesAlike: own.firesAlike[row] / 100, endsAlike: (own.endsAlike ?? far.firesAlike)[row] / 100,
    steady: 1, tails: 0, top: own.top[row], often: 0,
  };
}

/** How a layer turns its queries and keys with their position: the first `2 * freqs.length` coordinates, in two halves. */
export interface Rotary { readonly freqs: Float64Array; }

/** `x` turned as a word at `position` (or, with `-position`, back). */
export function turned(x: ArrayLike<number>, at: number, d: number, position: number, { freqs }: Rotary): Float64Array {
  const out = new Float64Array(d), half = freqs.length;
  for (let i = 0; i < half; i += 1) {
    const angle = position * freqs[i], c = Math.cos(angle), s = Math.sin(angle), u = x[at + i], v = x[at + half + i];
    out[i] = u * c - v * s;
    out[half + i] = v * c + u * s;
  }
  for (let i = 2 * half; i < d; i += 1) out[i] = x[at + i];
  return out;
}

export function dot(a: ArrayLike<number>, b: ArrayLike<number>, at = 0): number {
  let sum = 0;
  for (let i = 0; i < a.length; i += 1) sum += a[i] * b[at + i];
  return sum;
}
