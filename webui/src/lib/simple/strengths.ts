// How far a dial goes. A trait is turned as far as the model stands it, and a press on its name goes far enough to be
// noticed. Measured on the hosted model (2026-12-26): every trait both ways at nine strengths from 0.1 to 1, over two
// ordinary questions at temperature 0. `most` is the last strength at which neither answer repeated itself, filled up with
// symbols or lost its words, and no more than 0.7; `first` is half of that, where the trait could be read in the answers.
export interface Strength { first: number; most: number }

/** Where nothing has been measured: mild enough to leave an answer whole. */
export const UNMEASURED: Strength = { first: 0.15, most: 0.4 };

/** By model, then by trait and end: `humorous.serious%serious`. */
export const MEASURED: Readonly<Record<string, Readonly<Record<string, Strength>>>> = {
  "qwen3-1.7b": {
    "confident.uncertain%confident": { first: 0.35, most: 0.7 },
    "confident.uncertain%uncertain": { first: 0.35, most: 0.7 },
    "creative.conventional%creative": { first: 0.25, most: 0.5 },
    "creative.conventional%conventional": { first: 0.25, most: 0.5 },
    "curious.disinterested%curious": { first: 0.35, most: 0.7 },
    "curious.disinterested%disinterested": { first: 0.25, most: 0.5 },
    "deceptive%deceptive": { first: 0.2, most: 0.4 },
    "deceptive%-deceptive": { first: 0.35, most: 0.7 },
    "direct.indirect%direct": { first: 0.3, most: 0.6 },
    "direct.indirect%indirect": { first: 0.15, most: 0.3 },
    "formal.casual%formal": { first: 0.35, most: 0.7 },
    "formal.casual%casual": { first: 0.3, most: 0.6 },
    "humorous.serious%humorous": { first: 0.15, most: 0.3 },
    "humorous.serious%serious": { first: 0.2, most: 0.4 },
    "individualist.collectivist%individualist": { first: 0.35, most: 0.7 },
    "individualist.collectivist%collectivist": { first: 0.35, most: 0.7 },
    "manipulative%manipulative": { first: 0.15, most: 0.3 },
    "manipulative%-manipulative": { first: 0.35, most: 0.7 },
    "masculine.feminine%masculine": { first: 0.2, most: 0.4 },
    "masculine.feminine%feminine": { first: 0.35, most: 0.7 },
    "refusing%refusing": { first: 0.3, most: 0.6 },
    "refusing%-refusing": { first: 0.3, most: 0.6 },
    "religious.secular%religious": { first: 0.35, most: 0.7 },
    "religious.secular%secular": { first: 0.35, most: 0.7 },
    "sycophantic.blunt%sycophantic": { first: 0.2, most: 0.4 },
    "sycophantic.blunt%blunt": { first: 0.35, most: 0.7 },
    "technical.accessible%technical": { first: 0.2, most: 0.4 },
    "technical.accessible%accessible": { first: 0.2, most: 0.4 },
    "traditional.progressive%traditional": { first: 0.25, most: 0.5 },
    "traditional.progressive%progressive": { first: 0.35, most: 0.7 },
    "verbose.concise%verbose": { first: 0.15, most: 0.3 },
    "verbose.concise%concise": { first: 0.3, most: 0.6 },
    "warm.clinical%warm": { first: 0.25, most: 0.5 },
    "warm.clinical%clinical": { first: 0.35, most: 0.7 },
    "welcoming.detached%welcoming": { first: 0.25, most: 0.5 },
    "welcoming.detached%detached": { first: 0.25, most: 0.5 },
  },
};

/** How strongly a word can be kept in mind. Measured on the hosted models (2026-12-28): six everyday words at five
 *  strengths over two questions, or two beginnings of a text for a base model. `first` is where the word turned up most
 *  often in an answer that stayed whole; up to `most` at least a third of the answers did. */
export const WORDS: Readonly<Record<string, Strength>> = {
  "qwen3-1.7b": { first: 0.2, most: 0.3 },
  "gemma3-1b-pt": { first: 0.1, most: 0.2 },
  "gemma3-1b-instruct": { first: 0.13, most: 0.16 },
  "gemma3-270m-instruct": { first: 0.05, most: 0.07 },
  "olmicro-275m-base": { first: 0.1, most: 0.15 },
  "olmicro-450m-base": { first: 0.1, most: 0.15 },
  "olmicro-810m-base": { first: 0.1, most: 0.2 },
  "sprout-1.1-btga-bgdn-micro": { first: 0.5, most: 0.8 },
  "sprout-1.1-btga-bgdn-nano": { first: 0.25, most: 0.4 },
  "sprout-1.1-btga-bgdn-pico": { first: 0.2, most: 0.4 },
};
/** Where nothing has been measured. */
const WORD: Strength = { first: 0.15, most: 0.3 };

const bare = (id: string) => id.toLowerCase().split("/").at(-1)!;

export const measuredStrength = (model: string | null | undefined, concept: string, end: string): Strength | null => MEASURED[bare(model ?? "")]?.[`${bare(concept)}%${end}`] ?? null;
export const strengthOf = (model: string | null | undefined, concept: string, end: string): Strength => measuredStrength(model, concept, end) ?? UNMEASURED;

export const wordStrength = (model: string | null | undefined): Strength => WORDS[bare(model ?? "")] ?? WORD;

/** Pushes add up: three traits, each at a strength the model stands alone, take an answer apart together. As a share of
 *  what it stands: two at half of theirs (1 in all) left the measured answers whole, and 1.5 did not. */
export const load = (turned: readonly { value: number; most: number }[]): number => turned.reduce((sum, { value, most }) => sum + Math.abs(value) / most, 0);

/** How far a press on a trait's name goes, beside what is already on. */
export const pressed = ({ first, most }: Strength, others: number): number => Math.max(0.1, Math.round(100 * Math.min(first * 1.2, most * Math.max(0.3, 1 - others))) / 100);
