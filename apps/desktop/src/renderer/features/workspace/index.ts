import "./styles/workspace.css";
import "./dnd/dnd.css";
import { Workspace as WorkspaceClass } from "./core/Workspace";
import {
  WorkspacePersistenceController,
  createDefaultWorkspaceSnapshot,
  hydrateWorkspaceSnapshot,
  saveWorkspaceSnapshot,
} from "./persistence";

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
export const Workspace = Object.freeze(
  Object.assign(WorkspaceClass, {
    PersistenceController: WorkspacePersistenceController,
    createDefaultWorkspaceSnapshot,
    hydrateWorkspaceSnapshot,
    saveWorkspaceSnapshot,
  }),
);
export type Workspace = WorkspaceClass;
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
