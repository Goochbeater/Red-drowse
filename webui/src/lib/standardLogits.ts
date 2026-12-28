// Standard Logits explains, in pictures, what the words of this app mean: a link to the page of the one that was used.
export const STANDARD_LOGITS = "https://standardlogits.com";
export type Topic = "language-model" | "token" | "residual-stream" | "layer" | "attention" | "neuron" | "logits" | "gated-attention" | "gated-deltanet" | "sparse-autoencoder" | "probe" | "steering-vector" | "logit-lens" | "j-lens" | "r-lens" | "automatic-labels" | "privileged-basis" | "ov-neuron" | "qk-neuron" | "mixed-neurons" | "persona";
export const topicPage = (topic?: Topic): string => (topic ? `${STANDARD_LOGITS}/${topic}` : STANDARD_LOGITS);
