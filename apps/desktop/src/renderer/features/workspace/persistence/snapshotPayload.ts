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
import type {
  SerializedWorkspaceNode,
  WorkspaceSnapshotV4,
} from "./schema";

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
}

/** Structural slice of the transport this module writes through. */
export interface WorkspaceSaveTransport {
  query(
    endpoint: string,
    args?: Record<string, unknown>,
  ): Promise<unknown>;
}

/**
 * Live state the app-shell runtime reads outside the feature layer and
 * injects into the save payload.
 */
export interface WorkspaceSaveState {
  pinnedCommands: readonly string[];
  treeExpandedFolders: Iterable<string>;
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
): FileViewStateRow[] {
  const pathByLeafId = new Map<string, string>();
  for (const leaf of workspace.getAllLeaves()) {
    const path = leaf.state.path;
    if (isPersistablePath(path)) pathByLeafId.set(leaf.id, path);
  }
  const rows: FileViewStateRow[] = [];
  for (const [leafId, state] of Object.entries(viewStates.harvestAll())) {
    if (!state || typeof state !== "object") continue;
    const path = pathByLeafId.get(leafId);
    if (path) rows.push({ path, state: JSON.stringify(state) });
  }
  return rows;
}

/**
 * Boot-time dimension normalization: v3 pane sizes are fractions in (0, 1]
 * while v4 split dimensions are percents, and early migrated snapshots
 * already persisted fraction values into v4 rows. Rescale fractional
 * dimensions to percents so every boot (legacy or migrated) lays out right.
 */
export function normalizeNodeDimensions(
  node: SerializedWorkspaceNode,
): SerializedWorkspaceNode {
  const dimension =
    node.dimension !== undefined && node.dimension > 0 && node.dimension <= 1
      ? node.dimension * 100
      : node.dimension;
  if (node.type === "tabs") {
    return dimension === node.dimension ? node : { ...node, dimension };
  }
  return {
    ...node,
    ...(dimension !== node.dimension ? { dimension } : {}),
    children: node.children.map((child) => normalizeNodeDimensions(child)),
  };
}

export function normalizeSnapshotDimensions(
  snapshot: WorkspaceSnapshotV4,
): WorkspaceSnapshotV4 {
  return {
    ...snapshot,
    main: normalizeNodeDimensions(snapshot.main),
    left: {
      ...snapshot.left,
      children: snapshot.left.children.map((child) =>
        normalizeNodeDimensions(child),
      ),
    },
    right: {
      ...snapshot.right,
      children: snapshot.right.children.map((child) =>
        normalizeNodeDimensions(child),
      ),
    },
  };
}

/** The `save_workspace_state` `snapshot` argument: the v4 row plus the
 *  legacy outer fields the boot sequence still reads. */
export interface WorkspaceSaveEnvelope extends WorkspaceDbSnapshotPayload {
  pinnedCommands: string[];
  treeExpandedFolders: string[];
  recentFiles: string[];
  recentTemplates: string[];
}

export interface WorkspaceSavePayloadInput extends WorkspaceSaveState {
  snapshot: WorkspaceSnapshotV4;
  harvestedFileViewStates?: readonly FileViewStateRow[];
  extraFileViewStates?: readonly FileViewStateRow[];
}

export interface WorkspaceSavePayload {
  snapshot: WorkspaceSaveEnvelope;
  file_view_states: FileViewStateRow[];
}

/**
 * One `save_workspace_state` payload for the v4 layout. The v4 snapshot rides
 * in the opaque `tabs.root` slot (see `toWorkspaceDbPayload`); the outer
 * legacy fields the boot sequence still reads (pinned commands, recents,
 * expanded folders) are merged alongside so a v4 vault boots identically
 * through both readers until the legacy store is deleted.
 */
export function buildWorkspaceSavePayload(
  input: WorkspaceSavePayloadInput,
): WorkspaceSavePayload {
  const byPath = new Map<string, FileViewStateRow>();
  for (const row of input.harvestedFileViewStates ?? []) {
    byPath.set(row.path, row);
  }
  for (const row of input.extraFileViewStates ?? []) byPath.set(row.path, row);
  return {
    snapshot: {
      ...toWorkspaceDbPayload(input.snapshot),
      pinnedCommands: [...input.pinnedCommands],
      treeExpandedFolders: Array.from(input.treeExpandedFolders),
      recentFiles: [...input.recentFiles],
      recentTemplates: [...input.recentTemplates],
    },
    file_view_states: [...byPath.values()],
  };
}

export interface SaveWorkspaceSnapshotInput {
  transport: WorkspaceSaveTransport;
  workspace: WorkspaceLeaves;
  snapshot: WorkspaceSnapshotV4;
  immediate: boolean;
  state: WorkspaceSaveState;
  extraFileViewStates?: readonly FileViewStateRow[];
  viewStates?: ViewStateHarvester;
}

/** Harvest live view states, assemble the row, and write it once. */
export async function saveWorkspaceSnapshot(
  input: SaveWorkspaceSnapshotInput,
): Promise<void> {
  const harvested = input.viewStates
    ? harvestFileViewStates(input.workspace, input.viewStates)
    : [];
  const { snapshot, file_view_states } = buildWorkspaceSavePayload({
    snapshot: input.snapshot,
    ...input.state,
    harvestedFileViewStates: harvested,
    extraFileViewStates: input.extraFileViewStates,
  });
  await input.transport.query("save_workspace_state", {
    snapshot,
    file_view_states,
    immediate: input.immediate,
  });
}
