// A word's attention (`instruments.tokenAttention`): which earlier words it looked at, how much each of them pushed for it,
// and through which neurons.
//
// A query neuron says what a word looks for, a key neuron what a word is found by, an output neuron what was carried from
// one to the other. In a model whose attention has gates they are its own (QK, OV). In the others no direction of a head is
// a unit by itself, so they are fitted to it (`fitted`); taken together they come to exactly what the head computed.
import type { AnatomyToken, UnitPlaceJSON } from "./types";
import type { UnitKind } from "./unitTerms";

/** What a fitted or a QK neuron was measured to do on ordinary text, at the pole it fired with. */
export interface AttentionFacts {
  /** The words it fires on hardest: the ones that look (Q), that are found (K), or that something was carried to (OV). */
  fires: string[];
  /** The words at the other end of those looks. */
  ends: string[];
  /** How much of its firing `fires` and `ends` hold, 0 to 1. */
  focus: number;
  aim: number;
  /** How alike the words of either are, 0 to 1: more alike than that share of lists put together at random. */
  fires_alike: number;
  ends_alike: number;
  /** How surely another half of the text finds the same neuron, 0 to 1. */
  steady: number;
  tails: number;
  top: number;
  often: number;
}

export interface AttentionPart {
  unit: string;
  kind: Extract<UnitKind, "q" | "k" | "ov" | "qk">;
  layer: number;
  index: number;
  pole: "+" | "-";
  fitted: boolean;
  /** How hard it fired: in spreads over ordinary text where it is fitted; a QK neuron's over what each channel of its head
   *  would have if all were alike; else its own value. */
  value: number;
  /** Its part of the match (Q, K, QK), or of what was carried (OV). */
  share: number;
  /** The weight this word would have had without it. */
  without: number | null;
  facts: AttentionFacts | null;
}

export interface AttentionLook {
  layer: number;
  head: number;
  mixer: "attention" | "deltanet";
  /** How much of its attention the head gave this word, 0 to 1. */
  weight: number;
  /** What it did for the word that was written, in logits. */
  push: number;
  /** The neurons that looked, and those that were found, the one that mattered most first (none without the fitted ones). A
   *  QK neuron is both: `asked` has the word's side of it, `found` the other word's. */
  asked: AttentionPart[];
  found: AttentionPart[];
  /** What the match was made of: where the two words stand, what this one asks of any word, what that one tells to any, and
   *  what they are to each other. */
  made: { place: number; asked: number; found: number; match: number } | null;
  brought: AttentionPart[];
  /** The part of what was carried that is the same for every word. */
  common: number;
}

export interface AttentionWord {
  /** Its place in `context`. */
  row: number;
  /** What every head's look at it did for the word that was written, in logits. */
  push: number;
  /** Looks that pushed the same way and aren't told. */
  more: number;
  looks: AttentionLook[];
}

export interface TokenAttention {
  token: AnatomyToken;
  /** The pushes were read through the R-lens, or straight at the model's last layer. */
  through: "lens" | "direct";
  layers: number;
  heads: number;
  /** The layers that were read (on a small device not every one). */
  read: number;
  /** The neurons of a head that has none of its own are here. */
  fitted: boolean;
  source: string | null;
  total: number;
  /** What every earlier word but the first did, for the word or against it, without their signs. */
  gross: number;
  /** What the looks at the first word did: a head with nothing to look for looks there. */
  start: number;
  words: AttentionWord[];
  context: string[];
  /** The recipe the word was read again under. */
  steering: string | null;
}

export interface FittedPoleJSON {
  pole: "+" | "-";
  fires: { token_id: number; token: string }[];
  ends: { token_id: number; token: string }[];
  focus: number;
  aim: number;
  fires_alike: number;
  ends_alike: number;
  top: number;
  /** (Not told of a QK neuron.) */
  often: number | null;
  /** What an output neuron hands on, in words. */
  writes: UnitPlaceJSON | null;
}
/** One fitted neuron (`instruments.unitRead`), or a QK neuron of the model's own: what it was seen to do on ordinary text. */
export interface FittedReadJSON {
  unit: string;
  kind: "q" | "k" | "ov" | "qk";
  layer: number;
  index: number;
  fitted: boolean;
  head: number;
  /** The heads it belongs to: a key neuron is shared by those that read the same keys. */
  heads: number[];
  depth: number;
  source: string;
  scalars: { w_norm: number | null; steady: number | null; tails: number | null };
  poles: FittedPoleJSON[];
}

/** Which side of attention: what words look for, what they are found by, what is carried to them. */
export type AttentionKind = "q" | "k" | "ov";
/** An attention neuron at its peak: over its strongest firing on ordinary text where it is fitted or matches (`qk`, which is
 *  both what looks and what is found), else over its typical one. */
export interface AttentionPeak { unit: string; kind: AttentionKind | "qk"; layer: number; index: number; fitted: boolean; peak: number; raw_index: number; facts: AttentionFacts | null }
/** Every neuron's strongest value over an answer (`decodeFloat16`), a layer and a kind at a time. */
export interface WholePeaks { encoding: string; layers: { layer: number; kind: "mlp" | "q" | "k" | "qk" | "ov"; fitted: boolean; values: string }[] }

/** The attention neurons at work in a reply (`instruments.unitActivity` with `attention`): the strongest `each` of every layer, at one token or over the whole of it. */
export interface AttentionActivity {
  kind: AttentionKind;
  each: number;
  /** The most a layer has, how many layers have them, how many there are in all, and how many of those were fitted. */
  channels: number;
  layers: number;
  total: number;
  synthetic: number;
  /** What the values are over: each one's strongest firing on ordinary text, its typical one, or what every channel of its
   *  head would have if all were alike. */
  over: "strongest" | "typical" | "alike";
  /** Tokens they could be read at: none for a key at the very end, where nothing has looked back yet. */
  read: number;
  peaks?: WholePeaks;
  top: AttentionPeak[];
}

export interface TokenAttentionOptions {
  /** Earlier words told of (1-64, default 8), and looks at each (1-16, default 3). */
  words?: number;
  looks?: number;
  steered?: boolean;
  raw?: boolean;
}
