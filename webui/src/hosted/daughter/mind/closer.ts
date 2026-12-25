// The larger translator, for a visitor who asks for it: Hy-MT2 (Tencent), a language model of 1.8 billion parameters that was
// trained to translate and nothing else. It runs on Melatonin. The file it is published in is laid out for llama.cpp, in
// numbers of four bits; they are handed to the engine in the layout that it keeps its own in, which for all but five of the
// tables is the same numbers in another order.
import { MelatoninModel, type MelatoninContext, type MelatoninSession, type WeightSource } from "@stdlogits/melatonin";

/** What its makers say to ask it, as its pieces: "Translate the following text into English. Note that you should only output
 * the translated result without any additional explanation:" and two line breaks. */
const ASK = [120000, 120006, 26403, 252, 1873, 2602, 1079, 4717, 13, 10306, 369, 444, 1029, 1370, 3602, 252, 17960, 1398, 2553, 1232, 5682, 12509, 1015];
const ANSWER = 120007, FIRST_MARK = 120000;
/** A layer's tables, as the file calls them and as the engine does. */
const PLACES: Record<string, string> = {
  attn_norm: "input_layernorm", attn_q: "self_attn.q_proj", attn_k: "self_attn.k_proj", attn_v: "self_attn.v_proj", attn_output: "self_attn.o_proj", attn_q_norm: "self_attn.q_norm",
  attn_k_norm: "self_attn.k_norm", ffn_norm: "post_attention_layernorm", ffn_gate: "mlp.gate_proj", ffn_up: "mlp.up_proj", ffn_down: "mlp.down_proj",
};
/** How the file may keep a table: whole numbers of 32 bits, a scale for each 32 numbers of four bits, a scale and a least
 * number for each, or six bits a number. With the bytes that so many numbers take. */
const PLAIN = 0, EVEN = 2, RAISED = 3, SIX = 14, BLOCKS: Record<number, [numbers: number, bytes: number]> = { [PLAIN]: [1, 4], [EVEN]: [32, 18], [RAISED]: [32, 20], [SIX]: [256, 210] };
/** A byte as the list of pieces writes it: most as themselves, the others as letters from 256 on. */
const LETTER = (() => { let next = 256; return Array.from({ length: 256 }, (_, b) => String.fromCharCode((b > 32 && b < 127) || (b > 160 && b !== 173) ? b : next++)); })();
const BYTE = new Map(LETTER.map((letter, b) => [letter, b]));

interface Table { rows: number; wide: number; kind: number; from: number; bytes: number }

function half(bits: number) {
  const e = (bits >> 10) & 31, m = bits & 1023, size = e ? (1 + m / 1024) * 2 ** (e - 15) : m * 2 ** -24;
  return bits & 0x8000 ? -size : size;
}
/** Four numbers of four bits, from the low ends of a word's bytes to its lower half. */
function close(word: number) { word &= 0x0f0f0f0f; word = (word | (word >>> 4)) & 0x00ff00ff; return (word | (word >>> 8)) & 0xffff; }

/** 32 numbers to four bits each: the scale among a few that leaves the least error. */
function round(from: Float32Array, at: number, words: Uint32Array, scales: Float32Array, group: number) {
  let peak = 0;
  for (let i = at; i < at + 32; i++) if (Math.abs(from[i]) > Math.abs(peak)) peak = from[i];
  if (!peak) { words.fill(0x77777777, group * 4, group * 4 + 4); scales[group] = 0; return; }
  let most = -1, start = 0, scale = 0;
  for (let reach = 8; reach < 11; reach++) {
    let with_ = 0, own = 0;
    const by = reach / peak;
    for (let i = at; i < at + 32; i++) { const level = Math.max(-7, Math.min(8, Math.round(from[i] * by))); with_ += level * from[i]; own += level * level; }
    if ((with_ * with_) / own > most) { most = (with_ * with_) / own; start = by; scale = with_ / own; }
  }
  for (let k = 0; k < 4; k++) {
    let word = 0;
    for (let i = 0; i < 8; i++) word |= (Math.max(-7, Math.min(8, Math.round(from[at + k * 8 + i] * start))) + 7) << (i * 4);
    words[group * 4 + k] = word;
  }
  scales[group] = scale;
}

/** The published file, answering for the files that the engine expects. */
class Published implements WeightSource {
  readonly settings: Record<string, unknown> = {};
  private tables = new Map<string, Table>();
  private lists = new Map<string, string[]>();
  private last: { name: string; made: Promise<{ words: Uint8Array<ArrayBuffer>; scales: Uint8Array<ArrayBuffer> }> } | null = null;
  private constructor(private file: Blob) {}

  static async open(file: Blob) {
    const it = new Published(file), bytes = await file.slice(0, 8 << 20).arrayBuffer(), view = new DataView(bytes), decoder = new TextDecoder();
    let at = 8;
    const four = () => { at += 4; return view.getUint32(at - 4, true); }, eight = () => { at += 8; return Number(view.getBigUint64(at - 8, true)); };
    const text = () => { const n = eight(); at += n; return decoder.decode(new Uint8Array(bytes, at - n, n)); };
    const sizes = [1, 1, 2, 2, 4, 4, 4, 1, 0, 0, 8, 8, 8];
    const value = (kind: number): unknown => {
      if (kind === 8) return text();
      if (kind === 9) { const each = four(), n = eight(); if (each === 8) return Array.from({ length: n }, text); at += n * sizes[each]; return null; }
      at += sizes[kind];
      return kind === 4 ? view.getUint32(at - 4, true) : kind === 6 ? view.getFloat32(at - 4, true) : null;
    };
    const tables = eight(), settings = eight();
    for (let i = 0; i < settings; i++) { const name = text(), one = value(four()); if (Array.isArray(one)) it.lists.set(name, one); else it.settings[name.replace(/^.*?\./, "")] = one; }
    const found: [string, Table][] = [];
    for (let i = 0; i < tables; i++) {
      const name = text(), shape = Array.from({ length: four() }, eight), kind = four(), from = eight(), rows = shape[1] ?? 1, [numbers, each] = BLOCKS[kind], part = /^blk\.(\d+)\.(\w+)\.weight$/.exec(name);
      found.push([part ? `model.layers.${part[1]}.${PLACES[part[2]]}` : name === "output_norm.weight" ? "model.norm" : "model.embed_tokens", { rows, wide: shape[0], kind, from, bytes: (rows * shape[0] * each) / numbers }]);
    }
    const start = Math.ceil(at / 32) * 32;
    for (const [name, table] of found) it.tables.set(name, { ...table, from: start + table.from });
    return it;
  }
  list(name: string) { return this.lists.get(name)!; }

  async hasFile(path: string) { return path === "tensor-cache.json" || path === "mlc-chat-config.json"; }
  async readText(path: string) {
    if (path === "mlc-chat-config.json") {
      const { settings: it } = this;
      return JSON.stringify({
        model_type: "qwen3", quantization: "q4f32_1",
        model_config: {
          vocab_size: this.tables.get("model.embed_tokens")!.rows, hidden_size: it.embedding_length, intermediate_size: it.feed_forward_length, num_hidden_layers: it.block_count, num_attention_heads: it["attention.head_count"],
          num_key_value_heads: it["attention.head_count_kv"], head_dim: it["attention.key_length"], rms_norm_eps: it["attention.layer_norm_rms_epsilon"], rope_theta: it["rope.freq_base"], context_window_size: 1024, attention_bias: false, tie_word_embeddings: true,
        },
      });
    }
    const records = Array.from(this.tables, ([name, { rows, wide, kind }]) => {
      if (kind === PLAIN) return { dataPath: name, nbytes: wide * 4, records: [{ name: `${name}.weight`, shape: [wide], dtype: "float32", format: "raw", nbytes: wide * 4, byteOffset: 0 }] };
      const words = (rows * wide) / 2, scales = (rows * wide) / 8;
      return {
        dataPath: name, nbytes: words + scales,
        records: [{ name: `${name}.q_weight`, shape: [rows, wide / 8], dtype: "uint32", format: "raw", nbytes: words, byteOffset: 0 }, { name: `${name}.q_scale`, shape: [rows, wide / 32], dtype: "float32", format: "raw", nbytes: scales, byteOffset: words }],
      };
    });
    return JSON.stringify({ metadata: { ParamSize: records.reduce((n, one) => n + one.records.length, 0) }, records });
  }
  async readRange(name: string, from: number) {
    const table = this.tables.get(name)!;
    if (table.kind === PLAIN) return new Uint8Array(await this.bytes(table));
    if (this.last?.name !== name) this.last = { name, made: this.bytes(table).then((bytes) => turned(bytes, table)) };
    const made = await this.last.made;
    return from ? made.scales : made.words;
  }
  private bytes({ from, bytes }: Table) { return this.file.slice(from, from + bytes).arrayBuffer(); }
}

/** A table of four-bit numbers in the engine's layout: eight to a word, in order, and a scale for each 32. */
function turned(bytes: ArrayBuffer, { rows, wide, kind }: Table) {
  const view = new DataView(bytes), groups = (rows * wide) / 32, words = new Uint32Array(groups * 4), scales = new Float32Array(groups);
  if (kind === EVEN) for (let g = 0, at = 0, to = 0; g < groups; g++, at += 18, to += 4) {
    const a = view.getUint32(at + 2, true), b = view.getUint32(at + 6, true), c = view.getUint32(at + 10, true), d = view.getUint32(at + 14, true);
    // Its numbers are measured from 8 and the engine's from 7: each is taken from 15, and the scale's sign is turned.
    words[to] = ~(close(a) | (close(b) << 16)); words[to + 1] = ~(close(c) | (close(d) << 16));
    words[to + 2] = ~(close(a >>> 4) | (close(b >>> 4) << 16)); words[to + 3] = ~(close(c >>> 4) | (close(d >>> 4) << 16));
    scales[g] = -half(view.getUint16(at, true));
  } else {
    const one = new Float32Array(256), from = new Uint8Array(bytes);
    if (kind === RAISED) for (let g = 0, at = 0; g < groups; g++, at += 20) {
      const scale = half(view.getUint16(at, true)), least = half(view.getUint16(at + 2, true));
      for (let i = 0; i < 16; i++) { one[i] = (from[at + 4 + i] & 15) * scale + least; one[i + 16] = (from[at + 4 + i] >> 4) * scale + least; }
      round(one, 0, words, scales, g);
    } else for (let g = 0, at = 0; g < groups; g += 8, at += 210) {
      const scale = half(view.getUint16(at + 208, true));
      for (let i = 0; i < 256; i++) {
        const part = i >> 7, row = (i >> 5) & 3, low = from[at + part * 64 + (row & 1) * 32 + (i & 31)], high = from[at + 128 + part * 32 + (i & 31)];
        one[i] = scale * view.getInt8(at + 192 + (i >> 4)) * (((row > 1 ? low >> 4 : low & 15) | (((high >> (row * 2)) & 3) << 4)) - 32);
      }
      for (let k = 0; k < 8; k++) round(one, k * 32, words, scales, g + k);
    }
  }
  return { words: new Uint8Array(words.buffer), scales: new Uint8Array(scales.buffer) };
}

export class Closer {
  private asked = false;
  private constructor(private model: MelatoninModel, private session: MelatoninSession, private pieces: string[], private ids: Map<string, number>, private joins: Map<string, number>) {}

  static async open(file: Blob, context: MelatoninContext, onProgress: (part: number) => void) {
    const source = await Published.open(file), pieces = source.list("tokenizer.ggml.tokens");
    const model = await MelatoninModel.load(source, { context, onProgress: ({ loadedBytes, totalBytes }) => onProgress(loadedBytes / totalBytes) });
    return new Closer(model, model.newSession(640), pieces, new Map(pieces.map((piece, i) => [piece, i])), new Map(source.list("tokenizer.ggml.merges").map((pair, i) => [pair, i])));
  }

  /** The model's pieces for a verse: a run of characters by itself, and a run of marks. */
  read(text: string) {
    return (text.match(/[一-龥]+|[^一-龥]+/g) ?? []).flatMap((run) => {
      const parts = Array.from(new TextEncoder().encode(run), (byte) => LETTER[byte]);
      for (;;) {
        let first = Infinity, at = 0;
        for (let i = 1; i < parts.length; i++) { const rank = this.joins.get(`${parts[i - 1]} ${parts[i]}`); if (rank !== undefined && rank < first) { first = rank; at = i; } }
        if (!at) return parts.map((part) => this.ids.get(part)!);
        parts.splice(at - 1, 2, parts[at - 1] + parts[at]);
      }
    });
  }
  private written(ids: number[]) { return new TextDecoder().decode(Uint8Array.from(ids.map((id) => this.pieces[id]).join(""), (letter) => BYTE.get(letter) ?? 32)); }

  /** A verse in English, a line for each of its sentences where it keeps to them; null if it was told to stop. */
  async english(sentences: string[], stopped: () => boolean) {
    const text = this.read(sentences.join("\n")), out: number[] = [];
    if (this.asked) this.session.truncate(ASK.length); else { await this.model.forward(ASK, { session: this.session, logits: "none" }); this.asked = true; }
    let next = [...text, ANSWER];
    while (out.length < 24 + text.length * 3) {
      if (stopped()) return null;
      const { tokenId } = await this.model.sampleNext(next, { session: this.session, temperature: 0, topK: 1, returnTopK: 1 });
      if (tokenId >= FIRST_MARK) break;
      out.push(tokenId); next = [tokenId];
    }
    return this.written(out).split(/\s*\n\s*/).map((line) => line.trim()).filter(Boolean);
  }
  free() { this.session.free(); this.model.free(); }
}
