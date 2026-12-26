/**
 * Mirrors Rust structs from basalt_fs::tree and lib.rs. serde(rename_all =
 * "camelCase") is applied on the Rust side — keep both sides in sync.
 */
import type { DocumentKind } from "@workspace/app-api";

/**
 * A consolidated, typed snapshot of the vault's workspace.
 * Persisted atomically into `.basalt/workspace.redb`.
 */
export interface WorkspaceSnapshot {
  version: number;
  tabs?: unknown;
  pinnedCommands?: string[];
  treeExpandedFolders?: string[];
  recentTemplates?: string[];
  /** Legacy v3/v4 outer field; v5 stores recent files inside `tabs.root`. */
  recentFiles?: string[];
}

type NodeKind = "file" | "folder";

export type FileSortOrder =
  | "name-asc"
  | "name-desc"
  | "mtime-desc"
  | "mtime-asc"
  | "ctime-desc"
  | "ctime-asc";

export interface SortOption {
  id: FileSortOrder;
  label: string;
}

export const SORT_OPTIONS: readonly SortOption[] = [
  { id: "name-asc", label: "File name (A to Z)" },
  { id: "name-desc", label: "File name (Z to A)" },
  { id: "mtime-desc", label: "Modified time (new to old)" },
  { id: "mtime-asc", label: "Modified time (old to new)" },
  { id: "ctime-desc", label: "Created time (new to old)" },
  { id: "ctime-asc", label: "Created time (old to new)" },
] as const;

/**
 * One wikilink spelling a node answers to, ranked by the Rust resolver
 * (`basalt_types::link_key::link_keys`). The renderer never derives these:
 * lower rank wins when two nodes claim the same spelling.
 */
export interface LinkKeyEntry {
  key: string;
  rank: number;
}

/** One keyed link lookup: matching rows and their ranks kept as separate
 *  arrays so ordering keeps row and rank out of a packed integer. */
export interface VaultTreeLinkLookup {
  readonly rows: Uint32Array;
  readonly ranks: Uint8Array;
}

/**
 * Direct BTRE decode result: typed columnar storage with no per-node wrapper
 * objects. Path and link lookups are built once here and shared by every
 * reader snapshot; `byPath` maps to the last row for duplicate paths.
 */
export interface VaultTreeColumns {
  /** BTRE wire version (4 for Rust's current encoder; 0 for synthetic input). */
  readonly formatVersion: number;
  readonly count: number;
  readonly flags: Uint8Array;
  readonly depth: Uint16Array;
  readonly childCount: Uint32Array;
  readonly mtime: Uint32Array;
  readonly ctime: Uint32Array;
  readonly paths: readonly string[];
  readonly names: readonly string[];
  /** Flat per-row link ranges: row `i` owns `[linkOffsets[i], linkOffsets[i + 1])`. */
  readonly linkOffsets: Uint32Array;
  readonly linkKeyStrings: readonly string[];
  readonly linkRanks: Uint8Array;
  /** Vault path → last matching row (duplicate paths keep the last writer). */
  readonly byPath: ReadonlyMap<string, number>;
  /** Link key → ranked row/rank views. */
  readonly linkLookups: ReadonlyMap<string, VaultTreeLinkLookup>;
  /** Compact lookup storage: key → bucket index plus flat row/rank arrays. */
  readonly linkLookupIndex: ReadonlyMap<string, number>;
  readonly linkLookupStarts: Uint32Array;
  readonly linkLookupRows: Uint32Array;
  readonly linkLookupRanks: Uint8Array;
}

export type TreeDecodeErrorCode =
  | "tree_invalid_input"
  | "tree_invalid_magic"
  | "tree_unsupported_version"
  | "tree_truncated"
  | "tree_count_mismatch"
  | "tree_invalid_utf8"
  | "tree_invalid_link_rank";

export interface TreeDecodeError {
  readonly code: TreeDecodeErrorCode;
  readonly message: string;
}

export type TreeDecodeResult =
  | { readonly ok: true; readonly value: VaultTreeColumns }
  | { readonly ok: false; readonly error: TreeDecodeError };

/**
 * A single row in the pre-order DFS flat tree built by Rust.
 * based on which folders the user has opened.
 */
export interface FlatTreeNode {
  /** Display name — last path segment, e.g. `"api.md"` or `"docs"`. */
  name: string;

  /** Canonical vault-relative path using forward slashes; stable item ID. */
  path: string;

  /** Whether this node is a file or a directory. */
  kind: NodeKind;

  /** Indentation level (0 = immediate child of vault root). */
  depth: number;

  /** Number of immediate children. Always 0 for files. */
  childCount: number;

  /** Indexed leaf kind, if available. */
  leafKind?: DocumentKind;

  /** Seconds since UNIX epoch of last modification time, if available. */
  mtime?: number;

  /** Seconds since UNIX epoch of creation time, if available. */
  ctime?: number;

  /**
   * Every wikilink spelling this node answers to, ranked best-first. Pushed by
   * Rust with the tree (BTRE v4); absent on legacy/JSON payloads, which leaves
   * link resolution empty rather than guessing rules on this side.
   */
  linkKeys?: LinkKeyEntry[];
}

/** Payload carried by a file-tree drag (drop into editor/canvas/other). */
export interface DraggedFile {
  /** Canonical vault-relative path using forward slashes. */
  path: string;
  /** Display name — last path segment, e.g. `"intro.md"`. */
  name: string;
}

/** Type of a wikilink/embed target — note or folder. */
type LinkTargetType = "note" | "folder";

/** Resolved vault-relative link target with enough info to open or reveal. */
export interface LinkTarget {
  type: LinkTargetType;
  path: string;
  name: string;
  /** Indexed document leaf kind for files; absent until indexed. */
  leafKind?: DocumentKind;
}

/** One row from the unified `suggest` endpoint, as a link target. */
export interface LinkSuggestion {
  name: string;
  path: string;
  type: LinkTargetType | "asset";
  title?: string;
  folder?: string;
  ambiguous?: boolean;
  leafKind?: string | null;
  backlinks?: number;
  indices?: readonly number[];
  indicesBasis?: "title" | "path";
}

/**
 * Mirrors `basalt_vault::BacklinkMention` — one line in a backlinking note
 * that contains a link resolving to the active note.
 */
export interface BacklinkMention {
  line: number;
  /** UTF-16 column offset of match start on `line`. */
  startColumn?: number;
  /** UTF-16 column offset of match end on `line`. */
  endColumn?: number;
  /** Trimmed excerpt of the line, ellipsized around the match. */
  excerpt: string;
  /** Exact unlinked title or alias; absent for linked mentions. */
  matchText?: string | null;
}

/**
 * Mirrors `basalt_vault::BacklinkContext` — a backlinking note plus the
 * concrete mentions of the active note inside it.
 */
export interface BacklinkEntry {
  path: string;
  name: string;
  mentions: BacklinkMention[];
}

/** Anchor class of an outgoing link (mirrors `basalt_vault::OutgoingSubpathKind`). */
export type OutgoingSubpathKind = "none" | "heading" | "block" | "missing";

/**
 * Mirrors `basalt_vault::OutgoingLink` — one row of the outgoing-links panel:
 * a unique (target, subpath) pair in first-occurrence order.
 */
export interface OutgoingLinkEntry {
  /** Target as written, before any alias or anchor. */
  rawTarget: string;
  /** Anchor as written after `#`, empty when absent. */
  subpath: string;
  /** Resolved path, or null when the target does not exist. */
  resolvedPath: string | null;
  subpathKind: OutgoingSubpathKind;
  /** Primary row text (anchor text or the raw spelling). */
  display: string;
  /** Secondary row text (folder path or raw spelling). */
  subtext: string | null;
  /** 1-based line the anchor points at in the target. */
  targetLine: number | null;
}

/**
 * Mirrors `basalt_vault::OutgoingUnlinkedMatch` — one plain-text occurrence
 * in the active note that names another note.
 */
export interface OutgoingUnlinkedMatch {
  line: number;
  /** UTF-16 column offset of match start on `line`. */
  startColumn: number;
  /** UTF-16 column offset of match end on `line`. */
  endColumn: number;
  /** Trimmed excerpt of the line, ellipsized around the match. */
  excerpt: string;
  /** The exact source text matched; becomes the link alias. */
  matchText: string;
  /** Notes the text names; same-named notes each keep a link button. */
  files: string[];
}

export type SaveStatus = "saved" | "saving" | "unsaved" | "conflict";

/**
 * Returned by both `boot` and `set_vault`. `tree` is always empty — the tree
 * rides the generation-keyed bytes served by `get_vault_tree` (slim IPC: ~5 MB
 * of JSON at 25k notes measured ~198 ms on the invoke path), and the route
 * loader decodes those bytes into the seed before first render.
 */
export interface BootResult {
  vault_path: string | null;
  note_count: number;
  /** One of: "no_vault" | "loaded_cache" | "cold_boot" | "boot_superseded" */
  status: string;
  /** Pre-sorted flat tree; empty on the `boot` response (hydrate via get_vault_tree). */
  tree: FlatTreeNode[];
  /** Persisted settings from config.json (Tier 1: global) */
  settings: Record<string, unknown>;
  /** Vault-scoped settings, Tier 2 per ADR-030 §6 (ADR-083 §2.1). */
  vault_settings: Record<string, unknown>;
  /** Per-vault workspace state from .basalt/workspace.redb (Tier 3: vault-local) */
  workspace: WorkspaceSnapshot;
  /** Prior durable snapshot record used as last-known-good fallback. */
  workspace_recovery?: WorkspaceSnapshot | null;
  /** Rust boot phase durations in µs (TTI instrumentation, ADR-010). */
  timings: Record<string, number>;
  /** ADR-038: true when Tier 2 background indexing is in progress. */
  indexing: boolean;
  /** Pre-compiled custom theme CSS + active snippets from redb. */
  theme_bundle?: string | null;
}

/**
 * Payload emitted on the `vault::stage` core event (ADR-038), delivered to the
 * renderer through the preload bridge: the boot
 * readiness stage and its generation. The only stage emitted is `ready` —
 * the tree bytes for that generation are published, so `get_vault_tree`
 * serves them. A wake-up, not a source of truth: the boot stage is
 * re-readable state, so a listener that mounts after the transition
 * re-reads instead of missing it.
 */
export interface BootStageEvent {
  generation: number;
  stage: "ready";
}

/**
 * Payload emitted on the `vault://batch-file-changed` core event.
 */
export interface BatchFileChangeEvent {
  changes: FileChangeEvent[];
  /** false for content-only saves (no tree change), true for structural changes */
  needsTreeRefresh: boolean;
}

/**
 * Payload representing a single changed file in `BatchFileChangeEvent`.
 */
export interface FileChangeEvent {
  path: string;
  /** Previous path for a rename/move. */
  oldPath?: string;
  /** "created" | "modified" | "deleted" */
  kind: "created" | "modified" | "deleted";
  /** false for content-only saves (no tree change), true for structural changes */
  needsTreeRefresh: boolean;
}

/** Returned by `create_note` Rust command. */
export interface CreateNoteResult {
  path: string;
  name: string;
}

/** Payload emitted on the `vault://indexing-progress` core event. */
export interface IndexingProgressPayload {
  total: number;
  indexed: number;
  percentage: number;
  phase: string;
}

/** Payload emitted on the `vault://indexing-complete` core event. */
export interface IndexingCompletePayload {
  total: number;
  duration_ms: number;
}

/**
 * One entry in a note's recovery timeline. `timestamp` is epoch milliseconds
 * carried as a decimal string because the Rust side stores u64 and JS numbers
 * above `u32::MAX` lose their integer form at the napi boundary.
 */
export interface RecoveryVersion {
  timestamp: string;
  size_bytes: number;
  reason: "edited" | "deleted" | "restored";
  /** Line counts against the previous version; meaningful when stats_valid. */
  added_lines: number;
  removed_lines: number;
  stats_valid: boolean;
}

export type RecoveryDiffKind = "equal" | "insert" | "delete";

export interface RecoveryDiffSegment {
  kind: RecoveryDiffKind;
  text: string;
}

export interface RecoveryDiffLine {
  kind: RecoveryDiffKind;
  text: string;
  segments: RecoveryDiffSegment[] | null;
}

export interface RecoveryDiff {
  lines: RecoveryDiffLine[];
  truncated: boolean;
}

export type RecoveryListStatus = "idle" | "loading" | "ready" | "error";

/** Selected version's content: `missing` means the row is gone, not loading. */
export type RecoveryPreview =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; content: string }
  | { status: "empty" }
  | { status: "missing" }
  | { status: "error"; message: string };

export type RecoveryDiffState =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; diff: RecoveryDiff }
  | { status: "error"; message: string };

export interface VaultRegistryEntry {
  id: string;
  path: string;
  name: string;
  last_opened: number;
}
