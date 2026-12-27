// The reading of one word, asked of the runtime. The last word's stays up until the next one's has come, so stepping along
// a line never shows an empty page.
import type { TokenAttention } from "../attention";
import { cachedTokenAnatomy, cachedTokenAttention, cachedTokenReadout } from "../runtime/tokenReadoutCache";
import { runtimeClient } from "../runtime/client";
import { replayCapabilities, unitReadsAvailable } from "../runtime/contracts";
import { apiInstruments } from "../runtime/services";
import { userFacingError } from "../runtime/userFacingError";
import { UnitLabels } from "../../drawers/token/labels.svelte";
import { decodeFloat16 } from "../units";
import { layerDepth } from "../charts/depth";
import { rungs, type Anatomy, type Rung } from "./word";

export class WordData {
  anatomy: Anatomy | null = $state.raw(null);
  rungs: Rung[] = $state.raw([]);
  /** The layers couldn't be read at all, and why. */
  error: string | null = $state(null);
  loading = $state(false);
  /** Which word `anatomy` is of: `node:raw index`. */
  of: string | null = $state(null);
  labels = new UnitLabels();
  /** How strongly each unit fired on the word, by layer: neurons then attention neurons. */
  fired: { of: string; layers: { neurons: Float32Array; ov: Float32Array | null }[] } | null = $state.raw(null);
  readonly units = unitReadsAvailable(runtimeClient);
  /** The earlier words it drew on, and which word that is of. It is read by itself, and needs no lens. */
  attention: TokenAttention | null = $state.raw(null);
  attentionOf: string | null = $state(null);
  attending = $state(false);
  attentionError: string | null = $state(null);
  readonly attends = replayCapabilities(runtimeClient.instruments).tokenAttention;
  #heed = 0;
  #serial = 0;
  #timer: ReturnType<typeof setTimeout> | null = null;
  #last = 0;

  /** Read a word, unless that is what is up. A quick run of steps reads only where it stops. */
  want(node: string, rawIndex: number, raw: boolean, tokenId: number | null): void {
    const key = `${node}:${rawIndex}`;
    if (this.of === key && !this.error) { this.#cancel(); this.loading = false; return; }
    this.#cancel();
    const serial = ++this.#serial, now = performance.now(), quick = now - this.#last < 260;
    this.#last = now;
    this.loading = true;
    this.#timer = setTimeout(() => { this.#timer = null; void this.#read(serial, key, node, rawIndex, raw, tokenId); }, quick ? 140 : 0);
  }

  async #read(serial: number, key: string, node: string, rawIndex: number, raw: boolean, tokenId: number | null): Promise<void> {
    this.error = null;
    try {
      if (this.units) {
        const anatomy = ((await cachedTokenAnatomy(node, rawIndex, { k: 8, units: 16, patterns: 8, steered: true, raw })).measurements.anatomy ?? null) as Anatomy | null;
        if (serial !== this.#serial) return;
        if (!anatomy) throw new Error("no reading");
        this.anatomy = anatomy;
        this.rungs = rungs(anatomy, tokenId ?? anatomy.token.token_id);
        this.labels.want([...anatomy.units, ...anatomy.layers.flatMap((layer) => layer.ov ?? [])]);
      } else {
        const rows = (await cachedTokenReadout("lens", node, rawIndex, { topK: 8, steered: true, raw, layers: "all" })).measurements.instruments.lens?.readout?.layers ?? [];
        if (serial !== this.#serial) return;
        const deepest = Math.max(1, ...rows.map(({ layer }) => layer));
        this.rungs = rows.map(({ layer, tokens }) => ({ layer, depth: layerDepth(layer, deepest) ?? 0, trust: 1, read: [], p: Math.exp(tokens.find(({ id }) => id === tokenId)?.logprob ?? -Infinity), top: tokens.map(({ token, logprob }) => ({ text: token, p: Math.exp(logprob) })) }));
      }
      this.of = key;
    } catch (error) {
      if (serial !== this.#serial) return;
      this.error = userFacingError(error, "This word can't be read right now.");
    }
    if (serial === this.#serial) this.loading = false;
  }

  async attend(node: string, rawIndex: number, raw: boolean): Promise<void> {
    const key = `${node}:${rawIndex}`;
    if (this.attentionOf === key && !this.attentionError) { this.#heed += 1; this.attending = false; return; }
    const serial = ++this.#heed, now = performance.now(), quick = now - this.#last < 260;
    this.#last = now;
    this.attending = true;
    if (quick) await new Promise((done) => setTimeout(done, 140));
    if (serial !== this.#heed) return;
    this.attentionError = null;
    try {
      const read = await cachedTokenAttention(node, rawIndex, { words: 16, looks: 3, steered: true, raw });
      if (serial !== this.#heed) return;
      this.attention = read;
      this.attentionOf = key;
      this.labels.want(read.words.flatMap(({ looks }) => looks.flatMap(({ asked, found, brought }) => [...asked, ...found, ...brought])).filter(({ fitted }) => !fitted));
    } catch (error) {
      if (serial !== this.#heed) return;
      this.attentionError = userFacingError(error, "This word can't be read right now.");
    }
    if (serial === this.#heed) this.attending = false;
  }

  /** How strongly every unit fired on this word: what the river is lit by. */
  async light(node: string, rawIndex: number): Promise<void> {
    const key = `${node}:${rawIndex}`;
    if (this.fired?.of === key || !apiInstruments.unitActivity) return;
    try {
      const { population } = await apiInstruments.unitActivity(node, { top: 1, rawIndex });
      if (!population || this.of !== key) return;
      this.fired = { of: key, layers: population.layers.map((layer) => ({ neurons: decodeFloat16(layer.neurons), ov: "ov" in layer && typeof layer.ov === "string" ? decodeFloat16(layer.ov) : null })) };
    } catch { /* (The river is only not lit.) */ }
  }

  #cancel(): void { if (this.#timer !== null) clearTimeout(this.#timer); this.#timer = null; }
  stop(): void { this.#serial += 1; this.#heed += 1; this.#cancel(); }
}
