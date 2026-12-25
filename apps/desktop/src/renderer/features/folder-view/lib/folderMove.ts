import { expectSuccess } from "@workspace/platform";
import {
  getViewEndpoints,
  type PathMove,
  type ViewServices,
} from "@workspace/views";
import { basename, joinPath, normalizePath } from "@workspace/utils";
import { filterMovablePaths } from "./folderMoveCore";

export {
  buildVaultFolderRows,
  filterMovablePaths,
  folderMoveOptions,
  resolveMoveTargets,
} from "./folderMoveCore";

export async function moveEntriesToFolder(
  sourcePaths: readonly string[],
  targetFolderPath: string,
  runPathMove: ViewServices["runPathMove"],
): Promise<boolean> {
  const movable = filterMovablePaths(sourcePaths, targetFolderPath);
  if (movable.length === 0) return false;
  const moves = movable.map((path) => ({
    from: path,
    to: normalizePath(joinPath(targetFolderPath, basename(path))),
  }));
  const applyMove = async (): Promise<PathMove[]> => {
    await getViewEndpoints().queries
      .move_paths({ source_paths: movable, destination_rel_path: targetFolderPath || null })
      .then(expectSuccess);
    return moves;
  };
  if (runPathMove) await runPathMove(applyMove);
  else await applyMove();
  return true;
}
