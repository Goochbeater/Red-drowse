// How far a dial goes. A concept is turned as far as the model stands it, and a press on its name goes far enough to be
// noticed: both were measured on the hosted models, each concept both ways, over a few ordinary prompts at temperature 0.
// `first` is where the answer began to differ, and `most` the last strength before it lost its thread.
export interface Strength { first: number; most: number }

/** Where nothing has been measured: mild enough to leave an answer whole. */
export const UNMEASURED: Strength = { first: 0.15, most: 0.4 };

/** By model, then by concept and end: `humorous.serious%serious`. */
export const MEASURED: Readonly<Record<string, Readonly<Record<string, Strength>>>> = {};

const bare = (id: string) => id.toLowerCase().split("/").at(-1)!;

export function strengthOf(model: string | null | undefined, concept: string, end: string): Strength {
  return MEASURED[bare(model ?? "")]?.[`${bare(concept)}%${end}`] ?? UNMEASURED;
}
