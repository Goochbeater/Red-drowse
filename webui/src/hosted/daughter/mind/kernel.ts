// The two sums that all of Daughter's arithmetic comes down to: a matrix times a vector, and rows added up by their shares;
// and the same two over a matrix kept in bytes, for the translators, whose weights are many.
// In WebAssembly four numbers at a time (scripts/daughter/kernel.wat, built with wabt's wat2wasm), or in JavaScript where a
// browser has no SIMD. Both work on one stretch of memory, and take where things stand in it, in bytes.

export interface Kernel {
  memory: ArrayBuffer;
  /** out[r] = row r of the matrix at `m` times the vector at `x`. A row is `wide` numbers, a multiple of 16. */
  read(m: number, x: number, out: number, rows: number, wide: number): void;
  /** out += the sum of a[r] times row r. A row whose share is nought costs nothing. */
  write(m: number, a: number, out: number, rows: number, wide: number): void;
  /** `read` for a matrix of bytes and a vector of whole numbers of two bytes; what it makes is multiplied by `by`. */
  tell(m: number, x: number, out: number, rows: number, wide: number, by: number): void;
  /** `write` for a matrix of bytes, into whole numbers of four. At `which`, for every two rows: where they begin, and their shares,
   * of two bytes each. */
  tally(which: number, out: number, pairs: number, wide: number): void;
}

const WASM = "AGFzbQEAAAABGQNgBX9/f39/AGAGf39/f399AGAEf39/fwACCAEBbQFtAgABAwUEAAABAgcfBARyZWFkAAAFd3JpdGUAAQR0ZWxsAAIFdGFsbHkAAwrOBwSSAgIBfwR7IARBAnQhBCADRQRADwsDQP0MAAAAAAAAAAAAAAAAAAAAACEGIAYhByAGIQggBiEJQQAhBQNAIAYgACAFav0ABAAgASAFav0ABAD95gH95AEhBiAHIAAgBWr9AAQQIAEgBWr9AAQQ/eYB/eQBIQcgCCAAIAVq/QAEICABIAVq/QAEIP3mAf3kASEIIAkgACAFav0ABDAgASAFav0ABDD95gH95AEhCSAFQcAAaiIFIARJDQALIAYgB/3kASAIIAn95AH95AEhBiAGIAYgBv0NCAkKCwwNDg8AAQIDBAUGB/3kASEGIAIgBv0fACAG/R8BkjgCACAAIARqIQAgAkEEaiECIANBAWsiAw0ACwvkAQIBfwF7IARBAnQhBCADRQRADwsDQCABKgIAQwAAAABcBEAgAf0JAgAhBkEAIQUDQCACIAVqIAIgBWr9AAQAIAYgACAFav0ABAD95gH95AH9CwQAIAIgBWogAiAFav0ABBAgBiAAIAVq/QAEEP3mAf3kAf0LBBAgAiAFaiACIAVq/QAEICAGIAAgBWr9AAQg/eYB/eQB/QsEICACIAVqIAIgBWr9AAQwIAYgACAFav0ABDD95gH95AH9CwQwIAVBwABqIgUgBEkNAAsLIAAgBGohACABQQRqIQEgA0EBayIDDQALC9IBAgF/A3sgA0UEQA8LA0D9DAAAAAAAAAAAAAAAAAAAAAAhCCAIIQlBACEGA0AgACAGav0ABAAhByAIIAf9hwEgASAGQQF0av0ABAD9ugH9rgEhCCAJIAf9iAEgASAGQQF0av0ABBD9ugH9rgEhCSAGQRBqIgYgBEkNAAsgCP36ASAJ/foB/eQBIQggCCAIIAj9DQgJCgsMDQ4PAAECAwQFBgf95AEhCCACIAUgCP0fACAI/R8BkpQ4AgAgACAEaiEAIAJBBGohAiADQQFrIgMNAAsL/QECBH8EeyACRQRADwsDQCAAKAIAIQYgACgCBCEHIAD9CQIIIQhBACEEA0AgBiAEav0ABAAhCSAHIARq/QAEACEKIAkgCv0NABABEQISAxMEFAUVBhYHFyELIAkgCv0NCBgJGQoaCxsMHA0dDh4PHyEJIAEgBEECdGohBSAFIAX9AAQAIAv9hwEgCP26Af2uAf0LBAAgBSAF/QAEECAL/YgBIAj9ugH9rgH9CwQQIAUgBf0ABCAgCf2HASAI/boB/a4B/QsEICAFIAX9AAQwIAn9iAEgCP26Af2uAf0LBDAgBEEQaiIEIANJDQALIABBDGohACACQQFrIgINAAsL";

/** A kernel over `bytes` of memory; `plain` for the one in JavaScript whatever the browser has. */
export function kernel(bytes: number, plain = false): Kernel {
  const code = Uint8Array.from(atob(WASM), (letter) => letter.charCodeAt(0));
  if (!plain && typeof WebAssembly === "object" && WebAssembly.validate(code)) {
    try {
      const memory = new WebAssembly.Memory({ initial: Math.ceil(bytes / 65536) });
      // (Small enough to be built at once on any thread.)
      const { read, write, tell, tally } = new WebAssembly.Instance(new WebAssembly.Module(code), { m: { m: memory } }).exports as unknown as Kernel;
      return { memory: memory.buffer as ArrayBuffer, read, write, tell, tally };
    } catch { /* a page whose policy forbids it still has JavaScript */ }
  }
  const memory = new ArrayBuffer(Math.ceil(bytes / 8) * 8), at = new Float32Array(memory), bytes1 = new Int8Array(memory), bytes2 = new Int16Array(memory), bytes4 = new Int32Array(memory);
  return {
    memory,
    read(m, x, out, rows, wide) {
      m >>= 2; x >>= 2; out >>= 2;
      for (let r = 0; r < rows; r += 1, m += wide) {
        let a = 0, b = 0, c = 0, d = 0;
        for (let i = 0; i < wide; i += 4) { a += at[m + i] * at[x + i]; b += at[m + i + 1] * at[x + i + 1]; c += at[m + i + 2] * at[x + i + 2]; d += at[m + i + 3] * at[x + i + 3]; }
        at[out + r] = a + b + c + d;
      }
    },
    write(m, a, out, rows, wide) {
      m >>= 2; a >>= 2; out >>= 2;
      for (let r = 0; r < rows; r += 1, m += wide) {
        const much = at[a + r];
        if (much !== 0) for (let i = 0; i < wide; i += 1) at[out + i] += much * at[m + i];
      }
    },
    tell(m, x, out, rows, wide, by) {
      x >>= 1; out >>= 2;
      for (let r = 0; r < rows; r += 1, m += wide) {
        let a = 0, b = 0;
        for (let i = 0; i < wide; i += 2) { a += bytes1[m + i] * bytes2[x + i]; b += bytes1[m + i + 1] * bytes2[x + i + 1]; }
        at[out + r] = (a + b) * by;
      }
    },
    tally(which, out, pairs, wide) {
      which >>= 2; out >>= 2;
      for (let n = 0; n < pairs; n += 1, which += 3) {
        const r = bytes4[which], s = bytes4[which + 1], a = bytes2[(which + 2) * 2], b = bytes2[(which + 2) * 2 + 1];
        for (let i = 0; i < wide; i += 1) bytes4[out + i] += bytes1[r + i] * a + bytes1[s + i] * b;
      }
    },
  };
}
