export {
  DEFAULT_SIDEDOCK_WIDTH,
  WORKSPACE_SNAPSHOT_VERSION,
  type SerializedSidedock,
  type SerializedWorkspaceLeaf,
  type SerializedWorkspaceNode,
  type SerializedWorkspaceSplit,
  type SerializedWorkspaceTabs,
  type WorkspaceSnapshotV4,
  type WorkspaceVaultTree,
} from "./schema";

export {
  isWorkspaceSnapshotV4,
  validateWorkspaceSnapshot,
  type SnapshotValidation,
} from "./validate";

export {
  migrateV3ToV4,
  type V3MigrationOptions,
  type V3MigrationResult,
} from "./migrateV3ToV4";

export { canonicalVaultPath } from "./canonicalPath";

export {
  createDefaultWorkspaceSnapshot,
  hydrateWorkspaceSnapshot,
  readWorkspaceSnapshotPayload,
  toWorkspaceDbPayload,
  type WorkspaceDbSnapshotPayload,
  type WorkspaceHydrationOptions,
  type WorkspaceHydrationResult,
  type WorkspaceHydrationSource,
} from "./hydrate";

export {
  WorkspacePersistenceController,
  WORKSPACE_SAVE_DEBOUNCE_MS,
  type PersistenceControllerOptions,
  type PersistenceFlushOutcome,
  type PersistenceWriteOptions,
} from "./PersistenceController";

export {
  buildWorkspaceSavePayload,
  harvestFileViewStates,
  isPersistablePath,
  normalizeNodeDimensions,
  normalizeSnapshotDimensions,
  saveWorkspaceSnapshot,
  type FileViewStateRow,
  type SaveWorkspaceSnapshotInput,
  type ViewStateHarvester,
  type WorkspaceLeaves,
  type WorkspaceSaveEnvelope,
  type WorkspaceSavePayload,
  type WorkspaceSavePayloadInput,
  type WorkspaceSaveState,
  type WorkspaceSaveTransport,
} from "./snapshotPayload";
