export type TabId = string;
export type LegacyFlatPaneId = string;
export type PaneId = string;
export type TabGroupId = string;
export type NoteViewMode = "edit" | "reading";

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
  /** Optional initial viewstate to hydrate into the tab (e.g. from file memento). */
  viewState?: LeafViewState;
  /** Whether the target document is dirty in the editor cache. Computed by the
   * shared open action because tabs cannot read the editor feature. */
  isDirty?: boolean;
}

export interface NavigationHistoryEntry {
  path: string;
  title: string;
  viewType: string;
  viewMode?: NoteViewMode;
  line?: number;
  subpath?: string;
  /** The view state the document had when it was left, replayed on back/forward. */
  viewState?: LeafViewState;
  timestamp: number;
}
export interface MarkdownTabViewState {
  type: "markdown";
  /** Persisted schema version. Absent = legacy v1 (1-based folds only). */
  version?: 2;
  scroll: {
    top: number;
    anchorLine: number;
    anchorOffset: number;
  };
  selection: {
    anchor: number;
    head: number;
  };
  folds?: {
    /** Line count when the folds were captured; mismatch discards them. */
    lines: number;
    /** 1-based inclusive line ranges. */
    folds: Array<{ from: number; to: number }>;
  };
  /** Reading-mode Properties block collapsed state, per file. */
  propertiesCollapsed?: boolean;
  mode?: NoteViewMode;
  sourceMode?: boolean;
}

export interface CanvasTabViewState {
  type: "canvas";
  pan: { x: number; y: number };
  zoom: number;
}

export interface KanbanTabViewState {
  type: "kanban";
  boardScrollLeft?: number;
  columnScrolls?: Record<string, number>;
}

export interface DrawingTabViewState {
  type: "drawing";
  scrollX: number;
  scrollY: number;
  zoom: number;
}

export interface GraphTabViewState {
  type: "graph";
  query?: string;
  local?: boolean;
  localDepth?: number;
  localRoot?: string | null;
  showOrphans?: boolean;
  showTags?: boolean;
  showFolders?: boolean;
  showAttach?: boolean;
  hideUnresolved?: boolean;
  showArrows?: boolean;
  repelStrength?: number;
  linkDistance?: number;
  linkStrength?: number;
  centerStrength?: number;
  controlsOpen?: boolean;
  colorGroups?: Array<{ id: string; query: string; color: string }>;
  localForelinks?: boolean;
  localBacklinks?: boolean;
  localInterlinks?: boolean;
  nodeSizeMult?: number;
  lineSizeMult?: number;
  textFadeMult?: number;
  camera?: { scale: number; ox: number; oy: number };
}

export interface GenericTabViewState {
  type: string;
  [key: string]: unknown;
}

export type LeafViewState =
  | MarkdownTabViewState
  | CanvasTabViewState
  | KanbanTabViewState
  | DrawingTabViewState
  | GraphTabViewState
  | GenericTabViewState;

export interface TabRuntimeState {
  isDirty: boolean;
  lastAccessedAt: number;
  /** Which DOCUMENT this tab currently names (session-scoped, never persisted). */
  docEpoch?: number;
  /** Transient: line to reveal once on open. Not persisted. */
  line?: number;
  /** Transient: subpath to reveal once on open. Not persisted. */
  subpath?: string;
  /** Transient: focus the note body once when the tab opens. Not persisted. */
  focusOnOpen?: boolean;
  /** Transient: rename title once on first show. Not persisted. */
  renameOnOpen?: boolean;
  /** Whether this tab view is currently deferred until focused (Obsidian parity). */
  isDeferred?: boolean;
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
  createdAt: number;
  /** Per-tab navigation history stack (Obsidian parity). */
  history?: NavigationHistoryEntry[];
  /** Current index in the history stack. */
  historyIndex?: number;
  /** Opaque viewstate persisted across sessions (scroll, cursor, folds, viewport). */
  viewState?: LeafViewState;
}

export type TabWithRuntime = TabModel & TabRuntimeState;

export interface LegacyFlatPane {
  id: LegacyFlatPaneId;
  tabIds: TabId[];
  activeTabId: TabId | null;
}

// Split-pane layout tree (ADR-043).
export interface TabGroup {
  id: TabGroupId;
  tabIds: TabId[];
  activeTabId: TabId | null;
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
  createdAt: number;
  history?: NavigationHistoryEntry[];
  historyIndex?: number;
  /** Opaque viewstate persisted across sessions. */
  viewState?: LeafViewState;
}
interface SerializedLegacyFlatPane {
  id: LegacyFlatPaneId;
  tabIds: TabId[];
  activeTabId: TabId | null;
}

// Serialized layout tree (ADR-043).
interface SerializedTabGroup {
  id: TabGroupId;
  tabIds: TabId[];
  activeTabId: TabId | null;
  /** Whether this group uses sliding stacked tabs. */
  isStacked?: boolean;
}

interface SerializedSplitNode {
  id: PaneId;
  type: "split";
  orientation: "horizontal" | "vertical";
  children: SerializedLayoutNode[];
  /** Child size fraction within the parent split (optional; equal if absent). */
  size?: number;
}

interface SerializedLeafNode {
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
  /** Vertical share of the dock (0–1); absent means equal distribution. */
  size?: number;
}

export interface DockState {
  collapsed: boolean;
  width: number;
  groups: DockGroupState[];
  tabs: Record<DockTabId, DockTabState>;
  /** View types the user closed from this dock; hydrate does not re-add them. */
  closedViewTypes?: string[];
}

// Serialized side docks (ADR-043).
interface SerializedDockTabState {
  id: DockTabId;
  viewType: string;
  pinned: boolean;
  state?: unknown;
}

interface SerializedDockGroupState {
  id: DockGroupId;
  tabIds: DockTabId[];
  activeTabId: DockTabId | null;
  size?: number;
}

export interface SerializedDockState {
  collapsed: boolean;
  width: number;
  groups: SerializedDockGroupState[];
  tabs: Record<DockTabId, SerializedDockTabState>;
  closedViewTypes?: string[];
}

/** Version 1: single pane (legacy). */
interface TabsWorkspaceSnapshotV1 {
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

/** Version 2: split pane layout tree (ADR-043), with preview-tab fields that
 *  v3 migration drops. Kept only so persisted v2 snapshots can be read. */
interface SerializedTabGroupV2 {
  id: TabGroupId;
  tabIds: TabId[];
  activeTabId: TabId | null;
  previewTabId?: TabId | null;
  isStacked?: boolean;
}

interface SerializedLeafNodeV2 {
  id: PaneId;
  type: "leaf";
  tabGroup: SerializedTabGroupV2;
  size?: number;
}

interface SerializedSplitNodeV2 {
  id: PaneId;
  type: "split";
  orientation: "horizontal" | "vertical";
  children: SerializedLayoutNodeV2[];
  size?: number;
}

export type SerializedLayoutNodeV2 =
  | SerializedSplitNodeV2
  | SerializedLeafNodeV2;

export interface TabsWorkspaceSnapshotV2 {
  version: 2;
  root: SerializedLayoutNodeV2;
  activePaneId: PaneId;
  tabs: Array<SerializedTab & { isPreview?: boolean; linkedGroup?: string }>;
  /** Dock layout per side (ADR-043). Absent sides are rebuilt from the
   * view registry defaults on hydrate. */
  docks?: Partial<Record<"left" | "right", SerializedDockState>>;
}

/** Version 3: one durable tab model (ADR-062) — no preview or linked-group
 *  fields; `isPinned` only guards in-place navigation. */
export interface TabsWorkspaceSnapshotV3 {
  version: 3;
  root: SerializedLayoutNode;
  activePaneId: PaneId;
  tabs: SerializedTab[];
  docks?: Partial<Record<"left" | "right", SerializedDockState>>;
}

export type TabsWorkspaceSnapshot =
  | TabsWorkspaceSnapshotV1
  | TabsWorkspaceSnapshotV2
  | TabsWorkspaceSnapshotV3;
