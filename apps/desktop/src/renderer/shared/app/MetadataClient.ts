import type { DirectTransport } from "@workspace/platform";
import type { NoteOutline } from "./types";
import { expectDirectValue } from "./VaultClient";

/** One line in a backlinking note containing a resolving link. */
export interface BacklinkMention {
  line: number;
  startColumn: number;
  endColumn: number;
  excerpt: string;
  /** Exact unlinked text for mention rows; null for link rows. */
  matchText: string | null;
}

/** A backlinking note plus the concrete mentions of the active note. */
export interface BacklinkContext {
  path: string;
  name: string;
  mentions: BacklinkMention[];
}

/** Anchor kind of an outgoing link, mirroring the generated union. */
export type OutgoingSubpathKind = "none" | "heading" | "block" | "missing";

/** One row of the outgoing-links panel: a unique (target, subpath) link. */
export interface OutgoingLink {
  rawTarget: string;
  subpath: string;
  resolvedPath: string | null;
  subpathKind: OutgoingSubpathKind;
  display: string;
  subtext: string | null;
  targetLine: number | null;
}

/** One plain-text occurrence naming another note (unlinked mention). */
export interface OutgoingUnlinkedMatch {
  line: number;
  startColumn: number;
  endColumn: number;
  excerpt: string;
  matchText: string;
  files: string[];
}

/** Tag frequency: exact-note count and recursive (with-descendants) count. */
export interface TagCount {
  tag: string;
  count: number;
  recursive: number;
}

/** Stored record for one tag: colour, display name, pin state. */
export interface TagRecord {
  key: string;
  color: string | null;
  display: string | null;
  description: string | null;
  pinned: boolean;
}

/** Taxonomy churn counts for the Tags footer. */
export interface TagHygiene {
  tags: number;
  singletons: number;
  /** Notes carrying no tag, counted without transferring the path list. */
  untagged: number;
}

/** Non-markdown file classification by extension. */
export type AssetFileType = "image" | "video" | "audio" | "document" | "other";

/** Metadata for a single non-markdown file in the vault. */
export interface AssetInfo {
  path: string;
  file_name: string;
  file_type: AssetFileType;
  mime_type: string;
  size_bytes: number;
  content_hash: string;
  width: number | null;
  height: number | null;
  embeds_by: string[];
  linked_by: string[];
}

/** One ATX/setext heading in a note, with its 1-based line. */
export interface NoteHeading {
  text: string;
  level: number;
  line: number;
}

/**
 * One rev-keyed metadata read for a note, mirroring the generated
 * `MetadataBundleResult`: outline, rich headings, decoded frontmatter
 * (a JSON value, or null) and backlinks in a single pull.
 */
export interface MetadataBundle {
  path: string;
  rev: string;
  generation: number;
  revision: number;
  outline: NoteOutline;
  headings: NoteHeading[];
  frontmatter: unknown;
  backlinks: BacklinkContext[];
}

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
  getBundle(path: string): Promise<MetadataBundle> {
    return this.flight(`get_metadata_bundle:${path}`, () =>
      this.call<MetadataBundle>("get_metadata_bundle", { path }),
    );
  }

  async getBacklinks<T = BacklinkContext[]>(path: string): Promise<T> {
    return (await this.getBundle(path)).backlinks as T;
  }

  getOutgoingLinks<T = OutgoingLink[]>(path: string): Promise<T> {
    return this.flight(`get_outgoing_links:${path}`, () =>
      this.call<OutgoingLink[]>("get_outgoing_links", { path }),
    ) as Promise<T>;
  }

  getUnlinkedMentions<T = BacklinkContext[]>(path: string): Promise<T> {
    return this.flight(`get_unlinked_mentions:${path}`, () =>
      this.call<BacklinkContext[]>("get_unlinked_mentions", { path }),
    ) as Promise<T>;
  }

  getOutgoingUnlinkedMentions<T = OutgoingUnlinkedMatch[]>(
    path: string,
  ): Promise<T> {
    return this.flight(`get_outgoing_unlinked_mentions:${path}`, () =>
      this.call<OutgoingUnlinkedMatch[]>("get_outgoing_unlinked_mentions", {
        path,
      }),
    ) as Promise<T>;
  }

  getUnresolvedLinks(): Promise<UnresolvedLinks> {
    return this.flight("get_unresolved_links", () =>
      this.call<UnresolvedLinks>("get_unresolved_links"),
    );
  }

  getTagCounts<T = TagCount[]>(): Promise<T> {
    return this.flight("get_tag_counts", () =>
      this.call<TagCount[]>("get_tag_counts"),
    ) as Promise<T>;
  }

  getTagRecords<T = TagRecord[]>(): Promise<T> {
    return this.flight("get_tag_records", () =>
      this.call<TagRecord[]>("get_tag_records"),
    ) as Promise<T>;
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

  getTagHygiene<T = TagHygiene>(): Promise<T> {
    return this.flight("get_tag_hygiene", () =>
      this.call<TagHygiene>("get_tag_hygiene"),
    ) as Promise<T>;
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
