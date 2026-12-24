import type {
  EditorSettings,
  RemoteImageSaveOutcome,
  TaskRowActionFn,
} from "@workspace/editor";
import type {
  DirectTransport,
  EndpointTables,
} from "@workspace/platform";
import type { LeafMode, PathMove } from "@workspace/utils/pure";
import type { PastedImageData, RenameResult } from "./view-props";
import type { ResolvedViewDescriptor } from "./descriptor";
import type { EntryFacts } from "./entry";
import type { ViewStateRegistry } from "../registry/viewStateRegistry";
import type { WorkingCopyRegistry } from "../registry/workingCopyRegistry";
import type { DocumentAuthority } from "../document/authority";

export type { PathMove };

export interface FileChangeItem {
  path: string;
  oldPath?: string;
  kind: "created" | "modified" | "deleted";
  needsTreeRefresh: boolean;
}

export interface FileChangeBatch {
  paths: Set<string>;
  changes: FileChangeItem[];
  needsTreeRefresh: boolean;
  /** The host dropped changes; consumers re-read open documents. */
  truncated?: boolean;
}

export interface ViewLinkTarget {
  type: "note" | "folder";
  path: string;
  name: string;
}

/** Mode for saving remote images referenced by pasted content. */
export type PasteMediaFetchMode = "all" | "ai-only" | "off";

/** Normalize legacy boolean (`true` -> `"all"`, `false` -> `"off"`) and string
 *  modes into a canonical `PasteMediaFetchMode`, defaulting to `"all"`. */
export function normalizePasteMediaFetch(value: unknown): PasteMediaFetchMode {
  if (value === false || value === "off") return "off";
  if (value === "ai-only") return "ai-only";
  return "all";
}

/** Paste policy read at paste time — the shell reads the settings, the editor
 *  surface (which may not import the settings feature) only consumes it. */
export interface PastePolicy {
  defaultPasteMode: "smart" | "keep-formatting" | "plain-text";
  pastedUrlMode: "smart" | "always" | "never";
  /** Save remote images a paste references into the vault (Files & links). */
  pasteMediaFetch: PasteMediaFetchMode;
  /** Label the paste chooser with the source page's vendor (Files & links). */
  pasteShowProvenance: boolean;
}

/** Options accepted by `openNote`; `mode` picks the leaf the open lands in. */
export interface OpenNoteOptions {
  line?: number;
  /** `#Heading` or `#^block-id` part of a wiki link, without the `#`. */
  subpath?: string;
  /** Obsidian leaf resolution: replace the active unpinned tab (default),
   *  open a new tab, or split to the right. */
  mode?: LeafMode;
  /** Pin the opened leaf's view mode (create flows open in edit mode). */
  viewMode?: "edit" | "reading";
  /** Transient: enter the title-rename flow on open (note creation). */
  renameOnOpen?: boolean;
  /** When set with `mode: "current"`, navigate this specific tab in-place
   *  instead of activating a matching tab elsewhere (folder drill-down). */
  sourceTabId?: string;
}

/** Options for creating a missing note from a link/quick-switcher target. */
export interface CreateNoteFromQueryOptions {
  /** Note the target was clicked in: scopes `same-folder`. */
  sourcePath?: string;
  /** Subpath to reveal once the created note opens. */
  subpath?: string;
  /** Leaf resolution for the open after creation. */
  mode?: LeafMode;
  /** Rejected/failed targets surface here instead of creating silently. */
  notice?: (message: string) => void;
}

/**
 * Services a view may need from the workbench. The shell installs them into
 * the module store (`installViewServices`) before views render; consumers read
 * them through `useViewServices()`.
 */
export interface ViewServices {
  /**
   * Generated endpoint tables bound to the hub transport
   * (`app.endpoints`): the typed surface leaf code calls for vault reads
   * and writes.
   */
  endpoints?: EndpointTables;
  /** Hub transport the endpoint tables bind to (raw send surface). */
  directTransport?: DirectTransport;
  /** Open a vault path through the single dispatch: registered view in a tab, or the OS. */
  openNote: (path: string, options?: OpenNoteOptions) => Promise<string | null>;
  /** Create a missing note through the canonical create mutation and open it
   *  (unresolved link/embed clicks). Honours the `defaultNoteLocation`
   *  setting; `notice` receives rejected or failed targets. */
  createNoteFromQuery?: (
    name: string,
    options?: CreateNoteFromQueryOptions,
  ) => Promise<boolean>;
  /** Flip a tab's dirty flag in the tabs store. */
  markTabDirty: (tabId: string, dirty: boolean) => void;
  /** Clear the transient `renameOnOpen` flag once the owning rename surface consumes it. */
  clearRenameOnOpen?: (tabId: string) => void;
  /** Resolve a link target (note or folder) by name. Folders take precedence.
   *  `sourcePath` scopes relative (`./`, `../`), vault-root (`/`) and
   *  same-note (empty) targets and proximity disambiguation. */
  findLinkTarget: (name: string, sourcePath?: string) => ViewLinkTarget | undefined;
  /** Reveal a folder in the File Explorer (open folder, select node, activate left dock). */
  revealFolder: (relPath: string) => void;
  /** Return vault-relative paths for all folders in the vault. */
  listFolders?: () => string[];
  /** Snapshot of every open tab id, across all panes. */
  getOpenTabIds: () => Set<string>;
  /** Snapshot of every open tab's note path. */
  getOpenTabPaths: () => Set<string>;
  /** Live {path, title} for an open tab id, read from the tabs store. */
  getTabInfo: (tabId: string) => { path: string; title: string } | null;
  /** Fires after structural tab mutations (open/close/pin/rename). */
  onTabStructureChanged: (cb: () => void) => () => void;
  /** Fires when files change on disk (ADR-078 coalesced micro-batch). */
  onFileChanged?: (handler: (batch: FileChangeBatch) => void) => () => void;
  /** Fires when the vault tree's link index is replaced. */
  onVaultLinksChanged?: (cb: () => void) => () => void;
  /** Fires on any accepted vault change batch (any origin), vault reset, or
   *  revalidation/indexing completion — for surfaces whose query re-derives
   *  rows from arbitrary note content (Bases rows, folder entries). */
  onVaultChanged?: (cb: () => void) => () => void;
  /** Fires when the vault tree's link index is replaced (create/rename/move
   *  settled). Link resolution is read fresh from the tree, so surfaces that
   *  baked a resolution into a decoration must re-derive it. */
  onVaultTreeChanged?: (handler: () => void) => () => void;
  /** Update a tab's persisted view state (scroll, cursor, folds, viewport). */
  setTabViewState?: (tabId: string, state: unknown) => void;
  /** Schedule a debounced workspace persistence write (used by view leaves). */
  scheduleWorkspaceSave?: () => void;
  /** Persist a per-file editor view state. */
  persistFileViewState?: (path: string, state: unknown) => void;
  /** Imperative active-note read for editor callbacks. */
  getActiveNote?: () => { path: string; name: string } | null;
  /** Subscribe to active-note changes (graph local root). */
  onActiveNoteChanged?: (
    cb: (note: { path: string; name: string } | null) => void,
  ) => () => void;
  /** True when the leaf currently holds focus (editor event gating). */
  isActiveEditorLeaf?: (leafId: string | undefined) => boolean;
  /** Absolute vault root, or null before a vault is open. Scopes per-vault caches. */
  vaultPath: string | null;
  /** True while the vault index is still being built. Data-backed surfaces
   *  must not report partial results as complete (ADR-038). */
  isIndexing?: () => boolean;
  /** Fires on the `isIndexing` true → false transition — the index just became
   *  queryable. Surfaces that deferred a data request while it was building
   *  retry here; nothing else signals the change. */
  onIndexingSettled?: (handler: () => void) => () => void;
  /** Rename the open note behind a tab (inline-title commit). */
  renameNote: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  /** Resolve an embed target (![[target]]) to a loadable asset URL.
   *  `sourcePath` is the note the link was written in, when known: relative
   *  (`./`, `../`) and vault-root (`/`) targets resolve against it. */
  resolveAsset?: (target: string, sourcePath?: string) => string | null;
  /** Save a remote image a note references into the vault, on the user's
   *  explicit gesture from the embed chip. Production `img-src` has no
   *  `https:`, so this is the only path that may fetch remote media. Resolves
   *  with the vault-relative path, or null when the host is not allowlisted or
   *  the fetch failed. */
  materializeRemoteImage?: (
    url: string,
    alt: string,
    /** The note the chip belongs to (its pane's tab), so attachment
     *  placement follows that note, never whichever tab is active. */
    notePath: string | null,
  ) => Promise<RemoteImageSaveOutcome>;
  /** Hand a vault path to the OS default handler (used by the asset leaf). */
  openInSystem?: (path: string) => void;
  /** Render a saved drawing file to an SVG string for ![[drawing]] embeds.
   *  `sourcePath` scopes relative/root link resolution like `resolveAsset`. */
  getDrawingSvg?: (
    path: string,
    sourcePath?: string,
  ) => Promise<string | null>;
  /** Read raw text of a vault document for read-only previews. */
  readPreviewText?: (path: string) => Promise<string>;
  /** Classify a vault entry's DocumentKind and ContentKind when not pre-supplied. */
  classifyEntry?: (path: string) => Promise<EntryFacts>;
  /** Open search with a pre-filled query (tag pills, future operators). */
  openSearch?: (query: string) => void;
  /** Paste policy read at paste time. */
  getPastePolicy?: () => PastePolicy;
  /** Current editor settings (tab size, auto-pair, line numbers, width). */
  getEditorSettings?: () => EditorSettings;
  /** Fires when an editor setting changes; returns an unsubscribe fn. */
  onEditorSettingsChanged?: (
    cb: (settings: EditorSettings) => void,
  ) => () => void;
  /** Toggle a ```tasks``` row's checkbox at (path, line). */
  onToggleTask?: TaskRowActionFn;
  /** Flush any unsaved editor buffer for `path` before an out-of-band disk write. */
  flushNoteIfDirty?: (path: string) => Promise<void>;
  /** Reload an open editor tab for `path` after an out-of-band disk write. */
  reloadNote?: (path: string) => void;
  /** Whether Mermaid diagrams are trusted in the active vault. */
  isMermaidTrusted?: () => boolean;
  /** Persist Mermaid trust for the active vault. */
  trustMermaidVault?: () => void;
  /** Open the task-edit modal for a ```tasks``` row at (path, line). */
  onEditTask?: TaskRowActionFn;
  /** Re-scan the vault tree. App-initiated writes (paste attachments) do not
   *  emit `vault://file-changed`, so the surface that wrote them must refresh
   *  the tree itself or `findLinkTarget` stays behind the disk. */
  refreshVaultTree?: () => Promise<void>;
  /** Run a disk move/rename through the one repoint protocol: flush dirty
   *  documents, apply the move, re-key authorities and leaves, refresh the
   *  tree. Features route disk moves through this, not through
   *  `move_paths`/`rename_path` directly. */
  runPathMove?: (applyMove: () => Promise<PathMove[]>) => Promise<void>;
  /** Read an image from the OS clipboard. */
  readPasteImage?: () => Promise<PastedImageData | null>;
  /** Reconstruct current active plugin CM6 extensions. */
  getPluginExtensions?: () => unknown[];
  /** Subscribe to changes in active plugin CM6 extensions. */
  subscribePluginExtensions?: (callback: () => void) => () => void;
  /** Dispatch an editor/workspace lifecycle event to the plugin event bus. */
  emitLifecycleEvent?: (eventName: string, payload: unknown) => void;
  /** Show a transient workbench toast notification. */
  showNotice?: (message: string, timeoutMs?: number) => void;
  /** Canonical document authority owned by the host App (ADR-0140/44). */
  documentAuthority?: DocumentAuthority;
  /** Working-copy registry owned by the host App. */
  workingCopies?: WorkingCopyRegistry;
  /** View-state registry owned by the host App. */
  viewStates?: ViewStateRegistry;
  /** View descriptor registry owned by the host App. */
  views?: {
    get(
      type: string,
    ): Pick<ResolvedViewDescriptor, "glyph" | "preview"> | undefined;
    viewTypeForPath(path: string): string | null;
  };
}
