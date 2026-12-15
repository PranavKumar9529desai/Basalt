import type {
  AssetInfo as GeneratedAssetInfo,
  DirectTransport,
} from "@workspace/platform";
/** Mirror of the Rust FileType enum — classification by extension. */
type AssetType = "image" | "video" | "audio" | "document" | "other";

/** Mirror of the Rust AssetInfo struct. */
export interface AssetInfo {
  path: string;
  file_name: string;
  file_type: AssetType;
  mime_type: string;
  size_bytes: number;
  content_hash: string;
  width: number | null;
  height: number | null;
  embeds_by: string[];
  linked_by: string[];
}

/** Consistency audit report from `get_asset_audit`. */
export interface AuditReport {
  orphan_count: number;
  duplicate_count: number;
  assets: AssetInfo[];
}

/** Active filter tab in the assets panel. */
export type AssetFilter = "all" | AssetType;
/** Result of the reorganize_assets command. */
export interface ReorganizeResult {
  files_moved: number;
  embeds_rewritten: number;
}

/** Result of the cleanup_assets command. */
export interface CleanupResult {
  orphans_deleted: number;
  duplicates_deleted: number;
}

/**
 * Structural slice of a workspace leaf (ADR-0139 §2.2). Declared here
 * because features may not import `shared/` (basalt/no-upward-layer-imports);
 * the shell supplies the real leaf plus a visibility-change subscription.
 */
export interface LeafVisibilityLike {
  isVisible(): boolean;
  onVisibilityChange?: (listener: () => void) => () => void;
}

/** Change-batch fields the assets pull reads. Structurally compatible with
 *  the shared `VaultChangeBatchView`. */
export interface AssetsChangeBatch {
  truncated: boolean;
  needsAssetsRefresh: boolean;
}

/** Structural slice of the `App` hub the Assets view pulls through. Rows
 *  come back in the `get_assets` wire shape and are mapped by the feature. */
export interface AssetsAppLike {
  directTransport?: DirectTransport;
  metadata: {
    getAssets(): Promise<GeneratedAssetInfo[]>;
  };
  events: {
    on(
      topic: "vault:changed",
      listener: (batch: AssetsChangeBatch) => void,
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

export type AssetsLeafLike = LeafVisibilityLike;
