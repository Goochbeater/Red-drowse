// A layer's file of fitted attention neurons, as the packs have them (attentionBasis.ts reads it), of a basis drawn at
// random: for the fixture's model, which has none worth fitting, and for the tests. Whatever the basis, its parts come to
// exactly what the heads computed.

export interface Draw { random(): number; normal(): number }

export function drawing(seed: number): Draw {
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 2 ** 32; };
  return { random, normal: () => Math.sqrt(-2 * Math.log(random() || 1e-9)) * Math.cos(2 * Math.PI * random()) };
}

/** A half float of `x`, to the nearest. */
function half(x: number): number {
  const sign = Math.sign(x) < 0 || Object.is(x, -0) ? 0x8000 : 0, magnitude = Math.abs(x);
  if (magnitude < 2 ** -14) return sign | Math.round(magnitude * 2 ** 24);
  let exponent = Math.floor(Math.log2(magnitude)), fraction = Math.round((magnitude / 2 ** exponent - 1) * 1024);
  if (fraction === 1024) { exponent += 1; fraction = 0; }
  return sign | ((exponent + 15) << 10) | fraction;
}

/** The inverse of `[d, d]`, by Gauss-Jordan. */
function inverse(m: Float64Array, d: number): Float64Array {
  const a = Array.from({ length: d }, (_, r) => Array.from({ length: 2 * d }, (_, c) => (c < d ? m[r * d + c] : Number(c - d === r))));
  for (let k = 0; k < d; k += 1) {
    let best = k;
    for (let r = k + 1; r < d; r += 1) if (Math.abs(a[r][k]) > Math.abs(a[best][k])) best = r;
    [a[k], a[best]] = [a[best], a[k]];
    const pivot = a[k][k];
    for (let c = 0; c < 2 * d; c += 1) a[k][c] /= pivot;
    for (let r = 0; r < d; r += 1) if (r !== k) { const by = a[r][k]; for (let c = 0; c < 2 * d; c += 1) a[r][c] -= by * a[k][c]; }
  }
  return Float64Array.from(a.flatMap((row) => row.slice(d)));
}

const WIDTH = { I32: 4, F32: 4, F16: 2, U8: 1 } as const;
const bytesOf = (array: ArrayBufferView) => new Uint8Array(array.buffer, array.byteOffset, array.byteLength);

/** `words` are the token ids its lists are made of; `gated` leaves the output side out, which such a model has of its own. */
export function layerFile(
  { heads, keyHeads, headDim: d }: { readonly heads: number; readonly keyHeads: number; readonly headDim: number },
  { random, normal }: Draw,
  { gated = false, words = [0, 1, 2, 3, 4, 5, 6] }: { gated?: boolean; words?: readonly number[] } = {},
): ArrayBuffer {
  const tensors: Record<string, { dtype: keyof typeof WIDTH; shape: number[]; bytes: Uint8Array }> = {};
  const put = (name: string, dtype: keyof typeof WIDTH, shape: number[], array: ArrayBufferView) => { tensors[name] = { dtype, shape, bytes: bytesOf(array) }; };
  for (const [name, count] of [["k", keyHeads], ["q", heads], ...(gated ? [] : [["o", heads] as const])] as const) {
    const n = count * d, w = new Uint16Array(n * d), a = new Uint16Array(n * d);
    for (let h = 0; h < count; h += 1) {
      const m = Float64Array.from({ length: d * d }, (_, i) => normal() + (i % (d + 1) === 0 ? 2 : 0));
      w.set(Array.from(m, half), h * d * d);
      a.set(Array.from(inverse(m, d), half), h * d * d);
    }
    put(`${name}.w`, "F16", [n, d], w);
    if (name === "o") put("o.a", "F16", [n, d], a);
    put(`${name}.mu`, "F32", [count, d], Float32Array.from({ length: n }, () => 0.3 * normal()));
    put(`${name}.std`, "F32", [count, d], Float32Array.from({ length: n }, () => 0.2 + random()));
    for (const what of ["fires", "ends"]) put(`${name}.${what}`, "I32", [2 * n, 5], Int32Array.from({ length: 10 * n }, (_, i) => (i % 5 === 4 ? -1 : words[i % words.length])));
    put(`${name}.tails`, "F16", [n], new Uint16Array(n).fill(half(3)));
    for (const what of ["top", "often"]) put(`${name}.${what}`, "F16", [2 * n], new Uint16Array(2 * n).fill(half(0.5)));
    put(`${name}.steady`, "U8", [n], new Uint8Array(n).fill(204));
    for (const what of ["focus", "aim"]) put(`${name}.${what}`, "U8", [2 * n], new Uint8Array(2 * n).fill(51));
    for (const what of ["fires_alike", "ends_alike"]) put(`${name}.${what}`, "U8", [2 * n], new Uint8Array(2 * n).fill(97));
  }
  const names = Object.keys(tensors).sort((x, y) => WIDTH[tensors[y].dtype] - WIDTH[tensors[x].dtype]);
  let at = 0;
  const header = Object.fromEntries(names.map((name) => { const { dtype, shape, bytes } = tensors[name], from = at; at += bytes.length; return [name, { dtype, shape, data_offsets: [from, at] }]; }));
  let text = JSON.stringify(header);
  while (new TextEncoder().encode(text).length % 8) text += " ";
  const head = new TextEncoder().encode(text), out = new Uint8Array(8 + head.length + at);
  new DataView(out.buffer).setBigUint64(0, BigInt(head.length), true);
  out.set(head, 8);
  for (const name of names) out.set(tensors[name].bytes, 8 + head.length + (header[name] as { data_offsets: number[] }).data_offsets[0]);
  return out.buffer;
}
