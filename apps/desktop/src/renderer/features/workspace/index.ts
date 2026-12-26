import "./styles/workspace.css";
import "./dnd/dnd.css";
export { Workspace } from "./core/Workspace";

export { WorkspaceItem, WorkspaceParent } from "./core/WorkspaceItem";
export { WorkspaceSplit, WorkspaceRoot, type SplitDirection, type WorkspaceSplitOptions } from "./core/WorkspaceSplit";
export {
  WorkspaceSidedock,
  type SidedockSide,
  type WorkspaceSidedockOptions,
} from "./core/WorkspaceSidedock";
export { WorkspaceTabs, type WorkspacePaneAction, type WorkspaceTabsOptions } from "./core/WorkspaceTabs";
export { WorkspaceLeaf, type SetViewStateOptions, type WorkspaceLeafOptions } from "./core/WorkspaceLeaf";
export {
  WorkspaceRibbon,
  type RibbonButtonOptions,
  type RibbonItemIcon,
  type RibbonItemRegistration,
  type WorkspaceRibbonItem,
} from "./core/WorkspaceRibbon";
export type {
  GetLeafOptions,
  WorkspaceOptions,
  WorkspacePaneDirection,
  WorkspacePersistenceLike,
  WorkspaceSide,
  WorkspaceViewsLike,
} from "./core/Workspace";
export type {
  WorkspaceActiveLeafPayload,
  WorkspaceEventMap,
  WorkspaceEventSink,
  WorkspaceEventTopic,
  WorkspaceLayoutChangeKind,
  WorkspaceTabsChangedPayload,
} from "./core/workspaceEvents";
export {
  WORKSPACE_SNAPSHOT_VERSION,
  type WorkspaceSnapshotV4,
  type WorkspaceVaultTree,
} from "./persistence/schema";
export { DragController, type DragControllerOptions } from "./dnd/DragController";
