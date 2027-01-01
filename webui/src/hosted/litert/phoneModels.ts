// The phone's LiteRT-LM files in the model list, beside the catalog's models: fetched, opened and removed through the
// Android app's bridge. None of it is there in a browser.
import type { HostedModelOption } from "../../lib/shell";
import type { DownloadProgress } from "../../lib/runtime/contracts";
import { formatBytes } from "../../lib/format/bytes";
import { nativeBridge, type NativeBridge, type NativeModel, type Progress } from "../redteam/native";
import { isNativeVariant, NATIVE_CONTEXT_TOKENS, nativeModelId, nativeVariantId } from "./ids";

export function nativeOption(model: NativeModel): HostedModelOption {
  const fetching = !model.installed && model.downloading ? model.downloading.received : 0;
  return {
    id: nativeVariantId(model.id),
    modelId: nativeVariantId(model.id),
    modelType: "chat",
    catalogAvailable: true,
    onPhone: { gated: model.gated === true && !model.installed, repo: model.repo, about: model.about, imported: model.imported === true, ...(model.found ? { found: model.found } : {}) },
    tier: "balanced",
    name: model.name,
    sourceUrl: model.repo ? `https://huggingface.co/${model.repo}` : "https://ai.google.dev/edge/litert-lm",
    license: model.license ? { name: model.license, url: model.repo ? `https://huggingface.co/${model.repo}` : "https://ai.google.dev/edge/litert-lm", notice: null } : null,
    size: formatBytes(model.size),
    context: `${NATIVE_CONTEXT_TOKENS.toLocaleString("en-US")} tokens`,
    contextTokens: NATIVE_CONTEXT_TOKENS,
    fit: "eligible",
    installed: model.installed,
    reason: "Runs in the app with LiteRT-LM, on the phone's GPU or CPU, whichever is faster.",
    language: "Multilingual",
    modelDownloadBytes: model.size,
    firstRunBytes: model.size,
    remainingDownloadBytes: model.installed ? 0 : model.size,
    firstRunPacks: [],
    partialBytes: fetching || undefined,
    setupComplete: model.installed,
  };
}

/** The list with the phone's files as they stand now, the catalog's models as they were. */
export function withPhoneModels(models: readonly HostedModelOption[], phone: readonly NativeModel[]): HostedModelOption[] {
  return [...models.filter(({ id }) => !isNativeVariant(id)), ...phone.map(nativeOption)];
}

export interface PhoneModels {
  /** The list with the phone's files as they stand now, the other models as they were. */
  merge(models: readonly HostedModelOption[]): Promise<HostedModelOption[]>;
  /** Told when the files on the phone change. */
  subscribe(listener: () => void): () => void;
  /** Resolves once the file is here and checked; rejects where it fails. */
  download(variantId: string, token: string | undefined, progress: (progress: DownloadProgress) => void): Promise<void>;
  cancel(variantId: string): Promise<void>;
  remove(variantId: string): Promise<void>;
  /** Looks for files that are on the phone already, asking for the access to where there is none. */
  search(): Promise<{ access: boolean; found: number }>;
  /** A file of one's own. Null where none was picked. */
  import(): Promise<string | null>;
}

export function phoneModels(bridge: NativeBridge): PhoneModels {
  const stops = new Map<string, () => void>();
  return {
    merge: async (models) => withPhoneModels(models, await bridge.call("models.list")),
    subscribe(listener) {
      const offs = [bridge.on("models.changed", listener), bridge.on("models.progress", (progress) => { if (progress.state === "done" || progress.state === "failed") listener(); })];
      return () => offs.forEach((off) => off());
    },
    download(variantId, token, progress) {
      const id = nativeModelId(variantId);
      return new Promise<void>((resolve, reject) => {
        const started = performance.now();
        let first: number | null = null;
        const tell = (own: Progress) => {
          first ??= own.received;
          const seconds = (performance.now() - started) / 1000;
          const speed = seconds > 3 && own.received > first ? (own.received - first) / seconds : 0;
          progress(downloadProgress(variantId, own, speed));
        };
        const off = bridge.on("models.progress", (own) => {
          if (own.id !== id) return;
          if (own.state === "failed") return end(() => reject(new Error(own.error ?? "The download failed.")));
          tell(own);
          if (own.state === "done") end(resolve);
        });
        const changed = bridge.on("models.changed", () => void bridge.call("models.list").then((models) => {
          if (models.find((model) => model.id === id)?.installed) end(resolve);
        }));
        const end = (how: () => void) => { off(); changed(); stops.delete(variantId); how(); };
        stops.set(variantId, () => end(() => reject(new DOMException("The download was stopped", "AbortError"))));
        bridge.call("models.download", { id, ...(token ? { token } : {}) }).catch((error: Error) => end(() => reject(error)));
      });
    },
    async cancel(variantId) {
      await bridge.call("models.cancel", { id: nativeModelId(variantId) });
      stops.get(variantId)?.();
    },
    async remove(variantId) {
      await bridge.call("models.delete", { id: nativeModelId(variantId) });
    },
    search: () => bridge.call("models.search", { ask: true }),
    async import() {
      const picked = await bridge.call("models.import");
      return picked ? nativeVariantId(picked.id) : null;
    },
  };
}

function downloadProgress(variantId: string, own: Progress, speed: number): DownloadProgress {
  const left = speed > 0 ? Math.round((own.total - own.received) / speed) : null;
  return {
    modelVariantId: variantId,
    files: [],
    bytesReceived: own.received,
    bytesTotal: own.total,
    throughputBytesPerSecond: speed > 0 ? speed : null,
    etaSeconds: left === null ? null : [left, left],
    calculatingEta: left === null,
    stalled: false,
    offline: false,
    resumable: false,
  };
}

/** The running app's own, for the model list. */
export function appPhoneModels(): PhoneModels {
  const bridge = nativeBridge();
  if (!bridge) throw new Error("There is no phone to ask here");
  return phoneModels(bridge);
}
