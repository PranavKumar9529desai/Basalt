/**
 * Mirrors Rust structs from basalt_fs::tree and lib.rs. serde(rename_all =
 * "camelCase") is applied on the Rust side — keep both sides in sync.
 */
import type { TabsWorkspaceSnapshot } from "../tabs/types";
import type { PersistedGraphState } from "../graph/types";

/**
 * A consolidated, typed snapshot of the vault's workspace.
 * Persisted atomically into `.basalt/workspace.redb`.
 */
export interface WorkspaceSnapshot {
  version: number;
  tabs?: TabsWorkspaceSnapshot;
  pinnedCommands?: string[];
  treeExpandedFolders?: string[];
  graphStates?: Record<string, PersistedGraphState>;
}

export type NodeKind = "file" | "folder";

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

/**
 * A single row in the pre-order DFS flat tree built by Rust.
 * based on which folders the user has opened.
 */
export interface FlatTreeNode {
  /** Display name — last path segment, e.g. `"api.md"` or `"docs"`. */
  name: string;

  /** Absolute path on disk — used for all `invoke()` file commands. */
  path: string;

  /**
   * Path relative to the vault root — used to look up parent folders.
   * e.g. `"docs/api/intro.md"` or `"docs/api"` for a folder.
   * Never has a leading slash.
   */
  relPath: string;

  /** Whether this node is a file or a directory. */
  kind: NodeKind;

  /** Indentation level (0 = immediate child of vault root). */
  depth: number;

  /** Number of immediate children. Always 0 for files. */
  childCount: number;

  /**
   * Indexed leaf kind (`"markdown" | "drawing" | "canvas" | "kanban"`,
   * ADR-044). `null`/undefined on folders and on `.md` files from a fast
   * scan — those resolve through the backend, never through the extension.
   */
  leafKind?: string | null;

  /** Seconds since UNIX epoch of last modification time, if available. */
  mtime?: number;

  /** Seconds since UNIX epoch of creation time, if available. */
  ctime?: number;
}

/** Payload carried by a file-tree drag (drop into editor/canvas/other). */
export interface DraggedFile {
  /** Absolute path on disk. */
  path: string;
  /** Path relative to the vault root (no leading slash). */
  relPath: string;
  /** Display name — last path segment, e.g. `"intro.md"`. */
  name: string;
}

/** Type of a wikilink/embed target — note or folder. */
export type LinkTargetType = "note" | "folder";

/** Resolved link target with enough info to open or reveal. */
export interface LinkTarget {
  type: LinkTargetType;
  /** Canonical target path: absolute for notes, vault-relative for folders. */
  path: string;
  /** Display name (last path segment). */
  name: string;
  /** Vault-relative path without a leading slash. */
  relPath: string;
}

/** Returned by `autocomplete_links` — used for wikilink completion only. */
export interface LinkSuggestion {
  name: string;
  path: string;
  type: LinkTargetType;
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

/** Mirrors `notes::TagCount` — one row in the Tags pane. */
export interface TagEntry {
  /** Tag name as written in notes (no leading `#`). */
  tag: string;
  /** Number of notes carrying this tag. */
  count: number;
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
  /** Per-vault workspace state from .basalt/workspace.redb (Tier 3: vault-local) */
  workspace: WorkspaceSnapshot;
  /** Rust boot phase durations in µs (TTI instrumentation, ADR-010). */
  timings: Record<string, number>;
  /** ADR-038: true when Tier 2 background indexing is in progress. */
  indexing: boolean;
}

/**
 * Payload emitted on the `vault::stage` Tauri event (ADR-054): the boot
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
 * Payload emitted on the `vault://file-changed` Tauri event.
 * Richer than a raw path string so the frontend can react precisely.
 */
export interface FileChangeEvent {
  path: string;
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

/** Payload emitted on `vault://indexing-progress` Tauri event. */
export interface IndexingProgressPayload {
  total: number;
  indexed: number;
  percentage: number;
  phase: string;
}

/** Payload emitted on `vault://indexing-complete` Tauri event. */
export interface IndexingCompletePayload {
  total: number;
  duration_ms: number;
}

export interface DeletedFileMeta {
  path: string;
  timestamp: number;
  size_bytes: number;
}

export interface VaultRegistryEntry {
  id: string;
  path: string;
  name: string;
  last_opened: number;
}
