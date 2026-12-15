import type {
  AssetInfo,
  BacklinkContext,
  DirectTransport,
  MetadataBundleResult,
  OutgoingLink,
  OutgoingUnlinkedMatch,
  TagCount,
  TagHygiene,
  TagRecord,
} from "@workspace/platform";
import type { NoteOutline } from "./types";
import { expectDirectValue } from "./VaultClient";

export type {
  AssetInfo,
  BacklinkContext,
  MetadataBundleResult,
  OutgoingLink,
  OutgoingUnlinkedMatch,
  TagCount,
  TagHygiene,
  TagRecord,
} from "@workspace/platform";

/** Link-spelling → per-source counts, as generated for unresolved links. */
export type UnresolvedLinks = { [key: string]: { [key: string]: number } | undefined };

/**
 * Pull-on-read metadata access over the direct port. Every method is one
 * coded transport call against the Rust-owned index; outline, headings,
 * frontmatter and backlinks come from the single rev-keyed
 * `get_metadata_bundle` pull. Concurrent identical pulls share one
 * in-flight call; nothing is cached past settle.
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

  /** The rev-keyed bundle for one note: outline, headings, frontmatter, backlinks. */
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

  getUnresolvedLinks(): Promise<UnresolvedLinks> {
    return this.flight("get_unresolved_links", () =>
      this.call<UnresolvedLinks>("get_unresolved_links"),
    );
  }

  getTagCounts(): Promise<TagCount[]> {
    return this.flight("get_tag_counts", () =>
      this.call<TagCount[]>("get_tag_counts"),
    );
  }

  getTagRecords(): Promise<TagRecord[]> {
    return this.flight("get_tag_records", () =>
      this.call<TagRecord[]>("get_tag_records"),
    );
  }

  getTagNotes(
    tag: string,
    includeDescendants = true,
  ): Promise<string[]> {
    return this.flight(`get_tag_notes:${tag}:${includeDescendants}`, () =>
      this.call<string[]>("get_tag_notes", {
        tag,
        include_descendants: includeDescendants,
      }),
    );
  }

  getTagHygiene(): Promise<TagHygiene> {
    return this.flight("get_tag_hygiene", () =>
      this.call<TagHygiene>("get_tag_hygiene"),
    );
  }

  getAssets(): Promise<AssetInfo[]> {
    return this.flight("get_assets", () =>
      this.call<AssetInfo[]>("get_assets"),
    );
  }

  async getOutline(path: string): Promise<NoteOutline> {
    return (await this.getBundle(path)).outline;
  }

  async getHeadings(path: string): Promise<string[]> {
    return (await this.getBundle(path)).outline.headings;
  }

  async getFrontmatter(path: string): Promise<unknown> {
    return (await this.getBundle(path)).frontmatter;
  }

  getProperties(path: string): Promise<unknown> {
    return this.getFrontmatter(path);
  }
}
