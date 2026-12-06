import type {
  OpenableTabInput,
  LegacyFlatPaneId,
  TabId,
  TabModel,
  TabRuntimeState,
  NoteViewMode,
  TabsWorkspaceSnapshot,
  PaneId,
  LayoutNode,
  DockGroupId,
  DockTabId,
  DockState,
  LeafViewState,
} from "../types";
import type { ViewSide } from "@workspace/views";
import type { LayoutPresetId } from "../lib/presets";
import type { ClosedTab } from "../lib/closedTabs";

export type { LegacyFlatPaneId };
export type { PaneId };
export type { LayoutNode };

interface CloseTabOptions {
  force?: boolean;
}

interface OpenTabOptions {
  activate?: boolean;
}

export interface TabsState {
  tabs: Record<TabId, TabModel>;
  tabRuntime: Record<TabId, TabRuntimeState>;
  /**
   * Monotonically increasing version counter bumped on workspace mutations
   * that must be persisted. Dirty state remains ephemeral because the editor
   * document cache is not part of the workspace snapshot.
   */
  persistVersion: number;
  /**
   * Dock chrome (width, collapse, groups, tabs) persists through the same
   * workspace snapshot but changes no tab structure, so it gets its own
   * counter: editors prune and flush on `persistVersion` only.
   */
  dockPersistVersion: number;

  // Split Pane Layout Tree (ADR-043) — the single source of truth. There is
  // no derived flat pane; consumers resolve a leaf's tab group via
  // `findLeaf(root, paneId)`.
  root: LayoutNode;
  activePaneId: PaneId;

  /** Bounded session history of closed tabs. Never persisted: a reopen after
   * restart would obscure the restored workspace layout. */
  closedTabs: ClosedTab[];
  /** Reopen the most recently closed tab, restoring its view state. */
  reopenClosedTab: () => TabId | null;

  /** Durable tab. Reuses an empty placeholder tab in the target group and
   *  inserts after the group's active tab. */
  openTab: (note: OpenableTabInput, options?: OpenTabOptions) => TabId;
  /** In-place navigation (Obsidian's getUnpinnedLeaf): replace the active
   *  unpinned tab, falling back to the most recently active unpinned leaf. */
  navigateActiveTab: (note: OpenableTabInput) => TabId;
  /** Navigate a specific tab in-place, appending to its navigation history
   *  without jumping to another tab that happens to share the destination. */
  navigateTab: (tabId: TabId, note: OpenableTabInput) => TabId;
  /** Open to the side in a fresh pane, not a clone of the active tab. */
  openInNewPane: (
    note: OpenableTabInput,
    direction?: "horizontal" | "vertical",
  ) => TabId;
  /** Obsidian's "New tab": a real empty view, reused when the active tab is
   *  already empty. */
  newEmptyTab: (paneId?: PaneId) => TabId;
  openView: (
    viewType: string,
    options?: {
      title?: string;
      path?: string;
      activate?: boolean;
      viewState?: LeafViewState;
      mode?: "reuse" | "new-tab";
    },
  ) => TabId;
  activateTab: (tabId: TabId) => void;
  /** Open an independent second view of a tab in the same pane, next to the
   * source. Fresh id and clean buffer; the source is left untouched. */
  duplicateTab: (tabId: TabId) => TabId | null;
  loadIfDeferred: (tabId: TabId) => void;
  markTabDirty: (tabId: TabId, isDirty: boolean) => void;
  /** Clear the transient `renameOnOpen` intent once the owning rename surface consumes it. */
  clearRenameOnOpen: (tabId: TabId) => void;
  setTabTitle: (tabId: TabId, title: string) => void;
  setTabViewMode: (tabId: TabId, mode: NoteViewMode) => void;
  pinTab: (tabId: TabId) => void;
  unpinTab: (tabId: TabId) => void;
  togglePinTab: (tabId: TabId) => void;
  closeTab: (tabId: TabId, options?: CloseTabOptions) => void;
  /** Close every unpinned tab of a pane (`paneId` defaults to the active one).
   * Pinned tabs survive bulk closes, as with close-others. */
  closeAllTabs: (paneId?: PaneId) => void;
  closeOtherTabs: (tabId: TabId) => void;
  closeTabsToRight: (tabId: TabId) => void;
  /** Reorder tabs within a pane's group (`paneId` defaults to the active pane). */
  moveTabWithinPane: (
    fromIndex: number,
    toIndex: number,
    paneId?: PaneId,
  ) => void;
  /** Move a tab into another pane's group (cross-pane drag & drop). The
   * target pane becomes active and the dropped tab is focused. `insertIndex`
   * defaults to appending at the end of the target group. */
  moveTabToPane: (
    tabId: TabId,
    targetPaneId: PaneId,
    insertIndex?: number,
  ) => void;
  /** Split the active pane in `direction` with a fresh empty anchor tab in the
   * new pane. Unlike `splitActivePane` nothing from the source is cloned: the
   * anchor keeps benchmark fixtures isolated from the user's open documents.
   * Returns the new pane id, or null when there is no active pane to split. */
  splitEmptyPane: (direction: "horizontal" | "vertical") => PaneId | null;
  /** Split `paneId` in `direction` and move an existing tab into the new
   * pane (drag-to-edge / move-to-new-pane). `placement` controls whether the
   * fresh pane lands after (right/below) or before (left/above) the target.
   * Focus follows the tab. */
  moveTabToNewPane: (
    tabId: TabId,
    paneId: PaneId,
    direction: "horizontal" | "vertical",
    placement?: "before" | "after",
  ) => void;
  /** Set a pane's stacked-tabs display mode; omitted pane targets the active pane. */
  setStackedTabs: (stacked: boolean, paneId?: PaneId) => void;
  toggleStackedTabs: (paneId?: PaneId) => void;
  /** Close note tabs whose file is absent from the vault's file list. Called
   * once per boot with the tree seed: a persisted layout can name a note that
   * was deleted while the app was closed, and opening it fails at the RPC
   * layer (`open_note` cannot resolve the path), leaving a ghost tab that
   * errors on every later boot. `existingPaths` must be the vault's real file
   * list — an empty list is treated as "tree unavailable" and prunes nothing. */
  pruneMissingTabs: (existingPaths: readonly string[]) => void;

  // Navigation History Actions (Obsidian Parity)
  navigateBack: (tabId?: TabId) => void;
  navigateForward: (tabId?: TabId) => void;
  navigateToHistoryIndex: (tabId: TabId, index: number) => void;

  // Split Pane Layout Tree actions (ADR-043 Phase 3)
  splitActivePane: (direction: "horizontal" | "vertical") => void;
  closePane: (paneId: PaneId) => void;
  activatePane: (paneId: PaneId) => void;
  /** Resize a split's children (0–1 fractions) — ADR-043 Phase 6 sashes.
   * Sizes are normalized to sum to 1 and persisted with the layout tree. */
  resizeSplit: (splitPaneId: PaneId, sizes: number[]) => void;

  // Side Docks (ADR-043) — keyed by "left" | "right". A side is absent
  // only before its registry defaults have been materialized (see
  // `dockBuildDefaults`); consumers treat absence as "not built yet" and
  // call `dockBuildDefaults` (SideDock mounts do this on first render).
  docks: Partial<Record<ViewSide, DockState>>;

  /** Materialize a side's dock from view registry defaults (ADR-043):
   * one group holding every `defaultOpen !== false` view in registration
   * order, first view active. No-op if the side already has state. */
  dockBuildDefaults: (side: ViewSide) => void;
  /** Open (or activate) a registered view in a side dock. `expand`
   * uncollapses the dock; `groupId` targets one of its groups (defaults
   * to the string-occurrence group, else the first). Returns the tab id
   * when the view is registered for the side, else null. */
  dockOpenView: (
    side: ViewSide,
    viewType: string,
    options?: { groupId?: DockGroupId; pin?: boolean; expand?: boolean },
  ) => DockTabId | null;
  /** Close a dock tab. No-op for views whose descriptor sets
   * `closable: false` and for unknown tabs. Empty groups are removed. */
  dockCloseTab: (side: ViewSide, tabId: DockTabId) => void;
  dockActivateTab: (side: ViewSide, tabId: DockTabId) => void;
  /** Reorder tabs within a dock group (drag & drop). */
  dockReorderTabs: (
    side: ViewSide,
    groupId: DockGroupId,
    fromIndex: number,
    toIndex: number,
  ) => void;
  /** Push a tab into a new group above/below its current one. */
  dockSplitGroup: (
    side: ViewSide,
    tabId: DockTabId,
    placement: "before" | "after",
  ) => void;
  /** Move a tab into another group of the same dock. The moved tab stays
   * active; an emptied source group is removed. */
  dockMergeTab: (
    side: ViewSide,
    tabId: DockTabId,
    targetGroupId: DockGroupId,
    insertIndex?: number,
  ) => void;
  dockSetPinned: (side: ViewSide, tabId: DockTabId, pinned: boolean) => void;
  dockSetCollapsed: (side: ViewSide, collapsed: boolean) => void;
  dockSetWidth: (side: ViewSide, width: number) => void;
  /** Resize the dock's stacked groups; sizes are normalized to sum to 1. */
  dockResizeGroups: (side: ViewSide, sizes: number[]) => void;
  /** Open the tab's view as a root-pane tab when a matching leaf type is
   * registered (e.g. graph); dock-only views (backlinks, tags, …) no-op. */
  dockOpenInPane: (tabId: DockTabId) => void;
  applyLayoutPreset: (presetId: LayoutPresetId) => void;

  setTabViewState: (tabId: TabId, viewState: LeafViewState) => void;
  toWorkspaceSnapshot: (
    harvestedViewStates?: Record<string, unknown>,
  ) => TabsWorkspaceSnapshot;
  hydrateFromWorkspaceSnapshot: (snapshot: TabsWorkspaceSnapshot) => void;
  reset: () => void;
}
