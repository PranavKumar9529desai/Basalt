import type { DirectTransport, EndpointTables } from "@workspace/platform";
/** One row of `get_tag_counts` (mirrors the Rust `TagCount`). */
export interface TagEntry {
  /** Canonical tag key (no leading `#`). */
  tag: string;
  /** Notes carrying exactly this tag. */
  count: number;
  /** Notes carrying this tag or any child; what the pane renders. */
  recursive: number;
}

/** Persisted per-tag data (`tag_records` in WorkspaceDb). */
export interface TagRecord {
  key: string;
  color?: string | null;
  display?: string | null;
  description?: string | null;
  pinned?: boolean;
}

/**
 * Structural slice of a workspace leaf (ADR-0139 §2.2). Declared here
 * because features may not import `shared/` (basalt/no-upward-layer-imports);
 * the shell supplies the real leaf plus a visibility-change subscription.
 */
export interface LeafVisibilityLike {
  isVisible(): boolean;
  onVisibilityChange?: (listener: () => void) => () => void;
  /** WorkspaceLeaf emitter shape (`Event<void>` returns IDisposable). */
  onDidChangeVisibility?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
}

/** Change-batch fields the tags pull reads. Structurally compatible with
 *  the shared `VaultChangeBatchView`. */
export interface TagCountsChangeBatch {
  generation: number;
  truncated: boolean;
  needsLinkRefresh: boolean;
  needsTreeRefresh?: boolean;
}

/** Structural slice of the vault-scoped tag-records service. */
export interface TagRecordsServiceLike {
  getSnapshot(): Record<string, TagRecord>;
  subscribe(listener: () => void): () => void;
  load(fetch: () => Promise<readonly TagRecord[]>): Promise<void>;
  setColor(key: string, color: string | null): Promise<void>;
  togglePinned(key: string): Promise<void>;
  reset(): void;
}

/** Structural slice of the `App` hub the Tags view pulls through. */
export interface TagCountsAppLike {
  directTransport?: DirectTransport;
  // Tag counts pull through `directTransport` (`useTagCounts`); the
  // records/hygiene reads ride the generated endpoint tables.
  endpoints: EndpointTables;
  tagRecords?: TagRecordsServiceLike;
  events: {
    on(
      topic: "vault:changed",
      listener: (batch: TagCountsChangeBatch) => void,
    ): () => void;
    on(
      topic: "vault:links-changed",
      listener: (batch: TagCountsChangeBatch) => void,
    ): () => void;
    on(
      topic: "vault:structure-changed",
      listener: (batch: TagCountsChangeBatch) => void,
    ): () => void;
    on(topic: "vault:reset", listener: (payload: unknown) => void): () => void;
    on(
      topic: "vault:revalidated",
      listener: (payload: unknown) => void,
    ): () => void;
    on(
      topic: "vault:indexing-complete",
      listener: (payload: unknown) => void,
    ): () => void;
  };
}

export type TagCountsLeafLike = LeafVisibilityLike;
