import type { PathMove } from "@workspace/views/contracts";
import { getEditorControllerRegistry } from "../../features/editor";
import { getAppRuntime } from "./appRuntimeRef";
import { repointLeafPaths } from "./workspaceLeaves";

export type { PathMove };

/**
 * The single move/rename protocol: flush dirty buffers, perform the disk move,
 * re-key editor documents, repoint leaves, then refresh the tree. Callers supply
 * only the mutation and the tree refresh — the raw leaf update is private here.
 */
export async function repointPaths(
  applyMove: () => Promise<PathMove[]>,
  refreshTree: () => Promise<void>,
): Promise<void> {
  const runtime = getAppRuntime();
  await runtime?.app.documentAuthority.flushAll();
  const moves = await applyMove();
  getEditorControllerRegistry()?.rekeyPaths(moves);
  for (const { from, to } of moves) {
    runtime?.app.documentAuthority.rekey(from, to);
  }
  if (runtime) repointLeafPaths(runtime.workspace, moves);
  await refreshTree();
}
