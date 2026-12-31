// One worker, two engines: WebGPU for the catalog's models, the phone's LiteRT-LM for its files.
import type { BrowserModelBackend } from "../runtime/modelBackend";
import { isNativeVariant } from "./ids";

export function routedBackend(web: BrowserModelBackend, phone: BrowserModelBackend): BrowserModelBackend {
  let active = web;
  return {
    async load(request) {
      const next = isNativeVariant(request.variant.id) ? phone : web;
      // The one not asked for lets go of its model first: a phone has no room for two.
      if (next !== active) await active.unload();
      active = next;
      return next.load(request);
    },
    unload: () => active.unload(),
    refreshManifolds: (signal) => active.refreshManifolds(signal),
    request: (request, onProgress, signal) => active.request(request, onProgress, signal),
    generate: (request, emit, onAdmitted) => active.generate(request, emit, onAdmitted),
    stop: (reason) => active.stop(reason),
    steeringManifolds: () => active.steeringManifolds?.() ?? null,
    blockSites: () => active.blockSites(),
    readAhead: () => active.readAhead?.() ?? null,
  };
}
