// The browser's content store, which also answers that the phone's files are installed: they are, in the app.
import { BrowserContentStore, type InstalledContentRecord } from "../runtime/contentStore";

export class PhoneContentStore extends BrowserContentStore {
  /** Variant ids of LiteRT-LM files opened this session. */
  readonly onPhone = new Set<string>();

  override async listInstalls(): Promise<InstalledContentRecord[]> {
    const held = [...this.onPhone].map((id): InstalledContentRecord => ({ id, kind: "model", objectHashes: [], installedAt: 0 }));
    return [...(await super.listInstalls()).filter(({ id }) => !this.onPhone.has(id)), ...held];
  }
}
