export {
  WorkspaceItem,
  createDomElement,
  createWorkspaceId,
  type SerializedWorkspaceItem,
  type WorkspaceItemKind,
  type WorkspaceParentLike,
} from "./core/WorkspaceItem";
export { WorkspaceParent } from "./core/WorkspaceParent";
export {
  WorkspaceSplit,
  type SplitDirection,
  type WorkspaceSplitOptions,
} from "./core/WorkspaceSplit";
export { WorkspaceRoot } from "./core/WorkspaceRoot";
export {
  WorkspaceSidedock,
  MAX_SIDEDOCK_WIDTH,
  MIN_SIDEDOCK_WIDTH,
  type SidedockSide,
  type WorkspaceSidedockOptions,
} from "./core/WorkspaceSidedock";
export {
  WorkspaceTabs,
  type WorkspacePaneAction,
  type WorkspaceTabsOptions,
} from "./core/WorkspaceTabs";
export {
  WorkspaceLeaf,
  type SetViewStateOptions,
  type WorkspaceLeafOptions,
} from "./core/WorkspaceLeaf";
export { LeafHistory, type LeafHistorySnapshot } from "./core/LeafHistory";
export {
  WorkspaceRibbon,
  type RibbonButtonOptions,
  type WorkspaceRibbonItem,
} from "./core/WorkspaceRibbon";
export {
  isScrollableElement,
  restoreScrollOffsets,
  snapshotScrollOffsets,
  withScrollPreservation,
  type ScrollOffset,
  type ScrollSnapshot,
} from "./core/scrollPreservation";
export { countLeaves, normalizeLayoutTree } from "./core/normalizer";
export {
  Workspace,
  type GetLeafOptions,
  type WorkspaceOptions,
  type WorkspacePersistenceLike,
  type WorkspaceSide,
  type WorkspaceViewsLike,
} from "./core/Workspace";
export {
  useRecentsStore,
  pushRecentPath,
  pruneRecentPaths,
  type RecentFilesState,
} from "./recents/recentsStore";
export {
  LeafPortalHost,
  type LeafPortalAppLike,
  type LeafPortalHostProps,
  type LeafViewProps,
} from "./portal/LeafPortalHost";
export {
  DragController,
  DEFAULT_DRAG_THRESHOLD,
  type DragControllerOptions,
} from "./dnd/DragController";
export { DropOverlay, type DropOverlayOptions } from "./dnd/dropOverlay";
export {
  hitTest,
  computeTabInsertIndex,
  edgeWedgeSize,
  normalizeRect,
  rectContains,
  rectOf,
  splitZoneRects,
  type DropDirection,
  type DropKind,
  type DropRect,
  type DropSide,
  type DropTarget,
  type PointLike,
  type RectLike,
  type SplitZoneRects,
  type TabInsertPosition,
} from "./dnd/hitTest";
