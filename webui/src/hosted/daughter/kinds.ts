// What Daughter's neurons are for, as kinds of character: its 382 characters and marks, each sorted once by its main use in
// its verse. A blossom takes the colour of the kind its neuron fires on most. The same six, in the same colours, as on
// Neuron Lens's page of them.

export interface Kind {
  name: string;
  /** Its pigment, from the foot of a petal to its rim: named for what a Chinese painter would grind for it. */
  pigment: readonly [foot: string, middle: string, rim: string];
  /** The same, strong enough to read as ink: by day and by night. */
  ink: readonly [day: string, night: string];
  /** And as light, for a dye on dark paper: brighter and purer, or it would look like dust there. */
  glow: string;
}

/** In the order the shaders know them by. */
export const KINDS: readonly Kind[] = [
  // Rouge.
  { name: "People and feeling", pigment: ["#8a1c2a", "#c63f4b", "#eda79f"], ink: ["#a8323f", "#f08e88"], glow: "#d8516a" },
  // Malachite.
  { name: "Nature and things", pigment: ["#3f7358", "#83b090", "#dcead0"], ink: ["#1f6b57", "#8bc9ae"], glow: "#3ea885" },
  // Gamboge.
  { name: "Time and number", pigment: ["#a5661b", "#dfaa48", "#f8e2a9"], ink: ["#8a5a12", "#e3b75f"], glow: "#dd9c42" },
  // Wisteria.
  { name: "Actions", pigment: ["#64407a", "#a17cb8", "#e4d0ea"], ink: ["#6b4684", "#c6a8dc"], glow: "#a178d5" },
  // Indigo.
  { name: "Questions and pauses", pigment: ["#345a88", "#7a9fc8", "#d3e2ee"], ink: ["#345a88", "#98badf"], glow: "#5591dd" },
  // White lead with a little rouge.
  { name: "Grammar", pigment: ["#c4675c", "#efb9ab", "#fdeae0"], ink: ["#a4523f", "#f1b6a7"], glow: "#d99791" },
];
/** What something of a kind is dyed with, on this paper or by this light. */
export const dyed = (kind: number, night: boolean) => (night ? KINDS[kind].glow : KINDS[kind].pigment[1]);
