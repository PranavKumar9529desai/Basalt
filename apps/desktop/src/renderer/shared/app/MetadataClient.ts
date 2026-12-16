import type {
  BacklinkContext,
  DirectTransport,
  MetadataBundleResult,
  OutgoingLink,
  OutgoingUnlinkedMatch,
  TagHygiene,
  TagRecord,
} from "@workspace/platform";
import { expectDirectValue } from "./VaultClient";

/**
 * Pull-on-read metadata access over the direct port. Every method is one
 * coded transport call against the Rust-owned index; backlinks come from
 * the single rev-keyed `get_metadata_bundle` pull. Concurrent identical
 * pulls share one in-flight call; nothing is cached past settle.
 */
export class MetadataClient {
  private readonly flights = new Map<string, Promise<unknown>>();

  constructor(private readonly transport: DirectTransport) {}

  /** One direct-port call, unwrapped to its value or coded error. */
  private async call<T>(
    command: string,
    args?: Record<string, unknown>,
  ): Promise<T> {
    return expectDirectValue(await this.transport.send<T>(command, args));
  }

  /** Run `run` once per in-flight key; later identical pulls join it. */
  private flight<T>(key: string, run: () => Promise<T>): Promise<T> {
    const existing = this.flights.get(key);
    if (existing) return existing as Promise<T>;
    const pending = run();
    this.flights.set(key, pending);
    const clear = (): void => {
      if (this.flights.get(key) === pending) this.flights.delete(key);
    };
    pending.then(clear, clear);
    return pending;
  }

  /** The rev-keyed bundle for one note (backlinks are read off it). */
  getBundle(path: string): Promise<MetadataBundleResult> {
    return this.flight(`get_metadata_bundle:${path}`, () =>
      this.call<MetadataBundleResult>("get_metadata_bundle", { path }),
    );
  }

  async getBacklinks(path: string): Promise<BacklinkContext[]> {
    return (await this.getBundle(path)).backlinks;
  }

  getOutgoingLinks(path: string): Promise<OutgoingLink[]> {
    return this.flight(`get_outgoing_links:${path}`, () =>
      this.call<OutgoingLink[]>("get_outgoing_links", { path }),
    );
  }

  getUnlinkedMentions(path: string): Promise<BacklinkContext[]> {
    return this.flight(`get_unlinked_mentions:${path}`, () =>
      this.call<BacklinkContext[]>("get_unlinked_mentions", { path }),
    );
  }

  getOutgoingUnlinkedMentions(
    path: string,
  ): Promise<OutgoingUnlinkedMatch[]> {
    return this.flight(`get_outgoing_unlinked_mentions:${path}`, () =>
      this.call<OutgoingUnlinkedMatch[]>("get_outgoing_unlinked_mentions", {
        path,
      }),
    );
  }

  getTagRecords(): Promise<TagRecord[]> {
    return this.flight("get_tag_records", () =>
      this.call<TagRecord[]>("get_tag_records"),
    );
  }

  getTagHygiene(): Promise<TagHygiene> {
    return this.flight("get_tag_hygiene", () =>
      this.call<TagHygiene>("get_tag_hygiene"),
    );
  }
}
