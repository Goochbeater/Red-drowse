import type { HostedShellController } from "../../lib/shell";
import { reloadHostedApp } from "../runtime/chunkRecovery";

/** Once more, from the start. A check that could not finish has lost the worker that does it, and only a page loaded anew has another. */
export async function checkAgain(controller: HostedShellController): Promise<void> {
  if (controller.current().phase === "failed") {
    try { await reloadHostedApp("workbench"); return; } catch { /* (Offline, or the site doesn't answer: the page stays, and says what it can.) */ }
  }
  await controller.check();
}
