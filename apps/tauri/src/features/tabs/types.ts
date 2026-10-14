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
  [key: string]: unknown;
}

export interface OpenableTabInput {
  path: string;
  title?: string;
  /** Optional 1-based line to reveal when the tab opens (search jump-to-line). */
  line?: number;
  /** Transient: focus the note body once when the tab opens. */
  focusOnOpen?: boolean;
  /**
   * Optional explicit leaf type. Callers that already resolved the
   * marker-authoritative type (see `shared/leafType.ts`) pass it here;
   * defaults to registry extension matching.
   */
  leafType?: string;
  /**
   * Transient: enter the leaf's "rename on open" flow once (select-all title
   * editing) on first show. Mirrors `line` — never persisted.
   */
  renameOnOpen?: boolean;
}

export interface NavigationHistoryEntry {
  path: string;
  title: string;
  leafType: string;
  viewMode?: NoteViewMode;
  line?: number;
  timestamp: number;
}

export interface TabModel {
  id: TabId;
  path: string;
  title: string;
  /** Registered leaf type that renders this tab's content. */
  leafType: string;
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
  /** Transient: line to reveal once on open. Not persisted. */
  line?: number;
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
  /** Registered leaf type needed to restore non-markdown tabs. */
  leafType: string;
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
