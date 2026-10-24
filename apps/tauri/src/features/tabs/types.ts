export type TabId = string;
export type LegacyFlatPaneId = string;
export type PaneId = string;
export type TabGroupId = string;
export type NoteViewMode = "edit" | "reading";

export interface TabEphemeralState {
  scrollTop?: number;
  scrollLeft?: number;
  cursor?: { line: number; ch: number };
  selection?: { anchor: number; head: number };
}

export interface OpenableTabInput {
  path: string;
  title?: string;
  /** Optional 1-based line to reveal when the tab opens (search jump-to-line). */
  line?: number;
  /** Optional `#Heading` / `#^block-id` subpath to reveal on open. */
  subpath?: string;
  /** Transient: focus the note body once when the tab opens. */
  focusOnOpen?: boolean;
  /** Optional explicit view type. Defaults to registry extension matching. */
  viewType?: string;
  /**
   * Transient: enter the leaf's "rename on open" flow once (select-all title
   * editing) on first show. Mirrors `line` — never persisted.
   */
  renameOnOpen?: boolean;
}

export interface NavigationHistoryEntry {
  path: string;
  title: string;
  viewType: string;
  viewMode?: NoteViewMode;
  line?: number;
  timestamp: number;
}

export interface TabModel {
  id: TabId;
  path: string;
  title: string;
  /** Registered view type that renders this tab's content. */
  viewType: string;
  /** Presentation mode for Markdown leaves; ignored by non-Markdown leaves. */
  viewMode?: NoteViewMode;
  isPinned: boolean;
  isPreview: boolean;
  isDirty: boolean;
  createdAt: number;
  lastAccessedAt: number;
  /** Per-tab navigation history stack (Obsidian parity). */
  history?: NavigationHistoryEntry[];
  /** Current index in the history stack. */
  historyIndex?: number;
  /**
   * Which DOCUMENT this tab currently names, as a monotonically minted number
   * (session-scoped, never persisted).
   *
   * A tab id is a path snapshot taken at creation (`tab:${path}`) and history
   * navigation repoints the same id to a different document, so the id can
   * NOT answer "is the cached EditorState still mine?". This is the token that
   * can: it is minted in the exact `set()` that rewrites `path`, and compared
   * for equality — never diffed, never refreshed by another subsystem.
   *
   * Scope: per tab, in-memory only. It is NOT a cross-pane or durable document
   * id (each pane caches its own copy, other layers key by path). Rename/move
   * keeps it (same document, new path) so undo/dirty survive.
   */
  docEpoch?: number;
  /** Transient: line to reveal once on open. Not persisted. */
  line?: number;
  /** Transient: subpath to reveal once on open. Not persisted. */
  subpath?: string;
  /** Transient: focus the note body once when the tab opens. Not persisted. */
  focusOnOpen?: boolean;
  /** Transient: rename title once on first show. Not persisted. */
  renameOnOpen?: boolean;
  /** Optional group id for linked views synchronized across panes. */
  linkedGroup?: string;
  /** Whether this tab view is currently deferred until focused (Obsidian parity). */
  isDeferred?: boolean;
}

export interface LegacyFlatPane {
  id: LegacyFlatPaneId;
  tabIds: TabId[];
  activeTabId: TabId | null;
  previewTabId: TabId | null;
}

// Split-pane layout tree (ADR-025).
export interface TabGroup {
  id: TabGroupId;
  tabIds: TabId[];
  activeTabId: TabId | null;
  previewTabId: TabId | null;
  /** Whether this group uses sliding stacked tabs. */
  isStacked?: boolean;
}

export interface SplitNode {
  id: PaneId;
  type: "split";
  orientation: "horizontal" | "vertical";
  children: LayoutNode[];
  /** Child size fraction within the parent split (optional; equal if absent). */
  size?: number;
}

export interface LeafNode {
  id: PaneId;
  type: "leaf";
  tabGroup: TabGroup;
  /** Child size fraction within the parent split (optional; equal if absent). */
  size?: number;
}

export type LayoutNode = SplitNode | LeafNode;

export interface SerializedTab {
  id: TabId;
  path: string;
  title: string;
  /** Registered view type needed to restore tabs. */
  viewType: string;
  /** Persisted presentation mode for Markdown leaves. */
  viewMode?: NoteViewMode;
  isPinned: boolean;
  isPreview: boolean;
  isDirty: boolean;
  createdAt: number;
  lastAccessedAt: number;
  history?: NavigationHistoryEntry[];
  historyIndex?: number;
  /** Optional group id for linked views synchronized across panes. */
  linkedGroup?: string;
}

export interface SerializedLegacyFlatPane {
  id: LegacyFlatPaneId;
  tabIds: TabId[];
  activeTabId: TabId | null;
  previewTabId: TabId | null;
}

// Serialized layout tree (ADR-025).
export interface SerializedTabGroup {
  id: TabGroupId;
  tabIds: TabId[];
  activeTabId: TabId | null;
  previewTabId: TabId | null;
  /** Whether this group uses sliding stacked tabs. */
  isStacked?: boolean;
}

export interface SerializedSplitNode {
  id: PaneId;
  type: "split";
  orientation: "horizontal" | "vertical";
  children: SerializedLayoutNode[];
  /** Child size fraction within the parent split (optional; equal if absent). */
  size?: number;
}

export interface SerializedLeafNode {
  id: PaneId;
  type: "leaf";
  tabGroup: SerializedTabGroup;
  /** Child size fraction within the parent split (optional; equal if absent). */
  size?: number;
}

export type SerializedLayoutNode = SerializedSplitNode | SerializedLeafNode;

// Side docks (ADR-043).
export type DockGroupId = string;
export type DockTabId = string;

export interface DockTabState {
  id: DockTabId;
  /** viewRegistry key of the view this tab hosts. */
  viewType: string;
  pinned: boolean;
  /** Opaque view-defined state retained across tab switches (keep-alive). */
  state?: unknown;
}

export interface DockGroupState {
  id: DockGroupId;
  tabIds: DockTabId[];
  activeTabId: DockTabId | null;
}

export interface DockState {
  collapsed: boolean;
  width: number;
  groups: DockGroupState[];
  tabs: Record<DockTabId, DockTabState>;
}

// Serialized side docks (ADR-043).
export interface SerializedDockTabState {
  id: DockTabId;
  viewType: string;
  pinned: boolean;
  state?: unknown;
}

export interface SerializedDockGroupState {
  id: DockGroupId;
  tabIds: DockTabId[];
  activeTabId: DockTabId | null;
}

export interface SerializedDockState {
  collapsed: boolean;
  width: number;
  groups: SerializedDockGroupState[];
  tabs: Record<DockTabId, SerializedDockTabState>;
}

/** Version 1: single pane (legacy). */
export interface TabsWorkspaceSnapshotV1 {
  version: 1;
  panes?: SerializedLegacyFlatPane[];
  tabs: SerializedTab[];
  /** Legacy — ignored on hydrate. */
  groups?: SerializedLegacyFlatPane[];
  /** Legacy — ignored on hydrate. */
  focusedGroupId?: string;
  /** Legacy — ignored on hydrate. */
  groupOrder?: string[];
}

/** Version 2: split pane layout tree (ADR-025). */
export interface TabsWorkspaceSnapshotV2 {
  version: 2;
  root: SerializedLayoutNode;
  activePaneId: PaneId;
  tabs: SerializedTab[];
  /** Dock layout per side (ADR-043). Absent sides are rebuilt from the
   * view registry defaults on hydrate. */
  docks?: Partial<Record<"left" | "right", SerializedDockState>>;
}

export type TabsWorkspaceSnapshot =
  | TabsWorkspaceSnapshotV1
  | TabsWorkspaceSnapshotV2;
