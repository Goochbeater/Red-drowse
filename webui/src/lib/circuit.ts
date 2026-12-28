// What led up to a box of the lens (`instruments.circuit`): how far a word stands above an average one at one layer and one
// place (`above`, in logits), as what the neurons, the attention neurons and the words before gave it, and what each of
// those was made of in turn.
//
// A node's `flow` is what of that goes through it, over every way that was followed; `direct` what it gave the box itself.
// `parts` come to it exactly, whatever was told one by one.
import type { AttentionFacts, AttentionPart } from "./attention";
import type { UnitKind } from "./unitTerms";

/** One earlier word an attention neuron read. */
export interface CircuitLook {
  /** Its place in the grid. */
  position: number;
  head: number;
  /** How much of the head's attention that word had, 0 to 1. */
  weight: number;
  flow: number;
  /** The neuron that looked and the one that was found (none without the fitted ones, or where they weren't asked for). */
  asked: AttentionPart[];
  found: AttentionPart[];
}

export interface CircuitNode {
  unit: string;
  kind: Extract<UnitKind, "mlp" | "ov" | "head">;
  layer: number;
  index: number;
  /** The place at which it fired. */
  position: number;
  pole: "+" | "-" | null;
  fitted: boolean;
  value: number;
  /** Against its strongest firing on ordinary text. */
  over: number | null;
  flow: number;
  direct: number;
  /** How many steps back from the box it was found. */
  step: number;
  /** What it was made of is in `links` too. */
  opened: boolean;
  looks: CircuitLook[];
  facts: AttentionFacts | null;
}

export interface Circuit {
  box: { position: number; layer: number; site: "out" | "mid"; token_id: number; token: string; logit: number; /** How far that is above an average word's. */ above: number; probability: number; /** The last layer: the word itself. */ last: boolean };
  /** What `above` is made of: the word read here itself, all neurons, all looks at earlier words, looks at the very first one (where a head with nothing to look for looks), the steering, and what is left over by rounding. */
  parts: { word: number; neurons: number; attention: number; start: number; steering: number; rest: number };
  nodes: CircuitNode[];
  /** Between two of `nodes`; `to` -1 is the box. */
  links: { from: number; to: number; flow: number }[];
  opened: number;
  /** Nodes that were weighed, of which `nodes` are the strongest. */
  seen: number;
  /** Whether what a neuron read can be taken apart in this model. */
  splits: boolean;
  layers: number;
  /** The layers whose attention was read (on a small device not every one). */
  read: number;
  fitted: boolean;
  source: string | null;
  prompt_length: number;
  steering: string | null;
}

export interface CircuitOptions {
  /** A position of the node's own forward: its prompt, then its tokens. */
  position: number;
  /** Default: the last, which writes the word. */
  layer?: number | null;
  site?: "out" | "mid";
  /** Default: the box's likeliest. */
  tokenId?: number | null;
  /** Steps back from the box (1-6, default 3). */
  steps?: number;
  /** Units told of (1-128, default 24). */
  units?: number;
  /** Earlier words whose own neurons are read as well (0-16, default 4). */
  words?: number;
  /** Whether it is told by which neurons a word was found (default true). */
  matches?: boolean;
  steered?: boolean;
  raw?: boolean;
}
