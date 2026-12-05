import { expectSuccess, queries } from "@workspace/platform";
import type { PickerOption } from "@workspace/ui/components/filterable-picker";
import { basename, joinPath, normalizePath } from "@workspace/utils";
import type { BaseRow } from "../types";
import { canMovePathIntoFolder } from "./gridDrag";

/** Strip no-op moves where a source is already a direct child of `targetFolderPath`. */
export function filterMovablePaths(
  sourcePaths: readonly string[],
  targetFolderPath: string,
): string[] {
  const seen = new Set<string>();
  const movable: string[] = [];
  for (const sourcePath of sourcePaths) {
    if (!sourcePath || seen.has(sourcePath)) continue;
    seen.add(sourcePath);
    const nextPath = normalizePath(joinPath(targetFolderPath, basename(sourcePath)));
    if (nextPath !== normalizePath(sourcePath)) {
      movable.push(sourcePath);
    }
  }
  return movable;
}

/**
 * Return valid move-target folders in `candidateFolders` order, excluding self,
 * descendants (`canMovePathIntoFolder`), and folders where every source is
 * already a direct child.
 */
export function resolveMoveTargets(
  sources: readonly BaseRow[],
  candidateFolders: readonly BaseRow[],
): BaseRow[] {
  if (sources.length === 0) return [];
  const sourcePaths = sources.map((source) => source.path);
  return candidateFolders.filter((folder) => {
    if (!folder.is_folder) return false;
    const allAllowed = sources.every((source) =>
      canMovePathIntoFolder(source.path, folder.path, Boolean(source.is_folder)),
    );
    if (!allAllowed) return false;
    return filterMovablePaths(sourcePaths, folder.path).length > 0;
  });
}

/** Map folder rows to `FilterablePicker` options. */
export function folderMoveOptions(folders: readonly BaseRow[]): PickerOption[] {
  return folders.map((folder) => ({
    id: folder.path,
    label: basename(folder.path) || folder.path,
    icon: "folder",
    keywords: folder.path,
  }));
}

/** Move `sourcePaths` into `targetFolderPath`, skipping no-op moves. */
export async function moveEntriesToFolder(
  sourcePaths: readonly string[],
  targetFolderPath: string,
): Promise<boolean> {
  const movable = filterMovablePaths(sourcePaths, targetFolderPath);
  if (movable.length === 0) return false;
  await queries
    .move_paths({
      source_paths: movable,
      destination_rel_path: targetFolderPath || null,
    })
    .then(expectSuccess);
  return true;
}
