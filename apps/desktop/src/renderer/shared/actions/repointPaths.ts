import { getEditorControllerRegistry } from "../../features/editor";
import { getAppRuntime } from "./appRuntimeRef";
import { repointLeafPaths } from "./workspaceLeaves";

export interface PathMove {
  from: string;
  to: string;
}

/**
 * The single move/rename protocol: flush dirty buffers, perform the disk move,
 * re-key editor documents, repoint leaves, then refresh the tree. Callers supply
 * only the mutation and the tree refresh — the raw leaf update is private here.
 */
export async function repointPaths(
  applyMove: () => Promise<PathMove[]>,
  refreshTree: () => Promise<void>,
): Promise<void> {
  const editors = getEditorControllerRegistry();
  await editors?.flushAllDirty();
  const moves = await applyMove();
  editors?.rekeyPaths(moves);
  const runtime = getAppRuntime();
  if (runtime) repointLeafPaths(runtime.workspace, moves);
  await refreshTree();
}
