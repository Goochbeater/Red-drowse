/** A unit of the recorded model on Neuron Lens. */
export const neuronLens = (unit: string): string => `https://neuron-lens.com/qwen3-1.7b/${unit.replace(/^(L\d+)/, "$1/")}`;
