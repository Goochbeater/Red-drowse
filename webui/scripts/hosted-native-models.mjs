/**
 * The hosted models whose neutral pass runs in Python on the browser weights, which the pack tools
 * call native. Families core's `BlockSpec` describes (Gemma 3, Qwen 3, GPT-2, GPT-NeoX) run in
 * PyTorch (`browser-runtime/neutral_pass.py`, through `build_hosted_packs.py`). The hybrid ones
 * (Qwen 3.5, Olmicro, Sprout) run on melatonin's own build
 * (`browser-runtime/engine_neutral_pass.py`). Either way the pass gives the core pack its neutral
 * statistics (unit statistics, the `out` and `mid` means) and the rows its whitener is fitted from.
 */
export const NATIVE_NEUTRAL_ARCHITECTURES = Object.freeze(["gemma3_text", "qwen3", "qwen3_5", "gpt2", "gpt_neox", "olmicro", "sprout"]);

export function nativeNeutralModel(modelLock) {
  return NATIVE_NEUTRAL_ARCHITECTURES.includes(modelLock?.architecture);
}

/**
 * The hosted models whose lenses are fitted here (`browser-runtime/fit_lens.py`): their R and S
 * lens packs come from `build_hosted_packs.py`. GPT-2 and GPT-NeoX take only a provider's R lens,
 * and no S lens.
 */
export const NATIVE_LENS_ARCHITECTURES = Object.freeze(["gemma3_text", "qwen3", "olmicro", "sprout"]);

export function nativeLensModel(modelLock) {
  return NATIVE_LENS_ARCHITECTURES.includes(modelLock?.architecture);
}

/** Of those, the models that also ship a units pack. A hybrid model's layers differ in how many
 *  heads they have and how large, and the pack's record names one count and one size. */
export const NATIVE_UNITS_ARCHITECTURES = Object.freeze(["gemma3_text", "qwen3"]);

export function nativeUnitsModel(modelLock) {
  return NATIVE_UNITS_ARCHITECTURES.includes(modelLock?.architecture);
}
