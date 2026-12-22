/**
 * Minimal tab info passed to view components. Structural — the tabs
 * feature's TabModel is assignable to this.
 */
export interface ViewTabInfo {
  id: string;
  path: string;
  title: string;
  viewType?: string;
  /** Presentation mode for Markdown views. */
  viewMode?: "edit" | "reading";
  /** Transient: line to reveal once on open (search jump-to-line). Not persisted. */
  line?: number;
  /** Transient: `#Heading` / `#^block-id` target to reveal on open. */
  subpath?: string;
  /**
   * Position in the tab's navigation history (Obsidian parity).
   */
  historyIndex?: number;
  /**
   * Which document this tab currently names (session-scoped, never persisted).
   * Minted in the same store transition that repoints `path`; views compare it
   * for equality to decide whether a cached document is still valid. A tab id
   * cannot serve that purpose — history navigation keeps the id and swaps the
   * document. Rename/move keeps the epoch (same document).
   *
   * Per tab, per pane. Never compare across panes; never persist.
   */
  docEpoch?: number;
  /** Transient: focus the note body once after opening. Not persisted. */
  focusOnOpen?: boolean;
  /**
   * Transient: enter the view's title-rename flow once on first show.
   * Set by note creation; cleared by the view after entering. Not persisted.
   */
  renameOnOpen?: boolean;
  /** Whether this tab view is currently deferred until focused. */
  isDeferred?: boolean;
  /** Opaque viewstate persisted across sessions. */
  viewState?: unknown;
}

/** One stop in a leaf's back/forward history, exposed to view chrome. */
export interface ViewHistoryEntry {
  viewType: string;
  path?: string;
  title?: string;
  viewMode?: "edit" | "reading";
  viewState?: unknown;
}

export interface ViewHistorySnapshot {
  entries: ViewHistoryEntry[];
  index: number;
}

/** Structural leaf-owned navigation handle a view may use for its chrome. */
export interface ViewLeafHistory {
  canGoBack(): boolean;
  canGoForward(): boolean;
  goBack(): boolean;
  goForward(): boolean;
  goToHistory(index: number): boolean;
  getHistorySnapshot(): ViewHistorySnapshot;
  getTitle(): string;
}

export interface ViewLeafVisibility {
  isVisible(): boolean;
  onDidChangeVisibility?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
  onDidBecomeVisible?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
  onDidBecomeHidden?: (
    listener: () => void,
  ) => { dispose(): void } | (() => void);
}

export interface ViewProps {
  tab: ViewTabInfo;
  /**
   * Id of the leaf hosting this view — lets views register per-leaf
   * singletons (editor controllers, canvas drop targets) against this
   * leaf's lifecycle. Non-stacked panes mount every leaf at once, so the
   * leaf id, not the shared pane id, is the registration key.
   */
  leafId: string;
  /**
   * Id of the pane container (`WorkspaceTabs` id) hosting the leaf, where
   * the host provides it. Glossary-correct `paneId`: the pane, not the leaf.
   */
  paneId?: string;
  /** The pane container hosting the leaf, where the host provides it. */
  pane?: { id: string } | null;
  /** Stable host leaf handle for leaf-owned chrome and visibility. */
  leaf?: ViewLeafHistory & Partial<ViewLeafVisibility>;
}

/** Result of a view-initiated note rename (inline title commit). */
export type RenameResult =
  | { ok: true; path: string }
  | { ok: false; error: string };

/** An image read from the OS clipboard for view paste fallbacks. */
export type PastedImageData = {
  kind: "encoded";
  mime: string;
  data: Uint8Array;
};
