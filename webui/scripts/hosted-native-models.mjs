/**
 * The hosted models whose neutral pass runs in PyTorch on the browser weights, which the pack tools
 * call native (`browser-runtime/neutral_pass.py`): every family core's `BlockSpec` describes
 * (Gemma 3, Qwen 3, GPT-2, GPT-NeoX). Their core neutral statistics (unit statistics, the `out` and
 * `mid` means and the pass's rows) come from `browser-runtime/build_hosted_packs.py`, and their
 * core whitener from those rows. Qwen3.5 base, whose hybrid stack it does not describe (units
 * answer 422), has none: its core whitener is fitted from rows captured in the browser.
 */
export const NATIVE_NEUTRAL_ARCHITECTURES = Object.freeze(["gemma3_text", "qwen3", "gpt2", "gpt_neox"]);

export function nativeNeutralModel(modelLock) {
  return NATIVE_NEUTRAL_ARCHITECTURES.includes(modelLock?.architecture);
}

/**
 * The hosted models whose lenses are fitted here (`browser-runtime/fit_lens.py`), Gemma 3 and
 * Qwen 3: their R and S lenses and units packs come from `build_hosted_packs.py`. GPT-2 and
 * GPT-NeoX take only a provider's R lens, and no S lens or units pack.
 */
export const NATIVE_LENS_ARCHITECTURES = Object.freeze(["gemma3_text", "qwen3"]);

export function nativeLensModel(modelLock) {
  return NATIVE_LENS_ARCHITECTURES.includes(modelLock?.architecture);
}
