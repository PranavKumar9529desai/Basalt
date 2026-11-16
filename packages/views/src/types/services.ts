import type {
  EditorSettings,
  RemoteImageSaveOutcome,
  TaskRowActionFn,
} from "@workspace/editor";
import type { PastedImageData, RenameResult } from "./view-props";
export interface FileChangeItem {
  path: string;
  kind: "created" | "modified" | "deleted";
  needsTreeRefresh: boolean;
}

export interface FileChangeBatch {
  paths: Set<string>;
  changes: FileChangeItem[];
  needsTreeRefresh: boolean;
}

export interface ViewLinkTarget {
  type: "note" | "folder";
  path: string;
  name: string;
}

/** Paste policy read at paste time — the shell reads the settings, the editor
 *  surface (which may not import the settings feature) only consumes it. */
export interface PastePolicy {
  defaultPasteMode: "smart" | "keep-formatting" | "plain-text";
  pastedUrlMode: "smart" | "always" | "never";
  /** Save remote images a paste references into the vault (Files & links). */
  pasteMediaFetch: boolean;
  /** Label the paste chooser with the source page's vendor (Files & links). */
  pasteShowProvenance: boolean;
}

/** Options accepted by `openNote`; `mode` picks a preview (default) or pinned tab. */
export interface OpenNoteOptions {
  line?: number;
  /** `#Heading` or `#^block-id` part of a wiki link, without the `#`. */
  subpath?: string;
  split?: boolean;
  mode?: "preview" | "pinned";
  /** Transient: enter the title-rename flow on open (note creation). */
  renameOnOpen?: boolean;
}

/**
 * Services a view may need from the workbench. Provided by the shell
 * (ViewServicesProvider) around view content.
 */
/**
 * Closed set of vault-derived read groups (ADR-107). A view belongs to exactly
 * one; the host emits `vault://data-changed` with the families a batch touched.
 */
export type VaultDataFamily = "tree" | "tags" | "links" | "assets";

export interface ViewServices {
  /** Open a vault path through the single dispatch: registered view in a tab, or the OS. */
  openNote: (path: string, options?: OpenNoteOptions) => Promise<string | null>;
  /** Flip a tab's dirty flag in the tabs store. */
  markTabDirty: (tabId: string, dirty: boolean) => void;
  /** Resolve a link target (note or folder) by name. Folders take precedence. */
  findLinkTarget: (name: string) => ViewLinkTarget | undefined;
  /** Reveal a folder in the File Explorer (open folder, select node, activate left dock). */
  revealFolder: (relPath: string) => void;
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
  /** Fires when the host reports a vault data family stale (ADR-107). */
  onVaultDataChanged?: (
    handler: (families: readonly VaultDataFamily[]) => void,
  ) => () => void;
  /** Current revision of one vault data family (ADR-107). */
  getVaultRevision?: (family: VaultDataFamily) => number;
  /** Pull the host revision and re-derive families if an event was dropped. */
  syncVaultDataRevision?: () => Promise<void>;
  /** Fires when the vault tree's link index is replaced (create/rename/move
   *  settled). Link resolution is read fresh from the tree, so surfaces that
   *  baked a resolution into a decoration must re-derive it. */
  onVaultTreeChanged?: (handler: () => void) => () => void;
  /** Persist one graph tab's view state in the workspace snapshot. */
  persistGraphState: (tabPath: string, state: unknown | null) => void;
  /** Read one graph tab's state from the boot-hydrated workspace snapshot. */
  getGraphState: (tabPath: string) => unknown;
  /** Update a tab's persisted view state (scroll, cursor, folds, viewport). */
  setTabViewState?: (tabId: string, state: unknown) => void;
  /** Active note {path,name} (or null) — graph's local-graph root. */
  activeNote: { path: string; name: string } | null;
  /** Absolute vault root, or null before a vault is open. Scopes per-vault caches. */
  vaultPath: string | null;
  /** True while the vault index is still being built. Data-backed surfaces
   *  must not report partial results as complete (ADR-038). */
  isIndexing?: () => boolean;
  /** Fires on the `isIndexing` true → false transition — the index just became
   *  queryable. Surfaces that deferred a data request while it was building
   *  retry here; nothing else signals the change. */
  onIndexingSettled?: (handler: () => void) => () => void;
  /** Open a note as a pinned (non-preview) tab — graph node "open in new tab". */
  openPinned: (
    note: { path: string; title?: string; viewType?: string },
    options?: { activate?: boolean },
  ) => string;
  /** Rename the open note behind a tab (inline-title commit). */
  renameNote: (
    tab: { id: string; path: string },
    newName: string,
  ) => Promise<RenameResult>;
  /** Resolve an embed target (![[target]]) to a loadable asset URL. */
  resolveAsset?: (target: string) => string | null;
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
  /** Render a saved drawing file to an SVG string for ![[drawing]] embeds. */
  getDrawingSvg?: (path: string) => Promise<string | null>;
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
  /** Open the task-edit modal for a ```tasks``` row at (path, line). */
  onEditTask?: TaskRowActionFn;
  /** Re-scan the vault tree. App-initiated writes (paste attachments) do not
   *  emit `vault://file-changed`, so the surface that wrote them must refresh
   *  the tree itself or `findLinkTarget` stays behind the disk. */
  refreshVaultTree?: () => Promise<void>;
  /** Read an image from the OS clipboard. */
  readPasteImage?: () => Promise<PastedImageData | null>;
  /** Reconstruct current active plugin CM6 extensions. */
  getPluginExtensions?: () => unknown[];
  /** Subscribe to changes in active plugin CM6 extensions. */
  subscribePluginExtensions?: (callback: () => void) => () => void;
  /** Dispatch an editor/workspace lifecycle event to the plugin event bus. */
  emitLifecycleEvent?: (eventName: string, payload: unknown) => void;
}
