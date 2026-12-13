import type { CoreTransport } from "./transport";
import type { NoteOutline } from "./types";

export interface MetadataClientOptions {
  /**
   * Canonical outline collector for note text. Injected by the wiring layer
   * so the hub stays free of the editor bundle; the canonical implementation
   * lives with the editor preview code and is passed in at construction.
   */
  collectOutline?: (text: string) => NoteOutline;
  /** Canonical frontmatter parser for note text, injected the same way. */
  parseFrontmatter?: (text: string) => unknown;
}

/**
 * Pull-on-read metadata access. Every method is one transport call against
 * the Rust-owned index; outline/frontmatter pulls fetch the note text once
 * and run the injected canonical parser over it. Nothing is cached here.
 */
export class MetadataClient {
  private readonly collectOutline?: (text: string) => NoteOutline;
  private readonly parseFrontmatter?: (text: string) => unknown;

  constructor(
    private readonly transport: CoreTransport,
    options: MetadataClientOptions = {},
  ) {
    this.collectOutline = options.collectOutline;
    this.parseFrontmatter = options.parseFrontmatter;
  }

  getBacklinks<T = unknown>(path: string): Promise<T> {
    return this.transport.query<T>("get_backlinks", { path });
  }

  getOutgoingLinks<T = unknown>(path: string): Promise<T> {
    return this.transport.query<T>("get_outgoing_links", { path });
  }

  getUnlinkedMentions<T = unknown>(path: string): Promise<T> {
    return this.transport.query<T>("get_unlinked_mentions", { path });
  }

  getOutgoingUnlinkedMentions<T = unknown>(path: string): Promise<T> {
    return this.transport.query<T>("get_outgoing_unlinked_mentions", { path });
  }

  getUnresolvedLinks<T = unknown>(): Promise<T> {
    return this.transport.query<T>("get_unresolved_links");
  }

  getTagCounts<T = unknown>(): Promise<T> {
    return this.transport.query<T>("get_tag_counts");
  }

  getTagRecords<T = unknown>(): Promise<T> {
    return this.transport.query<T>("get_tag_records");
  }

  getTagNotes<T = unknown>(
    tag: string,
    includeDescendants = true,
  ): Promise<T> {
    return this.transport.query<T>("get_tag_notes", {
      tag,
      include_descendants: includeDescendants,
    });
  }

  getTagHygiene<T = unknown>(): Promise<T> {
    return this.transport.query<T>("get_tag_hygiene");
  }

  getAssets<T = unknown>(): Promise<T> {
    return this.transport.query<T>("get_assets");
  }

  async getOutline(path: string): Promise<NoteOutline> {
    if (!this.collectOutline) {
      throw new Error(
        "[MetadataClient] no outline collector configured; inject collectOutline at construction",
      );
    }
    const text = await this.transport.query<string>("read_file", { path });
    return this.collectOutline(text);
  }

  async getHeadings(path: string): Promise<string[]> {
    return (await this.getOutline(path)).headings;
  }

  async getFrontmatter<T = unknown>(path: string): Promise<T | null> {
    if (!this.parseFrontmatter) {
      throw new Error(
        "[MetadataClient] no frontmatter parser configured; inject parseFrontmatter at construction",
      );
    }
    const text = await this.transport.query<string>("read_file", { path });
    return (this.parseFrontmatter(text) ?? null) as T | null;
  }

  getProperties<T = unknown>(path: string): Promise<T | null> {
    return this.getFrontmatter<T>(path);
  }
}
