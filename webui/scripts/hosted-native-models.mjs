/**
 * The hosted models whose neutral pass drowse runs natively on the browser weights: every family
 * its layer anatomy reads (Gemma 3, Qwen 3, Qwen 3.5, GPT-2, GPT-NeoX). Their core neutral statistics (unit
 * statistics, the `out` and `mid` means and the pass's rows) come from
 * `browser-runtime/build_hosted_packs.py`, and their core whitener from those native rows.
 * Olmicro and Sprout are measured by `browser-runtime/neutral_pass.py`, which runs the same pass on
 * melatonin's native build over the browser's own files.
 */
export const NATIVE_NEUTRAL_ARCHITECTURES = Object.freeze(["gemma3_text", "qwen3", "qwen3_5", "gpt2", "gpt_neox", "olmicro", "sprout"]);

export function nativeNeutralModel(modelLock) {
  return NATIVE_NEUTRAL_ARCHITECTURES.includes(modelLock?.architecture);
}

/**
 * The hosted models drowse fits lenses for natively (6.0's dense RoPE BlockSpec: Gemma 3 and
 * Qwen 3): their R and S lenses and units packs come from `build_hosted_packs.py`. Native lens
 * transport refuses GPT-2 and GPT-NeoX, so their R lens is the provider's and they ship no S lens
 * or units pack.
 */
export const NATIVE_LENS_ARCHITECTURES = Object.freeze(["gemma3_text", "qwen3"]);

export function nativeLensModel(modelLock) {
  return NATIVE_LENS_ARCHITECTURES.includes(modelLock?.architecture);
}

/**
 * The hosted models whose R and S lenses are the ones Standard Logits publishes
 * (`stdlogits/rs-lenses-*`), bound to the converted weights by `published_lens_packs.py`.
 */
export const PUBLISHED_LENS_ARCHITECTURES = Object.freeze(["olmicro"]);

export function publishedLensModel(modelLock) {
  return PUBLISHED_LENS_ARCHITECTURES.includes(modelLock?.architecture);
}
