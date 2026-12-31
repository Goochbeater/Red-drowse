// A LiteRT-LM file on the phone, as the app's model list and runtime know it: its id in the phone's store, behind a
// prefix no catalog variant has.
export const NATIVE_PREFIX = "litert-";

export const isNativeVariant = (variantId: string): boolean => variantId.startsWith(NATIVE_PREFIX);
export const nativeVariantId = (modelId: string): string => `${NATIVE_PREFIX}${modelId}`;
export const nativeModelId = (variantId: string): string => variantId.slice(NATIVE_PREFIX.length);

/** What the session says runs it (`SessionInfo.device`), which the workbench reads to say what these files can't do. */
export { PHONE_DEVICE as NATIVE_DEVICE } from "../../lib/phoneModel";

/** The context window a LiteRT-LM model is opened with (less where the file holds less). */
export const NATIVE_CONTEXT_TOKENS = 4096;
