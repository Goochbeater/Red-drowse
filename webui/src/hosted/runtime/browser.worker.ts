// First: it holds the page's messages while the rest of the graph loads (see workerInbox).
import { releaseEarlyMessages } from "./workerInbox";
import { BrowserDrowseArchiveService } from "../artifacts/service";
import { HostedRuntimeWorker } from "./worker";
import { createLazyBrowserModelBackend } from "./browserModelBackend";
import { createLiteRtBackend } from "../litert/backend";
import { nativeCatalogModel } from "../litert/catalog";
import { nativeEnginePort } from "../litert/phoneChannel";
import { isNativeVariant, nativeVariantId } from "../litert/ids";
import { PhoneContentStore } from "../litert/contentStore";
import { routedBackend } from "../litert/routed";

const artifacts = new BrowserDrowseArchiveService();
// In the Android app, the phone's LiteRT-LM files open beside the catalog's models (the page relays to it).
const phone = nativeEnginePort();
const contentStore = new PhoneContentStore();

new HostedRuntimeWorker(
  globalThis as unknown as import("./worker").WorkerScopeLike,
  {
    artifactService: artifacts,
    contentStore,
    modelBackend: routedBackend(
      createLazyBrowserModelBackend(
        () => import("./melatonin/melatoninBackend"),
        artifacts,
      ),
      createLiteRtBackend(phone),
    ),
    async outsideModel(modelVariantId) {
      if (!isNativeVariant(modelVariantId)) return null;
      const model = (await phone.call("models.list", {})).find((own) => nativeVariantId(own.id) === modelVariantId && own.installed);
      if (!model) return null;
      contentStore.onPhone.add(modelVariantId);
      return nativeCatalogModel(model);
    },
  },
);
releaseEarlyMessages();
