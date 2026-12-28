// Addresses on neuron-lens.com, for the models it holds (the catalog's slug). A unit's address there is its reference here.
const SITE = "https://neuron-lens.com";

export const unitPage = (slug: string, unit: string): string => `${SITE}/${slug}/${unit}`;
export const layerPage = (slug: string, layer: number): string => `${SITE}/${slug}/L${layer}`;
export const tokenPage = (slug: string, id: number): string => `${SITE}/${slug}/tokens/${id}`;
