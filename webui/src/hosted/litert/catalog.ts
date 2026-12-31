// A LiteRT-LM file on the phone as a catalog model, so the runtime can open it as it opens the others. It has no files
// of its own here: the Android app holds them.
import { sha256 } from "@noble/hashes/sha2.js";
import { bytesToHex, utf8ToBytes } from "@noble/hashes/utils.js";
import type { CatalogModel, RuntimeIdentity } from "../../lib/runtime/contracts";
import type { NativeModel } from "../redteam/native";
import { NATIVE_CONTEXT_TOKENS, nativeVariantId } from "./ids";

const hex = (text: string): string => bytesToHex(sha256(utf8ToBytes(text)));

export function nativeCatalogModel(model: NativeModel): CatalogModel {
  const id = nativeVariantId(model.id);
  // The file's identity, as far as a saved chat needs it: another file under the same name is another model.
  const identity = hex(`litert:${model.id}:${model.size}`);
  const runtimeIdentity: RuntimeIdentity = {
    model: {
      sourceModel: model.repo ?? model.file,
      sourceRevision: identity.slice(0, 40),
      weightFormat: "safetensors-f16",
      weightsSha256: identity,
      tokenizerSha256: identity,
      tokenizerConfigSha256: identity,
      chatTemplateSha256: null,
      wireFormat: "melatonin-hook-program-v1",
      hiddenSize: 1,
      layerMap: [0],
    },
    engine: {
      engine: "melatonin",
      melatoninVersion: "0.0.0-litert",
      melatoninWasmSha256: identity,
      drowseCoreVersion: "0.0.0-litert",
      drowseCoreWasmSha256: identity,
    },
  };
  const license = model.license ?? "Your own file";
  const source = model.repo ? `https://huggingface.co/${model.repo}` : "https://ai.google.dev/edge/litert-lm";
  return {
    id,
    displayName: `${model.name} (LiteRT)`,
    description: model.about ?? "A LiteRT-LM file on this phone.",
    sourceUrl: source,
    license: { name: license, url: source, notice: null },
    languages: ["multilingual"],
    variants: [{
      id,
      tier: "balanced",
      thinkingProfile: null,
      contextProfiles: [{
        contextTokens: NATIVE_CONTEXT_TOKENS,
        bindingSha256: identity,
        minimumCalibrationScore: null,
        minimumDeviceMemoryGiB: null,
        expectedPrefillTokensPerSecond: null,
        expectedDecodeTokensPerSecond: null,
        measuredDevices: 1,
      }],
      downloadBytes: 0,
      requiredCorePackBytes: 0,
      requirements: { features: [], limits: {} },
      runtimeIdentity,
      runtimeIdentitySha256: identity,
      modelIdentitySha256: identity,
      files: [],
      packs: [{
        id: `${id}-core`,
        kind: "core",
        displayName: "LiteRT-LM",
        license,
        sourceRepository: model.repo ?? "local/file",
        sourceRevision: identity.slice(0, 40),
        bytes: 0,
        required: true,
        modelIdentitySha256: identity,
        compatibleContextBindingSha256: [identity],
        files: [],
      }],
    }],
  };
}
