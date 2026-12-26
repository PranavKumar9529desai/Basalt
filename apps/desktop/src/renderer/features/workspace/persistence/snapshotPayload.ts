/**
 * Pure assembly of the persisted workspace snapshot (ADR-0139 §2.5).
 *
 * The persistence layer owns the on-disk envelope: legacy dimension
 * normalization, per-file view-state harvesting, and the one
 * `save_workspace_state` payload. Live state readers are injected by the
 * app-shell runtime, so this module stays a vanilla-TS feature module — no
 * React, no stores, no imports above `features/`.
 */

import {
  toWorkspaceDbPayload,
  type WorkspaceDbSnapshotPayload,
} from "./hydrate";
import type { SerializedWorkspaceNode, WorkspaceSnapshotV5 } from "./schema";

export {
  normalizeNodeDimensions,
  normalizeSnapshotDimensions,
} from "./hydrate";

/** One persisted per-file view state row (`file_view_states`). */
export interface FileViewStateRow {
  path: string;
  state: string;
}

/** Structural slice of `Workspace` this module reads. */
export interface WorkspaceLeaves {
  getAllLeaves(): ReadonlyArray<{
    readonly id: string;
    readonly state: { readonly path?: unknown };
  }>;
}

/** Structural slice of `ViewStateRegistry` this module reads. */
export interface ViewStateHarvester {
  harvestAll(): Record<string, unknown>;
  drainPendingFileStates?(): readonly FileViewStateRow[];
  recordFileState?(path: string, state: unknown): void;
  getPendingFileState?(path: string): unknown | undefined;
}

/** Structural slice of the transport this module writes through. */
export interface WorkspaceSaveTransport {
  send(
    endpoint: string,
    args?: Record<string, unknown>,
  ): Promise<{ ok: boolean; value?: unknown; error?: { message: string } }>;
}

/**
 * Live state the app-shell runtime reads outside the feature layer and
 * injects into the save payload.
 */
export interface WorkspaceSaveState {
  pinnedCommands: readonly string[];
  commandRecents: readonly string[];
  openFolders: Iterable<string>;
  recentFiles: readonly string[];
  recentTemplates: readonly string[];
}

export function isPersistablePath(path: unknown): path is string {
  return (
    typeof path === "string" &&
    path.length > 0 &&
    !path.startsWith("view://") &&
    !path.startsWith("folder://")
  );
}

export function harvestFileViewStates(
  workspace: WorkspaceLeaves,
  viewStates: ViewStateHarvester,
  preHarvested?: Record<string, unknown>,
  pendingRows?: readonly FileViewStateRow[],
): FileViewStateRow[] {
  const byPath = new Map<string, FileViewStateRow>();
  for (const row of pendingRows ?? viewStates.drainPendingFileStates?.() ?? []) {
    if (isPersistablePath(row.path)) {
      byPath.set(row.path, row);
    }
  }
  const pathByLeafId = new Map<string, string>();
  for (const leaf of workspace.getAllLeaves()) {
    const path = leaf.state.path;
    if (isPersistablePath(path)) pathByLeafId.set(leaf.id, path);
  }
  const live = preHarvested ?? viewStates.harvestAll();
  for (const [leafId, state] of Object.entries(live)) {
    if (!state || typeof state !== "object") continue;
    const path = pathByLeafId.get(leafId);
    if (path) byPath.set(path, { path, state: JSON.stringify(state) });
  }
  return [...byPath.values()];
}

function applyHarvestedLeafStates(
  node: SerializedWorkspaceNode,
  liveByLeafId: Record<string, unknown>,
): SerializedWorkspaceNode {
  if (node.type === "split") {
    let changed = false;
    const children = node.children.map((child) => {
      const next = applyHarvestedLeafStates(child, liveByLeafId);
      if (next !== child) changed = true;
      return next;
    });
    return changed ? { ...node, children } : node;
  }
  let changed = false;
  const children = node.children.map((leaf) => {
    const harvested = liveByLeafId[leaf.id];
    if (!harvested || typeof harvested !== "object") return leaf;
    changed = true;
    return {
      ...leaf,
      state: {
        ...leaf.state,
        state: {
          ...leaf.state.state,
          viewState: harvested,
        },
      },
    };
  });
  return changed ? { ...node, children } : node;
}

function withHarvestedLeafStates(
  snapshot: WorkspaceSnapshotV5,
  liveByLeafId: Record<string, unknown>,
): WorkspaceSnapshotV5 {
  const main = applyHarvestedLeafStates(snapshot.main, liveByLeafId);
  const leftChildren = snapshot.left.children.map((child) =>
    applyHarvestedLeafStates(child, liveByLeafId),
  );
  const leftChanged = leftChildren.some((c, i) => c !== snapshot.left.children[i]);
  const rightChildren = snapshot.right.children.map((child) =>
    applyHarvestedLeafStates(child, liveByLeafId),
  );
  const rightChanged = rightChildren.some((c, i) => c !== snapshot.right.children[i]);
  if (main === snapshot.main && !leftChanged && !rightChanged) {
    return snapshot;
  }
  return {
    ...snapshot,
    main,
    left: leftChanged ? { ...snapshot.left, children: leftChildren } : snapshot.left,
    right: rightChanged ? { ...snapshot.right, children: rightChildren } : snapshot.right,
  };
}

/** The `save_workspace_state` `snapshot` argument: the clean v5 row with
 *  no legacy outer duplicates (`treeExpandedFolders`, `recentFiles`). */
export interface WorkspaceSaveEnvelope extends WorkspaceDbSnapshotPayload {
  pinnedCommands: string[];
  commandRecents: string[];
  recentTemplates: string[];
}

export interface WorkspaceSavePayloadInput extends WorkspaceSaveState {
  snapshot: WorkspaceSnapshotV5;
  harvestedFileViewStates?: readonly FileViewStateRow[];
}

export interface WorkspaceSavePayload {
  snapshot: WorkspaceSaveEnvelope;
  file_view_states: FileViewStateRow[];
}

/**
 * One clean v5 `save_workspace_state` payload (ADR-0152). `openFolders` and
 * `recentFiles` live solely inside `tabs.root`; legacy outer duplicates
 * (`treeExpandedFolders`, `recentFiles`) and stale inner `vaultTree` are
 * omitted.
 */
export function buildWorkspaceSavePayload(
  input: WorkspaceSavePayloadInput,
): WorkspaceSavePayload {
  const byPath = new Map<string, FileViewStateRow>();
  for (const row of input.harvestedFileViewStates ?? []) {
    byPath.set(row.path, row);
  }
  const root: WorkspaceSnapshotV5 = {
    version: input.snapshot.version,
    main: input.snapshot.main,
    left: input.snapshot.left,
    right: input.snapshot.right,
    active: input.snapshot.active,
    openFolders: Array.from(input.openFolders),
    recentFiles: [...input.recentFiles],
  };
  return {
    snapshot: {
      ...toWorkspaceDbPayload(root),
      pinnedCommands: [...input.pinnedCommands],
      commandRecents: [...input.commandRecents],
      recentTemplates: [...input.recentTemplates],
    },
    file_view_states: [...byPath.values()],
  };
}

export interface SaveWorkspaceSnapshotInput {
  transport: WorkspaceSaveTransport;
  workspace: WorkspaceLeaves;
  snapshot: WorkspaceSnapshotV5;
  immediate: boolean;
  state: WorkspaceSaveState;
  viewStates?: ViewStateHarvester;
}

function restorePendingRows(
  viewStates: ViewStateHarvester | undefined,
  rows: readonly FileViewStateRow[],
): void {
  if (!viewStates?.recordFileState || rows.length === 0) return;
  for (const row of rows) {
    if (viewStates.getPendingFileState?.(row.path) !== undefined) continue;
    try {
      const parsed: unknown = JSON.parse(row.state);
      viewStates.recordFileState(row.path, parsed);
    } catch {
      // Ignore malformed serialized rows on rollback.
    }
  }
}

/** Harvest live view states, assemble the row, and write it once. */
export async function saveWorkspaceSnapshot(
  input: SaveWorkspaceSnapshotInput,
): Promise<void> {
  const pending = input.viewStates?.drainPendingFileStates?.() ?? [];
  const liveByLeafId = input.viewStates ? input.viewStates.harvestAll() : null;
  const harvested =
    input.viewStates && liveByLeafId
      ? harvestFileViewStates(
          input.workspace,
          input.viewStates,
          liveByLeafId,
          pending,
        )
      : [];
  const snapshotWithLeafStates = liveByLeafId
    ? withHarvestedLeafStates(input.snapshot, liveByLeafId)
    : input.snapshot;
  const { snapshot, file_view_states } = buildWorkspaceSavePayload({
    snapshot: snapshotWithLeafStates,
    ...input.state,
    harvestedFileViewStates: harvested,
  });
  let outcome: { ok: boolean; value?: unknown; error?: { message: string } };
  try {
    outcome = await input.transport.send("save_workspace_state", {
      snapshot,
      file_view_states,
      immediate: input.immediate,
    });
  } catch (err) {
    restorePendingRows(input.viewStates, pending);
    throw err;
  }
  if (!outcome.ok) {
    restorePendingRows(input.viewStates, pending);
    throw new Error(outcome.error?.message ?? "save_workspace_state failed");
  }
}
